import { getSettings, siteUrl } from "@/lib/settings";

export const revalidate = 3600;

export async function GET() {
  const base = siteUrl();
  const s = await getSettings();
  const lines = [
    "User-agent: *",
    "Allow: /",
    "",
    "Disallow: /newlogin/",
    "Disallow: /studio/",
    "Disallow: /api/",
    "Disallow: /account/",
    "Disallow: /saved/",
    "Disallow: /login/",
    "Disallow: /register/",
    s.noindex_search === false ? "" : "Disallow: /*?search=",
    (s.robots_extra || "").trim(),
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "public, max-age=3600" } });
}
