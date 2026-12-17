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

// Men's hair photos live in public/hair-look-male/ (6 groups x 4 photos).
const MALE_HAIR_GROUPS: Record<string, string> = {
  가르마펌: "parting",
  시스루펌: "parting",
  빈티지펌: "parting",
  빈티지펌2: "parting",
  포인펌: "parting",
  시스루포인펌: "parting",
  스왈로펌: "parting",
  히피펌: "parting",
  슬릭댄디컷: "slick",
  슬릭백: "slick",
  "포마드 리젠트": "slick",
  셀릭컷: "short",
  텍스처컷: "short",
  "텍스처 크롭컷": "short",
  세미리프컷: "layered",
  세미리프펌: "layered",
  소프트레이어컷: "layered",
  미디엄울프컷: "wolf",
  "소프트 멀릿": "wolf",
  시스루댄디컷: "bang",
  "플래티넘 블론드": "bang",
};

const MALE_HAIR_BY_MOOD: Record<string, string> = {
  댄디: "parting",
  미니멀: "short",
  시티보이: "layered",
  스트릿: "wolf",
  클래식: "slick",
  모던: "bang",
};
const MALE_GROUP_LABELS: Record<string, string> = {
  parting: "자연스러운 가르마 스타일",
  slick: "깔끔한 슬릭 스타일",
  short: "단정한 숏 텍스처컷",
  layered: "가벼운 레이어드컷",
  wolf: "트렌디한 울프·멀릿",
  bang: "시스루 앞머리 스타일",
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
  let male = false;
  let answers: Record<string, unknown> = {};
  try {
    answers = JSON.parse(answersRaw);
    male = answers.gender === "남성";
  } catch {
    // The dev mock marker is not JSON — treat as a female preview.
  }
  if (male) {
    // There is no men's makeup chapter, so only the hair teaser exists.
    if (kind !== "hair") return null;
    // Falls back to the first preferred style when the stored mood is not a
    // men's mood.
    const first = String(answers.preferredStyle ?? "").split(",")[0]?.trim() ?? "";
    const g = MALE_HAIR_BY_MOOD[recommendedMood] ?? MALE_HAIR_BY_MOOD[first];
    if (!g) return null;
    const s = [...`${answersRaw}${kind}`].reduce((sum, c) => sum + c.charCodeAt(0), 0);
    return { src: `/hair-look-male/${g}-${(s % PHOTOS_PER_GROUP) + 1}.jpg`, label: MALE_GROUP_LABELS[g] };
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
  let male = false;
  try {
    male = JSON.parse(answersRaw).gender === "남성";
  } catch {
    return null;
  }
  // Women's makeup/hair photos show women; men get their own hair set, and
  // there is no men's makeup chapter.
  if (male && kind === "makeup") return null;
  const table =
    kind === "perfume" ? PERFUME_GROUPS : kind === "makeup" ? MAKEUP_GROUPS : male ? MALE_HAIR_GROUPS : HAIR_GROUPS;
  const group = table[styleType];
  if (!group) return null;

  const count = kind === "perfume" ? PERFUME_PHOTOS_PER_GROUP : PHOTOS_PER_GROUP;
  const seed = [...`${answersRaw}${previewRaw ?? ""}${styleType}`].reduce(
    (sum, c) => sum + c.charCodeAt(0),
    0,
  );
  const folder = male && kind === "hair" ? "hair-look-male" : `${kind}-look`;
  return `/${folder}/${group}-${(seed % count) + 1}.jpg`;
}
