// PM2 settings: keeps the site running in the background and restarts it if it stops.
// The app is named after its folder (e.g. "t.kitabnagri.xyz"), so two copies of the
// site on one server never clash. The port comes from PORT in .env (3116 if missing).
//   pm2 logs <name>      (see errors)       pm2 restart <name>
// Started by root (deploy.sh does this): root's PM2 runs the site, but the site itself
// runs as the owner of this folder, so its files stay the site user's.
const fs = require("fs");
const path = require("path");

function envPort() {
  for (const f of [".env", ".env.local"]) {
    const p = path.join(__dirname, f);
    if (!fs.existsSync(p)) continue;
    const m = fs.readFileSync(p, "utf8").match(/^\s*PORT\s*=\s*["']?(\d+)/m);
    if (m) return m[1];
  }
  return "3116";
}
const PORT = envPort();
const NEXT = "node_modules/next/dist/bin/next";

const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
const owner = fs.statSync(__dirname);
const runAsOwner = asRoot && owner.uid !== 0;
const NODE = process.env.KN_NODE || process.execPath;
const HOME = process.env.KN_HOME || path.resolve(__dirname, "../..");

const app = {
  name: path.basename(__dirname),
  cwd: __dirname,
  instances: 1,
  autorestart: true,
  max_memory_restart: "1G",
  env: { NODE_ENV: "production", PORT, NEXT_TELEMETRY_DISABLED: "1" },
};

if (runAsOwner) {
  // setpriv switches to the folder owner and then becomes node itself (same process)
  Object.assign(app, {
    script: "/usr/bin/setpriv",
    interpreter: "none",
    args: [`--reuid=${owner.uid}`, `--regid=${owner.gid}`, "--init-groups", "--", NODE, NEXT, "start", "-p", PORT],
  });
  app.env.HOME = HOME;
} else {
  Object.assign(app, { script: NEXT, args: `start -p ${PORT}` });
}

module.exports = { apps: [app] };
