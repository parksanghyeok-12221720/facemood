// Picks the hair / makeup chapter photo from public/hair-look and
// public/makeup-look. The style the analysis recommended decides the group (so
// the photo matches the chapter text); the test answers and recommended mood
// decide which photo in that group. Returns null when the default photo should
// stay (male reports, or a style with no matching group).

const HAIR_GROUPS: Record<string, string> = {
  샌드펌: "wave",
  히피펌: "wave",
  "S컬(지지컬)": "wave",
  "텍스처 웨이브": "wave",
  "글램 웨이브": "wave",
  시스루뱅: "bang",
  허쉬컷: "layered",
  "페이스라인 레이어드컷": "layered",
  "슬릭 스트레이트": "straight",
  "뱅드 보브": "bob",
  "러블리 보브": "bob",
  "박스 보브": "bob",
  "슬릭 보브": "bob",
  "시스루 뱅 보브": "bob",
  "클라우드 보브": "bob",
  "커튼뱅 단발": "bob",
  픽시컷: "short",
  "숏 곱슬컷": "short",
};

const MAKEUP_GROUPS: Record<string, string> = {
  "글로우 베이스": "glow",
  "라이트 레이어링 파운데이션": "glow",
  "절제된 컨투어": "natural",
  "고스트 래시": "natural",
  "노마스카라 룩": "natural",
  "은은한 스모키": "smoky",
  "모던 고딕": "smoky",
  "실버 포인트": "silver",
  "블러드 립": "redlip",
  "포엣코어 블러셔": "blush",
};

const PHOTOS_PER_GROUP = 4;

export function pickStyleImage(
  kind: "hair" | "makeup",
  styleType: string | null | undefined,
  answersRaw: string | null,
  previewRaw: string | null,
): string | null {
  if (!styleType || !answersRaw) return null;
  try {
    if (JSON.parse(answersRaw).gender === "남성") return null;
  } catch {
    return null;
  }
  const group = (kind === "hair" ? HAIR_GROUPS : MAKEUP_GROUPS)[styleType];
  if (!group) return null;

  const seed = [...`${answersRaw}${previewRaw ?? ""}${styleType}`].reduce(
    (sum, c) => sum + c.charCodeAt(0),
    0,
  );
  return `/${kind}-look/${group}-${(seed % PHOTOS_PER_GROUP) + 1}.jpg`;
}
