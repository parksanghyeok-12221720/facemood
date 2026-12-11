"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import type { ChangeEvent } from "react";
import {
  fileToDataUrl,
  getFaceLandmarker,
  getHairSegmenter,
  loadImage,
} from "./mediapipe";

// Free, on-device face analysis for the preview page:
// 1) face proportion diagram (no scores — only proportions and styling tips)
// 2) lip / hair color try-on on the visitor's own photo

const IMAGE_KEY = "facemood_uploaded_image";

type Point = { x: number; y: number };

type Proportions = {
  middle: number;
  lower: number;
  widthToHeight: number;
  eyeGapRatio: number;
  tilted: boolean;
};

const LIP_COLORS = [
  { name: "로즈", hex: "#B4535F" },
  { name: "코랄", hex: "#E0634F" },
  { name: "MLBB", hex: "#A9655C" },
  { name: "모브", hex: "#96566E" },
  { name: "레드", hex: "#B01E2E" },
];

const HAIR_COLORS = [
  { name: "애쉬 브라운", hex: "#6B5B52" },
  { name: "밀크티", hex: "#A8876A" },
  { name: "초코 브라운", hex: "#5A3A2A" },
  { name: "와인", hex: "#6E2B3C" },
  { name: "애쉬 카키", hex: "#5C5E48" },
];

// Face-mesh landmark indices.
const OUTER_LIP = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37,
  39, 40, 185,
];
const INNER_LIP = [
  78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82,
  81, 80, 191,
];

function subscribeToStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}
const getStoredPhoto = () => localStorage.getItem(IMAGE_KEY);
const getServerStoredPhoto = () => null;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function measure(p: Point[]): Proportions {
  // 9: between the brows, 2: under the nose, 152: chin, 10: top of the
  // face mesh, 234/454: face sides, 33/133/362/263: eye corners, 1: nose
  // tip. The mesh stops below the real hairline, so the upper third is
  // deliberately not reported.
  const middle = distance(p[9], p[2]);
  const lower = distance(p[2], p[152]);
  const eyeWidth = (distance(p[33], p[133]) + distance(p[362], p[263])) / 2;
  const leftSide = distance(p[1], p[234]);
  const rightSide = distance(p[1], p[454]);

  return {
    middle,
    lower,
    widthToHeight: distance(p[234], p[454]) / distance(p[10], p[152]),
    eyeGapRatio: distance(p[133], p[362]) / eyeWidth,
    tilted:
      Math.min(leftSide, rightSide) / Math.max(leftSide, rightSide) < 0.8,
  };
}

// Neutral, descriptive styling notes — never "good" or "bad".
function stylingNotes(m: Proportions): string[] {
  const notes: string[] = [];
  const lowerRatio = m.lower / m.middle;
  if (lowerRatio < 0.95) {
    notes.push(
      "중안부가 상대적으로 길게 측정됐어요. 블러셔를 눈 밑에 가로로 넓게 두면 시선이 옆으로 분산돼요.",
    );
  } else if (lowerRatio > 1.05) {
    notes.push(
      "하안부가 상대적으로 길게 측정됐어요. 립 라인을 살짝 도톰하게 잡고, 턱선 근처에 볼륨이 생기는 헤어가 잘 맞을 수 있어요.",
    );
  } else {
    notes.push(
      "중안부와 하안부 길이가 비슷하게 측정됐어요. 원하는 무드에 따라 블러셔 위치를 자유롭게 고를 수 있어요.",
    );
  }

  if (m.widthToHeight > 0.82) {
    notes.push(
      "가로 폭이 비교적 넓게 측정됐어요. 정수리 볼륨과 옆으로 흐르는 앞머리가 세로선을 더해줘요.",
    );
  } else if (m.widthToHeight < 0.74) {
    notes.push(
      "세로선이 비교적 길게 측정됐어요. 앞머리나 귀 옆 볼륨으로 가로선을 더하면 균형감이 생겨요.",
    );
  } else {
    notes.push(
      "가로·세로 비율이 중간 범위로 측정됐어요. 기장과 펌 선택의 폭이 넓은 편이에요.",
    );
  }

  if (m.eyeGapRatio > 1.15) {
    notes.push(
      "눈 사이 간격이 눈 길이보다 넓게 측정됐어요. 앞머리 쪽 음영(눈 앞머리)을 살짝 더하면 또렷해 보여요.",
    );
  } else if (m.eyeGapRatio < 0.9) {
    notes.push(
      "눈 사이 간격이 눈 길이보다 좁게 측정됐어요. 아이섀도 음영을 눈꼬리 쪽에 두면 시원해 보여요.",
    );
  }
  return notes;
}

