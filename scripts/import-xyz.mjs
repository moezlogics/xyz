/**
 * One-time import: the old WordPress site kitabnagri.xyz (MySQL) → this Next.js site (MongoDB "kitabnagrixyz").
 *
 *   npm run import:xyz
 *
 * Only the URLs that still bring visitors (data/xyz-top-urls.json, from Search Console) are recovered,
 * with the SAME addresses as WordPress:
 *   novels            /<post_name>/
 *   categories        /category/<slug>/   (+ the old genre list pages, which were WordPress pages at /<slug>/)
 *   writers           /tag/<slug>/        (+ the old writer list pages at /<slug>/)
 *
 * What is imported: slugs, clean titles, writer, categories, featured image (800×800 square webp) and every
 * PDF / read link exactly as the post had it (Drive links normalised to /file/d/<id>/view).
 * What is NOT imported (the owner writes it again): descriptions, post text, SEO titles / descriptions, bios.
 *
 * Safe to re-run: it rebuilds what it owns — posts, categories, writers, redirects, wp_images, settings
 * (and their counters) inside the "kitabnagrixyz" database only, plus storage/images/xyz/.
 * It never touches any other database (it stops unless MONGODB_DB is exactly "kitabnagrixyz").
 *
 * Writes: data/xyz-import-report.csv (one row per top URL), data/xyz-import-redirects.csv,
 *         data/xyz-all-wp-links.csv (every read/download link of every WordPress post, as a backup),
 *         data/xyz-import-notes.md.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { MongoClient, BSON } from "mongodb";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv(path.join(ROOT, ".env.local"));
loadEnv(path.join(ROOT, ".env"));

// ─────────────────────────────── settings ───────────────────────────────

const TARGET_DB = "kitabnagrixyz";
const MONGO_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const MONGO_DB = process.env.MONGODB_DB || "";

const WP = {
  host: process.env.XYZ_WP_HOST || "127.0.0.1",
  port: Number(process.env.XYZ_WP_PORT || 3306),
  user: process.env.XYZ_WP_USER || "root",
  password: process.env.XYZ_WP_PASSWORD || "",
  database: process.env.XYZ_WP_DB || "kitabnagrixyz",
  charset: "utf8mb4",
  dateStrings: true, // WordPress dates as written ("2025-05-26 07:55:40"), not shifted by this machine's timezone
};
const PFX = process.env.XYZ_WP_PREFIX || "bes7i0rr5_"; // bES7i0rr5_ (MySQL on Windows stores table names lower-case)
const T = (name) => `\`${PFX}${name}\``;
const UPLOADS = process.env.XYZ_WP_UPLOADS || "C:/xampp/htdocs/kitabnagrixyz/wp-content/uploads";
const SETTINGS_SEED = process.env.XYZ_SETTINGS_SEED || "C:/xampp/htdocs/novels-next/data/seed.ejson";
const STORAGE = path.resolve(ROOT, process.env.STORAGE_DIR || "./storage");
const COVER_DIR = path.join(STORAGE, "images", "xyz");
const DATA = path.join(ROOT, "data");
const SITE = "https://kitabnagri.xyz";
const COVER = 800;
/** `--dry FILE`: work everything out and write it to FILE as JSON, without touching MongoDB or storage. */
const DRY = process.argv.includes("--dry") ? process.argv[process.argv.indexOf("--dry") + 1] || "xyz-dry.json" : "";

// ───────────── decisions made by hand after reading the WordPress data (see the notes file) ─────────────

/**
 * Spelling variants of ONE writer (WordPress tags). The canonical slug is chosen by the rules in
 * buildWriters() (most Search Console clicks, else most posts), not by the order here.
 * Only near-identical spellings that the novel titles confirm are listed; doubtful pairs are left apart
 * (Shahzadi / Shahzadi Butt / Shah Zaadi, Fatima / Fatima Noor, Amina / Amna Khalid, Manya / Maniya Khan…).
 */
const WRITER_VARIANTS = [
  ["mehrunnisa-shahmeer", "mehrulnisa-shahmeer"],
  ["alishey-khan", "aleshy-khan", "alishay-khan"],
  ["husny-kanwal", "husn-e-kanwal"],
  ["muntaha-chouhan", "muntaha-chohan"],
  ["meem-ain", "meem-ainn"],
  ["haram-shah", "harram-shah"],
  ["nabila-aziz", "nabeela-aziz"],
  ["s-merwa-mirza", "merwa-mirza"],
  ["umera-ahmed", "umera-ahmad", "umaira-ahmed"], // "Maat Hony Tak by Umaira Ahmed" is Umera Ahmed's novel
  ["iqra-sagheer-ahmed", "iqra-sagheer-ahmad"],
  ["umm-e-maryam", "umme-maryam"],
  ["nisha-umar", "nisha-umer"],
  ["aasiya-raees", "asia-raees"],
  ["sumaira-sarfraz", "sumaira-sarfaraz"],
  ["zainab-khan", "zaynab-khan"],
  ["ateeqa-ayoub", "ateeqa-ayub"],
  ["hoorain-fatima", "hurain-fatima"],
  ["iffit-sehar-tahir", "iffat-sehar-tahir"],
  ["aliza-ayat-2", "aliza-ayat"],
  ["zoya-ali", "zoya-ali-shah"], // "Lams e Junoon by Zoya Ali Shah" is tagged zoya-ali
  ["mahira-zaynab-khan", "mahira-zaynab"],
];

/** Writer display names where the WordPress tag name is wrong. */
const WRITER_NAME_FIX = {
  "areej-aao": "Areej Rao", // tag typo; the novel title says "Qarh Novel by Areej Rao"
};

/** Novel titles that need a hand fix after cleaning (keyed by slug). */
const TITLE_FIX = {
  "laal-haweli-free-pdf-novel-by-uzzai-zehan": "Laal Haweli", // WP title had the typo "Laal Hawel"
};

/** Genre page names where the automatic clean-up of the page title loses words. */
const GENRE_NAME_FIX = {
  "contract-marriage-based": "Contract Marriage Romantic Novels", // "Contract Marriage??Romantic Novels list in Urdu PDF kitab Nagri"
};

/** Category slug → kitabnagri.pk icon (storage/images/xyz-cat/<icon>.webp), matched by meaning. */
const CATEGORY_ICONS = {
  // /category/<slug>/
  "haveli-based-urdu-romantic-novels": "haveli-based",
  "cousin-marriage-based-urdu-novels": "cousin-marriage",
  "wani-based-romantic-urdu-novels": "khoon-baha", // wani = a girl given in marriage to settle a blood feud
  "friendship-based": "funny-friendship",
  "islamic-based-urdu-novels": "islamic-novels",
  "childhood-nikah-based-romantic-novels": "childhood-nikah",
  "kidnapping-love-story": "kidnapping-based",
  "secret-agent-base-novels": "secret-agent",
  "gandy-urdu-novels-pdf": "hot-and-bold", // WP name "Hot and Bold Based Novels"
  "family-based": "joint-family",
  "sardar-based-novels": "sardar-based",
  "latest-complete-novels": "romantic-novels", // no "latest" icon exists; these are mostly romantic
  "rude-heroin-based-novels": "rude-heroin",
  "village-based-novels": "village-based",
  // old genre pages at /<slug>/
  "after-marriage-based-novels": "after-marriage",
  "second-marriage-based": "second-marriage",
  "age-difference-based-urdu-novels": "age-difference",
  "army-based-urdu-novels": "army-based",
  "force-marriage-based": "forced-marriage",
  "revenge-based": "revenge-based",
  "romantic-novels": "romantic-novels",
  "rude-hero-based": "rude-hero",
  "contract-marriage-based": "contract-marriage",
  "gangster-based-urdu-novels": "gangster-based",
  "khoon-baha-wadera-based-novels": "khoon-baha",
  "funny-tanz-o-mazah-based-urdu-novels-list-in-pdf": "funny-friendship",
};

/** Old addresses the old site linked to that no longer exist in WordPress (internal links pointed here). */
const LEGACY_ALIASES = [["/after-marriage-based-urdu-novels/", "/after-marriage-based-novels/"]];

/** Same list as RESERVED_SLUGS in src/lib/urls.ts: a root slug must never be one of these. */
const RESERVED = new Set("search shop community categories about contact account login register newlogin seller saved api images uploads legacy rootfile sitemaps studio publish-your-novel category tag page feed wp-content wp-admin wp-includes wp-json".split(" "));

// ─────────────────────────────── helpers ───────────────────────────────

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»" };
function decode(s) {
  let out = String(s ?? "");
  for (let i = 0; i < 2; i++) {
    out = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return NAMED[e.toLowerCase()] ?? m;
    });
  }
  return out.replace(/\u00a0/g, " ");
}
/** Inline tags vanish ("1<b>60</b>" stays "160"); other tags become a space. */
const stripTags = (s) =>
  String(s || "")
    .replace(/<\/?(?:strong|b|em|i|span|mark|u|sup|sub|font|small)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");
const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();

/** Same as normPath() in src/lib/redirects.ts. */
function normPath(p) {
  let s = String(p || "").trim();
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname;
  } catch {}
  s = s.split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {}
  s = s.toLowerCase();
  if (!s.startsWith("/")) s = "/" + s;
  if (!s.endsWith("/")) s += "/";
  return s.replace(/\/{2,}/g, "/");
}
const slugify = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Loose key for writer names: spelling variants of one name land on the same key. */
const nameKey = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1+/g, "$1")
    .replace(/y/g, "i")
    .replace(/ou|oo/g, "u")
    .replace(/e/g, "i")
    .replace(/h/g, "")
    .replace(/(.)\1+/g, "$1");
