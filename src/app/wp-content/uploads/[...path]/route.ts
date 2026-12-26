import { findWpImage } from "@/lib/wpImages";

/**
 * Old WordPress pictures: /wp-content/uploads/2025/05/x.jpg (also -300x200 / -scaled copies)
 * → 301 to the same picture on this site (wp_images). Unknown picture → 404.
 * Keeps Google Images and pictures linked from other sites working after the move.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path || [];
  const to = parts.length ? await findWpImage(`/wp-content/uploads/${parts.join("/")}`) : null;
  if (!to) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=600", "X-Robots-Tag": "noindex" } });
  }
  return new Response(null, { status: 301, headers: { Location: new URL(to, req.url).toString(), "Cache-Control": "public, max-age=86400" } });
}
