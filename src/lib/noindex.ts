/**
 * Whole-site "keep out of Google" switch, for a test copy of the site (e.g. t.kitabnagri.xyz).
 * Turned on by SITE_NOINDEX=true in .env. Every page then says noindex (meta tag and
 * X-Robots-Tag header) and robots.txt lists no sitemap. Remove it (and rebuild) on the real domain.
 */
export function siteNoindex(): boolean {
  return /^(1|true|yes|on)$/i.test((process.env.SITE_NOINDEX || "").trim());
}

export const NOINDEX_VALUE = "noindex, nofollow";
