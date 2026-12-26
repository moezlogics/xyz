import Link from "next/link";
import type { PostCard } from "@/lib/types";
import { coverSrcSet, placeholderCover, thumbUrl } from "@/lib/utils";
import { novelPath } from "@/lib/urls";

/** A novel in a grid or shelf: square cover, name, writer. (coverClass / small are kept for old callers.) */
export default function BookCard({ post, eager = false, sizes = "(min-width: 1320px) 170px, (min-width: 1024px) 16vw, (min-width: 640px) 24vw, 31vw" }: { post: PostCard; eager?: boolean; coverClass?: string; small?: boolean; sizes?: string }) {
  const img = post.image ? thumbUrl(post.image, 400) : placeholderCover(post.title);
  return (
    <Link href={novelPath(post.slug)} prefetch={false} className="xc">
      <div className="xc-cv">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} srcSet={post.image ? coverSrcSet(post.image) : undefined} sizes={sizes} alt={`${post.title} novel cover`} width={300} height={300} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" />
      </div>
      <h3 className="xc-t xs">{post.title}</h3>
      <p className="xc-w">{post.writer_name}</p>
    </Link>
  );
}
