#!/usr/bin/env bash
# Puts the site live. The same one command for the first time and for every update, as root:
#   bash /home/<site-user>/htdocs/<domain>/deploy.sh
# Root's PM2 runs the site (next to the other sites). Packages, the build and the running
# site itself use the site user, so its files stay the site user's (File Manager keeps working).
set -euo pipefail
cd "$(dirname "$0")"
DIR="$(pwd)"
NAME="$(basename "$DIR")"    # PM2 name, e.g. t.kitabnagri.xyz

env_val() { { grep -E "^[[:space:]]*$1[[:space:]]*=" .env || true; } | head -1 | cut -d= -f2- | tr -d " \"'\r"; }

check_site() {
  local port; port=$(env_val PORT); port=${port:-3116}
  echo; echo "Checking the site on port $port …"
  for _ in $(seq 1 15); do
    CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$port/" || true)
    if [ "$CODE" = "200" ]; then
      echo; echo "✓ Done. The site is running on port $port (PM2 name: $NAME)."
      echo "  Open: $(env_val SITE_URL)"
      return 0
    fi
    sleep 3
  done
  echo; echo "✗ The site did not answer yet (last answer: $CODE). See the errors with:  pm2 logs $NAME --lines 50"
  return 1
}

build() {   # packages, database, build — as the site user
  [ -f .env ] || { echo "✗ The .env file is missing in $DIR"; exit 1; }
  if ! command -v node >/dev/null 2>&1; then
    echo "✗ Node.js not found. In CloudPanel open this site → Settings and pick Node.js 22 (or 20)."; exit 1
  fi
  local major; major=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$major" -lt 20 ]; then
    echo "✗ Node.js $major is too old. In CloudPanel pick Node.js 22 (or 20) for this site."; exit 1
  fi
  echo; echo "1/4  Installing packages (takes a few minutes the first time) …"
  npm install --include=dev --no-audit --no-fund
  echo; echo "2/4  Database …"
  node scripts/setup.mjs
  echo; echo "3/4  Building the site (2–5 minutes) …"
  npm run build
}

# ── started as the site user ───────────────────────────────────────────────────
if [ "$(id -u)" != "0" ]; then
  build
  [ "${KN_BUILD_ONLY:-}" = "1" ] && exit 0
  # run by hand as the site user: the site user's own PM2
  echo; echo "4/4  Starting the site …"
  command -v pm2 >/dev/null 2>&1 || npm install -g pm2 --no-audit --no-fund
  pm2 delete "$NAME" >/dev/null 2>&1 || true
  pm2 start ecosystem.config.js
  pm2 save
  check_site
  exit $?
fi

# ── started as root ────────────────────────────────────────────────────────────
OWNER=$(stat -c %U "$DIR")
if [ "$OWNER" = "root" ]; then
  echo "✗ $DIR belongs to root. It must belong to the site user (the folder CloudPanel made)."; exit 1
fi
OWNER_HOME=$(getent passwd "$OWNER" | cut -d: -f6)
OWNER_GROUP=$(id -gn "$OWNER")
[ -f .env ] || { echo "✗ The .env file is missing in $DIR"; exit 1; }
command -v pm2 >/dev/null 2>&1 || { echo "✗ PM2 is not installed for root (the other sites' PM2). Install it with:  npm install -g pm2"; exit 1; }
[ -x /usr/bin/setpriv ] || { echo "✗ /usr/bin/setpriv is missing (it comes with Ubuntu's util-linux)."; exit 1; }

# 1. database login, first time only (make-db.sh deletes itself when done)
if [ -f make-db.sh ]; then
  KN_FROM_DEPLOY=1 bash make-db.sh
fi

