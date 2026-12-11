"use client";

import { useState, useSyncExternalStore } from "react";
import type { ChangeEvent } from "react";
import { fileToDataUrl } from "@/app/components/face/mediapipe";
import {
  HAIR_STYLE_CANDIDATES,
  MALE_HAIR_STYLE_CANDIDATES,
} from "@/types/report";

const IMAGE_KEY = "facemood_uploaded_image";
const REPORT_ID_KEY = "facemood_report_id";

function subscribeToStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}
const getStoredPhoto = () => localStorage.getItem(IMAGE_KEY);
const getReportId = () =>
  new URLSearchParams(window.location.search).get("id") ??
  localStorage.getItem(REPORT_ID_KEY);
const getNothing = () => null;

export default function HairSimulator({
  recommended,
  isMale,
}: {
  recommended: string | null;
  isMale: boolean;
}) {
  const storedPhoto = useSyncExternalStore(
    subscribeToStorage,
    getStoredPhoto,
    getNothing,
  );
  const reportId = useSyncExternalStore(
    subscribeToStorage,
    getReportId,
    getNothing,
  );
  const [pickedPhoto, setPickedPhoto] = useState<string | null>(null);
  const photo = pickedPhoto ?? storedPhoto;

  const [agreed, setAgreed] = useState(false);
  const [busyStyle, setBusyStyle] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState("");

  // The report's own pick first, then two others from the same list.
  const list: readonly string[] = isMale
    ? MALE_HAIR_STYLE_CANDIDATES
    : HAIR_STYLE_CANDIDATES;
  const first = recommended && list.includes(recommended) ? recommended : list[0];
  const styles = [first, ...list.filter((s) => s !== first).slice(0, 2)];

  async function generate(style: string) {
    if (!photo || !reportId || busyStyle || !agreed) return;
    setBusyStyle(style);
    setError("");
    try {
      const response = await fetch("/api/hair-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, style, imageDataUrl: photo }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error ?? "이미지를 만들지 못했어요.");
        return;
      }
      setResults((prev) => ({ ...prev, [style]: data.image }));
      setRemaining(data.remaining);
    } catch {
      setError("서버에 연결하지 못했어요.");
    } finally {
      setBusyStyle(null);
    }
  }

  async function handlePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setPickedPhoto(await fileToDataUrl(file));
      setResults({});
    } catch {
      setError("사진을 불러오지 못했어요.");
    }
  }

  return (
    <div>
      <label className="inline-block cursor-pointer rounded-full border border-violet-200 px-4 py-2 text-xs font-semibold text-violet-600">
        {photo ? "다른 사진 고르기" : "정면 사진 고르기"}
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handlePick}
        />
      </label>

      <label className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-gray-500">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
          className="mt-0.5"
        />
        합성을 위해 내 사진이 AI 이미지 생성 서비스(OpenAI)로 전송되는 것에
        동의해요.
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        {styles.map((style, index) => (
          <button
            key={style}
            type="button"
            onClick={() => generate(style)}
            disabled={!photo || !agreed || busyStyle !== null}
            className="rounded-full bg-black px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
          >
            {busyStyle === style
              ? "만드는 중... (1분 안팎)"
              : `${index === 0 ? "추천 · " : ""}${style}`}
          </button>
        ))}
      </div>

      {remaining !== null && (
        <p className="mt-2 text-xs text-gray-500">남은 횟수 {remaining}회</p>
      )}
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}

      {Object.keys(results).length > 0 && (
        <div className="mt-5 grid grid-cols-2 gap-3">
          {Object.entries(results).map(([style, image]) => (
            <figure key={style}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt={`${style} 합성 예시`} className="w-full rounded-2xl" />
              <figcaption className="mt-1 text-center text-xs text-gray-600">
                {style}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
        AI가 만든 예시 이미지라 실제 시술 결과와 다를 수 있어요. 이 화면을
        벗어나면 이미지가 사라지니 필요하면 저장해두세요. 리포트당 3회까지
        이용할 수 있어요.
      </p>
    </div>
  );
}
