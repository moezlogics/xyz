import "@/styles/single.css";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { fillTitle, getSettings, siteUrl } from "@/lib/settings";
import { getComments, getImageText, getNovel, getPage, resolveSlug } from "@/lib/data";
import { buildMeta, ogImage } from "@/lib/seo";
import { excerpt } from "@/lib/utils";
import { novelPath } from "@/lib/urls";
import NovelView from "@/components/novel/NovelView";
import CustomPageView from "@/components/site/CustomPageView";
import { NOT_FOUND_META, TermPage, followRedirect, termMetadata } from "@/components/site/TermListing";

/**
 * Root address /<slug>/: a novel, a custom page, or a category / writer whose address is the
 * root (base ""). A category or writer that lives under /category/ or /tag/ 301s there.
 */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [s, r] = await Promise.all([getSettings(), resolveSlug(slug)]);
  const base = siteUrl();
  if (r.kind === "post") {
    const n = await getNovel(r.id);
    if (!n) return {};
    return buildMeta(s, base, {
      title: n.meta_title || fillTitle(s, s.seo_tpl_novel, { title: n.title, writer: n.writer?.name || "" }),
      description: n.meta_description || excerpt(n.description, 155),
      path: novelPath(n.slug),
      image: ogImage(n.image, base),
      imageAlt: n.image ? (await getImageText([n.image]))[n.image]?.alt : undefined,
      type: "article",
      author: n.writer?.name,
      published: n.posted_date,
      modified: n.updated_at,
    });
  }
  if (r.kind === "category" || r.kind === "writer") return termMetadata(r.kind, r.id, 1);
  if (r.kind === "page") {
    const p = await getPage(r.id);
    if (!p) return {};
    return buildMeta(s, base, {
      title: p.meta_title || fillTitle(s, s.seo_tpl_page, { title: p.title }),
      description: p.meta_description || excerpt(p.content, 155),
      path: `/${p.slug}/`,
      published: p.created_at,
      modified: p.updated_at,
    });
  }
  return NOT_FOUND_META;
}

export default async function SlugPage({ params }: Props) {
  const { slug } = await params;
  const r = await resolveSlug(slug);
  if (r.kind === "post") {
    const [novel, comments] = await Promise.all([getNovel(r.id), getComments(r.id)]);
    if (!novel) notFound();
    return <NovelView novel={novel} comments={comments} />;
  }
  if (r.kind === "category" || r.kind === "writer") return <TermPage kind={r.kind} id={r.id} />;
  if (r.kind === "page") {
    const p = await getPage(r.id);
    if (!p) notFound();
    return <CustomPageView page={p} />;
  }
  // an admin / import redirect for this address wins; then a category or writer that moved
  await followRedirect(`/${slug}/`);
  if (r.kind === "moved") permanentRedirect(r.to);
  notFound();
}
