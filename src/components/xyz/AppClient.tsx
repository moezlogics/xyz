"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Ic from "./Ic";
import { useMe } from "../useMe";

export type SheetName = "search" | "menu" | "genres";
export interface GenreLink {
  name: string;
  short: string;
  href: string;
  img: string;
}
export interface MenuLink {
  label: string;
  href: string;
  icon: string;
  note?: string;
}

const EVT = "xyz:sheet";
export function openSheet(name: SheetName | null) {
  window.dispatchEvent(new CustomEvent(EVT, { detail: { name } }));
}

/** Any button that opens a sheet (search, menu, genres). */
export function SheetBtn({ sheet, className, label, children }: { sheet: SheetName; className?: string; label: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} aria-label={label} aria-haspopup="dialog" onClick={() => openSheet(sheet)}>
      {children}
    </button>
  );
}

function useOpenSheet() {
  const [name, setName] = useState<SheetName | null>(null);
  useEffect(() => {
    const on = (e: Event) => setName((e as CustomEvent).detail?.name || null);
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  return [name, setName] as const;
}

/** The five tabs at the bottom (phones and tablets). */
export function Tabs() {
  const path = usePathname() || "/";
  const [sheet] = useOpenSheet();
  const tab = (key: string, label: string, icon: string, on: boolean, href?: string, sheetName?: SheetName) => {
    const inner = (
      <>
        <i>
          <Ic n={icon} />
        </i>
        {label}
      </>
    );
    return href ? (
      <Link key={key} href={href} className={`xa-tab${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
        {inner}
      </Link>
    ) : (
      <button key={key} type="button" className={`xa-tab${on ? " on" : ""}`} aria-haspopup="dialog" onClick={() => openSheet(sheetName!)}>
        {inner}
      </button>
    );
  };
  return (
    <nav className="xa-tabs" aria-label="Main">
      {tab("home", "Home", "home", path === "/" && !sheet, "/")}
      {tab("genres", "Genres", "genres", sheet === "genres", undefined, "genres")}
      {tab("search", "Search", "search", sheet === "search" || path.startsWith("/search"), undefined, "search")}
      {tab("saved", "Saved", "saved", path.startsWith("/saved") && !sheet, "/saved/")}
      {tab("menu", "Menu", "menu", sheet === "menu", undefined, "menu")}
    </nav>
  );
}

/** Desktop side rail: main links (genres are rendered by the server underneath). */
export function RailNav() {
  const path = usePathname() || "/";
  const me = useMe();
  return (
    <nav className="xa-rnav" aria-label="Main">
      <Link href="/" className={`xa-ri${path === "/" ? " on" : ""}`} aria-current={path === "/" ? "page" : undefined}>
        <Ic n="home" />
        Home
      </Link>
      <button type="button" className={`xa-ri${path.startsWith("/search") ? " on" : ""}`} aria-haspopup="dialog" onClick={() => openSheet("search")}>
        <Ic n="search" />
        Search
      </button>
      <Link href="/saved/" className={`xa-ri${path.startsWith("/saved") ? " on" : ""}`}>
        <Ic n="saved" />
        Saved novels
      </Link>
      <Link href={me?.member ? "/account/" : "/login/"} className={`xa-ri${path.startsWith("/account") || path.startsWith("/login") ? " on" : ""}`} prefetch={false}>
        <Ic n="user" />
        {me?.member ? "My account" : "Sign in"}
      </Link>
    </nav>
  );
}

/** Highlights the genre of the current page in the rail. */
export function RailGenre({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname() || "/";
  const on = path === href || path.startsWith(`${href}page/`);
  return (
    <Link href={href} prefetch={false} className={`xa-rg${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
      {children}
    </Link>
  );
}

// ── sheets ─────────────────────────────────────────────────────────────

export function Sheets({ genres, menu, wa }: { genres: GenreLink[]; menu: MenuLink[]; wa: string }) {
  const [name] = useOpenSheet();
  const setName = (_: null) => openSheet(null);
  const [shown, setShown] = useState<SheetName | null>(null);
  const [inState, setIn] = useState(false);
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);

  // open: mount, then slide in on the next frame; close: slide out, then unmount
  useEffect(() => {
    if (name) {
      setShown(name);
      // a timer, not requestAnimationFrame: rAF does not run in background tabs
      const r = setTimeout(() => setIn(true), 20);
      return () => clearTimeout(r);
    }
    setIn(false);
    const t = setTimeout(() => setShown(null), 260);
    return () => clearTimeout(t);
  }, [name]);

  // a link inside a sheet was followed
  useEffect(() => {
    openSheet(null);
  }, [path]);

  useEffect(() => {
    if (!shown) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const back = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => e.key === "Escape" && openSheet(null);
    window.addEventListener("keydown", key);
    setTimeout(() => ((box.current?.querySelector("input") || box.current?.querySelector("button")) as HTMLElement | null)?.focus(), 30);
    return () => {
      html.style.overflow = prev;
      window.removeEventListener("keydown", key);
      back?.focus?.();
    };
  }, [shown]);

  if (!shown) return null;
  const close = () => setName(null);
  const title = shown === "menu" ? "Menu" : shown === "genres" ? "Genres" : "Search";
  return (
    <>
      <div className={`xa-scrim${inState ? " in" : ""}`} onClick={close} aria-hidden="true" />
      <div ref={box} className={`xa-sheet${shown === "search" ? " full" : ""}${inState ? " in" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        {shown === "search" ? (
          <SearchSheet onClose={close} />
        ) : (
          <>
            <div className="xa-grab" aria-hidden="true" />
            <div className="xa-sh">
              <h2 className="xs">{title}</h2>
              <button type="button" className="xa-ib" onClick={close} aria-label="Close">
                <Ic n="close" />
              </button>
            </div>
            <div className="xa-sb">{shown === "menu" ? <MenuSheet menu={menu} wa={wa} /> : <GenreSheet genres={genres} />}</div>
          </>
        )}
      </div>
    </>
  );
}

function MenuSheet({ menu, wa }: { menu: MenuLink[]; wa: string }) {
  const me = useMe();
  const rows: MenuLink[] = [
    me?.member ? { label: "My account", href: "/account/", icon: "user", note: me.member.name } : { label: "Sign in", href: "/login/", icon: "user", note: "Keep your saved novels on every phone" },
    { label: "Saved novels", href: "/saved/", icon: "saved" },
    ...menu,
  ];
  return (
    <ul className="xa-rows">
      {rows.map((r) => (
        <li key={r.href + r.label}>
          <Link href={r.href} className="xa-row" prefetch={false}>
            <i>
              <Ic n={r.icon} />
            </i>
            <span>
              {r.label}
              {r.note ? <small>{r.note}</small> : null}
            </span>
            <Ic n="chevron" size={16} />
          </Link>
        </li>
      ))}
      {wa ? (
        <li>
          <a href={wa} className="xa-row wa" target="_blank" rel="noopener noreferrer">
            <i>
              <Ic n="chat" />
            </i>
            <span>
              WhatsApp channel
              <small>New novels the day they come out</small>
            </span>
          </a>
        </li>
      ) : null}
    </ul>
  );
}

function GenreSheet({ genres }: { genres: GenreLink[] }) {
  return (
    <ul className="xa-rows">
      {genres.map((g) => (
        <li key={g.href}>
          <Link href={g.href} className="xa-row" prefetch={false}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {g.img ? <img src={g.img} alt="" width={40} height={40} loading="lazy" decoding="async" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover", flex: "none" }} /> : <i><Ic n="book" /></i>}
            <span>
              {g.short}
              {g.short !== g.name ? <small>{g.name}</small> : null}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface Hit {
  title: string;
  writer_name: string;
  link: string;
  img: string;
}
interface WriterHit {
  name: string;
  link: string;
  img: string;
  count: number;
}

function SearchSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [writers, setWriters] = useState<WriterHit[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const t0 = q.trim();
    if (t0.length < 2) {
      setHits(null);
      setWriters([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search/?q=${encodeURIComponent(t0)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d: { novels?: Hit[]; writers?: WriterHit[] }) => {
          setHits(Array.isArray(d?.novels) ? d.novels : []);
          setWriters(Array.isArray(d?.writers) ? d.writers : []);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);
  const all = `/search/?search=${encodeURIComponent(q.trim())}`;
  return (
    <>
      <div className="xq">
        <button type="button" className="xa-ib" onClick={onClose} aria-label="Close search">
          <Ic n="back" />
        </button>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(all);
          }}
        >
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Novel or writer name" aria-label="Search novels and writers" enterKeyHint="search" autoComplete="off" />
        </form>
      </div>
      <div className="xa-sb" aria-live="polite">
        {q.trim().length < 2 ? (
          <p className="xq-empty">Type at least two letters of a novel or writer name.</p>
        ) : loading && !hits ? (
          <p className="xq-empty">Searching…</p>
        ) : hits && !hits.length && !writers.length ? (
          <p className="xq-empty">Nothing found for “{q.trim()}”. Check the spelling, or try the writer’s name.</p>
        ) : (
          <>
            {writers.length ? (
              <>
                <h3 className="xq-h">Writers</h3>
                {writers.slice(0, 4).map((w) => (
                  <Link key={w.link} href={w.link} className="xq-hit" prefetch={false}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={w.img} alt="" width={52} height={52} style={{ borderRadius: "50%" }} />
                    <span>
                      <b>{w.name}</b>
                      <span>
                        {w.count} {w.count === 1 ? "novel" : "novels"}
                      </span>
                    </span>
                  </Link>
                ))}
              </>
            ) : null}
            {hits?.length ? (
              <>
                <h3 className="xq-h">Novels</h3>
                {hits.map((h) => (
                  <Link key={h.link} href={h.link} className="xq-hit" prefetch={false}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={h.img} alt="" width={52} height={52} loading="lazy" />
                    <span>
                      <b>{h.title}</b>
                      <span>{h.writer_name}</span>
                    </span>
                  </Link>
                ))}
                <Link href={all} className="xq-all" prefetch={false}>
                  See all results
                </Link>
              </>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
