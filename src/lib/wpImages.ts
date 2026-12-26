import "server-only";
import { unstable_cache } from "next/cache";
import { col } from "./db";

/**
 * Old WordPress pictures (/wp-content/uploads/2025/05/x.jpg) → the same picture on this site.
 * The import writes `wp_images`: { _id: original upload path (lower-case), to: new address }.
 */

/** "/wp-content/uploads/2025/05/Baab-E-Dehar-300x200.jpg" → the keys to try, best first. */
export function wpImageKeys(path: string): string[] {
  let p = String(path || "").trim();
  try {
    p = decodeURIComponent(p);
  } catch {}
  p = p.split(/[?#]/)[0].toLowerCase().replace(/\/{2,}/g, "/");
  if (!p.startsWith("/")) p = "/" + p;
  const m = /^(.*?)(\.[a-z0-9]{2,5})$/.exec(p);
  if (!m) return [p];
  // WordPress copies of one upload: -300x200 (a size), -scaled (big upload), -e1612345678 (edited), x.jpg.webp (WebP plugins)
  const variants = (stem: string, ext: string) => {
    const sized = stem.replace(/-\d{2,5}x\d{2,5}$/, "");
    return [`${stem}${ext}`, `${sized}${ext}`, `${sized.replace(/-scaled$/, "").replace(/-e\d{10,13}$/, "")}${ext}`];
  };
  const keys = variants(m[1], m[2]);
  const inner = /^(.*)(\.(?:jpe?g|png|gif))$/.exec(m[1]); // x.jpg.webp → x.jpg
  if (inner) keys.push(...variants(inner[1], inner[2]));
  // the import may have kept non-English names %-encoded (lower-case)
  for (const k of [...keys]) {
    const enc = encodeURI(k).toLowerCase();
    if (enc !== k) keys.push(enc);
  }
  return [...new Set(keys)];
}

/** The new address of an old upload, or null. */
export const findWpImage = unstable_cache(
  async (path: string): Promise<string | null> => {
    const keys = wpImageKeys(path);
    const rows = await (await col.wpImages()).find({ _id: { $in: keys } }, { projection: { to: 1 } }).toArray();
    const by = new Map(rows.map((r) => [r._id, r.to]));
    for (const k of keys) if (by.get(k)) return by.get(k)!;
    return null;
  },
  ["wp-image-v1"],
  { tags: ["content", "wp-images"], revalidate: 86400 },
);
