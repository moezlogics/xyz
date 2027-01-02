"use client";

/**
 * One queue for the heavy outside scripts (ads, Google Analytics, push messages).
 *
 * Each of them keeps a cheap phone busy for about a second. When they started together,
 * right after the first touch, the visitor's next tap had to wait for all of them (that is
 * the "INP" number in Search Console). Here they wait until the page has loaded and the
 * visitor has not touched, scrolled or typed for a moment, and run one at a time with a
 * pause in between, so a tap is answered first.
 */

interface Job {
  run: () => void;
  order: number;
  /** ready at this time even when nobody has touched the page yet */
  at: number;
  blocked?: () => boolean;
  /** a small job of our own: the next one does not have to wait after it */
  light?: boolean;
}

const QUIET = 1500; // ms without any touch, scroll or key
const GAP = 1500; // pause between two jobs
const PATIENCE = 20000; // somebody who never stops scrolling: after this, a short stop is enough

const EVENTS = ["pointerdown", "pointerup", "touchstart", "touchmove", "touchend", "keydown", "wheel", "scroll"] as const;

let jobs: Job[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let loadedAt = 0;
let lastInput = 0;
let lastRun = 0;
let touched = false;

const now = () => performance.now();

function onInput() {
  touched = true;
  lastInput = now();
}

function start() {
  if (started) return;
  started = true;
  EVENTS.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));
  const loaded = () => {
    loadedAt = now();
    tick();
  };
  if (document.readyState === "complete") loaded();
  else window.addEventListener("load", loaded, { once: true });
}

function tick() {
  clearTimeout(timer);
  timer = undefined;
  if (!jobs.length || !loadedAt) return;
  const t = now();
  const ready = jobs.filter((j) => (touched || t - loadedAt >= j.at) && !j.blocked?.()).sort((a, b) => a.order - b.order);
  const job = ready[0];
  const quiet = t - lastInput;
  const need = t - loadedAt > PATIENCE ? 250 : QUIET;
  if (!job || quiet < need || t - lastRun < GAP || document.hidden) {
    timer = setTimeout(tick, 250);
    return;
  }
  const go = () => {
    // a finger came down while waiting for the idle moment: try again later
    if (now() - lastInput < need) return void (timer = setTimeout(tick, 250));
    if (jobs.includes(job)) {
      jobs = jobs.filter((j) => j !== job);
      job.run();
      if (!job.light) lastRun = now();
    }
    timer = setTimeout(tick, 250);
  };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(go, { timeout: 2000 });
  else setTimeout(go, 50);
}

/** Run a heavy script in the next quiet moment. Returns a function that cancels it. */
export function whenQuiet(run: () => void, { order = 5, at = 5000, blocked, light }: { order?: number; at?: number; blocked?: () => boolean; light?: boolean } = {}): () => void {
  const job: Job = { run, order, at, blocked, light };
  jobs.push(job);
  start();
  if (!timer) timer = setTimeout(tick, 250);
  return () => {
    jobs = jobs.filter((j) => j !== job);
  };
}

/** Run something right after the next paint, so the screen answers a tap first. */
export function afterPaint(run: () => void): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  // requestAnimationFrame does not run in background tabs: the timer covers that
  const safety = setTimeout(() => done(), 300);
  const raf = requestAnimationFrame(() => (t = setTimeout(() => done(), 0)));
  function done() {
    stop();
    run();
  }
  function stop() {
    clearTimeout(safety);
    clearTimeout(t);
    cancelAnimationFrame(raf);
  }
  return stop;
}
