import { ICON_FILES } from "@/lib/iconFiles";

/**
 * The icon pictures of one section, loaded at the end of the page: the text and covers are
 * painted first, the small icons fill in a moment later. Their space is already kept by
 * critical.css, so nothing moves.
 */
export default function IconSheet({ name }: { name: keyof typeof ICON_FILES }) {
  // no "precedence": React then leaves it here instead of moving it into <head>
  return <link rel="stylesheet" href={ICON_FILES[name]} />;
}
