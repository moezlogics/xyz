/**
 * First-time server setup (safe to run again):  npm run setup   (deploy.sh runs it for you)
 *
 *   1. checks .env
 *   2. makes the MongoDB user of this site if MongoDB has no login turned on; when it
 *      does, the user is made by make-db.sh (deploy.sh runs it when started as root)
 *   3. fills an EMPTY database with all novels, genres, writers and settings from
 *      data/seed.ejson — a database that already has novels is never touched
 *   4. asks for an admin panel login if there is none yet
 *   5. makes the storage folder for pictures
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";
import bcrypt from "bcryptjs";
import { MongoClient } from "mongodb";

for (const f of [".env.local", ".env"]) {
  const p = path.resolve(f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const ok = (t) => console.log(`  ✓ ${t}`);
const info = (t) => console.log(`  • ${t}`);
function stop(t) {
  console.error(`\n  ✗ ${t}\n`);
  process.exit(1);
}

/** Ask a question in the terminal; `hidden` does not show what is typed (passwords). */
function ask(q, hidden = false) {
  if (!process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(q) ? s : "");
    rl.question(q, (a) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(a.trim());
    });
  });
}

const isAuthError = (e) => e && (e.code === 18 || e.code === 13 || /auth/i.test(String(e.codeName || e.message || "")));

async function tryOpen(uri, dbName) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  try {
    await client.connect();
    await client.db(dbName).listCollections({}, { nameOnly: true }).toArray();
    return { client };
  } catch (error) {
    await client.close().catch(() => {});
    return { error };
  }
}

/** Make (or fix the password of) this site's own MongoDB user, with the server's admin login. */
async function makeDbUser(uri, dbName) {
  const u = new URL(uri);
  const user = decodeURIComponent(u.username);
  const pass = decodeURIComponent(u.password);
  if (!user || !pass) stop("MongoDB wants a login, but MONGODB_URI in .env has no username:password.");
  const userDb = u.searchParams.get("authSource") || dbName;

  const roles = [
    { role: "readWrite", db: dbName },
    { role: "dbAdmin", db: dbName },
  ];
  async function create(client) {
    const target = client.db(userDb);
    try {
      await target.command({ createUser: user, pwd: pass, roles });
      ok(`MongoDB user "${user}" made for database "${dbName}"`);
    } catch (e) {
      if (e.code !== 51003) stop(`Could not make the MongoDB user: ${e.message}`);
      await target.command({ updateUser: user, pwd: pass, roles });
      ok(`MongoDB user "${user}" password updated`);
    }
    await client.close();
  }

  // MongoDB without logins turned on: the user can be made straight away
  const open = await tryOpen(`mongodb://${u.host}/`, userDb);
  if (!open.error) return create(open.client);

  // MongoDB wants a login: the user is made once by make-db.sh (as root, asks nothing)
  const adminUri = process.env.MONGO_ADMIN_URI || "";
  if (!adminUri) {
    const script = path.resolve("make-db.sh");
    console.error(`\n  ✗ The database login "${user}" is not on this server yet.`);
    console.error("    Log in as root and run (it makes the login first, asks nothing):");
    console.error(`      bash ${path.resolve("deploy.sh")}`);
    if (!fs.existsSync(script)) console.error("    (make-db.sh is not in the site folder any more — take it again from 1-site-files.zip)");
    console.error("");
    process.exit(1);
  }
  const admin = await tryOpen(adminUri, "admin");
  if (admin.error) stop(`Could not log in to MongoDB as admin: ${admin.error.message}`);
  await create(admin.client);
}

async function main() {
  console.log("\nKitab Nagri — first-time setup\n");

  // 1. .env
  const uri = process.env.MONGODB_URI || "";
  const dbName = process.env.MONGODB_DB || "";
  if (!uri || !dbName) stop("MONGODB_URI and MONGODB_DB must be in the .env file (in the site folder).");
  if (dbName === "novels") stop('MONGODB_DB is "novels" — that is the kitabnagri.com.pk database. Use MONGODB_DB=kitabnagrixyz');
  if (!process.env.SITE_URL) stop("SITE_URL is missing in .env (e.g. https://t.kitabnagri.xyz)");
  if ((process.env.AUTH_SECRET || "").length < 32) stop("AUTH_SECRET in .env must be at least 32 characters.");
  ok(`.env read — site ${process.env.SITE_URL}, database "${dbName}"`);
  info(/^(1|true|yes|on)$/i.test(process.env.SITE_NOINDEX || "") ? "SITE_NOINDEX is on: the whole site stays out of Google" : "SITE_NOINDEX is off: Google may list this site");

  // 2. database login
  let open = await tryOpen(uri, dbName);
  if (open.error && isAuthError(open.error)) {
    await makeDbUser(uri, dbName);
    open = await tryOpen(uri, dbName);
  }
  if (open.error) {
    const m = open.error.message || String(open.error);
    if (/ECONNREFUSED|Server selection timed out|getaddrinfo/i.test(m)) stop(`MongoDB is not running or not reachable (${m}).`);
    stop(`MongoDB error: ${m}`);
  }
  const { client } = open;
  const db = client.db(dbName);
  ok("Connected to MongoDB");

  // 3. data (only into an empty database)
  const [posts, settings] = await Promise.all([db.collection("posts").countDocuments(), db.collection("settings").countDocuments()]);
  if (posts || settings) {
    info(`Database already has ${posts} novels — left as it is (nothing replaced)`);
  } else {
    info("Database is empty — adding all novels, genres, writers and settings …");
    execFileSync(process.execPath, ["scripts/db-seed.mjs", "import", "--if-empty"], { stdio: "inherit", env: process.env });
    ok(`${await db.collection("posts").countDocuments()} novels added`);
  }

  // 4. admin panel login
  const admins = db.collection("admin_users");
  if ((await admins.countDocuments()) === 0) {
    console.log("\n  No admin panel login yet. Make one now (you sign in at /newlogin/ with it).\n");
    const username = await ask("  Admin username: ");
    let password = "";
    while (username && password.length < 8) {
      password = await ask("  Admin password, 8+ characters (not shown): ", true);
      if (password.length < 8) console.log("  Too short, try again.");
    }
    if (username && password) {
      const c = await db.collection("counters").findOneAndUpdate({ _id: "admin_users" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
      await admins.insertOne({ _id: c.seq, username, email: `${username}@example.com`, password: await bcrypt.hash(password, 10), role: "main_admin", bio: "", profile_pic: "", created_at: new Date() });
      ok(`Admin "${username}" made`);
    } else {
      info("Skipped. Make it later:  npm run create-admin -- <username> <password>");
    }
  } else {
    ok("Admin panel login is there");
  }
  await client.close();

  // 5. storage for pictures
  const storage = path.resolve(process.env.STORAGE_DIR || "./storage");
  fs.mkdirSync(path.join(storage, "images"), { recursive: true });
  const pics = fs.readdirSync(path.join(storage, "images")).length;
  if (pics) ok(`Pictures folder ready (${storage}/images)`);
  else info(`Pictures folder is empty: upload the uploads zip and extract it in the site folder (${storage}/images)`);

  console.log("\n  Setup done ✓\n");
}

main().catch((e) => stop(e?.message || String(e)));