function drawDiagram(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  p: Point[],
) {
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0);

  const left = p[234].x - image.width * 0.04;
  const right = p[454].x + image.width * 0.04;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = Math.max(2, image.width / 400);
  ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3]);
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 4;

  for (const index of [9, 2, 152]) {
    ctx.beginPath();
    ctx.moveTo(left, p[index].y);
    ctx.lineTo(right, p[index].y);
    ctx.stroke();
  }
  for (const index of [234, 454]) {
    ctx.beginPath();
    ctx.moveTo(p[index].x, p[10].y);
    ctx.lineTo(p[index].x, p[152].y);
    ctx.stroke();
  }
}

function tracePath(ctx: CanvasRenderingContext2D, p: Point[], ids: number[]) {
  ids.forEach((id, i) =>
    i === 0 ? ctx.moveTo(p[id].x, p[id].y) : ctx.lineTo(p[id].x, p[id].y),
  );
  ctx.closePath();
}

function paintLips(
  ctx: CanvasRenderingContext2D,
  p: Point[],
  color: string,
  width: number,
) {
  ctx.save();
  ctx.filter = `blur(${Math.max(1, width / 500)}px)`;
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = color;
  ctx.beginPath();
  tracePath(ctx, p, OUTER_LIP);
  tracePath(ctx, p, INNER_LIP);
  ctx.fill("evenodd");
  ctx.restore();
}

