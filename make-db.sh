#!/usr/bin/env bash
# Makes this site's MongoDB login ONCE, with no questions. deploy.sh runs it for you
# when started as root; by hand (as root):
#   bash /home/<site-user>/htdocs/<domain>/make-db.sh
#
# What it does:
#   1. reads MONGODB_URI / MONGODB_DB from the .env next to it
#   2. if MongoDB asks for a login, turns that off for a few seconds
#      (MongoDB then listens on 127.0.0.1 only), makes the user, and puts the
#      original /etc/mongod.conf back at once (login on again) — even if
#      something fails or the window is closed
#   3. checks the new login works, then deletes itself
# The data itself is added by deploy.sh afterwards.
set -euo pipefail

SELF="$(readlink -f "$0")"
DIR="$(dirname "$SELF")"
CONF="${MONGOD_CONF:-/etc/mongod.conf}"
SERVICE="${MONGOD_SERVICE:-mongod}"

say()  { echo "  $*"; }
fail() { echo; echo "  ✗ $*"; echo; exit 1; }

[ "$(id -u)" = "0" ] || fail "Run this as root:  sudo bash $SELF"
[ -f "$DIR/.env" ] || fail "The .env file is missing in $DIR"
command -v mongosh >/dev/null 2>&1 || fail "mongosh is not on this server (it comes with MongoDB)."

env_val() {
  { grep -E "^[[:space:]]*$1[[:space:]]*=" "$DIR/.env" || true; } | tail -1 | cut -d= -f2- \
    | tr -d '\r' | sed -E "s/^[[:space:]]+//; s/[[:space:]]+$//; s/^[\"']//; s/[\"']$//"
}
urldecode() { local s="${1//+/ }"; printf '%b' "${s//%/\\x}"; }

URI="$(env_val MONGODB_URI)"
DB="$(env_val MONGODB_DB)"
[ -n "$URI" ] && [ -n "$DB" ] || fail "MONGODB_URI and MONGODB_DB must be in $DIR/.env"
case "$DB" in novels|admin|local|config) fail "MONGODB_DB is \"$DB\". This script only makes the login of this site's own database." ;; esac

re='^mongodb://([^:@/]+):([^@/]+)@([^/?]+)/?([^?]*)(\?(.*))?$'
[[ "$URI" =~ $re ]] || fail "MONGODB_URI in .env must look like mongodb://user:password@127.0.0.1:27017/$DB?authSource=$DB"
DB_USER="$(urldecode "${BASH_REMATCH[1]}")"
DB_PASS="$(urldecode "${BASH_REMATCH[2]}")"
HOSTPORT="${BASH_REMATCH[3]}"
AUTH_DB="$(printf '%s' "${BASH_REMATCH[6]}" | sed -nE 's/(^|.*&)authSource=([^&]*).*/\2/p')"
AUTH_DB="${AUTH_DB:-${BASH_REMATCH[4]:-$DB}}"
case "$HOSTPORT" in
  127.0.0.1|localhost) HOSTPORT="127.0.0.1:27017" ;;
  127.0.0.1:*|localhost:*) ;;
  *) fail "MongoDB in .env is at $HOSTPORT. This script only works for MongoDB on this same server (127.0.0.1)." ;;
esac
PLAIN="mongodb://$HOSTPORT/admin"
export KN_USER="$DB_USER" KN_PASS="$DB_PASS" KN_DB="$DB" KN_AUTH_DB="$AUTH_DB" KN_URI="$URI"

# true when the site's own login works
login_works() {
  mongosh --nodb --quiet --eval 'const d = connect(process.env.KN_URI); d.getCollectionNames(); print("ok")' >/dev/null 2>&1
}
# true when MongoDB lets anyone in with no login
open_to_all() {
  mongosh "$PLAIN" --quiet --eval 'db.adminCommand({ listDatabases: 1 }).ok' >/dev/null 2>&1
}
wait_up() {
  for _ in $(seq 1 40); do
    mongosh "$PLAIN" --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}
make_user() {
  mongosh "$PLAIN" --quiet --eval '
    const e = process.env;
    const roles = [{ role: "readWrite", db: e.KN_DB }, { role: "dbAdmin", db: e.KN_DB }];
    const t = db.getSiblingDB(e.KN_AUTH_DB);
    if (t.getUser(e.KN_USER)) { t.updateUser(e.KN_USER, { pwd: e.KN_PASS, roles }); print("updated"); }
    else { t.createUser({ user: e.KN_USER, pwd: e.KN_PASS, roles }); print("made"); }'
}
finish() {
  say "✓ The database login \"$DB_USER\" works (database \"$DB\")."
  rm -f -- "$SELF" && say "✓ make-db.sh deleted itself from the server."
  echo
  if [ -z "${KN_FROM_DEPLOY:-}" ]; then
    say "Next:   bash $DIR/deploy.sh   (it adds all the novels and starts the site)"
    echo
  fi
  exit 0
}

echo; echo "Making the database login for \"$DB\" …"; echo

if login_works; then
  say "• The login is already there, nothing to change."
  finish
fi

if open_to_all; then
  # MongoDB has no logins turned on: make the user straight away, nothing to restart
  say "• MongoDB has no login turned on — making the user directly."
  make_user >/dev/null
  login_works || fail "The user was made but logging in with it failed."
  finish
fi

# MongoDB wants a login and we have none: switch it off for a few seconds
[ -f "$CONF" ] || fail "$CONF not found."
grep -qE '^[[:space:]]*authorization:[[:space:]]*"?enabled"?' "$CONF" \
  || fail "MongoDB asks for a login but $CONF has no 'authorization: enabled' line. Nothing was changed."

BAK="$CONF.kn-backup-$(date +%s)"
cp -p "$CONF" "$BAK"
CHANGED=0
restore() {
  set +e
  if [ "$CHANGED" = "1" ]; then
    cp -p "$BAK" "$CONF"
    CHANGED=0
    systemctl restart "$SERVICE"
    if wait_up; then
      say "✓ MongoDB login is ON again."
      rm -f "$BAK"
    else
      say "✗ MongoDB did not come back. Its settings are restored; run:  systemctl restart $SERVICE"
      say "  (a copy of the settings is kept at $BAK)"
    fi
  else
    rm -f "$BAK"
  fi
}
trap restore EXIT
trap 'exit 130' INT TERM HUP

# copy of the settings with the login off and MongoDB on 127.0.0.1 only
sed -E \
  -e 's/^([[:space:]]*authorization:[[:space:]]*)"?enabled"?/\1disabled/' \
  -e 's/^([[:space:]]*)bindIpAll:[[:space:]]*true/\1bindIp: 127.0.0.1/' \
  -e 's/^([[:space:]]*bindIp:[[:space:]]*).*/\1127.0.0.1/' \
  "$BAK" > "$CONF"
CHANGED=1

say "• Turning the MongoDB login off for a few seconds (only this server can reach it meanwhile) …"
systemctl restart "$SERVICE"
wait_up || fail "MongoDB did not start with the login off."
open_to_all || fail "MongoDB still asks for a login after the restart."

case "$(make_user)" in
  *made*)    say "✓ User \"$DB_USER\" made" ;;
  *updated*) say "✓ User \"$DB_USER\" was there — its password now matches .env" ;;
  *)         fail "Could not make the user." ;;
esac

say "• Turning the MongoDB login back on …"
restore
trap - EXIT
set -e

open_to_all && fail "MongoDB is open with no login! Run:  systemctl restart $SERVICE  and check $CONF"
login_works || fail "The login is on again, but logging in as \"$DB_USER\" failed."
finish
