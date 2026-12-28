// PM2 settings: keeps the site running in the background and restarts it if it stops.
// The port comes from PORT in .env (3116 if it is not there).
//   pm2 start ecosystem.config.js     (start)
//   pm2 reload kitabnagrixyz          (after `npm run build`, no downtime)
//   pm2 logs kitabnagrixyz            (see errors)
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

module.exports = {
  apps: [
    {
      name: "kitabnagrixyz",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${PORT}`,
      instances: 1,
      autorestart: true,
      max_memory_restart: "1G",
      env: { NODE_ENV: "production", PORT },
    },
  ],
};
