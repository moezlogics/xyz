/**
 * Public addresses of categories and writers (same as the old WordPress site, so Google keeps them).
 *
 *   category  base "category" (default) → /category/<slug>/      base "" → /<slug>/
 *   writer    base "tag"      (default) → /tag/<slug>/           base "" → /<slug>/
 *
 * Page 2, 3… of any listing: <path>page/<n>/ (WordPress style). Page 1 is the path itself.
 * Safe in client components (no server imports).
 */

export const CATEGORY_BASE = "category";
export const WRITER_BASE = "tag";

export type CategoryBase = "" | typeof CATEGORY_BASE;
export type WriterBase = "" | typeof WRITER_BASE;

type Term = { slug: string; base?: string | null };

/** Stored `base` → the real one. Only an exact "" means the root; anything else is the default. */
export function categoryBase(c: { base?: string | null }): CategoryBase {
  return c.base === "" ? "" : CATEGORY_BASE;
}
export function writerBase(w: { base?: string | null }): WriterBase {
  return w.base === "" ? "" : WRITER_BASE;
}

/** Page n of a listing whose first page is `path` (must end with "/"). */
export function pagedPath(path: string, page?: number | null): string {
  return page && page > 1 ? `${path}page/${page}/` : path;
}

export function categoryPath(c: Term, page?: number | null): string {
  const b = categoryBase(c);
  return pagedPath(b ? `/${b}/${c.slug}/` : `/${c.slug}/`, page);
}

export function writerPath(w: Term, page?: number | null): string {
  const b = writerBase(w);
  return pagedPath(b ? `/${b}/${w.slug}/` : `/${w.slug}/`, page);
}

export function termPath(kind: "category" | "writer", t: Term, page?: number | null): string {
  return kind === "category" ? categoryPath(t, page) : writerPath(t, page);
}

/** Novels and custom pages always live at the root. */
export function novelPath(slug: string): string {
  return `/${slug}/`;
}

/** The address shown in the admin "Page address" choice. */
export const CATEGORY_BASE_OPTIONS: { value: CategoryBase; label: string }[] = [
  { value: CATEGORY_BASE, label: "/category/slug/" },
  { value: "", label: "/slug/" },
];
export const WRITER_BASE_OPTIONS: { value: WriterBase; label: string }[] = [
  { value: WRITER_BASE, label: "/tag/slug/" },
  { value: "", label: "/slug/" },
];

/** Top-level folders that are site sections, never a category, writer, novel or page slug. */
export const RESERVED_SLUGS = new Set([
  "search",
  "shop",
  "community",
  "categories",
  "about",
  "contact",
  "account",
  "login",
  "register",
  "newlogin",
  "seller",
  "saved",
  "api",
  "images",
  "uploads",
  "legacy",
  "rootfile",
  "sitemaps",
  "studio",
  "publish-your-novel",
  // old WordPress folders
  CATEGORY_BASE,
  WRITER_BASE,
  "page",
  "feed",
  "wp-content",
  "wp-admin",
  "wp-includes",
  "wp-json",
]);
