/** Small text helpers for the app UI (safe in client and server code). */

const TAIL = new Set(["urdu", "novels", "novel", "based", "romantic", "stories", "story", "list", "pdf", "in", "all", "and", "free", "download", "read"]);

/**
 * A genre name short enough for a chip: "After Marriage (Nikah) Based Romantic Urdu Novels" → "After Marriage".
 * Display only — the page itself keeps the full name.
 */
export function shortCat(name: string): string {
  const words = String(name || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[,|:–—-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && w.toLowerCase() !== "based");
  while (words.length > 1) {
    const last = words[words.length - 1].toLowerCase();
    if (!TAIL.has(last)) break;
    // "Extreme Romantic" keeps "Romantic"; "Romantic Novels" keeps "Romantic"
    if (last === "romantic" && words.length <= 2) break;
    words.pop();
  }
  const out = words.join(" ").trim();
  return out.length >= 3 ? out : String(name || "").trim();
}

const AV = ["#186d66", "#2f6f8f", "#7a4e8c", "#a0522d", "#3d6b3a", "#8c3b5a", "#4a5a9a", "#9a6b1f"];

/** A steady colour for a writer's letter avatar (same name → same colour). */
export function avatarColor(name: string): string {
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV[h % AV.length];
}

export const initial = (name: string) => (String(name || "").trim().charAt(0) || "K").toUpperCase();

/** 1234 → "1.2k" */
export function compact(n: number): string {
  if (!n || n < 0) return "0";
  if (n < 1000) return String(n);
  if (n < 100000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, "")}k`;
  return `${Math.round(n / 1000)}k`;
}
