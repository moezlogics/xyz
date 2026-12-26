import "@/styles/single.css";
import type { Metadata } from "next";
import { FolderListing, folderMetadata } from "@/components/site/TermListing";

/** A category at its default address /category/<slug>/ (old WordPress URL). Root ones 301 to /<slug>/. */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return folderMetadata("category", slug);
}

export default async function CategoryPage({ params }: Props) {
  const { slug } = await params;
  return <FolderListing kind="category" slug={slug} />;
}
