"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Ic from "./Ic";
import { useMe } from "../useMe";
import { afterPaint } from "@/lib/quiet";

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

// Which sheet is open. A small store (not a custom event): React then updates the screen as
// part of the tap itself instead of putting the update off.
let current: SheetName | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export function openSheet(name: SheetName | null) {
  if (current === name) return;
  current = name;
  listeners.forEach((f) => f());
}

/** Any button that opens a sheet (search, menu, genres). */
export function SheetBtn({ sheet, className, label, children }: { sheet: SheetName; className?: string; label: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} aria-label={label} aria-haspopup="dialog" onClick={() => openSheet(sheet)}>
      {children}
    </button>
  );
}

function useOpenSheet(): SheetName | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** The five tabs at the bottom (phones and tablets). */
export function Tabs() {
  const path = usePathname() || "/";
  const sheet = useOpenSheet();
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
      <Link key={key} prefetch={false} href={href} className={`xa-tab${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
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

// ── sheets ─────────────────────────────────────────────────────────────

export function Sheets({ genres, menu, wa }: { genres: GenreLink[]; menu: MenuLink[]; wa: string }) {
  const name = useOpenSheet();
  const [shown, setShown] = useState<SheetName | null>(null);
  const [inState, setIn] = useState(false);
  const [full, setFull] = useState(false);
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);

  // open: the empty sheet is there in the same moment as the tap, then its rows, then it
  // slides in; close: slide out, then unmount
  if (name && name !== shown) {
    setShown(name);
    setFull(false);
  }
  useEffect(() => {
    if (name) return afterPaint(() => startTransition(() => setFull(true)));
    setIn(false);
    const t = setTimeout(() => (setShown(null), setFull(false)), 260);
    return () => clearTimeout(t);
  }, [name]);
  useEffect(() => {
    if (!name || !full) return;
    // a timer, not requestAnimationFrame: rAF does not run in background tabs
    const r = setTimeout(() => setIn(true), 20);
    return () => clearTimeout(r);
  }, [name, full]);

  // a link inside a sheet was followed
  useEffect(() => {
    openSheet(null);
  }, [path]);

  useEffect(() => {
    if (!shown || !full) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    // after the sheet is on screen: locking the scroll makes the phone lay out the page again
    const unlock = afterPaint(() => (html.style.overflow = "hidden"));
    const back = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => e.key === "Escape" && openSheet(null);
    window.addEventListener("keydown", key);
    setTimeout(() => ((box.current?.querySelector("input") || box.current?.querySelector("button")) as HTMLElement | null)?.focus(), 30);
    return () => {
      unlock();
      html.style.overflow = prev;
      window.removeEventListener("keydown", key);
      back?.focus?.();
    };
  }, [shown, full]);

  if (!shown) return null;
  const close = () => openSheet(null);
  const title = shown === "menu" ? "Menu" : shown === "genres" ? "Genres" : "Search";
  return (
    <>
      <div className={`xa-scrim${name ? " in" : ""}`} onClick={close} aria-hidden="true" />
      <div ref={box} className={`xa-sheet${shown === "search" ? " full" : ""}${inState ? " in" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        {!full ? null : shown === "search" ? (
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

/** Live results for a search box (novels and writers), fetched 250 ms after typing stops. */
function useSearch(q: string) {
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
  // used as the key of the results: a new answer draws a new list. Re-using the old rows would move
  // them to other places under the reader's eyes, and the browser counts that as the page jumping.
  const sig = [...writers, ...(hits || [])].map((x) => x.link).join("|");
  return { hits, writers, loading, sig };
}

const searchPage = (q: string) => `/search/?search=${encodeURIComponent(q.trim())}`;

function SearchResults({ q, hits, writers, loading, max = 20 }: { q: string; hits: Hit[] | null; writers: WriterHit[]; loading: boolean; max?: number }) {
  if (q.trim().length < 2) return <p className="xq-empty">Type at least two letters of a novel or writer name.</p>;
  if (loading && !hits) return <p className="xq-empty">Searching…</p>;
  if (hits && !hits.length && !writers.length) return <p className="xq-empty">Nothing found for “{q.trim()}”. Check the spelling, or try the writer’s name.</p>;
  return (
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
          {hits.slice(0, max).map((h) => (
            <Link key={h.link} href={h.link} className="xq-hit" prefetch={false}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={h.img} alt="" width={52} height={52} loading="lazy" />
              <span>
                <b>{h.title}</b>
                <span>{h.writer_name}</span>
              </span>
            </Link>
          ))}
          <Link href={searchPage(q)} className="xq-all" prefetch={false}>
            See all results
          </Link>
        </>
      ) : null}
    </>
  );
}

function SearchSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const { sig, ...found } = useSearch(q);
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
            if (q.trim()) router.push(searchPage(q));
          }}
        >
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Novel or writer name" aria-label="Search novels and writers" enterKeyHint="search" autoComplete="off" />
        </form>
      </div>
      <div className="xa-sb" aria-live="polite">
        <SearchResults key={sig} q={q} {...found} />
      </div>
    </>
  );
}
