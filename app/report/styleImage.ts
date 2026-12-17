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

const PERFUME_GROUPS: Record<string, string> = {
  플로럴: "floral",
  우디: "woody",
  시트러스: "citrus",
  머스크: "musk",
  "앰버 바닐라": "amber",
  그린: "green",
};

const PHOTOS_PER_GROUP = 4;
// Perfume product shots are not tied to a gender, so there are more of them.
const PERFUME_PHOTOS_PER_GROUP = 6;

// Free preview: there is no AI-chosen style name yet, so the recommended mood
// decides the group. Labels are the direction shown to the reader.
const HAIR_BY_MOOD: Record<string, string> = {
  "청순 자연형": "straight",
  "고급 도시형": "wave",
  "차분 시크형": "bob",
  "러블리 여리형": "bang",
  "힙 트렌디형": "short",
  "러블리 힙형": "layered",
  "청순 에겐형": "bang",
  "일본 여주형": "bob",
};
const MAKEUP_BY_MOOD: Record<string, string> = {
  "청순 자연형": "natural",
  "고급 도시형": "glow",
  "차분 시크형": "smoky",
  "러블리 여리형": "blush",
  "힙 트렌디형": "silver",
  "러블리 힙형": "redlip",
  "청순 에겐형": "natural",
  "일본 여주형": "glow",
};
const GROUP_LABELS: Record<string, string> = {
  straight: "자연스러운 생머리",
  wave: "볼륨 웨이브",
  bob: "단정한 단발 보브",
  bang: "앞머리 레이어드",
  short: "가벼운 숏컷",
  layered: "얼굴선 레이어드컷",
  natural: "내추럴 메이크업",
  glow: "글로우 메이크업",
  smoky: "은은한 스모키",
  blush: "러블리 블러셔",
  silver: "실버 포인트",
  redlip: "레드 립 포인트",
};

export function pickPreviewStyle(
  kind: "hair" | "makeup",
  answersRaw: string | null,
  recommendedMood: string,
): { src: string; label: string } | null {
  if (!answersRaw) return null;
  try {
    if (JSON.parse(answersRaw).gender === "남성") return null;
  } catch {
    // The dev mock marker is not JSON — treat as a female preview.
  }
  const group = (kind === "hair" ? HAIR_BY_MOOD : MAKEUP_BY_MOOD)[recommendedMood];
  if (!group) return null;
  const seed = [...`${answersRaw}${kind}`].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return {
    src: `/${kind}-look/${group}-${(seed % PHOTOS_PER_GROUP) + 1}.jpg`,
    label: GROUP_LABELS[group],
  };
}

export function pickStyleImage(
  kind: "hair" | "makeup" | "perfume",
  styleType: string | null | undefined,
  answersRaw: string | null,
  previewRaw: string | null,
): string | null {
  if (!styleType || !answersRaw) return null;
  try {
    // Hair/makeup photos show women, so men keep their own photo set.
    if (kind !== "perfume" && JSON.parse(answersRaw).gender === "남성") return null;
  } catch {
    return null;
  }
  const group = (kind === "hair" ? HAIR_GROUPS : kind === "makeup" ? MAKEUP_GROUPS : PERFUME_GROUPS)[
    styleType
  ];
  if (!group) return null;

  const count = kind === "perfume" ? PERFUME_PHOTOS_PER_GROUP : PHOTOS_PER_GROUP;
  const seed = [...`${answersRaw}${previewRaw ?? ""}${styleType}`].reduce(
    (sum, c) => sum + c.charCodeAt(0),
    0,
  );
  return `/${kind}-look/${group}-${(seed % count) + 1}.jpg`;
}
