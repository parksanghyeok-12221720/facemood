"use client";

import Image from "next/image";
import { useState } from "react";

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  // Text shown on each side; also used in the image descriptions.
  beforeLabel?: string;
  afterLabel?: string;
  initialPosition?: number;
  // CSS aspect-ratio matching the photos, so nothing gets cropped.
  aspectRatio?: string;
}

// The divider starts near the left edge; dragging it to the right uncovers
// the "after" photo over the "before" photo. Both photos need the same
// framing so the face lines up on either side of the divider.
export default function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = "BEFORE",
  afterLabel = "AFTER",
  initialPosition = 20,
  aspectRatio = "4 / 5",
}: BeforeAfterSliderProps) {
  const [position, setPosition] = useState(initialPosition);

  return (
    <div
      className="relative w-full select-none overflow-hidden rounded-2xl bg-gray-100"
      style={{ aspectRatio }}
    >
      <Image
        src={beforeSrc}
        alt={`${beforeLabel} (AI 예시 이미지)`}
        fill
        sizes="(max-width: 448px) 100vw, 448px"
        className="object-cover"
        draggable={false}
      />
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        <Image
          src={afterSrc}
          alt={`${afterLabel} (AI 예시 이미지)`}
          fill
          sizes="(max-width: 448px) 100vw, 448px"
          className="object-cover"
          draggable={false}
        />
      </div>

      <span
        className={`absolute left-3 top-3 rounded-full bg-violet-600 px-3 py-1 text-[11px] font-bold tracking-[0.15em] text-white transition-opacity ${
          position < 22 ? "opacity-0" : "opacity-100"
        }`}
      >
        {afterLabel}
      </span>
      <span
        className={`absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[11px] font-bold tracking-[0.15em] text-white transition-opacity ${
          position > 76 ? "opacity-0" : "opacity-100"
        }`}
      >
        {beforeLabel}
      </span>

      <input
        type="range"
        min={0}
        max={100}
        value={position}
        onChange={(event) => setPosition(Number(event.target.value))}
        aria-label={`${beforeLabel}, ${afterLabel} 비교: 오른쪽으로 옮기면 ${afterLabel} 사진이 보여요`}
        className="peer absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0"
      />

      <div
        className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(0,0,0,0.35)] peer-focus-visible:bg-violet-400"
        style={{ left: `${position}%` }}
      >
        <span className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-sm font-bold text-violet-600 shadow-lg">
          ↔
        </span>
      </div>
    </div>
  );
}
