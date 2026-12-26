import "server-only";
import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { findRedirect } from "@/lib/redirects";
import { getSettings, siteUrl } from "@/lib/settings";
import { findTermBySlug, getArchive, getCategory, getWriter } from "@/lib/data";
import { buildMeta, ogImage } from "@/lib/seo";
import { termDescription, termTitle } from "@/lib/termSeo";
import { CATEGORY_BASE, WRITER_BASE, pagedPath } from "@/lib/urls";
import ArchiveView from "./ArchiveView";

/**
 * Shared code of every category / writer listing route:
 *   /<slug>/ and /<slug>/page/N/                         root categories and writers (base "")
 *   /category/<slug>/ and /category/<slug>/page/N/       categories (default)
 *   /tag/<slug>/ and /tag/<slug>/page/N/                 writers (default)
 * Each address serves only the entity whose real address it is; any other match 301s there.
 */

export type TermKind = "category" | "writer";
export const PER_PAGE = 12;
export const NOT_FOUND_META: Metadata = { title: "Page Not Found", robots: "noindex, follow" };

/** "2" → 2. "1" → 1 (the caller sends it to the clean address). Junk ("02", "x", "0") → null. */
export function parsePage(nRaw: string): number | null {
  const n = parseInt(nRaw, 10);
  return n >= 1 && String(n) === nRaw ? n : null;
}

async function pageCount(kind: TermKind, id: number) {
  const { total, totalPages } = await getArchive(kind === "category" ? { categoryId: id } : { writerId: id }, 1, PER_PAGE);
  return { total, totalPages: Math.max(1, totalPages) };
}

/** Title, description and canonical (the real address) of page `page` of a listing. */
export async function termMetadata(kind: TermKind, id: number, page = 1): Promise<Metadata> {
  const base = siteUrl();
  const [s, { total, totalPages }, t] = await Promise.all([getSettings(), pageCount(kind, id), kind === "category" ? getCategory(id) : getWriter(id)]);
  if (!t || page > totalPages) return NOT_FOUND_META;
  const image = "image" in t ? t.image : t.profile_pic;
  const title = termTitle(s, kind, t.name, t.meta_title);
  const desc = termDescription(kind, t.name, total, t.meta_description);
  return buildMeta(s, base, {
    title: page > 1 ? `${title} – Page ${page} of ${totalPages}` : title,
    description: page > 1 ? `Page ${page}: ${desc}` : desc,
    path: pagedPath(t.path, page),
    image: image ? ogImage(image, base) : undefined,
  });
}

/** The listing itself. Page past the last one → an admin / import redirect for `here`, else 404. */
export async function TermPage({ kind, id, page = 1, here }: { kind: TermKind; id: number; page?: number; here?: string }) {
  if (page > 1 && page > (await pageCount(kind, id)).totalPages) {
    if (here) await followRedirect(here);
    notFound();
  }
  return <ArchiveView kind={kind} id={id} page={page} />;
}

/** An admin / import redirect for this exact address (or, for page N, for its first page). */
export async function followRedirect(path: string, firstPage?: string) {
  const rd = (await findRedirect(path)) || (firstPage && firstPage !== path ? await findRedirect(firstPage) : null);
  if (rd) (rd.code === 302 ? redirect : permanentRedirect)(rd.to);
}

// ── /category/<slug>/… and /tag/<slug>/… ────────────────────────────────────────

const FOLDER: Record<TermKind, string> = { category: CATEGORY_BASE, writer: WRITER_BASE };

/** The category / writer whose real address is under this folder (metadata: no redirects). */
export async function termInFolder(kind: TermKind, slug: string) {
  const t = await findTermBySlug(kind, slug);
  return t && t.base === FOLDER[kind] ? t : null;
}

export async function folderMetadata(kind: TermKind, slug: string, nRaw?: string): Promise<Metadata> {
  const page = nRaw === undefined ? 1 : parsePage(nRaw);
  const t = page ? await termInFolder(kind, slug) : null;
  if (!t || !page || (page === 1 && nRaw !== undefined)) return NOT_FOUND_META;
  return termMetadata(kind, t.id, page);
}

/** Serve /category|tag/<slug>/[page/N/], or 301 to the real address, or 404. */
export async function FolderListing({ kind, slug, nRaw }: { kind: TermKind; slug: string; nRaw?: string }) {
  const page = nRaw === undefined ? 1 : parsePage(nRaw);
  const first = `/${FOLDER[kind]}/${slug}/`;
  const here = nRaw === undefined ? first : `${first}page/${nRaw}/`;
  const t = await findTermBySlug(kind, slug);
  if (t && page) {
    // lives somewhere else (the root): send the visitor there
    if (t.base !== FOLDER[kind]) permanentRedirect(pagedPath(t.path, page));
    if (page === 1 && nRaw !== undefined) permanentRedirect(t.path);
    return <TermPage kind={kind} id={t.id} page={page} here={here} />;
  }
  await followRedirect(here, first);
  if (t && !page) permanentRedirect(t.path); // /category/x/page/junk/
  notFound();
}