function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Capitalise words written all in lower case; leave the izafat "e"/"o" and words already capitalised alone. */
const SMALL = new Set(["e", "o", "and", "of", "&"]);
function tidyWords(s) {
  return squash(s)
    .split(" ")
    .map((w, i) => {
      if (i > 0 && SMALL.has(w.toLowerCase())) return w;
      if (w !== w.toLowerCase()) return w;
      return w.replace(/^(\(?)([a-z])/, (m, p, c) => p + c.toUpperCase());
    })
    .join(" ");
}

function driveIdOf(url) {
  const m = /\/d\/([a-zA-Z0-9_-]{25,})/.exec(url) || /[?&]id=([a-zA-Z0-9_-]{25,})/.exec(url);
  return m ? m[1] : null;
}

/** A link from a post → what it is, or null when it is not a novel file (internal, social, other sites…). */
function classifyLink(raw) {
  const u = String(raw || "").trim();
  if (!/^https?:\/\//i.test(u)) return null;
  let host;
  try {
    host = new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
  if (host === "drive.google.com" || host === "docs.google.com") {
    const id = driveIdOf(u);
    if (id && !/\/folders?\//i.test(u)) return { kind: "drive", url: `https://drive.google.com/file/d/${id}/view`, id };
    return { kind: "web", url: u, id: null }; // folder or doc: kept exactly
  }
  if (host === "mediafire.com" || host.endsWith(".mediafire.com")) return { kind: "mediafire", url: u, id: null };
  if (/^(mega\.nz|dropbox\.com|pixeldrain\.com|archive\.org|terabox\.com|gofile\.io)$/.test(host)) return { kind: "file", url: u, id: null };
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") return { kind: "youtube", url: u, id: null };
  return null;
}

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : "";
}

/** Every <a> and <iframe> of a post, in document order. */
function extractAnchors(html) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>|<iframe\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    if (m[3] !== undefined) {
      const src = decode(attr(m[3], "src")).trim();
      if (src) out.push({ href: src, text: "", iframe: true });
      continue;
    }
    const href = decode(attr(m[1], "href")).trim();
    if (href) out.push({ href, text: squash(decode(stripTags(m[2]))), iframe: false });
  }
  return out;
}

const roleOf = (text, iframe, kind) => {
  if (iframe) return "read";
  const t = text.toLowerCase();
  if (/read/.test(t)) return "read";
  if (/download|click/.test(t)) return "dl";
  return kind === "drive" ? "read" : "dl";
};
/** "Read Online 1 to 14" → "1 to 14", "Download Season 2" → "Season 2", "Download" → "". */
const suffixOf = (text) =>
  squash(String(text || "").replace(/[\u{1F449}\u{1F448}]/gu, " "))
    .replace(/^(?:read\s*(?:online|&\s*download(?:\s*free)?)?|click\s+(?:here\s+)?to\s+download|download(?:\s+this\s+novel\s+in\s+pdf)?)\s*/i, "")
    .trim();

/** Episode / part title from the button text suffix. */
function partTitle(sfx, i, parts) {
  let s = squash(sfx).replace(/^[-:–]\s*/, "");
  if (!s) {
    const next = parts[i + 1] ? squash(parts[i + 1].suffix).replace(/^(?:epi(?:sode)?s?|ep)\.?\s*/i, "") : "";
    return i === 0 && /^2\b/.test(next) ? "Episode 1" : `Part ${i + 1}`;
  }
  if (/^season/i.test(s)) return s.replace(/^season\s*/i, "Season ");
  if (/^part/i.test(s)) return s.replace(/^part\s*/i, "Part ");
  s = s.replace(/^(?:epi(?:sode)?s?|ep)\.?\s*/i, "");
  let m = /^(\d+)\s*(?:-|–|to)\s*(\d+)\s*(.*)$/i.exec(s);
  if (m) return squash(`Episodes ${m[1]} to ${m[2]} ${fixLast(m[3])}`);
  m = /^(\d+)\s*(.*)$/.exec(s);
  if (m) return squash(`Episode ${m[1]} ${fixLast(m[2])}`);
  return tidyWords(s);
}
const fixLast = (s) => (/last/i.test(s || "") ? "(Last)" : squash(s));

/**
 * The read / download links of one post.
 * Buttons come in pairs ("Download" + "Read Online N"); each pair is one part.
 * Returns { parts: [{ read, dl, suffix }], youtube: [urls] }.
 */
function parseLinks(html) {
  const anchors = extractAnchors(html);
  const anchorDrive = new Set(anchors.filter((a) => !a.iframe).map((a) => classifyLink(a.href)).filter((c) => c?.kind === "drive").map((c) => c.id));
  const files = [];
  for (const a of anchors) {
    const c = classifyLink(a.href);
    if (!c) continue;
    if (a.iframe && (c.kind !== "drive" || anchorDrive.has(c.id))) continue; // embedded preview of a link we already have
    files.push({ ...c, text: a.text, role: roleOf(a.text, a.iframe, c.kind), suffix: a.iframe ? "" : suffixOf(a.text) });
  }
  const youtube = [...new Set(files.filter((f) => f.kind === "youtube").map((f) => f.url))];
  let parts = [];
  let cur = null;
  let prev = null;
  for (const f of files.filter((x) => x.kind !== "youtube")) {
    // "Download" and "Read Online" side by side with the same file: one link
    if (cur && prev && prev.url === f.url) {
      if (f.suffix && (f.role === "read" || !cur.suffix)) cur.suffix = f.suffix;
      if (!cur[f.role]) cur[f.role] = f;
      continue;
    }
    prev = f;
    if (!cur || cur[f.role]) {
      cur = { read: null, dl: null, suffix: "" };
      parts.push(cur);
    }
    cur[f.role] = f;
    if (f.suffix && (f.role === "read" || !cur.suffix)) cur.suffix = f.suffix;
  }
  // the same buttons repeated lower in the post are not new parts
  const seen = new Set();
  parts = parts.filter((p) => {
    const urls = [p.read?.url, p.dl?.url].filter(Boolean);
    const fresh = urls.some((u) => !seen.has(u));
    urls.forEach((u) => seen.add(u));
    return fresh;
  });
  return { parts, youtube, files };
}

/** One part → its read link (Drive preferred) and download link. */
function partUrls(p) {
  const drive = [p.read, p.dl].find((x) => x?.kind === "drive") || null;
  const read = drive || (p.read && p.read.kind === "web" ? p.read : null);
  const dl = p.dl || (p.read && p.read !== read ? p.read : null) || drive;
  return { read: read?.url || "", download: dl?.url || "" };
}

function episodeLinks(p) {
  const { read, download } = partUrls(p);
  const links = [];
  if (read) links.push({ url: read, label: "Read Online" });
  const same = download && (download === read || (driveIdOf(download) && driveIdOf(download) === driveIdOf(read)));
  if (download && !same) links.push({ url: download, label: "Download" });
  return links;
}

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** PHP serialize: every s:N:"file";s:N:"…" value (first = main file with folder, rest = size copies). */
function attachmentFiles(meta) {
  const files = [...String(meta || "").matchAll(/s:4:"file";s:\d+:"([^"]*)"/g)].map((m) => m[1]);
  const orig = /s:14:"original_image";s:\d+:"([^"]*)"/.exec(String(meta || ""))?.[1];
  const sizes = [...String(meta || "").matchAll(/s:5:"width";i:(\d+);s:6:"height";i:(\d+)/g)].map((m) => [+m[1], +m[2]]);
  return { main: files[0] || "", sizes: files.slice(1), original: orig || "", dims: sizes };
}

const wpDate = (gmt, local) => {
  if (gmt && !String(gmt).startsWith("0000")) return new Date(String(gmt).replace(" ", "T") + "Z");
  if (local && !String(local).startsWith("0000")) return new Date(String(local).replace(" ", "T") + "+05:00"); // site timezone Asia/Karachi
  return new Date();
};
const fmtMysqlDate = (v) => (v instanceof Date ? v.toISOString().replace("T", " ").slice(0, 19) : String(v || ""));

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

// ─────────────────────────────── title cleaning ───────────────────────────────

/** "Baab e Dehar Novel By Mehrulnisa Shahmeer Complete PDF" → { title: "Baab e Dehar", by: "Mehrulnisa Shahmeer" } */
function cleanTitle(raw) {
  const s = squash(decode(raw));
  const m = /^(.*?)\s+(?:written\s+)?by\s+(.+)$/i.exec(s);
  let head = m ? m[1] : s;
  let tail = m ? m[2] : "";
  // keep what tells one novel from another (Season 2, Part 1 & 2) wherever it is
  let keep = "";
  const k = /\(?\s*((?:season|part)\s*\d[\d\s,&and]*)\)?/i.exec(tail);
  if (k) {
    keep = k[1];
    tail = tail.replace(k[0], " ");
  }
  const normSeason = (x) =>
    x
      .replace(/\b(season|part)\s*(\d)/gi, (_, w, d) => `${w[0].toUpperCase()}${w.slice(1).toLowerCase()} ${d}`)
      .replace(/\s*,\s*/g, ", ")
      .replace(/\s*&\s*/g, " & ")
      .replace(/[,&\s]+$/, "");
  head = normSeason(head)
    .replace(/\bromantic\s+novel\b/gi, " ")
    .replace(/\bnovel\b/gi, " ")
    .replace(/\b(?:complete|pdf|free|download|downlaod)\b/gi, " ")
    .replace(/[\s\-–|:,]+$/, "");
  const title = tidyWords(squash(`${squash(head)} ${keep ? normSeason(keep) : ""}`));
  let by = squash(
    tail
      .replace(/\b(?:complete|pdf|free|download|downlaod|novel)\b/gi, " ")
      .replace(/\(.*?\)/g, " ")
      .replace(/[\s\-–|:,]+$/, ""),
  );
  const co = by.split(/\s+(?:&|and)\s+/i);
  return { title, by: co[0] || "", coWriters: co.slice(1) };
}

