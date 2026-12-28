import { NextResponse, type NextRequest } from "next/server";
import { CATEGORY_BASE, RESERVED_SLUGS, WRITER_BASE, pagedPath } from "@/lib/urls";
import { NOINDEX_VALUE, siteNoindex } from "@/lib/noindex";

/**
 * Old URLs → the right address, before any page runs.
 *  - Old PHP URLs (index.php, single.php?id=…) → clean URLs (301). Lookups that need the
 *    database are handled by the /legacy/ route handler.
 *  - Old WordPress URLs (kitabnagri.xyz): /?s=term, /page/N/, ?page=N, /feed/, /amp/,
 *    /category/parent/child/ … → the public address (301).
 * The listing addresses are WordPress style and are served by the pages themselves
 * (no rewrite): /<slug>/ /<slug>/page/N/ /category/<slug>/ /category/<slug>/page/N/ /tag/<slug>/ /tag/<slug>/page/N/
 * /wp-content/uploads/… goes through untouched to its own route (old picture → new picture).
 */
const STATIC_MAP: Record<string, string> = {
  "/index.php": "/",
  "/home.php": "/",
  "/about.php": "/about/",
  "/about-us": "/about/",
  "/about-us/": "/about/",
  "/contact-us": "/contact/",
  "/contact-us/": "/contact/",
  "/contact.php": "/contact/",
  "/categories.php": "/categories/",
  "/login.php": "/login/",
  "/register.php": "/register/",
  "/account.php": "/account/",
  "/saved.php": "/",
  "/posts": "/",
  "/posts/": "/",
  "/posts.php": "/",
  "/scholarships": "/",
  "/signup": "/register/",
  "/signup/": "/register/",
  "/search.php": "/search/",
  "/newlogin/index.php": "/newlogin/",
  "/newlogin/dashboard.php": "/newlogin/dashboard/",
  "/newlogin/manage.php": "/newlogin/posts/",
  "/newlogin/add.php": "/newlogin/posts/new/",
  // WordPress
  "/comments/feed/": "/",
};

/** Top-level folders that are site sections, never a category / writer / novel slug (lib/urls.ts). */
const RESERVED = RESERVED_SLUGS;

const LEGACY_DB = new Set(["/single.php", "/archive.php", "/page.php", "/reader.php"]);

/** WordPress system files: nothing here, answered at once (no database work for bots). /wp-content/uploads/ is NOT matched. */
const WP_DEAD = /^\/(?:wp-admin|wp-includes|wp-json)(?:\/|$)|^\/wp-content\/(?!uploads\/)|^\/xmlrpc\.php$|^\/wp-[\w-]+\.php$/i;

/** WordPress extras on an address: /x/feed/, /x/feed/rss2/, /x/amp/, /x/embed/, /x/trackback/, /x/comment-page-2/ → /x/ */
const WP_SUFFIX = /^((?:\/[^/]+)*?)\/(?:feed(?:\/(?:rss2?|atom|rdf))?|amp|embed|trackback|comment-page-\d+)\/?$/i;

function go(req: NextRequest, path: string, qs?: URLSearchParams) {
  const q = qs ? qs.toString() : "";
  return NextResponse.redirect(new URL(path + (q ? `?${q}` : ""), req.url).toString(), 301);
}

export function proxy(req: NextRequest) {
  const res = route(req);
  if (siteNoindex()) res.headers.set("X-Robots-Tag", NOINDEX_VALUE);
  return res;
}

