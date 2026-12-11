"use client";

import { useEffect, useRef } from "react";

type Embed = { source: "instagram" | "x"; url: string };

declare global {
  interface Window {
    instgrm?: { Embeds: { process: () => void } };
    twttr?: { widgets: { load: (element?: HTMLElement) => void } };
  }
}

const INSTAGRAM_SCRIPT = "https://www.instagram.com/embed.js";
const X_SCRIPT = "https://platform.twitter.com/widgets.js";

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`,
    );
    if (existing) {
      if (existing.dataset.loaded === "1") resolve();
      else existing.addEventListener("load", () => resolve());
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => reject(new Error(`failed to load ${src}`));
    document.body.appendChild(script);
  });
}

// Shows public Instagram/X posts through each platform's official embed —
// the photos stay hosted by (and credited to) the original platform, and
// disappear if their owner deletes them. Each blockquote keeps a plain link
// inside, so if a script is blocked the post is still reachable.
export default function SnsEmbeds({ embeds }: { embeds: Embed[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasInstagram = embeds.some((embed) => embed.source === "instagram");
  const hasX = embeds.some((embed) => embed.source === "x");

  useEffect(() => {
    let cancelled = false;

    if (hasInstagram) {
      loadScript(INSTAGRAM_SCRIPT)
        .then(() => {
          if (!cancelled) window.instgrm?.Embeds.process();
        })
        .catch(() => {});
    }
    if (hasX) {
      loadScript(X_SCRIPT)
        .then(() => {
          if (!cancelled) {
            window.twttr?.widgets.load(containerRef.current ?? undefined);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [hasInstagram, hasX]);

  return (
    <div
      ref={containerRef}
      className="grid grid-cols-1 gap-6 sm:grid-cols-2"
      suppressHydrationWarning
    >
      {embeds.map((embed) => (
        <div
          key={embed.url}
          className="flex justify-center overflow-hidden"
          suppressHydrationWarning
        >
          {embed.source === "instagram" ? (
            <blockquote
              className="instagram-media"
              data-instgrm-permalink={embed.url}
              data-instgrm-version="14"
              style={{ width: "100%", maxWidth: 420, margin: 0 }}
            >
              <a href={embed.url} target="_blank" rel="noopener noreferrer">
                인스타그램에서 보기
              </a>
            </blockquote>
          ) : (
            <blockquote className="twitter-tweet" data-dnt="true">
              <a href={embed.url} target="_blank" rel="noopener noreferrer">
                X에서 보기
              </a>
            </blockquote>
          )}
        </div>
      ))}
    </div>
  );
}
