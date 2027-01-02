import "@fontsource-variable/plus-jakarta-sans/index.css";
import "@/styles/app.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";
import { getCarouselCategories, getFooterMenu } from "@/lib/data";
import { categoryPath } from "@/lib/urls";
import { menuHref, thumbUrl } from "@/lib/utils";
import { shortCat } from "@/lib/xyzText";
import Ic from "./Ic";
import SiteLogo from "./SiteLogo";
import { SheetBtn, Sheets, Tabs, type GenreLink, type MenuLink } from "./AppClient";

const BASE_MENU: MenuLink[] = [
  { label: "Publish your novel", href: "/publish-your-novel/", icon: "pen", note: "Send us your story" },
  { label: "About Kitab Nagri", href: "/about/", icon: "info" },
  { label: "Contact us", href: "/contact/", icon: "mail" },
];

function Logo({ name, logo }: { name: string; logo: string }) {
  return <SiteLogo name={name} logo={logo} />;
}

/** The app frame around every public page: top bar, bottom tabs (phones), sheets, footer. */
export default async function AppShell({ children }: { children: ReactNode }) {
  const [s, cats, foot] = await Promise.all([getSettings(), getCarouselCategories(), getFooterMenu()]);
  const genres: GenreLink[] = cats.map((c) => ({ name: c.name, short: shortCat(c.name), href: categoryPath(c), img: c.image ? thumbUrl(c.image, 200) : "" }));
  // admin-made footer links (minus anything the site no longer has) after the fixed ones
  const extra: MenuLink[] = foot
    .flatMap((t) => [t, ...t.children])
    .map((l) => ({ label: l.label, href: menuHref(l.url), icon: "book" }))
    .filter((l) => l.href.startsWith("/") && !/\/(shop|community|seller)(\/|$)/i.test(l.href) && !BASE_MENU.some((b) => b.href === l.href));
  const menu = [...BASE_MENU, ...extra];
  const name = s.site_name || "Kitab Nagri";
  const year = new Date().getFullYear();
  return (
    <>
      {/* search · logo · saved, on every screen size */}
      <header className="xa-bar">
        <div className="xa-in">
          <div className="xa-side">
            <SheetBtn sheet="search" className="xa-ib" label="Search">
              <Ic n="search" />
            </SheetBtn>
          </div>
          <Logo name={name} logo={s.site_logo} />
          <div className="xa-side xa-end">
            <Link prefetch={false} href="/saved/" className="xa-ib" aria-label="Saved novels" title="Saved novels">
              <Ic n="saved" />
            </Link>
          </div>
        </div>
      </header>

      <main id="app-container" className="xa-main">
        {children}
      </main>

      <footer className="xf kn-far" style={{ "--far": "265px" } as React.CSSProperties}>
        <div className="xf-in">
          <div className="xf-brand">
            <Link href="/" className="xf-b xs" prefetch={false}>
              {name}
            </Link>
            <p>{s.tagline || "Read online and download Urdu novels for free."}</p>
          </div>
          <nav className="xf-links" aria-label="Site">
            {menu.map((l) => (
              <Link key={l.href} href={l.href} prefetch={false}>
                {l.label}
              </Link>
            ))}
            <Link href="/saved/" prefetch={false}>
              Saved novels
            </Link>
            <Link href="/account/" prefetch={false}>
              My account
            </Link>
          </nav>
        </div>
        <p className="xf-end">
          © {year} {name}. Novels belong to their writers.
        </p>
      </footer>

      <Tabs />
      <Sheets genres={genres} menu={menu} wa={s.whatsapp_channel_url || ""} />
    </>
  );
}
