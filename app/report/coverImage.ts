// Picks the report's cover photo from public/coordi-look/ using the test
// answers and the analysis result (recommended mood). Returns null when the
// default mood photo should stay (male and single-item reports).

type Look = "minimal" | "casual" | "lovely" | "office" | "street" | "outer";
type Scores = Partial<Record<Look, number>>;

// Only photos that still read well as a large cover (face near the top and
// not hidden behind a phone).
const COVERS: Record<Look, number[]> = {
  minimal: [1, 2, 3],
  casual: [1, 2, 4],
  lovely: [1, 3, 4],
  office: [3, 2],
  street: [1, 3],
  outer: [1, 3, 4],
};

// "선호하는 스타일" (up to 3 picks).
const PREFERRED: Record<string, Scores> = {
  러블리: { lovely: 3 },
  발랄함: { street: 2, casual: 2 },
  고급스러움: { office: 3, outer: 1 },
  시크: { minimal: 3, outer: 1 },
  청순: { casual: 2, lovely: 2 },
  데일리: { casual: 3 },
};

// The analysis result's recommended mood.
const MOOD: Record<string, Scores> = {
  "청순 자연형": { casual: 2, lovely: 1 },
  "고급 도시형": { office: 2, minimal: 1 },
  "차분 시크형": { minimal: 2, outer: 1 },
  "러블리 여리형": { lovely: 2 },
  "힙 트렌디형": { street: 2 },
  "러블리 힙형": { lovely: 1, street: 1 },
  "청순 에겐형": { lovely: 1, casual: 1 },
  "일본 여주형": { outer: 2, casual: 1 },
};

// "현재 당신의 스타일" and "분석 목적", matched by keyword. Lighter weight.
const KEYWORDS: [string, Scores][] = [
  ["청순", { casual: 1 }],
  ["도시", { office: 1 }],
  ["시크", { minimal: 1 }],
  ["러블리", { lovely: 1 }],
  ["힙", { street: 1 }],
  ["데이트", { lovely: 1 }],
  ["소개팅", { lovely: 1 }],
  ["면접", { office: 2 }],
  ["직장", { office: 2 }],
];

// ---------------------------------------------------------------------------
// Men: same idea with the six male looks in public/coordi-look-male/.
// ---------------------------------------------------------------------------
type MaleLook = "minimal" | "work" | "preppy" | "ameka" | "street" | "gray";
type MaleScores = Partial<Record<MaleLook, number>>;

const MALE_PREFERRED: Record<string, MaleScores> = {
  댄디: { preppy: 3, gray: 1 },
  미니멀: { minimal: 3, gray: 1 },
  시티보이: { ameka: 2, minimal: 1, work: 1 },
  스트릿: { street: 3, ameka: 1 },
  클래식: { preppy: 2, work: 2 },
  빈티지: { ameka: 2, work: 2 },
};
const MALE_MOOD: Record<string, MaleScores> = {
  댄디: { preppy: 2, gray: 1 },
  미니멀: { minimal: 2, gray: 1 },
  시티보이: { ameka: 2, minimal: 1 },
  스트릿: { street: 2 },
  클래식: { preppy: 1, work: 2 },
  모던: { gray: 2, minimal: 1 },
};
const MALE_KEYWORDS: [string, MaleScores][] = [
  ["댄디", { preppy: 1 }],
  ["미니멀", { minimal: 1 }],
  ["시티보이", { ameka: 1 }],
  ["스트릿", { street: 1 }],
  ["클래식", { work: 1 }],
  ["모던", { gray: 1 }],
  ["면접", { preppy: 1, gray: 1 }],
  ["출근", { preppy: 1, gray: 1 }],
];

export const MALE_LOOK_INFO: Record<MaleLook, { label: string; tip: string }> = {
  minimal: { label: "미니멀 와이드룩", tip: "상의는 단정하게, 하의는 와이드 슬랙스로 실루엣을 정리해 보세요." },
  work: { label: "워크 재킷 레이어드룩", tip: "짧은 워크 재킷 안에 셔츠를 겹쳐 입으면 입체감이 살아나요." },
  preppy: { label: "프레피 카디건룩", tip: "카디건 안에 셔츠 깃을 살짝 보이게 입어 보세요." },
  ameka: { label: "아메카지룩", tip: "카고·치노 팬츠에 가벼운 아우터로 편한 분위기를 만들어 보세요." },
  street: { label: "오버핏 스트릿룩", tip: "상의 볼륨이 크면 하의 길이를 정리해 균형을 맞춰 보세요." },
  gray: { label: "그레이 레이어드룩", tip: "그레이 니트에 흰 티를 레이어드하면 깔끔하고 부드러워요." },
};

