import "@/styles/single.css";
import type { Metadata } from "next";
import { FolderListing, folderMetadata } from "@/components/site/TermListing";

/** Page 2, 3, … : /tag/<slug>/page/N/ (public and canonical). Page 1 → /tag/<slug>/. */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string; n: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, n } = await params;
  return folderMetadata("writer", slug, n);
}

export default async function WriterPagedPage({ params }: Props) {
  const { slug, n } = await params;
  return <FolderListing kind="writer" slug={slug} nRaw={n} />;
}
