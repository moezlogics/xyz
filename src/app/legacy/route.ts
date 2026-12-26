import { col } from "@/lib/db";
import { findTermBySlug } from "@/lib/data";

export const dynamic = "force-dynamic";

function go(req: Request, path: string) {
  return Response.redirect(new URL(path, req.url), 301);
}

/** 301s for old PHP URLs that need a database lookup (rewritten here by proxy.ts). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const sp = u.searchParams;
  // after a proxy rewrite req.url can still be the original /single.php?id=… URL
  const from = (sp.get("from") || u.pathname).toLowerCase();
  const id = parseInt(sp.get("id") || "", 10);
  const slug = (sp.get("slug") || "").toLowerCase();

  if (from === "/single.php" || from === "/reader.php") {
    const p = id ? await (await col.posts()).findOne({ _id: id }, { projection: { slug: 1 } }) : slug ? { slug } : null;
    if (p?.slug) return go(req, `/${p.slug}/${from === "/reader.php" ? "?read=1" : ""}`);
  }
  if (from === "/archive.php") {
    const cat = sp.get("category");
    const writer = sp.get("writer");
    const search = sp.get("search");
    // straight to the real address (/category/x/, /tag/x/ or /x/), one hop
    if (cat) return go(req, (await findTermBySlug("category", cat))?.path || `/${cat}/`);
    if (writer) return go(req, (await findTermBySlug("writer", writer))?.path || `/${writer}/`);
    if (search) return go(req, `/search/?search=${encodeURIComponent(search)}`);
  }
  if (from === "/page.php" && slug) return go(req, `/${slug}/`);
  return go(req, "/");
}
