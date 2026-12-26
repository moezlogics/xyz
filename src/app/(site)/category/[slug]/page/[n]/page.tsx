import "@/styles/single.css";
import type { Metadata } from "next";
import { FolderListing, folderMetadata } from "@/components/site/TermListing";

/** Page 2, 3, … : /category/<slug>/page/N/ (public and canonical). Page 1 → /category/<slug>/. */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string; n: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, n } = await params;
  return folderMetadata("category", slug, n);
}

export default async function CategoryPagedPage({ params }: Props) {
  const { slug, n } = await params;
  return <FolderListing kind="category" slug={slug} nRaw={n} />;
}
