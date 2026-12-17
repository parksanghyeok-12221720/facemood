"use client";

import { useEffect, useRef, useState } from "react";
import type { PreviewResult } from "@/types/report";

// A typographic result card (no photos) drawn on a canvas so it can be saved
// or shared as an image. It only uses the reader's own result data.
const W = 1080;
const H = 1350;
const FONT = "'Pretendard Variable', 'Pretendard', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(canvas: HTMLCanvasElement, result: PreviewResult, score: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#FBE4EA");
  bg.addColorStop(1, "#EDE7F8");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = "center";
  ctx.fillStyle = "#1C1A1F";
  ctx.font = `800 44px ${FONT}`;
  ctx.fillText("FACEMOOD", W / 2, 130);

  ctx.fillStyle = "#B65068";
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText("MY MOOD RESULT", W / 2, 260);

  ctx.fillStyle = "#1C1A1F";
  ctx.font = `800 96px ${FONT}`;
  ctx.fillText(result.recommendedMood, W / 2, 400);

  if (result.subMood) {
    ctx.fillStyle = "#8A6FC9";
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(`${result.subMood} 분위기도 함께 느껴져요`, W / 2, 470);
  }

  ctx.fillStyle = "#B65068";
  ctx.font = `800 150px ${FONT}`;
  ctx.fillText(`${score}%`, W / 2, 680);
  ctx.fillStyle = "#6E6570";
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText("추구미 싱크로율", W / 2, 740);

  // Palette swatches
  const palette = result.colorHint.palette.slice(0, 4);
  const gap = 56;
  const size = 120;
  const startX = (W - (palette.length * size + (palette.length - 1) * gap)) / 2;
  palette.forEach((chip, i) => {
    const x = startX + i * (size + gap);
    ctx.fillStyle = chip.hex;
    ctx.beginPath();
    ctx.arc(x + size / 2, 880, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.08)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#6E6570";
    ctx.font = `600 26px ${FONT}`;
    ctx.fillText(chip.name, x + size / 2, 1000);
  });

  // Tags
  ctx.font = `600 30px ${FONT}`;
  const tags = result.tags.slice(0, 3);
  const padX = 28;
  const widths = tags.map((t) => ctx.measureText(t).width + padX * 2);
  const total = widths.reduce((a, b) => a + b, 0) + (tags.length - 1) * 20;
  let tx = (W - total) / 2;
  tags.forEach((tag, i) => {
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    roundRect(ctx, tx, 1070, widths[i], 68, 34);
    ctx.fill();
    ctx.fillStyle = "#B65068";
    ctx.fillText(tag, tx + widths[i] / 2, 1114);
    tx += widths[i] + 20;
  });

  ctx.fillStyle = "#6E6570";
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText("사진과 답변으로 찾는 나의 추구미", W / 2, 1230);
  ctx.fillStyle = "#1C1A1F";
  ctx.font = `800 32px ${FONT}`;
  ctx.fillText(window.location.host, W / 2, 1285);
}

export default function ShareCard({ result }: { result: PreviewResult }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [message, setMessage] = useState("");
  const score = Math.max(...result.moodSync.map((m) => m.score));

  useEffect(() => {
    let cancelled = false;
    // Wait for the web fonts so the card does not render in a fallback face.
    (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!cancelled && canvasRef.current) draw(canvasRef.current, result, score);
    });
    return () => {
      cancelled = true;
    };
  }, [result, score]);

  function toBlob(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (canvas) canvas.toBlob(resolve, "image/png");
      else resolve(null);
    });
  }

  function download(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "facemood-result.png";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function save() {
    const blob = await toBlob();
    if (!blob) return;
    download(blob);
    setMessage("이미지를 저장했어요.");
  }

  async function share() {
    const blob = await toBlob();
    if (!blob) return;
    const file = new File([blob], "facemood-result.png", { type: "image/png" });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "FACEMOOD",
          text: `나의 추구미는 ${result.recommendedMood}!`,
        });
        return;
      }
    } catch (error) {
      // The reader closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    download(blob);
    setMessage("공유를 지원하지 않는 환경이라 이미지로 저장했어요.");
  }

  return (
    <div>
      <span className="text-[11px] font-semibold tracking-[0.2em] text-[var(--rose)]">SHARE</span>
      <h2 className="mt-1.5 text-[18px] font-extrabold text-[var(--ink)]">내 추구미 카드 공유하기</h2>
      <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--ink-soft)]">
        내 사진은 들어가지 않아요. 추구미와 컬러만 담은 카드예요.
      </p>
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        className="mt-4 w-full rounded-[24px] border border-[var(--hairline)]"
      />
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={save}
          className="rounded-full border border-[var(--hairline)] bg-white py-3 text-[13px] font-bold text-[var(--ink)]"
        >
          이미지 저장
        </button>
        <button
          type="button"
          onClick={share}
          className="rounded-full bg-[var(--ink)] py-3 text-[13px] font-bold text-white"
        >
          공유하기
        </button>
      </div>
      {message && <p className="mt-3 text-center text-[11.5px] text-[var(--ink-soft)]">{message}</p>}
    </div>
  );
}
