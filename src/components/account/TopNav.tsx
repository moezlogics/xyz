import Link from "next/link";
import { getSettings } from "@/lib/settings";
import SiteLogo from "../xyz/SiteLogo";

export default async function AcctTopNav({ title, back = "/account/", right = "home" }: { title: string; back?: string; right?: "home" | "none" }) {
  const s = await getSettings();
  return (
    <nav className="acct-app-topnav" aria-label="Account page navigation">
      <Link href={back} className="acct-app-topnav-btn" aria-label="Back">
        <i className="fa-solid fa-arrow-left"></i>
      </Link>
      <SiteLogo name={s.site_name || "Kitab Nagri"} logo={s.site_logo} className="acct-app-topnav-logo" />
      <span className="sr-only">{title}</span>
      {right === "home" ? (
        <Link href="/" className="acct-app-topnav-btn" aria-label="Home">
          <i className="fa-solid fa-house"></i>
        </Link>
      ) : (
        <span className="acct-app-topnav-btn acct-app-topnav-spacer" aria-hidden="true"></span>
      )}
    </nav>
  );
}
