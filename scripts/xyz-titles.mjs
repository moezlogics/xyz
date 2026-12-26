/**
 * Old kitabnagri.xyz page titles (what Google showed) → meta_title of the imported novels,
 * categories and writers. Only fills meta_title; touches nothing else. Safe to re-run.
 *
 *   node scripts/xyz-titles.mjs            (runs after `npm run import:xyz`)
 *   node scripts/xyz-titles.mjs --force    (also overwrite titles someone already changed in admin)
 *
 * Rendering follows the old Yoast SEO setup:
 *   novels      "%%title%% ❤️" (or the novel's own Yoast title)
 *   pages       "%%title%%"
 *   categories  "%%term_title%% %%sep%% %%sitename%% ❤️" (or the term's own Yoast title)
 *   writer tags "%%term_title%% All Novels List %%sep%% %%sitename%% ❤️"
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import mysql from "mysql2/promise";
import { MongoClient } from "mongodb";

for (const f of [".env.local", ".env"]) {
  const p = path.resolve(f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const DB = process.env.MONGODB_DB || "";
if (DB !== "kitabnagrixyz") {
  console.error(`Refusing to run: MONGODB_DB is "${DB}", expected "kitabnagrixyz".`);
  process.exit(1);
}
const FORCE = process.argv.includes("--force");
const P = "bES7i0rr5_";
const PHP = process.env.PHP_BIN || "C:/xampp/php/php.exe";

const my = await mysql.createConnection({ host: "127.0.0.1", user: "root", password: "", database: "kitabnagrixyz", charset: "utf8mb4" });
const q = async (sql, args = []) => (await my.query(sql, args))[0];
const opt = async (name) => (await q(`SELECT option_value v FROM ${P}options WHERE option_name=?`, [name]))[0]?.v || "";

/** PHP-serialized option → JS object (WordPress stores Yoast settings this way). */
function unserialize(s) {
  if (!s) return {};
  const out = execFileSync(PHP, ["-n", "-d", "memory_limit=256M", "-d", "display_errors=stderr", "-r", "echo json_encode(unserialize(stream_get_contents(STDIN)));"], { input: s });
  return JSON.parse(out.toString() || "{}") || {};
}

const titles = unserialize(await opt("wpseo_titles"));
const termMeta = unserialize(await opt("wpseo_taxonomy_meta"));
const sitename = (await opt("blogname")) || "Kitab Nagri";
const sitedesc = await opt("blogdescription");
const SEPS = { "sc-dash": "-", "sc-ndash": "–", "sc-mdash": "—", "sc-middot": "·", "sc-bull": "•", "sc-star": "*", "sc-pipe": "|", "sc-tilde": "~", "sc-laquo": "«", "sc-raquo": "»", "sc-lt": "<", "sc-gt": ">" };
const sep = SEPS[titles.separator] || "-";

const ENT = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decode = (s) =>
  String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);

function render(tpl, vars) {
  const t = String(tpl || "")
    .replace(/%%(title|term_title)%%/g, vars.title)
    .replace(/%%sep%%/g, sep)
    .replace(/%%sitename%%/g, sitename)
    .replace(/%%sitedesc%%/g, sitedesc)
    .replace(/%%[a-z_]+%%/g, "");
  return decode(t).replace(/\s+/g, " ").replace(/\s+([-–—|·•])\s*$/, "").trim().slice(0, 160);
}

const mongo = await new MongoClient(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017").connect();
const db = mongo.db(DB);
const stats = { posts: 0, categories: 0, writers: 0, missing: [] };
const shouldSet = (doc) => FORCE || !doc.meta_title;

// novels and root pages share the WordPress post slug
const wpBySlug = new Map();
for (const r of await q(`SELECT ID, post_name, post_title, post_type FROM ${P}posts WHERE post_status='publish' AND post_type IN ('post','page')`)) {
  wpBySlug.set(`${r.post_type}:${decodeURIComponent(r.post_name).toLowerCase()}`, r);
}
const yoastTitle = new Map(
  (await q(`SELECT post_id, meta_value FROM ${P}postmeta WHERE meta_key='_yoast_wpseo_title' AND meta_value<>''`)).map((r) => [r.post_id, r.meta_value]),
);

for (const post of await db.collection("posts").find({}, { projection: { slug: 1, meta_title: 1 } }).toArray()) {
  const wp = wpBySlug.get(`post:${post.slug}`);
  if (!wp) { stats.missing.push(`/${post.slug}/`); continue; }
  if (!shouldSet(post)) continue;
  const t = render(yoastTitle.get(wp.ID) || titles["title-post"] || "%%title%%", { title: wp.post_title });
  await db.collection("posts").updateOne({ _id: post._id }, { $set: { meta_title: t } });
  stats.posts++;
}

// WordPress terms by taxonomy + slug
const terms = new Map();
for (const r of await q(`SELECT t.term_id, t.name, t.slug, tt.taxonomy FROM ${P}terms t JOIN ${P}term_taxonomy tt USING(term_id) WHERE tt.taxonomy IN ('category','post_tag')`)) {
  terms.set(`${r.taxonomy}:${decodeURIComponent(r.slug).toLowerCase()}`, r);
}
function termTitle(taxonomy, slug) {
  const t = terms.get(`${taxonomy}:${slug}`);
  if (!t) return null;
  const own = termMeta?.[taxonomy]?.[t.term_id]?.wpseo_title;
  const tpl = own || titles[taxonomy === "category" ? "title-tax-category" : "title-tax-post_tag"] || "%%term_title%%";
  return render(tpl, { title: t.name });
}
function pageTitle(slug) {
  const wp = wpBySlug.get(`page:${slug}`);
  if (!wp) return null;
  return render(yoastTitle.get(wp.ID) || titles["title-page"] || "%%title%%", { title: wp.post_title });
}

for (const [name, taxonomy] of [["categories", "category"], ["writers", "post_tag"]]) {
  for (const doc of await db.collection(name).find({}, { projection: { slug: 1, base: 1, meta_title: 1 } }).toArray()) {
    if (!shouldSet(doc)) continue;
    const t = doc.base === "" ? pageTitle(doc.slug) : termTitle(taxonomy, doc.slug);
    if (!t) { stats.missing.push(`${name}: ${doc.base === "" ? "/" : taxonomy === "category" ? "/category/" : "/tag/"}${doc.slug}/`); continue; }
    await db.collection(name).updateOne({ _id: doc._id }, { $set: { meta_title: t } });
    stats[name]++;
  }
}

console.log(`meta_title set → novels ${stats.posts}, categories ${stats.categories}, writers ${stats.writers}`);
if (stats.missing.length) console.log(`No old title found for ${stats.missing.length}:\n  ` + stats.missing.join("\n  "));
await my.end();
await mongo.close();
