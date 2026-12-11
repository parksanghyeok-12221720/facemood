import { NextRequest, NextResponse } from "next/server";
import OpenAI, { toFile } from "openai";
import { refundHairPreview, reserveHairPreview } from "@/lib/reports";
import {
  HAIR_STYLE_CANDIDATES,
  MALE_HAIR_STYLE_CANDIDATES,
} from "@/types/report";

export const runtime = "nodejs";

// Paid-only: renders one suggested hairstyle onto the buyer's own photo.
// Each call costs money, so it requires a paid report, is capped per report,
// and only accepts hairstyle names from our own lists (no free-form prompt).
const ALLOWED_STYLES = new Set<string>([
  ...HAIR_STYLE_CANDIDATES,
  ...MALE_HAIR_STYLE_CANDIDATES,
]);
const MAX_DATA_URL_CHARS = 6_000_000;

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "서버에 OPENAI_API_KEY가 설정되어 있지 않습니다." },
      { status: 500 },
    );
  }

  let body: { reportId?: string; style?: string; imageDataUrl?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "요청 형식을 읽을 수 없습니다." },
      { status: 400 },
    );
  }

  const { reportId, style, imageDataUrl } = body;
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(
    imageDataUrl ?? "",
  );
  if (
    !reportId ||
    !style ||
    !ALLOWED_STYLES.has(style) ||
    !match ||
    imageDataUrl!.length > MAX_DATA_URL_CHARS
  ) {
    return NextResponse.json(
      { error: "요청 정보가 올바르지 않습니다." },
      { status: 400 },
    );
  }

  const remaining = reserveHairPreview(reportId);
  if (remaining === null) {
    return NextResponse.json(
      { error: "결제한 리포트에서만, 정해진 횟수까지 이용할 수 있어요." },
      { status: 403 },
    );
  }

  try {
    const [, mimeType, base64] = match;
    const client = new OpenAI({ apiKey });
    const result = await client.images.edit({
      model: process.env.IMAGE_MODEL ?? "gpt-image-2.5-flare",
      image: await toFile(Buffer.from(base64, "base64"), "photo", {
        type: mimeType,
      }),
      prompt: [
        `Change only the hairstyle of the person in this photo to the Korean salon style "${style}".`,
        "Keep the face, facial features, skin, expression, body, clothing, background, lighting and framing exactly as they are.",
        "Do not retouch or beautify the face. Photorealistic, natural-looking hair.",
      ].join(" "),
      quality: "medium",
    });

    const output = result.data?.[0]?.b64_json;
    if (!output) throw new Error("empty image response");

    return NextResponse.json({
      image: `data:image/png;base64,${output}`,
      remaining,
    });
  } catch (error) {
    refundHairPreview(reportId);
    console.error("hair-preview failed", error);
    return NextResponse.json(
      { error: "이미지를 만들지 못했어요. 횟수는 차감되지 않았습니다." },
      { status: 502 },
    );
  }
}
