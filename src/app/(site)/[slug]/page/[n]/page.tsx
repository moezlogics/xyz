import "@/styles/single.css";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { resolveSlug } from "@/lib/data";
import { pagedPath } from "@/lib/urls";
import { NOT_FOUND_META, TermPage, followRedirect, parsePage, termMetadata } from "@/components/site/TermListing";

/**
 * Page 2, 3, … of a root category or writer: /<slug>/page/N/ (the WordPress address, public
 * and canonical). /<slug>/page/1/ → /<slug>/. A category / writer that lives under /category/
 * or /tag/ 301s there; a novel or page 301s to itself.
 */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string; n: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, n: nRaw } = await params;
  const n = parsePage(nRaw);
  if (!n || n === 1) return NOT_FOUND_META;
  const r = await resolveSlug(slug);
  if (r.kind !== "category" && r.kind !== "writer") return NOT_FOUND_META;
  return termMetadata(r.kind, r.id, n);
}

export default async function ArchivePage({ params }: Props) {
  const { slug, n: nRaw } = await params;
  const n = parsePage(nRaw);
  const r = await resolveSlug(slug);
  if (n && (r.kind === "category" || r.kind === "writer")) {
    if (n === 1) permanentRedirect(`/${slug}/`);
    return <TermPage kind={r.kind} id={r.id} page={n} here={`/${slug}/page/${nRaw}/`} />;
  }
  // a novel or page has no page 2: its own address
  if (r.kind === "post" || r.kind === "page") permanentRedirect(`/${slug}/`);
  // an admin / import redirect for this exact address wins
  await followRedirect(`/${slug}/page/${nRaw}/`);
  // a category / writer under /category/ or /tag/: the same page there
  if (r.kind === "moved") permanentRedirect(n ? pagedPath(r.to, n) : r.to);
  // a redirect for the first page (old slug)
  await followRedirect(`/${slug}/`);
  if (r.kind !== "none") permanentRedirect(`/${slug}/`); // a root listing with /page/junk/
  notFound();
}