function route(req: NextRequest): NextResponse {
  const url = new URL(req.url);
  const { pathname, search } = url;
  const host = req.headers.get("host") || "";

  // www → apex (same as .htaccess)
  if (host.startsWith("www.")) {
    url.host = host.slice(4);
    return NextResponse.redirect(url.toString(), 301);
  }

  const lower = pathname.toLowerCase();
  const target = STATIC_MAP[lower];
  if (target) return NextResponse.redirect(new URL(target + search, req.url).toString(), 301);

  if (LEGACY_DB.has(lower)) {
    const qs = new URLSearchParams(search);
    qs.set("from", lower);
    return NextResponse.rewrite(new URL(`/legacy/?${qs}`, req.url).toString());
  }

  // ── old WordPress addresses ───────────────────────────────────────────────
  if (WP_DEAD.test(pathname)) {
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" } });
  }

  const qs = new URLSearchParams(search);
  const segs = pathname.split("/").filter(Boolean);

  // WordPress search /?s=term (also /page/2/?s=term) → the site search /search/?search=term
  if (qs.has("s") && (segs.length === 0 || (segs[0] === "page" && segs.length <= 2))) {
    const term = (qs.get("s") || "").trim().slice(0, 100);
    return go(req, term ? `/search/?search=${encodeURIComponent(term)}` : "/");
  }
  // WordPress pretty search /search/term/ → /search/?search=term
  if (segs[0] === "search" && segs.length === 2) {
    let term = segs[1];
    try {
      term = decodeURIComponent(term);
    } catch {}
    term = term.replace(/\+/g, " ").trim().slice(0, 100);
    return go(req, term ? `/search/?search=${encodeURIComponent(term)}` : "/");
  }

  // /x/feed/, /x/amp/ … → /x/   (at the root only the site feed: /feed/ → /)
  const sfx = WP_SUFFIX.exec(pathname);
  if (sfx && (sfx[1] || /^\/feed(?:\/|$)/i.test(pathname))) {
    qs.delete("amp");
    return go(req, sfx[1] ? `${sfx[1]}/` : "/", qs);
  }

  // The homepage is one page (more novels load as the visitor scrolls): /page/N/ → /
  if (segs[0] === "page" && (segs.length === 1 || (segs.length === 2 && /^\d+$/.test(segs[1])))) {
    qs.delete("page");
    return go(req, "/", qs);
  }

  // WordPress child category /category/parent/child/[page/N/] → /category/child/[page/N/]
  if (segs[0] === CATEGORY_BASE && segs.length >= 3) {
    const paged = segs.length >= 4 && segs[segs.length - 2] === "page" && /^\d+$/.test(segs[segs.length - 1]);
    const names = paged ? segs.slice(1, -2) : segs.slice(1);
    if (names.length >= 2 && !names.includes("page")) {
      const n = paged ? parseInt(segs[segs.length - 1], 10) : 1;
      return go(req, pagedPath(`/${CATEGORY_BASE}/${names[names.length - 1]}/`, n), qs);
    }
  }

  // ?page=N on a listing (old PHP format) → its WordPress address <path>page/N/. Page 1 or junk → <path>.
  const pg = qs.get("page");
  if (pg !== null) {
    const listing =
      segs.length === 0 ||
      (segs.length === 1 && !RESERVED.has(segs[0].toLowerCase()) && !segs[0].includes(".")) ||
      (segs.length === 2 && (segs[0] === CATEGORY_BASE || segs[0] === WRITER_BASE));
    if (listing) {
      const n = parseInt(pg, 10);
      qs.delete("page");
      const first = segs.length ? `/${segs.join("/")}/` : "/";
      // the homepage has no page 2
      return go(req, segs.length && n > 1 && String(n) === pg ? pagedPath(first, n) : first, qs);
    }
  }

  // Paginated sub-sitemaps: /sitemap-posts-2.xml → /sitemaps/posts/2/
  const sm = /^\/sitemap-(posts|categories|writers|pages)-([1-9]\d*)\.xml$/.exec(pathname);
  if (sm) {
    if (sm[2] === "1") return NextResponse.redirect(new URL(`/sitemap-${sm[1]}.xml`, req.url).toString(), 301);
    return NextResponse.rewrite(new URL(`/sitemaps/${sm[1]}/${sm[2]}/`, req.url).toString());
  }

  // Root .js files uploaded from admin (LaraPush firebase-messaging-sw.js etc.)
  if (/^\/[\w.-]+\.js$/.test(pathname)) return NextResponse.rewrite(new URL(`/rootfile/${pathname.slice(1)}/`, req.url).toString());

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/|api/|images/|uploads/|favicon.ico).*)"],
};