function pickMaleCover(answers: Record<string, unknown>, answersRaw: string, previewRaw: string | null) {
  const total: Record<MaleLook, number> = { minimal: 0, work: 0, preppy: 0, ameka: 0, street: 0, gray: 0 };
  const add = (scores: MaleScores | undefined) => {
    for (const [look, score] of Object.entries(scores ?? {})) total[look as MaleLook] += score;
  };
  String(answers.preferredStyle ?? "")
    .split(",")
    .forEach((name) => add(MALE_PREFERRED[name.trim()]));
  add(MALE_MOOD[String(parse(previewRaw).recommendedMood ?? "")]);
  const text = `${answers.moodDirection ?? ""} ${answers.purpose ?? ""}`;
  for (const [word, scores] of MALE_KEYWORDS) if (text.includes(word)) add(scores);

  const [look] = (Object.keys(total) as MaleLook[]).sort((a, b) => total[b] - total[a]);
  if (total[look] === 0) return null;
  const seed = [...`${answersRaw}${previewRaw ?? ""}`].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return { src: `/coordi-look-male/${look}-${(seed % 4) + 1}.jpg`, look };
}

function parse(raw: string | null): Record<string, unknown> {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// Label and styling tip for each look, shown next to the free preview photo.
export const LOOK_INFO: Record<Look, { label: string; tip: string }> = {
  minimal: { label: "미니멀 시크", tip: "무채색으로 맞추고 가방 하나만 색을 넣어 보세요." },
  casual: { label: "꾸안꾸 캐주얼", tip: "짧은 아우터에 청바지, 머플러로 포인트를 주세요." },
  lovely: { label: "러블리 윈터", tip: "포근한 니트와 체크 스커트에 밝은 머플러를 더해 보세요." },
  office: { label: "오피스 여친", tip: "셔츠 깃을 살짝 꺼내고 가디건과 슬랙스로 정리해 보세요." },
  street: { label: "스트릿 와이드", tip: "위는 짧게, 아래는 넉넉하게 입으면 비율이 살아나요." },
  outer: { label: "무스탕 무드", tip: "무스탕에 데님처럼 질감이 다른 소재를 함께 입어 보세요." },
};

export function pickCoverImage(
  answersRaw: string | null,
  previewRaw: string | null,
  tier: string | undefined,
): string | null {
  return pickCover(answersRaw, previewRaw, tier)?.src ?? null;
}

export function pickCover(
  answersRaw: string | null,
  previewRaw: string | null,
  tier: string | undefined,
): { src: string; look: Look | MaleLook; male?: boolean } | null {
  if (tier === "hair" || tier === "makeup" || tier === "color") return null;
  const answers = parse(answersRaw);
  if (!answersRaw) return null;
  if (answers.gender === "남성" || tier === "male") {
    const male = pickMaleCover(answers, answersRaw, previewRaw);
    return male ? { ...male, male: true } : null;
  }

  const total: Record<Look, number> = {
    minimal: 0, casual: 0, lovely: 0, office: 0, street: 0, outer: 0,
  };
  const add = (scores: Scores | undefined) => {
    for (const [look, score] of Object.entries(scores ?? {})) total[look as Look] += score;
  };

  String(answers.preferredStyle ?? "")
    .split(",")
    .forEach((name) => add(PREFERRED[name.trim()]));
  add(MOOD[String(parse(previewRaw).recommendedMood ?? "")]);
  const text = `${answers.moodDirection ?? ""} ${answers.purpose ?? ""}`;
  for (const [word, scores] of KEYWORDS) if (text.includes(word)) add(scores);

  const [look] = (Object.keys(total) as Look[]).sort((a, b) => total[b] - total[a]);
  if (total[look] === 0) return null;

  // Same answers always give the same photo; different readers vary.
  const seed = [...`${answersRaw}${previewRaw ?? ""}`].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return { src: `/coordi-look/${look}-${COVERS[look][seed % COVERS[look].length]}.jpg`, look };
}
