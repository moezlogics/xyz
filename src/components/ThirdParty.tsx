"use client";
import { useEffect } from "react";
import { whenQuiet } from "@/lib/quiet";

function cloneScript(old: HTMLScriptElement): HTMLScriptElement {
  const s = document.createElement("script");
  for (const { name, value } of Array.from(old.attributes)) s.setAttribute(name, value);
  if (!old.hasAttribute("defer")) s.async = true;
  if (old.textContent) s.text = old.textContent;
  return s;
}

function inject(html: string) {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  Array.from(wrap.childNodes).forEach((node) => {
    if (node.nodeName === "SCRIPT") {
      document.body.appendChild(cloneScript(node as HTMLScriptElement));
    } else if (node.nodeType === 1) {
      const el = node as Element;
      el.querySelectorAll("script").forEach((sc) => sc.replaceWith(cloneScript(sc)));
      document.body.appendChild(el);
    }
  });
}

/**
 * Google Analytics / LaraPush / footer snippets. Never on the path of the first paint, and one
 * by one in quiet moments (lib/quiet.ts), in the order given, so they don't hold up a tap.
 */
export default function ThirdParty({ snippets }: { snippets: string[] }) {
  useEffect(() => {
    const w = window as Window & { __knThirdParty?: Set<string> };
    const done = (w.__knThirdParty ??= new Set());
    const stops = snippets
      .filter((html) => !done.has(html))
      .map((html, i) =>
        whenQuiet(
          () => {
            if (done.has(html)) return;
            done.add(html);
            inject(html);
          },
          { order: 2 + i, at: 8000 + i * 2000 },
        ),
      );
    return () => stops.forEach((stop) => stop());
  }, [snippets]);
  return null;
}
