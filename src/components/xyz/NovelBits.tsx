"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Ic from "./Ic";

/** Back: to the page the reader came from on this site, else home. */
export function BackBtn() {
  const router = useRouter();
  return (
    <Link
      prefetch={false}
      href="/"
      className="nv-ib"
      aria-label="Back"
      onClick={(e) => {
        let same = false;
        try {
          same = !!document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1;
        } catch {}
        if (same) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      <Ic n="back" />
    </Link>
  );
}

/** Share: the phone's own share sheet, else WhatsApp. */
export function ShareBtn({ title, url }: { title: string; url: string }) {
  return (
    <button
      type="button"
      className="nv-ib"
      aria-label="Share this novel"
      onClick={async () => {
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
        if (nav.share) {
          try {
            await nav.share({ title, url });
          } catch {}
          return;
        }
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(`${title} ${url}`)}`, "_blank", "noopener");
      }}
    >
      <Ic n="share" />
    </button>
  );
}