function ColorSwatches({
  colors,
  selected,
  disabled,
  onSelect,
}: {
  colors: { name: string; hex: string }[];
  selected: string | null;
  disabled: boolean;
  onSelect: (hex: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-3">
      {colors.map((color) => (
        <button
          key={color.hex}
          type="button"
          onClick={() => onSelect(color.hex)}
          disabled={disabled}
          aria-pressed={selected === color.hex}
          className="flex w-14 flex-col items-center gap-1 disabled:opacity-50"
        >
          <span
            className={`h-9 w-9 rounded-full border border-black/10 ${
              selected === color.hex ? "ring-2 ring-violet-500 ring-offset-2" : ""
            }`}
            style={{ backgroundColor: color.hex }}
          />
          <span className="text-[10px] text-gray-500">{color.name}</span>
        </button>
      ))}
    </div>
  );
}

export default function FaceLab() {
  const storedPhoto = useSyncExternalStore(
    subscribeToStorage,
    getStoredPhoto,
    getServerStoredPhoto,
  );
  const [pickedPhoto, setPickedPhoto] = useState<string | null>(null);
  const photo = pickedPhoto ?? storedPhoto;

  const [proportions, setProportions] = useState<Proportions | null>(null);
  const [status, setStatus] = useState<"idle" | "working">("idle");
  const [error, setError] = useState("");
  const [lip, setLip] = useState<string | null>(null);
  const [hair, setHair] = useState<string | null>(null);

  const diagramRef = useRef<HTMLCanvasElement>(null);
  const tryOnRef = useRef<HTMLCanvasElement>(null);
  const analysisRef = useRef<{
    image: HTMLImageElement;
    points: Point[];
    hairMask: HTMLCanvasElement | null;
  } | null>(null);

  async function analyze(source: string) {
    setStatus("working");
    setError("");
    try {
      const [image, landmarker] = await Promise.all([
        loadImage(source),
        getFaceLandmarker(),
      ]);
      const face = landmarker.detect(image).faceLandmarks[0];
      if (!face) {
        throw new Error("얼굴을 찾지 못했어요. 정면 사진으로 다시 시도해주세요.");
      }
      const points = face.map((l) => ({
        x: l.x * image.width,
        y: l.y * image.height,
      }));
      analysisRef.current = { image, points, hairMask: null };
      setLip(null);
      setHair(null);
      setProportions(measure(points));
      // The canvases mount with the result — draw on the next frame-ish tick.
      setTimeout(() => {
        if (diagramRef.current) drawDiagram(diagramRef.current, image, points);
        renderTryOn(null, null);
      }, 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "분석 중 오류가 발생했어요. 잠시 후 다시 시도해주세요.",
      );
    } finally {
      setStatus("idle");
    }
  }

  function renderTryOn(lipColor: string | null, hairColor: string | null) {
    const analysis = analysisRef.current;
    const canvas = tryOnRef.current;
    if (!analysis || !canvas) return;
    const { image, points, hairMask } = analysis;

    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);

    if (hairColor && hairMask) {
      const tint = document.createElement("canvas");
      tint.width = image.width;
      tint.height = image.height;
      const tintCtx = tint.getContext("2d")!;
      tintCtx.filter = `blur(${Math.max(1, image.width / 300)}px)`;
      tintCtx.drawImage(hairMask, 0, 0, image.width, image.height);
      tintCtx.filter = "none";
      tintCtx.globalCompositeOperation = "source-in";
      tintCtx.fillStyle = hairColor;
      tintCtx.fillRect(0, 0, image.width, image.height);

      ctx.save();
      ctx.globalCompositeOperation = "color";
      ctx.globalAlpha = 0.8;
      ctx.drawImage(tint, 0, 0);
      // Dark hair barely takes "color" alone — lift it a little too.
      ctx.globalCompositeOperation = "soft-light";
      ctx.globalAlpha = 0.6;
      ctx.drawImage(tint, 0, 0);
      ctx.restore();
    }

    if (lipColor) paintLips(ctx, points, lipColor, image.width);
  }

  async function chooseHair(color: string) {
    const analysis = analysisRef.current;
    if (!analysis) return;
    setError("");
    try {
      if (!analysis.hairMask) {
        setStatus("working");
        const segmenter = await getHairSegmenter();
        const result = segmenter.segment(analysis.image);
        const mask = result.categoryMask;
        if (!mask) throw new Error("머리 영역을 찾지 못했어요.");
        const data = mask.getAsUint8Array();
        const canvas = document.createElement("canvas");
        canvas.width = mask.width;
        canvas.height = mask.height;
        const ctx = canvas.getContext("2d")!;
        const pixels = ctx.createImageData(mask.width, mask.height);
        for (let i = 0; i < data.length; i++) {
          // selfie_multiclass category 1 = hair
          if (data[i] === 1) pixels.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        result.close();
        analysis.hairMask = canvas;
      }
      setHair(color);
      renderTryOn(lip, color);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "머리 영역 분석에 실패했어요.",
      );
    } finally {
      setStatus("idle");
    }
  }

  async function handlePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      setPickedPhoto(dataUrl);
      setProportions(null);
      await analyze(dataUrl);
    } catch {
      setError("사진을 불러오지 못했어요. 다른 사진으로 시도해주세요.");
    }
  }

  function chooseLip(color: string) {
    setLip(color);
    renderTryOn(color, hair);
  }

  return (
    <section className="rounded-[28px] border border-violet-100 bg-white p-6 text-left text-black">
      <span className="text-[11px] font-semibold tracking-[0.2em] text-violet-500">
        FACE LAB · 무료
      </span>
      <h2 className="mt-1.5 text-[18px] font-extrabold">
        내 사진으로 비율 확인하고 컬러 입혀보기
      </h2>
      <p className="mt-2 text-[12px] leading-relaxed text-gray-500">
        분석은 내 휴대폰·PC 안에서만 이뤄지고, 이 기능을 위해 사진이 서버로
        전송되지 않아요.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {photo && (
          <button
            type="button"
            onClick={() => analyze(photo)}
            disabled={status === "working"}
            className="rounded-full bg-black px-5 py-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            {status === "working" ? "분석 중..." : "내 얼굴 비율 측정하기"}
          </button>
        )}
        <label className="cursor-pointer rounded-full border border-violet-200 px-5 py-3 text-xs font-semibold text-violet-600">
          {photo ? "다른 사진 고르기" : "사진 고르기"}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePick}
          />
        </label>
      </div>

      {error && <p className="mt-3 text-xs text-red-500">{error}</p>}

      {proportions && (
        <>
          <canvas ref={diagramRef} className="mt-5 w-full rounded-2xl" />

          <div className="mt-4 rounded-2xl bg-violet-50 py-3 text-center">
            <p className="text-[11px] text-gray-500">중안부 : 하안부</p>
            <p className="mt-1 text-base font-extrabold text-violet-700">
              1 : {(proportions.lower / proportions.middle).toFixed(2)}
            </p>
          </div>
          <p className="mt-2 text-center text-[11px] text-gray-500">
            가로 : 세로 = {proportions.widthToHeight.toFixed(2)} : 1
          </p>

          <ul className="mt-4 flex flex-col gap-2">
            {stylingNotes(proportions).map((note) => (
              <li
                key={note}
                className="rounded-2xl border border-violet-100 p-3 text-[13px] leading-relaxed text-gray-700"
              >
                {note}
              </li>
            ))}
          </ul>
          {proportions.tilted && (
            <p className="mt-3 text-[11px] leading-relaxed text-amber-600">
              얼굴이 옆으로 돌아간 사진이라 오차가 클 수 있어요. 정면 사진이면 더
              정확해요.
            </p>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
            사진 각도·렌즈·앞머리에 따라 달라지는 참고값이에요. 외모 점수나
            평가가 아니에요.
          </p>

          <div className="mt-6 border-t border-violet-100 pt-5">
            <h3 className="text-sm font-extrabold">컬러 입혀보기</h3>
            <canvas ref={tryOnRef} className="mt-3 w-full rounded-2xl" />
            <p className="mt-4 text-[11px] font-semibold text-gray-500">립</p>
            <ColorSwatches
              colors={LIP_COLORS}
              selected={lip}
              disabled={status === "working"}
              onSelect={chooseLip}
            />
            <p className="mt-4 text-[11px] font-semibold text-gray-500">
              헤어 컬러
            </p>
            <ColorSwatches
              colors={HAIR_COLORS}
              selected={hair}
              disabled={status === "working"}
              onSelect={chooseHair}
            />
            <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
              화면에 색을 덧입힌 미리보기라 실제 발색·염색 결과와는 다를 수
              있어요.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