# 2. Node.js of the site user (CloudPanel installs it with nvm in the user's home)
NVM_NODES="$OWNER_HOME/.nvm/versions/node"
WANT=""
[ -f "$OWNER_HOME/.nvm/alias/default" ] && WANT=$(tr -d ' \r\n' < "$OWNER_HOME/.nvm/alias/default") && WANT=${WANT#v}
NODE_BIN=$(ls -d "$NVM_NODES"/v"$WANT"*/bin 2>/dev/null | sort -V | tail -1 || true)
[ -n "$NODE_BIN" ] || NODE_BIN=$(ls -d "$NVM_NODES"/v*/bin 2>/dev/null | sort -V | tail -1 || true)
if [ -z "$NODE_BIN" ] && command -v node >/dev/null 2>&1; then NODE_BIN=$(dirname "$(command -v node)"); fi
if [ -z "$NODE_BIN" ]; then
  echo "✗ Node.js not found for $OWNER. In CloudPanel open this site → Settings and pick Node.js 22 (or 20)."; exit 1
fi
AS_OWNER="export HOME='$OWNER_HOME' PATH='$NODE_BIN':/usr/local/bin:/usr/bin:/bin; cd '$DIR'"

# 3. files made by root earlier (unzip, npm or the site run as root) would block the site user
chown -R "$OWNER:$OWNER_GROUP" "$DIR"
for d in "$OWNER_HOME/.npm" "$OWNER_HOME/.pm2"; do
  if [ -e "$d" ]; then find "$d" -user root -exec chown -h "$OWNER:$OWNER_GROUP" {} + 2>/dev/null || true; fi
done

# 4. an older deploy.sh ran this site in the site user's own PM2: take it out of there
su -s /bin/bash "$OWNER" -c "$AS_OWNER
  if command -v pm2 >/dev/null 2>&1 && [ -d \"\$HOME/.pm2\" ]; then
    pm2 delete kitabnagrixyz >/dev/null 2>&1 || true
    pm2 delete '$NAME' >/dev/null 2>&1 || true
    pm2 save --force >/dev/null 2>&1 || true
    [ \"\$(pm2 jlist 2>/dev/null)\" = '[]' ] && pm2 kill >/dev/null 2>&1 || true
  fi
  CUR=\$(crontab -l 2>/dev/null || true)
  if printf '%s\n' \"\$CUR\" | grep -q 'pm2 resurrect'; then
    printf '%s\n' \"\$CUR\" | { grep -v 'pm2 resurrect' || true; } | crontab - 2>/dev/null || true
  fi"

# 5. packages, database, build — as the site user
echo; echo "Building as the site user \"$OWNER\" …"
su -s /bin/bash "$OWNER" -c "$AS_OWNER; KN_BUILD_ONLY=1 bash deploy.sh"

# 6. start it with root's PM2 (the site itself runs as the site user, see ecosystem.config.js)
echo; echo "4/4  Starting the site with PM2 …"
# same site started earlier in root's PM2 under the old name "kitabnagrixyz" from this folder
for id in $(pm2 jlist 2>/dev/null | "$NODE_BIN/node" -e '
  let s = ""; const dir = process.argv[process.argv.length - 1].replace(/\/+$/, "");
  process.stdin.on("data", (d) => (s += d)).on("end", () => {
    try {
      for (const p of JSON.parse(s.slice(s.search(/^\[\s*[{\]]/m))))
        if (p.name === "kitabnagrixyz" && String(p.pm2_env?.pm_cwd || "").replace(/\/+$/, "") === dir) console.log(p.pm_id);
    } catch {}
  });' "$DIR"); do
  pm2 delete "$id" >/dev/null 2>&1 || true
done
pm2 delete "$NAME" >/dev/null 2>&1 || true
# pages the old version saved while the new one was being built: they belong to the old build
rm -rf "${DIR:?}/.next/server/route-cache"
KN_NODE="$NODE_BIN/node" KN_HOME="$OWNER_HOME" pm2 start ecosystem.config.js
pm2 save
if command -v systemctl >/dev/null 2>&1 && ! systemctl is-enabled --quiet pm2-root 2>/dev/null; then
  echo "  Tip: so PM2 starts the sites again after a server restart, run once:  pm2 startup"
fi

check_site