/** Genre page title → category name. */
function cleanPageTitle(raw, slug) {
  if (GENRE_NAME_FIX[slug]) return GENRE_NAME_FIX[slug];
  let s = squash(decode(raw));
  // the old titles carry emoji / "??" (broken emoji) then sales words: keep the part before them
  s = s.split(/\?+|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F]|\s[|–-]\s/u)[0];
  s = s.replace(/\s+(?:all\s+)?list\b.*$/i, "");
  s = s.replace(/\bkitab\s*nagri\b|\bkitabnagri\b/gi, " ").replace(/\b(?:in\s+)?pdf\b/gi, " ").replace(/\bread\s*(?:&|and)\s*download\b.*$/i, " ");
  s = s.replace(/\(\s*/g, " (").replace(/\s*\)/g, ")").replace(/(\S)\(/g, "$1 (");
  s = squash(s).replace(/[\s\-–|:,]+$/, "");
  return tidyWords(s.replace(/\b(based|novels?)\b/gi, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).replace(/\((\w)/g, (m, c) => "(" + c.toUpperCase()));
}

// ─────────────────────────────── main ───────────────────────────────

async function main() {
  if (MONGO_DB !== TARGET_DB) {
    console.error(`Refusing to run: MONGODB_DB must be exactly "${TARGET_DB}" (it is "${MONGO_DB || "(not set)"}"). Nothing was changed.`);
    process.exit(1);
  }
  const top = JSON.parse(fs.readFileSync(path.join(DATA, "xyz-top-urls.json"), "utf8"));
  const iconList = JSON.parse(fs.readFileSync(path.join(DATA, "pk-category-icons.json"), "utf8"));
  const iconFiles = new Map(iconList.map((x) => [path.basename(x.file, ".webp"), x.file]));
  for (const [cat, icon] of Object.entries(CATEGORY_ICONS)) {
    if (!iconFiles.has(icon) || !fs.existsSync(path.join(STORAGE, iconFiles.get(icon)))) throw new Error(`icon ${icon} for ${cat} is missing`);
  }

  const my = await mysql.createConnection(WP);
  const q = async (sql, params = []) => (await my.query(sql, params))[0];

  const topBy = new Map(top.map((r) => [normPath(r.path), r]));
  const clicksOf = (p) => topBy.get(normPath(p))?.clicks || 0;
  const singleSlugs = top.filter((r) => r.kind === "single").map((r) => normPath(r.path).replace(/\//g, ""));
  // more novels than the Search Console list has (the owner asked for 300 novels): data/xyz-extra-novels.json,
  // the most-viewed remaining WordPress novels (by __post_views_count) that have a read/download link
  const extraFile = path.join(DATA, "xyz-extra-novels.json");
  const extraSlugs = fs.existsSync(extraFile) ? JSON.parse(fs.readFileSync(extraFile, "utf8")).map((x) => String(x.slug || x).toLowerCase()) : [];
  for (const sl of extraSlugs) if (!singleSlugs.includes(sl)) singleSlugs.push(sl);

  // ── WordPress rows ──
  const wpRows = await q(
    `SELECT ID, post_name, post_title, post_type, post_content, post_date, post_date_gmt, post_modified, post_modified_gmt
       FROM ${T("posts")} WHERE post_status='publish' AND post_type IN ('post','page') AND post_name IN (?)`,
    [singleSlugs],
  );
  const wpBySlug = new Map(wpRows.map((r) => [r.post_name.toLowerCase(), r]));
  const missingSingles = singleSlugs.filter((s) => !wpBySlug.has(s));
  const novelRows = wpRows.filter((r) => r.post_type === "post");
  const pageRows = wpRows.filter((r) => r.post_type === "page");
  const novelIds = novelRows.map((r) => r.ID);

  const terms = await q(
    `SELECT t.term_id, t.name, t.slug, tt.taxonomy, tt.count, tt.term_taxonomy_id FROM ${T("terms")} t JOIN ${T("term_taxonomy")} tt ON tt.term_id=t.term_id WHERE tt.taxonomy IN ('category','post_tag')`,
  );
  const termById = new Map(terms.map((t) => [t.term_id, t]));
  const tagBySlug = new Map(terms.filter((t) => t.taxonomy === "post_tag").map((t) => [t.slug, t]));
  const catBySlug = new Map(terms.filter((t) => t.taxonomy === "category").map((t) => [t.slug, t]));
  const rels = await q(
    `SELECT tr.object_id, tt.term_id, tt.taxonomy FROM ${T("term_relationships")} tr JOIN ${T("term_taxonomy")} tt ON tt.term_taxonomy_id=tr.term_taxonomy_id
      WHERE tr.object_id IN (?) ORDER BY tr.object_id, tr.term_order, tt.term_taxonomy_id`,
    [novelIds],
  );
  const relOf = (id, tax) => rels.filter((r) => r.object_id === id && r.taxonomy === tax).map((r) => termById.get(r.term_id)).filter(Boolean);
  const metaRows = await q(
    `SELECT post_id, meta_key, meta_value FROM ${T("postmeta")} WHERE post_id IN (?) AND meta_key IN ('_thumbnail_id','_yoast_wpseo_primary_category','__post_views_count','_wp_old_slug','_elementor_data')`,
    [wpRows.map((r) => r.ID)],
  );
  const meta = (id, key) => metaRows.filter((m) => m.post_id === id && m.meta_key === key).map((m) => m.meta_value);

  // ── genre pages and writer pages (what each page's post grid showed) ──
  const genrePages = [];
  const writerPages = [];
  for (const p of pageRows) {
    const catIds = new Set();
    const tagIds = new Set();
    const raw = meta(p.ID, "_elementor_data")[0];
    if (raw) {
      const walk = (els) => {
        for (const e of els || []) {
          const s = e.settings || {};
          for (const v of [].concat(s.category_ids || [], s.categories || [])) if (/^\d+$/.test(String(v))) catIds.add(+v);
          for (const v of [].concat(s.post_tag_ids || [], s.tags || [])) if (/^\d+$/.test(String(v))) tagIds.add(+v);
          walk(e.elements);
        }
      };
      try {
        walk(JSON.parse(raw));
      } catch {}
    }
    const slug = p.post_name.toLowerCase();
    if (tagIds.size && !catIds.size) {
      writerPages.push({ slug, title: decode(p.post_title), tagIds: [...tagIds], via: "elementor post_tag_ids" });
    } else {
      let via = "elementor category_ids";
      if (!catIds.size) {
        // fallback: WordPress categories whose slug shares the page's key words
        const words = slug.split("-").filter((w) => w.length > 3 && !/^(based|novels?|urdu|romantic|list|pdf)$/.test(w));
        for (const c of terms.filter((t) => t.taxonomy === "category")) if (words.some((w) => c.slug.includes(w))) catIds.add(c.term_id);
        via = "keyword match";
      }
      genrePages.push({ slug, title: decode(p.post_title), catIds: [...catIds], via, wpId: p.ID });
    }
  }

  // ── categories ──
  const catDefs = [];
  for (const r of top.filter((x) => x.kind === "category")) {
    const slug = normPath(r.path).split("/")[2];
    const t = catBySlug.get(slug);
    if (!t) throw new Error(`category ${slug} not in WordPress`);
    catDefs.push({ slug, base: "category", name: tidyWords(decode(t.name).replace(/[\s,.;:]+$/, "")), sources: [t.term_id], exact: t.term_id, clicks: r.clicks, wpName: decode(t.name) });
  }
  for (const g of genrePages) {
    catDefs.push({ slug: g.slug, base: "", name: cleanPageTitle(g.title, g.slug), sources: g.catIds, exact: null, clicks: clicksOf(`/${g.slug}/`), wpName: g.title, via: g.via });
  }
  catDefs.sort((a, b) => b.clicks - a.clicks);
  catDefs.forEach((c, i) => {
    c._id = i + 1;
    const icon = CATEGORY_ICONS[c.slug];
    c.image = icon ? iconFiles.get(icon) : "";
  });
  /** WordPress category term id → imported categories (the /category/ one with that exact term first). */
  const termToCats = new Map();
  for (const c of [...catDefs.filter((x) => x.exact), ...catDefs.filter((x) => !x.exact)]) {
    for (const tid of c.sources) {
      if (!termToCats.has(tid)) termToCats.set(tid, []);
      termToCats.get(tid).push(c._id);
    }
  }

  // ── writers ──
  const novels = novelRows.map((r) => {
    const ct = cleanTitle(r.post_title);
    return { wp: r, slug: r.post_name.toLowerCase(), ...ct, title: TITLE_FIX[r.post_name.toLowerCase()] || ct.title, warnings: [], tags: relOf(r.ID, "post_tag"), cats: relOf(r.ID, "category") };
  });
  const importedTagCount = new Map();
  const tagNovelClicks = new Map();
  for (const n of novels)
    for (const t of n.tags) {
      importedTagCount.set(t.slug, (importedTagCount.get(t.slug) || 0) + 1);
      tagNovelClicks.set(t.slug, (tagNovelClicks.get(t.slug) || 0) + clicksOf(`/${n.slug}/`));
    }

  // pick each novel's writer tag (the tag that best matches "by <name>")
  for (const n of novels) {
    const want = nameKey(n.by);
    const score = (t) => {
      const k = nameKey(t.name);
      if (k === want || nameKey(t.slug) === want) return 3;
      if (want.length >= 6 && lev(k, want) <= 2) return 2;
      if (nameKey(t.name.split(" ")[0]) === nameKey(n.by.split(" ")[0])) return 1;
      return 0;
    };
    const ranked = n.tags.map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s);
    if (ranked.length) {
      n.writerTag = ranked[0].t;
      if (ranked[0].s < 2) n.warnings.push(`writer tag "${decode(ranked[0].t.name)}" does not match the title's "by ${n.by}"`);
    } else {
      const found = terms.find((t) => t.taxonomy === "post_tag" && (nameKey(t.name) === want || t.slug === slugify(n.by)));
      if (found) {
        n.writerTag = found;
        n.warnings.push(`post had no writer tag; matched tag ${found.slug} from the title`);
      } else {
        n.writerTag = null;
        n.warnings.push(`no WordPress tag for writer "${n.by}"; new writer created`);
      }
    }
    if (n.coWriters.length) n.warnings.push(`co-written with ${n.coWriters.join(", ")} (only ${n.by} is linked as writer)`);
  }

  // union of tag slugs into writer groups
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    parent.set(x, r);
    return r;
  };
  const union = (a, b) => parent.set(find(a), find(b));
  const neededTags = new Set();
  for (const r of top.filter((x) => x.kind === "tag")) neededTags.add(normPath(r.path).split("/")[2]);
  for (const n of novels) if (n.writerTag) neededTags.add(n.writerTag.slug);
  for (const n of novels) for (const t of n.tags) if (nameKey(t.name) === nameKey(n.writerTag?.name)) neededTags.add(t.slug); // e.g. both spellings on one post
  for (const wp of writerPages) for (const id of wp.tagIds) if (termById.get(id)) neededTags.add(termById.get(id).slug);
  for (const s of neededTags) find(s);
  for (const group of WRITER_VARIANTS) {
    const present = group.filter((s) => tagBySlug.has(s));
    if (!present.some((s) => neededTags.has(s) || [...neededTags].some((n) => find(n) === find(s)))) continue;
    for (const s of present.slice(1)) union(s, present[0]);
  }
  // tags that only add "-novels-list" / "-2" to a writer's tag (old list tags) are the same writer
  for (const s of [...neededTags]) {
    const re = new RegExp(`^${s.replace(/-\d+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:-all)?(?:-novels(?:-list)?(?:-pdf)?|-\\d+)$`);
    for (const t of tagBySlug.keys()) if (t !== s && re.test(t)) union(t, s);
  }
  // two writer tags on one novel that are the same name (Baab e Dehar has both Mehrunnisa and Mehrulnisa)
  for (const n of novels) for (const t of n.tags) if (n.writerTag && t.slug !== n.writerTag.slug && nameKey(t.name) === nameKey(n.writerTag.name)) union(t.slug, n.writerTag.slug);

  const groups = new Map();
  for (const s of parent.keys()) {
    const r = find(s);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(s);
  }
  const writerPageByRoot = new Map();
  for (const wp of writerPages) {
    const slugs = wp.tagIds.map((id) => termById.get(id)?.slug).filter(Boolean);
    if (!slugs.length) continue;
    writerPageByRoot.set(find(slugs[0]), wp);
  }

  const writers = [];
  const writerByTag = new Map();
  for (const [rootSlug, members] of groups) {
    if (!members.some((s) => neededTags.has(s))) continue;
    const rank = (s) => [clicksOf(`/tag/${s}/`), tagBySlug.get(s)?.count || 0, importedTagCount.get(s) || 0, tagNovelClicks.get(s) || 0];
    const sorted = [...members].sort((a, b) => {
      const ra = rank(a), rb = rank(b);
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return rb[i] - ra[i];
      return members.indexOf(a) - members.indexOf(b);
    });
    const bestTag = sorted[0];
    const page = writerPageByRoot.get(rootSlug) || null;
    const pageClicks = page ? clicksOf(`/${page.slug}/`) : 0;
    const tagClicks = clicksOf(`/tag/${bestTag}/`);
    let slug = bestTag, base = "tag", why;
    if (page && (!tagClicks || pageClicks > tagClicks)) {
      slug = page.slug;
      base = "";
      why = tagClicks ? `writer page /${page.slug}/ (${pageClicks} clicks) beats /tag/${bestTag}/ (${tagClicks})` : `writer page /${page.slug}/ (${pageClicks} clicks); no /tag/ URL of this writer in the top list`;
    } else {
      why = tagClicks ? `most clicks (${tagClicks})` : `not in the top list; most posts`;
      if (page) why += `; page /${page.slug}/ (${pageClicks} clicks) redirects here`;
    }
    const nameFrom = base === "tag" ? bestTag : [...members].sort((a, b) => (tagBySlug.get(b)?.count || 0) - (tagBySlug.get(a)?.count || 0))[0];
    const name = WRITER_NAME_FIX[nameFrom] || members.map((m) => WRITER_NAME_FIX[m]).find(Boolean) || tidyWords(decode(tagBySlug.get(nameFrom)?.name || nameFrom).replace(/\s*❤.*$/u, ""));
    const w = { slug, base, name, members: sorted, page, why, tagNames: sorted.map((s) => `${s} (${decode(tagBySlug.get(s)?.name || "")}, ${tagBySlug.get(s)?.count || 0} posts, ${clicksOf(`/tag/${s}/`)} clicks)`) };
    writers.push(w);
    for (const s of members) writerByTag.set(s, w);
  }
  // writers that WordPress never had as a tag (from "by <name>" in the title)
  for (const n of novels) {
    if (n.writerTag) {
      n.writer = writerByTag.get(n.writerTag.slug);
      continue;
    }
    const slug = slugify(n.by) || "unknown-writer";
    let w = writers.find((x) => x.slug === slug && x.base === "tag");
    if (!w) {
      w = { slug, base: "tag", name: tidyWords(n.by), members: [], page: null, why: "new: no WordPress tag existed", tagNames: [] };
      writers.push(w);
    }
    n.writer = w;
  }
  writers.sort((a, b) => a.name.localeCompare(b.name, "en"));
  writers.forEach((w, i) => (w._id = i + 1));
  const writerPath = (w) => (w.base === "" ? `/${w.slug}/` : `/tag/${w.slug}/`);
  const catPath = (c) => (c.base === "" ? `/${c.slug}/` : `/category/${c.slug}/`);

  // ── novels: categories, links, images ──
  for (const n of novels) {
    const r = n.wp;
    const ids = [];
    const primaryTerm = +meta(r.ID, "_yoast_wpseo_primary_category")[0] || 0;
    for (const t of n.cats) for (const cid of termToCats.get(t.term_id) || []) if (!ids.includes(cid)) ids.push(cid);
    let primary = primaryTerm && termToCats.get(primaryTerm)?.[0];
    if (!primary || !ids.includes(primary)) primary = ids[0] || null;
    n.category_id = primary;
    n.category_ids = primary ? [primary, ...ids.filter((x) => x !== primary)] : [];
    if (!n.category_ids.length) n.warnings.push(`no imported category (WP categories: ${n.cats.map((c) => c.slug).join(", ") || "none"})`);

    const { parts, youtube } = parseLinks(r.post_content);
    n.read_online_url = "";
    n.download_url = "";
    n.episodes = [];
    n.ep_heading = "";
    if (parts.length === 1) {
      const u = partUrls(parts[0]);
      n.read_online_url = u.read;
      n.download_url = u.download;
      if (!u.read) n.warnings.push("no Drive read link (download link only)");
    } else if (parts.length > 1) {
      n.episodes = parts.map((p, i) => ({ title: partTitle(p.suffix, i, parts), links: episodeLinks(p) })).filter((e) => e.links.length);
      if (n.episodes.every((e) => /^Season /.test(e.title))) n.ep_heading = "Seasons";
      else if (n.episodes.every((e) => /^Part /.test(e.title))) n.ep_heading = "Parts";
      if (parts.every((p) => !p.suffix)) n.warnings.push(`${parts.length} different files without part names on the buttons (shown as Part 1, Part 2…) — check`);
      const all = parts.flatMap((p) => [...new Set([p.read?.url, p.dl?.url].filter(Boolean))]);
      const dup = [...new Set(all.filter((u, i) => all.indexOf(u) !== i))];
      if (dup.length) n.warnings.push(`the same file is linked in two parts: ${dup.join(" ")}`);
    } else if (youtube.length) {
      n.read_online_url = youtube[0];
      n.warnings.push("only a YouTube link (no PDF on the old post) — kept as the read link");
    } else {
      n.warnings.push("NO LINK: the old post has no PDF / Drive / MediaFire / YouTube link");
    }
    n.hasLink = !!(n.read_online_url || n.download_url || n.episodes.length);
    n.views = parseInt(meta(r.ID, "__post_views_count")[0] || "0", 10) || 0;
    n.oldSlugs = meta(r.ID, "_wp_old_slug").map((s) => s.toLowerCase());
    n.thumbId = +meta(r.ID, "_thumbnail_id")[0] || 0;
  }

  // featured images
  const thumbIds = novels.map((n) => n.thumbId).filter(Boolean);
  const attParents = await q(`SELECT ID, post_parent FROM ${T("posts")} WHERE post_type='attachment' AND post_mime_type LIKE 'image/%' AND post_parent IN (?) ORDER BY ID`, [novelIds]);
  const attIds = [...new Set([...thumbIds, ...attParents.map((a) => a.ID)])];
  const attMeta = attIds.length ? await q(`SELECT post_id, meta_key, meta_value FROM ${T("postmeta")} WHERE post_id IN (?) AND meta_key IN ('_wp_attached_file','_wp_attachment_metadata')`, [attIds]) : [];
  const att = (id) => {
    const file = attMeta.find((m) => m.post_id === id && m.meta_key === "_wp_attached_file")?.meta_value || "";
    const am = attachmentFiles(attMeta.find((m) => m.post_id === id && m.meta_key === "_wp_attachment_metadata")?.meta_value);
    const dir = path.posix.dirname(file);
    const sizes = am.sizes.map((f) => (dir && dir !== "." ? `${dir}/${f}` : f));
    const original = am.original ? (dir && dir !== "." ? `${dir}/${am.original}` : am.original) : "";
    return { id, file, sizes, original };
  };
  let aioseo = [];
  try {
    aioseo = await q(`SELECT post_id, images FROM ${T("aioseo_posts")} WHERE post_id IN (?)`, [novelIds]);
  } catch {}
  const exists = (rel) => rel && fs.existsSync(path.join(UPLOADS, rel));
  const meaningful = (s) =>
    slugify(s)
      .split("-")
      .filter((w) => w.length > 2 && !/^(novel|novels|by|complete|pdf|kitabnagri|kitab|nagri|xyz|download|free|scaled|romantic|written|the|and)$/.test(w) && !/^\d+x\d+$/.test(w) && !/^\d+$/.test(w));
  for (const n of novels) {
    const candidates = [];
    if (n.thumbId) candidates.push({ ...att(n.thumbId), via: "featured image" });
    for (const a of attParents.filter((x) => x.post_parent === n.wp.ID)) if (a.ID !== n.thumbId) candidates.push({ ...att(a.ID), via: "image attached to the post" });
    const ai = aioseo.find((x) => x.post_id === n.wp.ID);
    if (ai?.images) {
      try {
        for (const im of JSON.parse(ai.images)) {
          const loc = im["image:loc"] || "";
          const m = /\/wp-content\/uploads\/(.+)$/.exec(loc);
          if (m) candidates.push({ id: 0, file: decodeURIComponent(m[1]), sizes: [], original: "", via: "AIOSEO sitemap image" });
        }
      } catch {}
    }
    n.image = "";
    n.imageSrc = "";
    n.imageKeys = [];
    const titleWords = meaningful(n.title);
    for (const c of candidates) {
      if (!c.file) continue;
      // a file named after a different novel ("…-Novel-By-…") is not this novel's cover
      const fileWords = meaningful(path.posix.basename(c.file).replace(/\.\w+$/, ""));
      if (/-by-/i.test(slugify(path.posix.basename(c.file))) && titleWords.length && !fileWords.some((w) => titleWords.includes(w))) {
        n.warnings.push(`WordPress ${c.via} is another novel's picture (${c.file}) — not used`);
        continue;
      }
      // the upload itself, else its biggest copy that is still on disk
      const pool_ = [c.original, c.file, ...c.sizes.slice().reverse()].filter(Boolean);
      const src = pool_.find(exists);
      if (!src) continue;
      n.imageSrc = src;
      n.imageVia = c.via + (src !== c.file ? ` (copy ${path.posix.basename(src)})` : "");
      n.imageKeys = [c.file, c.original, ...c.sizes].filter(Boolean);
      break;
    }
    if (!n.imageSrc) n.warnings.push(candidates.length ? `cover file missing on disk (${candidates.map((c) => c.file).filter(Boolean).join(", ")})` : "no cover in WordPress");
  }

  // ids by post date
  for (const n of novels) {
    n.posted_date = wpDate(n.wp.post_date_gmt && fmtMysqlDate(n.wp.post_date_gmt), fmtMysqlDate(n.wp.post_date));
    n.updated_at = wpDate(n.wp.post_modified_gmt && fmtMysqlDate(n.wp.post_modified_gmt), fmtMysqlDate(n.wp.post_modified));
  }
  novels.sort((a, b) => a.posted_date - b.posted_date || a.wp.ID - b.wp.ID);
  novels.forEach((n, i) => (n._id = i + 1));

  // duplicate titles (two novels shown with the same name)
  const byTitle = new Map();
  for (const n of novels) byTitle.set(n.title.toLowerCase(), [...(byTitle.get(n.title.toLowerCase()) || []), n]);
  for (const list of byTitle.values()) if (list.length > 1) for (const n of list) n.warnings.push(`same title as ${list.filter((x) => x !== n).map((x) => x.slug).join(", ")}`);

  // ── covers: 800×800 square webp ──
  if (DRY) for (const n of novels) if (n.imageSrc) n.image = `images/xyz/${n.slug}.webp`;
  if (!DRY) await fsp.rm(COVER_DIR, { recursive: true, force: true }); // also drops stale -x200/-x400 copies made by the site
  if (!DRY) await fsp.mkdir(COVER_DIR, { recursive: true });
  await pool(DRY ? [] : novels.filter((n) => n.imageSrc), 6, async (n) => {
    const out = path.join(COVER_DIR, `${n.slug}.webp`);
    try {
      await sharp(path.join(UPLOADS, n.imageSrc), { failOn: "none", animated: false })
        .rotate()
        .resize(COVER, COVER, { fit: "cover", position: sharp.strategy.attention })
        .webp({ quality: 82, smartSubsample: true })
        .toFile(out);
      n.image = `images/xyz/${n.slug}.webp`;
    } catch (e) {
      n.warnings.push(`cover could not be converted (${n.imageSrc}): ${e.message}`);
      n.imageSrc = "";
    }
  });

  // ── wp_images (old upload addresses → new pictures) ──
  const wpImages = new Map();
  const addWpImage = (rel, to, who) => {
    if (!rel) return;
    const key = normPath(`/wp-content/uploads/${rel}`).replace(/\/$/, "");
    if (!wpImages.has(key)) wpImages.set(key, { _id: key, to, by: who?.slug || "" });
    else if (wpImages.get(key).to !== to && who) {
      const w = `uses the same WordPress picture as /${wpImages.get(key).by}/ (old picture links go to that cover)`;
      if (!who.warnings.includes(w)) who.warnings.push(w);
    }
  };
  for (const n of novels) if (n.image) for (const k of n.imageKeys) addWpImage(k, `/${n.image}`, n);
  // genre pages' own featured images → their category icon
  const pageThumbs = await q(`SELECT post_id, meta_value FROM ${T("postmeta")} WHERE meta_key='_thumbnail_id' AND post_id IN (?)`, [genrePages.map((g) => g.wpId)]);
  for (const g of genrePages) {
    const c = catDefs.find((x) => x.slug === g.slug && x.base === "");
    const tid = +(pageThumbs.find((p) => p.post_id === g.wpId)?.meta_value || 0);
    if (!c?.image || !tid) continue;
    const a = (await q(`SELECT meta_key, meta_value FROM ${T("postmeta")} WHERE post_id=? AND meta_key IN ('_wp_attached_file','_wp_attachment_metadata')`, [tid])).reduce((o, m) => ((o[m.meta_key] = m.meta_value), o), {});
    const file = a._wp_attached_file || "";
    const am = attachmentFiles(a._wp_attachment_metadata);
    const dir = path.posix.dirname(file);
    for (const k of [file, ...am.sizes.map((f) => `${dir}/${f}`)]) addWpImage(k, `/${c.image}`, null);
  }

  // ── live addresses ──
  const live = new Map(); // path → what lives there
  const addLive = (p, what) => {
    const k = normPath(p);
    if (live.has(k)) throw new Error(`two things at ${k}: ${live.get(k)} and ${what}`);
    live.set(k, what);
  };
  for (const n of novels) addLive(`/${n.slug}/`, `novel #${n._id}`);
  for (const c of catDefs) addLive(catPath(c), `category #${c._id}`);
  for (const w of writers) addLive(writerPath(w), `writer #${w._id}`);
  for (const [p] of live) {
    const first = p.split("/")[1];
    if (p.split("/").length === 3 && RESERVED.has(first)) throw new Error(`root address ${p} is a reserved site folder`);
  }

  // ── redirects ──
  const edges = new Map(); // from → { to, why } — later sources do not override earlier ones
  const addEdge = (from, to, why) => {
    const f = normPath(from);
    const t = /^https?:\/\//i.test(to) ? to : normPath(to);
    if (f === t || live.has(f) || f === "/" || edges.has(f)) return;
    edges.set(f, { to: t, why });
  };
  // 1) writer spellings and old writer pages
  for (const w of writers) {
    for (const s of w.members) if (writerPath(w) !== `/tag/${s}/`) addEdge(`/tag/${s}/`, writerPath(w), `writer spelling variant of ${w.name}`);
    if (w.page && w.base !== "") addEdge(`/${w.page.slug}/`, writerPath(w), `old writer list page of ${w.name}`);
  }
  // 2) old WordPress category addresses of the genre pages
  for (const c of catDefs.filter((x) => x.base === "")) {
    for (const tid of c.sources) {
      const t = termById.get(tid);
      if (!t || catDefs.some((x) => x.exact === tid)) continue; // that category has its own page
      addEdge(`/category/${t.slug}/`, catPath(c), `old WP category shown on the genre page ${c.slug}`);
    }
  }
  // 3) old slugs of the imported novels
  for (const n of novels) for (const s of n.oldSlugs) addEdge(`/${s}/`, `/${n.slug}/`, "old slug of the novel (WordPress _wp_old_slug)");
  // 4) redirects the old site already had (Yoast Premium + Redirection plugin), followed to a page we have
  const legacy = new Map();
  const addLegacy = (from, to, why) => {
    const f = normPath(from);
    if (!legacy.has(f)) legacy.set(f, { to: normPath(String(to).replace(/^https?:\/?(?!\/)/i, "/")), why });
  };
  for (const [f, t] of LEGACY_ALIASES) addLegacy(f, t, "address the old posts linked to (no longer in WordPress)");
  try {
    const plain = (await q(`SELECT option_value FROM ${T("options")} WHERE option_name='wpseo-premium-redirects-export-plain'`))[0]?.option_value || "";
    for (const m of plain.matchAll(/s:\d+:"([^"]+)";a:2:\{s:3:"url";s:\d+:"([^"]*)";s:4:"type";i:(30[12]|307|308);\}/g)) addLegacy(m[1], m[2], "Yoast redirect of the old site");
  } catch {}
  try {
    const items = await q(`SELECT url, action_data FROM ${T("redirection_items")} WHERE status='enabled' AND regex=0 AND action_type='url' ORDER BY id`);
    for (const it of items) addLegacy(it.url, it.action_data, "Redirection-plugin redirect of the old site");
    // the old site sent /tag/<writer>/ to a writer page: that page now goes to the writer
    for (const it of items) {
      const m = /^\/tag\/([^/]+)\/?$/.exec(normPath(it.url));
      const w = m && writerByTag.get(m[1]);
      if (w) addEdge(normPath(String(it.action_data).replace(/^https?:\/?(?!\/)/i, "/")), writerPath(w), `old writer list page of ${w.name} (the old site redirected /tag/${m[1]}/ there)`);
    }
  } catch {}
  for (const [from, { why }] of legacy) {
    let p = from;
    const seen = new Set();
    while (!live.has(p) && legacy.has(p) && !seen.has(p)) {
      seen.add(p);
      p = legacy.get(p).to;
    }
    if (!live.has(p) && edges.has(p)) p = edges.get(p).to;
    if (live.has(p)) addEdge(from, p, why);
  }
  // 5) a top "page N" address of a listing that now has fewer pages (the site 404s it unless a redirect exists)
  const PER_PAGE = 12; // src/components/site/TermListing.tsx
  const listingCount = new Map();
  for (const c of catDefs) listingCount.set(catPath(c), novels.filter((n) => n.category_ids.includes(c._id)).length);
  for (const w of writers) listingCount.set(writerPath(w), novels.filter((n) => n.writer === w).length);
  for (const r of top) {
    const p = normPath(r.path);
    const m = /^(.*\/)page\/(\d+)\/$/.exec(p);
    if (m && listingCount.has(m[1]) && +m[2] > Math.max(1, Math.ceil(listingCount.get(m[1]) / PER_PAGE))) {
      addEdge(p, m[1], `page ${m[2]} of a listing that now has ${listingCount.get(m[1])} novels (one page of ${PER_PAGE})`);
    }
  }
  // no chains: every redirect points straight at a live page
  for (const e of edges.values()) {
    let t = e.to;
    const seen = new Set();
    while (!live.has(t) && edges.has(t) && !seen.has(t)) {
      seen.add(t);
      t = edges.get(t).to;
    }
    e.to = t;
  }
  for (const [f, e] of [...edges]) if (!live.has(e.to)) edges.delete(f);
  const redirects = [...edges].map(([from, e], i) => ({ _id: i + 1, from, to: e.to, code: 301, hits: 0, created_at: new Date(), why: e.why }));

  // ── settings (copied from kitabnagri.com.pk's novels-next, then made this site's own) ──
  const seed = BSON.EJSON.parse(fs.readFileSync(SETTINGS_SEED, "utf8"));
  const settings = { ...(seed.settings?.[0] || {}) };
  const settingsChanged = [];
  const setS = (k, v) => {
    if (JSON.stringify(settings[k]) !== JSON.stringify(v)) settingsChanged.push(k);
    settings[k] = v;
  };
  settings._id = 1;
  setS("theme_primary", "#249990");
  setS("theme_secondary", "#186d66");
  setS("theme_hover", "#249990");
  setS("announcement_bg", "#186d66");
  setS("announcement_color", "#ffffff");
  // tracking, ads, verification and push codes belong to the other site
  const blankRe = /analytic|gtag|ga_|gtm|adsense|ad_client|ads_client|ads_slot|ads_txt|ads_layout|verification|search_console|pixel|larapush|onesignal|firebase|clarity|custom_head_code|custom_footer_code/i;
  for (const k of Object.keys(settings)) if (blankRe.test(k) && typeof settings[k] === "string") setS(k, "");
  for (const k of ["google_analytics", "search_console", "larapush_code", "google_verification", "bing_verification", "yandex_verification", "pinterest_verification", "facebook_domain_verification", "custom_head_code", "custom_footer_code", "ads_client", "ads_slot", "ads_txt_extra", "ads_layout"]) setS(k, "");
  setS("ads_enabled", false); // the site's built-in default has the other site's AdSense id
  setS("ads_auto_ads", false);
  // logo / favicon / pictures are kitabnagri.com.pk files (not in this storage): the owner uploads the xyz logo
  for (const k of ["site_logo", "site_favicon", "homepage_featured_image"]) setS(k, "");
  setS("banner_mobile", []);
  setS("banner_desktop", []);
  setS("homepage_famous_ids", []);
  // the other site's address inside texts → this site
  for (const [k, v] of Object.entries(settings)) {
    if (typeof v !== "string" || !/kitabnagri\.com\.pk/i.test(v)) continue;
    setS(k, v.replace(/https?:\/\/(?:www\.)?kitabnagri\.com\.pk/gi, SITE).replace(/kitabnagri\.com\.pk/gi, "kitabnagri.xyz"));
  }

  if (DRY) {
    const out = {
      novels: novels.map((n) => ({ id: n._id, slug: n.slug, wpTitle: squash(decode(n.wp.post_title)), title: n.title, by: n.by, writer: n.writer && `${n.writer.name} ${writerPath(n.writer)}`, cats: n.category_ids.map((id) => catDefs.find((c) => c._id === id)?.slug), primary: n.category_id, read: n.read_online_url, dl: n.download_url, episodes: n.episodes, img: n.imageSrc, imgVia: n.imageVia, views: n.views, warnings: n.warnings })),
      categories: catDefs.map(({ sources, ...c }) => ({ ...c, sources: sources.map((t) => termById.get(t)?.slug) })),
      writers: writers.map((w) => ({ id: w._id, name: w.name, path: writerPath(w), members: w.members, why: w.why })),
      redirects,
      wpImages: wpImages.size,
      settingsChanged,
      genrePages,
      writerPages,
    };
    fs.writeFileSync(DRY, JSON.stringify(out, null, 1));
    await my.end();
    console.log(`dry run written to ${DRY}`);
    return;
  }

  // ── write MongoDB (only the "kitabnagrixyz" database) ──
  const client = await new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 8000 }).connect();
  const db = client.db(TARGET_DB);
  if (db.databaseName !== TARGET_DB) throw new Error("wrong database");
  const now = new Date();
  const postDocs = novels.map((n) => ({
    _id: n._id,
    title: n.title,
    slug: n.slug,
    category_id: n.category_id,
    additional_categories: n.category_ids.filter((x) => x !== n.category_id),
    category_ids: n.category_ids,
    writer_id: n.writer?._id ?? null,
    series_id: null,
    season_number: null,
    description: "",
    image: n.image,
    read_online_url: n.read_online_url,
    download_url: n.download_url,
    episodes: n.episodes,
    ...(n.ep_heading ? { ep_heading: n.ep_heading } : {}),
    file_size: "",
    file_type: "PDF",
    pages: null,
    posted_date: n.posted_date,
    updated_at: n.updated_at,
    status: "active",
    is_featured: false,
    meta_title: "",
    meta_description: "",
    views: n.views,
    reads: 0,
    downloads: 0,
  }));
  const catDocs = catDefs.map((c) => ({ _id: c._id, name: c.name, slug: c.slug, base: c.base, h1: "", description: "", image: c.image, meta_title: "", meta_description: "" }));
  const writerDocs = writers.map((w) => ({ _id: w._id, name: w.name, slug: w.slug, base: w.base, bio: "", short_bio: "", profile_pic: "", meta_title: "", meta_description: "" }));
  const redirectDocs = redirects.map(({ why, ...r }) => ({ ...r, created_at: now }));

  // settings are made only the first time: after that they are the owner's (Admin → Settings), so a re-run keeps them
  const keepSettings = !!(await db.collection("settings").findOne({ _id: 1 }));
  const owned = { posts: postDocs, categories: catDocs, writers: writerDocs, redirects: redirectDocs, wp_images: [...wpImages.values()].map(({ by, ...x }) => x), ...(keepSettings ? {} : { settings: [settings] }) };
  if (keepSettings) console.log("settings: kept as they are (already set up)");
  for (const [name, docs] of Object.entries(owned)) {
    const c = db.collection(name);
    await c.deleteMany({});
    if (docs.length) await c.insertMany(docs, { ordered: true });
  }
  await db.collection("posts").createIndex({ slug: 1 }, { unique: true });
  await db.collection("categories").createIndex({ slug: 1 }, { unique: true });
  await db.collection("writers").createIndex({ slug: 1 }, { unique: true });
  await db.collection("redirects").createIndex({ from: 1 }, { unique: true });
  for (const [name, docs] of [["posts", postDocs], ["categories", catDocs], ["writers", writerDocs], ["redirects", redirectDocs]]) {
    await db.collection("counters").updateOne({ _id: name }, { $set: { seq: docs.reduce((m, d) => Math.max(m, d._id), 0) } }, { upsert: true });
  }

  // ── verify what is now in MongoDB ──
  const problems = [];
  const v = {
    posts: await db.collection("posts").find().toArray(),
    categories: await db.collection("categories").find().toArray(),
    writers: await db.collection("writers").find().toArray(),
    redirects: await db.collection("redirects").find().toArray(),
    wp_images: await db.collection("wp_images").countDocuments(),
    settings: await db.collection("settings").countDocuments(),
  };
  const vLive = new Map();
  for (const p of v.posts) vLive.set(`/${p.slug}/`, `novel #${p._id}`);
  for (const c of v.categories) vLive.set(c.base === "" ? `/${c.slug}/` : `/category/${c.slug}/`, `category #${c._id}`);
  for (const w of v.writers) vLive.set(w.base === "" ? `/${w.slug}/` : `/tag/${w.slug}/`, `writer #${w._id}`);
  const vRed = new Map(v.redirects.map((r) => [r.from, r.to]));
  const vCount = (listing) => {
    const [kind, id] = (vLive.get(listing) || "").split(" #");
    if (kind === "category") return v.posts.filter((p) => p.category_ids.includes(+id)).length;
    if (kind === "writer") return v.posts.filter((p) => p.writer_id === +id).length;
    return 0;
  };
  const resolveTop = (p) => {
    if (p === "/") return { how: "home", to: "/" };
    if (vLive.has(p)) return { how: "same address", to: p, what: vLive.get(p) };
    if (vRed.has(p) && vLive.has(vRed.get(p))) return { how: "301", to: vRed.get(p), what: vLive.get(vRed.get(p)) };
    const pg = /^(.*\/)page\/(\d+)\/$/.exec(p);
    if (pg && vLive.has(pg[1]) && +pg[2] <= Math.ceil(vCount(pg[1]) / 12)) return { how: "page 2+ of a listing", to: p, what: vLive.get(pg[1]) };
    return null;
  };
  const topResolved = new Map();
  for (const r of top) {
    const p = normPath(r.path);
    const res = resolveTop(p);
    topResolved.set(p, res);
    if (!res) problems.push(`top URL ${p} has no page and no redirect`);
  }
  for (const r of v.redirects) {
    if (vLive.has(r.from)) problems.push(`redirect from a live page ${r.from}`);
    if (!vLive.has(r.to)) problems.push(`redirect ${r.from} → ${r.to} points at nothing`);
  }
  for (const p of v.posts) {
    // a novel with no link at all is flagged in the notes ("Needs your eye"), not a failed import
    if (p.image) {
      const f = path.join(STORAGE, p.image);
      if (!fs.existsSync(f)) problems.push(`missing cover ${p.image}`);
      else {
        const m = await sharp(f).metadata();
        if (m.width !== COVER || m.height !== COVER) problems.push(`cover ${p.image} is ${m.width}×${m.height}`);
      }
    }
  }
  for (const c of v.categories) if (c.image && !fs.existsSync(path.join(STORAGE, c.image))) problems.push(`missing icon ${c.image}`);
  const counters = await db.collection("counters").find({ _id: { $in: ["posts", "categories", "writers", "redirects"] } }).toArray();
  for (const c of counters) {
    const max = (v[c._id] || []).reduce((m, d) => Math.max(m, d._id), 0);
    if (c.seq < max) problems.push(`counter ${c._id} ${c.seq} < ${max}`);
  }
  await client.close();
  await my.end();

  // ── reports ──
  const catById = new Map(catDefs.map((c) => [c._id, c]));
  const novelBySlug = new Map(novels.map((n) => [n.slug, n]));
  const writerCount = new Map();
  const catCount = new Map();
  for (const n of novels) {
    if (n.writer) writerCount.set(n.writer._id, (writerCount.get(n.writer._id) || 0) + 1);
    for (const c of n.category_ids) catCount.set(c, (catCount.get(c) || 0) + 1);
  }
  const reportRows = [["old_path", "kind", "clicks", "became", "new_path", "title_or_name", "writer", "categories", "read_link", "download_link", "episodes", "novels_listed", "image_ok", "warnings"]];
  for (const r of top) {
    const p = normPath(r.path);
    const res = topResolved.get(p);
    const became = !res ? "MISSING" : res.how === "301" ? `301 → ${res.to}` : res.how === "home" ? "home page" : res.how === "page 2+ of a listing" ? `paging of ${res.what}` : res.what;
    const slug = p.replace(/\//g, "");
    const n = r.kind === "single" ? novelBySlug.get(slug) : null;
    const c = catDefs.find((x) => catPath(x) === (res?.to || p) || (res?.how === "page 2+ of a listing" && p.startsWith(catPath(x))));
    const pagedNote = /\/page\/\d+\/$/.test(p) ? (res?.how === "301" ? " — page no longer exists (fewer novels), 301 to page 1" : " — page 2") : "";
    const w = writers.find((x) => writerPath(x) === res?.to);
    if (n) {
      reportRows.push([p, r.kind, r.clicks, "novel", `/${n.slug}/`, n.title, n.writer?.name || "", n.category_ids.map((id) => catById.get(id)?.name).join(" | "), n.read_online_url, n.download_url, n.episodes.length, "", n.image ? "yes" : "NO", n.warnings.join("; ")]);
    } else if (c && !w) {
      reportRows.push([p, r.kind, r.clicks, `category ${c.base === "" ? "(old genre page, /<slug>/)" : "(/category/)"}${res?.how === "301" && !pagedNote ? " via 301" : ""}${pagedNote}`, catPath(c), c.name, "", "", "", "", "", catCount.get(c._id) || 0, c.image ? "icon" : "no icon", c.via && c.via !== "elementor category_ids" ? `members by ${c.via}` : ""]);
    } else if (w) {
      reportRows.push([p, r.kind, r.clicks, `writer ${w.base === "" ? "(old writer page, /<slug>/)" : "(/tag/)"}${res?.how === "301" ? " via 301" : ""}`, writerPath(w), w.name, "", "", "", "", "", writerCount.get(w._id) || 0, "", (writerCount.get(w._id) || 0) === 0 ? "no imported novels yet" : ""]);
    } else {
      reportRows.push([p, r.kind, r.clicks, became, res?.to || "", "", "", "", "", "", "", "", "", res ? "" : "NOT RECOVERED"]);
    }
  }
  fs.writeFileSync(path.join(DATA, "xyz-import-report.csv"), toCsv(reportRows));
  fs.writeFileSync(path.join(DATA, "xyz-import-redirects.csv"), toCsv([["from", "to", "code", "why"], ...redirects.map((r) => [r.from, r.to, r.code, r.why])]));

  // every link of every WordPress post, so nothing on the Drives is lost
  const allPosts = await (async () => {
    const c = await mysql.createConnection(WP);
    const rows = (await c.query(`SELECT ID, post_name, post_title, post_date, post_content FROM ${T("posts")} WHERE post_status='publish' AND post_type='post' ORDER BY post_date`))[0];
    const allRels = (await c.query(`SELECT tr.object_id, t.slug, tt.taxonomy FROM ${T("term_relationships")} tr JOIN ${T("term_taxonomy")} tt ON tt.term_taxonomy_id=tr.term_taxonomy_id JOIN ${T("terms")} t ON t.term_id=tt.term_id WHERE tt.taxonomy IN ('category','post_tag')`))[0];
    await c.end();
    const by = new Map();
    for (const r of allRels) {
      if (!by.has(r.object_id)) by.set(r.object_id, { category: [], post_tag: [] });
      by.get(r.object_id)[r.taxonomy].push(r.slug);
    }
    return rows.map((r) => ({ ...r, terms: by.get(r.ID) || { category: [], post_tag: [] } }));
  })();
  const imported = new Set(novels.map((n) => n.wp.ID));
  const linkRows = [["wp_id", "slug", "title", "post_date", "writer_tags", "categories", "imported", "file_links", "links (label → url)"]];
  for (const r of allPosts) {
    const { files } = parseLinks(r.post_content);
    linkRows.push([r.ID, r.post_name, squash(decode(r.post_title)), fmtMysqlDate(r.post_date), r.terms.post_tag.join(" "), r.terms.category.join(" "), imported.has(r.ID) ? "yes" : "", files.length, files.map((f) => `${f.text || (f.kind === "drive" ? "Drive" : f.kind)} → ${f.url}`).join(" | ")]);
  }
  fs.writeFileSync(path.join(DATA, "xyz-all-wp-links.csv"), toCsv(linkRows));

  // notes
  const L = [];
  const multi = novels.filter((n) => n.episodes.length);
  const noImg = novels.filter((n) => !n.image);
  const noLink = novels.filter((n) => !n.hasLink);
  const ytOnly = novels.filter((n) => n.warnings.some((w) => w.startsWith("only a YouTube")));
  const dlOnly = novels.filter((n) => n.warnings.some((w) => w.startsWith("no Drive read link")));
  const emptyWriters = writers.filter((w) => !writerCount.get(w._id));
  const tagRedirects = redirects.filter((r) => r.why.startsWith("writer spelling"));
  L.push(`# kitabnagri.xyz → Next.js import notes`, "");
  L.push(`Generated by \`npm run import:xyz\` (scripts/import-xyz.mjs) on ${now.toISOString().slice(0, 16).replace("T", " ")} UTC. Re-running rebuilds everything below.`, "");
  L.push(`## Counts`, "");
  L.push(`- Top URLs: ${top.length} — recovered at the same address: ${[...topResolved.values()].filter((x) => x && x.how !== "301").length}, by 301: ${[...topResolved.values()].filter((x) => x?.how === "301").length}, missing: ${[...topResolved.values()].filter((x) => !x).length}`);
  L.push(`- Novels: ${postDocs.length} (single PDF: ${postDocs.length - multi.length}, in parts/episodes: ${multi.length}); covers: ${postDocs.length - noImg.length}; with at least one link: ${postDocs.length - noLink.length}`);
  L.push(`- Categories: ${catDocs.length} (${catDocs.filter((c) => c.base === "category").length} at /category/<slug>/, ${catDocs.filter((c) => c.base === "").length} old genre pages at /<slug>/), all with a kitabnagri.pk icon: ${catDocs.every((c) => c.image) ? "yes" : "no"}`);
  L.push(`- Writers: ${writerDocs.length} (${writerDocs.filter((w) => w.base === "").length} at /<slug>/ — the old writer pages, the rest at /tag/<slug>/); ${emptyWriters.length} have no imported novel yet`);
  L.push(`- Redirects (301): ${redirectDocs.length} (writer spellings: ${tagRedirects.length}; the rest are old addresses the old site already redirected, old novel slugs and old category addresses — list in data/xyz-import-redirects.csv)`);
  L.push(`- wp_images: ${wpImages.size} old upload addresses → new covers/icons`);
  if (missingSingles.length) L.push(`- Top singles not found in WordPress: ${missingSingles.join(", ")}`);
  L.push("");
  L.push(`## Needs your eye`, "");
  if (noLink.length) L.push(`- **No link at all** (${noLink.length}): ${noLink.map((n) => `/${n.slug}/`).join(", ")} — the old post only had WhatsApp/Facebook buttons. Add the PDF link in admin.`);
  if (ytOnly.length) L.push(`- **Only YouTube** (${ytOnly.length}, kept as the "read" button so the page is not empty): ${ytOnly.map((n) => `/${n.slug}/`).join(", ")}`);
  if (dlOnly.length) L.push(`- Download link but no Drive read link (${dlOnly.length}): ${dlOnly.map((n) => `/${n.slug}/`).join(", ")}`);
  if (noImg.length) L.push(`- **No cover** (${noImg.length}) — WordPress had no featured image, or the file is not in the local uploads folder: ${noImg.map((n) => `/${n.slug}/`).join(", ")}`);
  const wrongImg = novels.filter((n) => n.warnings.some((w) => w.includes("another novel's picture")));
  if (wrongImg.length) L.push(`- Featured image of another novel, not used: ${wrongImg.map((n) => `/${n.slug}/ (${n.warnings.find((w) => w.includes("another novel"))})`).join("; ")}`);
  const tagMismatch = novels.filter((n) => n.warnings.some((w) => /does not match|had no writer tag|new writer created|co-written/.test(w)));
  if (tagMismatch.length) L.push(`- Writer checks: ${tagMismatch.map((n) => `/${n.slug}/ → ${n.writer?.name} (${n.warnings.filter((w) => /does not match|had no writer tag|new writer created|co-written/.test(w)).join("; ")})`).join("; ")}`);
  const multiWarn = novels.filter((n) => n.warnings.some((w) => /without part names|same file is linked/.test(w)));
  if (multiWarn.length) L.push(`- Part links to check: ${multiWarn.map((n) => `/${n.slug}/ (${n.warnings.filter((w) => /without part names|same file is linked/.test(w)).join("; ")})`).join("; ")}`);
  const noCat = novels.filter((n) => !n.category_ids.length);
  if (noCat.length) L.push(`- Novels in no imported category (${noCat.length}): ${noCat.map((n) => `/${n.slug}/`).join(", ")}`);
  const emptyCats = catDefs.filter((c) => !catCount.get(c._id));
  if (emptyCats.length) L.push(`- **Category pages with no novel yet** (${emptyCats.length}; none of their novels is in the top list): ${emptyCats.map((c) => `${catPath(c)} (${clicksOf(catPath(c))} clicks)`).join(", ")} — an empty listing can look like a soft 404 to Google; add a few of its novels soon.`);
  if (emptyWriters.length) L.push(`- Writer pages with no novel yet (${emptyWriters.length}; their old novels are not in the top list — their links are in data/xyz-all-wp-links.csv): ${emptyWriters.map((w) => writerPath(w)).join(", ")}`);
  L.push("");
  L.push(`## Titles`, "");
  L.push(`"Novel", "by <writer>", "Complete", "PDF", "Download" were removed; Season / Part numbers were kept. Hand fixes: ${Object.entries(TITLE_FIX).map(([s, t]) => `${s} → "${t}"`).join("; ")}. Titles that keep extra words:`, "");
  for (const n of novels.filter((x) => /season|part|series|\(/i.test(x.title))) L.push(`- "${squash(decode(n.wp.post_title))}" → **${n.title}**`);
  L.push("");
  L.push(`## Novels in parts / episodes`, "");
  for (const n of multi) L.push(`- /${n.slug}/ — ${n.episodes.length}: ${n.episodes.map((e) => e.title).join(", ")}${n.ep_heading ? ` (list heading "${n.ep_heading}")` : ""}`);
  L.push("");
  L.push(`## Categories`, "");
  L.push(`| Address | Name | Novels | From WordPress | Icon (kitabnagri.pk) |`, `|---|---|---|---|---|`);
  for (const c of catDefs) L.push(`| ${catPath(c)} | ${c.name} | ${catCount.get(c._id) || 0} | ${c.base === "" ? `page grid (${c.via}): ${c.sources.map((t) => termById.get(t)?.slug).join(", ")}` : `category ${c.slug}`} | ${c.image ? path.basename(c.image, ".webp") : "—"} |`);
  const usedIcons = Object.values(CATEGORY_ICONS);
  const shared = [...new Set(usedIcons.filter((x, i) => usedIcons.indexOf(x) !== i))];
  L.push("", `Shared icons: ${shared.map((i) => `${i} (${Object.entries(CATEGORY_ICONS).filter(([, v]) => v === i).map(([k]) => k).join(", ")})`).join("; ") || "none"}. Unused kitabnagri.pk icons: ${[...iconFiles.keys()].filter((i) => !usedIcons.includes(i)).join(", ") || "none"}.`);
  L.push(`Primary category = Yoast primary category when it maps to an imported category, else the first mapped one, else none (the site handles a novel without a category).`, "");
  L.push(`## Writers with more than one spelling / an old writer page`, "");
  for (const w of writers.filter((x) => x.members.length > 1 || x.page)) L.push(`- **${w.name}** → ${writerPath(w)} — ${w.why}. Tags: ${w.tagNames.join("; ")}`);
  const fixed = writers.filter((w) => w.members.some((m) => WRITER_NAME_FIX[m]));
  if (fixed.length) L.push(`- Name fixed by hand: ${fixed.map((w) => `${w.members.join("/")} → "${w.name}"`).join("; ")}`);
  L.push("");
  L.push(`## Settings`, "");
  L.push(`Copied from novels-next (kitabnagri.com.pk) and changed: ${settingsChanged.join(", ")}. Theme = kitabnagri.pk teal #249990 / #186d66. Analytics, Search Console, LaraPush, verification and AdSense codes are blank and ads are off. Logo, favicon and banners are empty: the header then shows the site name as text until you upload the kitabnagri.xyz logo in Admin → Settings. Contact details, WhatsApp channel and the page texts were kept (the same Kitab Nagri brand) with kitabnagri.com.pk links changed to kitabnagri.xyz. The Google API key (Drive downloads) was kept. Menus, pages, comments, members and admin users are not created — run \`npm run create-admin\`.`, "");
  if (problems.length) L.push(`## Verification problems`, "", ...problems.map((p) => `- ${p}`), "");
  else L.push(`## Verification`, "", `All ${top.length} top URLs lead to a page at the same address or by one 301; every redirect points at a live page; every cover exists and is ${COVER}×${COVER}.`, "");
  fs.writeFileSync(path.join(DATA, "xyz-import-notes.md"), L.join("\n"));

  // console summary
  console.log(`MongoDB "${TARGET_DB}": posts ${v.posts.length}, categories ${v.categories.length}, writers ${v.writers.length}, redirects ${v.redirects.length}, wp_images ${v.wp_images}, settings ${v.settings}`);
  console.log(`Top URLs: ${top.length} — same address ${[...topResolved.values()].filter((x) => x && x.how !== "301").length}, 301 ${[...topResolved.values()].filter((x) => x?.how === "301").length}, missing ${[...topResolved.values()].filter((x) => !x).length}`);
  console.log(`Covers ${postDocs.length - noImg.length}/${postDocs.length}; novels without any link: ${noLink.length}; YouTube only: ${ytOnly.length}; in parts: ${multi.length}`);
  console.log(`Reports: data/xyz-import-report.csv, data/xyz-import-redirects.csv, data/xyz-all-wp-links.csv, data/xyz-import-notes.md`);
  if (problems.length) {
    console.error(`\n${problems.length} verification problem(s):\n  ` + problems.join("\n  "));
    process.exitCode = 2;
  } else console.log("Verification passed ✓");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
