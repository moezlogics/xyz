import Link from "next/link";
import { thumbUrl } from "@/lib/utils";

/** The kitabnagri.xyz logo (white on teal), drawn on the teal bars. */
const DEFAULT_LOGO = "/brand/kitabnagri-xyz-logo.png";

/** The site logo (the one set in admin, else the kitabnagri.xyz logo), linking home. */
export default function SiteLogo({ name, logo, className = "" }: { name: string; logo?: string; className?: string }) {
  return (
    <Link href="/" className={`xa-logo xs ${className}`.trim()} aria-label={`${name} home`} prefetch={false}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo ? thumbUrl(logo, 400) : DEFAULT_LOGO} alt={name} width={504} height={104} decoding="async" />
    </Link>
  );
}
