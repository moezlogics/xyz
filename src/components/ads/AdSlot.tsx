"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { adLayout, adsAt, type AdConfig, type AdPage, type AdUnit } from "@/lib/ads";
import { whenQuiet } from "@/lib/quiet";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

const DEFAULT_CFG: AdConfig = {
  enabled: false,
  autoAds: false,
  client: "",
  slot: "",
  archiveEvery: 12,
  showLabel: true,
  layout: "",
};

const AdContext = createContext<AdConfig>(DEFAULT_CFG);

const SCRIPT_ID = "adsbygoogle-js";

/**
 * Ads wait until the visitor starts using the page (first touch, scroll or key) or
 * 5 seconds after it loads, then start in a quiet moment (lib/quiet.ts), and never while
 * a reader is open. AdSense is heavy: this keeps the first seconds of every page quick on
 * cheap phones, and its start never lands on top of a tap.
 */
const readerOpen = () => document.body.classList.contains("reader-open") || document.body.classList.contains("tr-open");
interface Gate {
  path: string;
  open: boolean;
  waiting: Set<() => void>;
}
let gate: Gate | null = null;
/** One wait per page: when it is over, every ad place of that page may start. */
function whenCalm(run: () => void): () => void {
  const path = location.pathname;
  if (gate?.path !== path) {
    const g: Gate = (gate = { path, open: false, waiting: new Set() });
    whenQuiet(
      () => {
        g.open = true;
        g.waiting.forEach((r) => r());
        g.waiting.clear();
      },
      { order: 1, at: 5000, blocked: readerOpen },
    );
  }
  const g = gate!;
  if (g.open) {
    run();
    return () => {};
  }
  g.waiting.add(run);
  return () => void g.waiting.delete(run);
}

function loadAdSense(client: string) {
  if (!client || typeof document === "undefined") return;
  if (document.getElementById(SCRIPT_ID) || document.querySelector('script[src*="pagead/js/adsbygoogle.js"]')) return;
  const s = document.createElement("script");
  s.id = SCRIPT_ID;
  s.async = true;
  s.crossOrigin = "anonymous";
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  document.head.appendChild(s);
}

/** Provides site-wide AdSense settings and optionally loads Auto Ads after page load. */
export function AdProvider({ config, children }: { config: AdConfig; children: ReactNode }) {
  useEffect(() => {
    if (!config.enabled || !config.autoAds || !config.client) return;
    let stop: (() => void) | undefined;
    const arm = () => {
      stop = whenCalm(() => loadAdSense(config.client));
    };
    if (document.readyState === "complete") arm();
    else window.addEventListener("load", arm, { once: true });
    return () => {
      window.removeEventListener("load", arm);
      stop?.();
    };
  }, [config.enabled, config.autoAds, config.client]);

  return <AdContext.Provider value={config}>{children}</AdContext.Provider>;
}

export function useAdsConfig(): AdConfig {
  return useContext(AdContext);
}

export function useAdsAt(page: AdPage, at: string): AdUnit[] {
  const config = useAdsConfig();
  const layout = useMemo(() => adLayout(config), [config]);
  return useMemo(() => adsAt(config, page, at, layout), [config, page, at, layout]);
}

function Ad({ unit, className }: { unit: AdUnit; className?: string }) {
  const client = unit?.client ?? "";
  const slot = unit?.slot ?? "";
  const box = useRef<HTMLDivElement>(null);
  const ins = useRef<HTMLModElement>(null);
  const [near, setNear] = useState(false);
  const [unfilled, setUnfilled] = useState(false);
  const [gone, setGone] = useState(false);

  // Load only after initial page load completes AND slot is within ~600px of viewport.
  useEffect(() => {
    if (!slot || near) return;
    const el = box.current;
    if (!el) return;
    let io: IntersectionObserver | null = null;
    const watch = () => {
      if (typeof IntersectionObserver === "undefined") {
        setNear(true);
        return;
      }
      io = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting && el.offsetWidth > 0) {
            setNear(true);
            io?.disconnect();
          }
        },
        { rootMargin: "600px 0px" },
      );
      io.observe(el);
    };
    let stop: (() => void) | undefined;
    const arm = () => {
      stop = whenCalm(watch);
    };
    if (document.readyState === "complete") arm();
    else window.addEventListener("load", arm, { once: true });
    return () => {
      io?.disconnect();
      stop?.();
      window.removeEventListener("load", arm);
    };
  }, [slot, near]);

  // Push once to adsbygoogle and watch whether AdSense had an ad for this place.
  useEffect(() => {
    const el = ins.current;
    if (!near || !slot || !el) return;
    loadAdSense(client);
    if (!el.getAttribute("data-adsbygoogle-status")) {
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // Never allow an ad blocker or slot error to disrupt reading.
      }
    }
    const mo = new MutationObserver(() => {
      if (el.getAttribute("data-ad-status") === "unfilled") setUnfilled(true);
    });
    mo.observe(el, { attributes: true, attributeFilter: ["data-ad-status"] });
    return () => mo.disconnect();
  }, [near, client, slot]);

  // No ad came: take the empty space away, but only once it is below the screen. Closing it in
  // front of the reader (or above them) would make the page jump.
  useEffect(() => {
    const el = box.current;
    if (!unfilled || gone || !el) return;
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry || entry.isIntersecting) return;
      const edge = entry.rootBounds?.bottom ?? window.innerHeight;
      if (entry.boundingClientRect.top >= edge) {
        io.disconnect();
        setGone(true);
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [unfilled, gone]);

  if (!unit || gone) return null;
  const isLocal = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

  return (
    <div ref={box} className={`kn-ad kn-ad--${unit.size}${unfilled ? " is-empty" : ""}${className ? ` ${className}` : ""}`}>
      {unit.showLabel ? <p className="kn-ad-label">Advertisement</p> : null}
      {/* The box has its full height from the first paint and the ad fills exactly that box
          (Google's "fixed height, full width" setup, sizes in critical.css), so nothing on the
          page moves when the ad arrives. */}
      <div className="kn-ad-box">
        {near ? (
          <ins
            ref={ins}
            className="adsbygoogle"
            data-ad-client={unit.client}
            data-ad-slot={unit.slot}
            data-full-width-responsive="false"
            {...(isLocal ? { "data-adtest": "on" } : {})}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Renders all admin-configured ads assigned to a specific page gap. Returns null when empty. */
export function AdZone({ page, at, className, wrap }: { page: AdPage; at: string; className?: string; wrap?: string }) {
  const pathname = usePathname() || "/";
  const units = useAdsAt(page, at);
  if (!units.length) return null;
  const ads = units.map((u) => <Ad key={`${pathname}-${u.id}`} unit={u} className={className} />);
  return wrap ? <div className={wrap}>{ads}</div> : <>{ads}</>;
}

/** Renders a pre-resolved ad unit (used for repeating in-feed placements). */
export function AdUnitView({ unit, className, suffix = "" }: { unit: AdUnit; className?: string; suffix?: string | number }) {
  const pathname = usePathname() || "/";
  return <Ad key={`${pathname}-${unit.id}-${suffix}`} unit={unit} className={className} />;
}
