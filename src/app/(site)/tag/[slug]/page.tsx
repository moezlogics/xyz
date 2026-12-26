import "@/styles/single.css";
import type { Metadata } from "next";
import { FolderListing, folderMetadata } from "@/components/site/TermListing";

/** A writer at its default address /tag/<slug>/ (old WordPress tag URL). Root ones 301 to /<slug>/. */

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return folderMetadata("writer", slug);
}

export default async function WriterPage({ params }: Props) {
  const { slug } = await params;
  return <FolderListing kind="writer" slug={slug} />;
}
