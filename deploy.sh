#!/usr/bin/env bash
# Puts the site live. The same one command for the first time and for every update,
# as root (or as the site user):
#   bash /home/<site-user>/htdocs/<domain>/deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

if [ "$(id -u)" = "0" ]; then
  # Started as root: make the database login (first time only), then do the rest as
  # the site user, so the files and the running site belong to it (File Manager keeps working).
  DIR="$(pwd)"
  OWNER=$(stat -c %U "$DIR")
  if [ "$OWNER" = "root" ]; then
    echo "✗ $DIR belongs to root. It must belong to the site user (the folder CloudPanel made)."; exit 1
  fi
  OWNER_HOME=$(getent passwd "$OWNER" | cut -d: -f6)

  if [ -f make-db.sh ]; then
    KN_FROM_DEPLOY=1 bash make-db.sh   # deletes itself when done
  fi

  # Node.js of the site user (CloudPanel installs it with nvm in the user's home)
  NVM_NODES="$OWNER_HOME/.nvm/versions/node"
  WANT=""
  [ -f "$OWNER_HOME/.nvm/alias/default" ] && WANT=$(tr -d ' \r\n' < "$OWNER_HOME/.nvm/alias/default") && WANT=${WANT#v}
  NODE_BIN=$(ls -d "$NVM_NODES"/v"$WANT"*/bin 2>/dev/null | sort -V | tail -1 || true)
  [ -n "$NODE_BIN" ] || NODE_BIN=$(ls -d "$NVM_NODES"/v*/bin 2>/dev/null | sort -V | tail -1 || true)
  if [ -z "$NODE_BIN" ] && command -v node >/dev/null 2>&1; then NODE_BIN=$(dirname "$(command -v node)"); fi
  if [ -z "$NODE_BIN" ]; then
    echo "✗ Node.js not found for $OWNER. In CloudPanel open this site → Settings and pick Node.js 22 (or 20)."; exit 1
  fi

  # files made by root earlier (unzip or npm run as root) would block the site user: give them back
  OWNER_GROUP=$(id -gn "$OWNER")
  chown -R "$OWNER:$OWNER_GROUP" "$DIR"
  for d in "$OWNER_HOME/.npm" "$OWNER_HOME/.pm2"; do
    if [ -e "$d" ]; then find "$d" -user root -exec chown -h "$OWNER:$OWNER_GROUP" {} + 2>/dev/null || true; fi
  done

  echo; echo "Continuing as the site user \"$OWNER\" …"
  exec su -s /bin/bash "$OWNER" -c "export HOME='$OWNER_HOME' PATH='$NODE_BIN':/usr/local/bin:/usr/bin:/bin; cd '$DIR' && bash deploy.sh"
fi
if [ ! -f .env ]; then
  echo "✗ The .env file is missing in $(pwd)"; exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "✗ Node.js not found. In CloudPanel open this site → Settings and pick Node.js 22 (or 20)."; exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "✗ Node.js $NODE_MAJOR is too old. In CloudPanel pick Node.js 22 (or 20) for this site."; exit 1
fi

echo; echo "1/4  Installing packages (takes a few minutes the first time) …"
npm install --include=dev --no-audit --no-fund

echo; echo "2/4  Database …"
node scripts/setup.mjs

echo; echo "3/4  Building the site (2–5 minutes) …"
npm run build

echo; echo "4/4  Starting the site …"
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2 --no-audit --no-fund
fi
pm2 startOrReload ecosystem.config.js --update-env
pm2 save

# start the site again by itself after a server restart
NODE_DIR=$(dirname "$(command -v node)")
PM2_BIN=$(command -v pm2)
{ crontab -l 2>/dev/null || true; } | { grep -v "pm2 resurrect" || true; } > /tmp/kn-cron.$$
echo "@reboot PATH=$NODE_DIR:\$PATH $PM2_BIN resurrect" >> /tmp/kn-cron.$$
crontab /tmp/kn-cron.$$ || echo "  (could not add the restart-after-reboot line; the site still runs)"
rm -f /tmp/kn-cron.$$

PORT=$(grep -E '^\s*PORT\s*=' .env | head -1 | cut -d= -f2 | tr -d " \"'\r")
PORT=${PORT:-3116}
echo; echo "Checking the site on port $PORT …"
for i in 1 2 3 4 5 6 7 8 9 10; do
  CODE=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORT/" || true)
  if [ "$CODE" = "200" ]; then
    echo; echo "✓ Done. The site is running on port $PORT."
    echo "  Open: $(grep -E '^\s*SITE_URL\s*=' .env | head -1 | cut -d= -f2 | tr -d " \"'\r")"
    exit 0
  fi
  sleep 3
done
echo; echo "✗ The site did not answer yet (last answer: $CODE). See the errors with:  pm2 logs kitabnagrixyz --lines 50"
exit 1
