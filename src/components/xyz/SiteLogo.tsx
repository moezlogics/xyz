import Link from "next/link";
import { thumbUrl } from "@/lib/utils";

/** The site logo (or its name in the brand font when no logo is set), linking home. */
export default function SiteLogo({ name, logo, className = "" }: { name: string; logo?: string; className?: string }) {
  return (
    <Link href="/" className={`xa-logo xs ${className}`.trim()} aria-label={`${name} home`} prefetch={false}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbUrl(logo, 400)} alt={name} width={120} height={34} decoding="async" />
      ) : (
        name
      )}
    </Link>
  );
}
