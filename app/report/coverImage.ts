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

function parse(raw: string | null): Record<string, unknown> {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function pickCoverImage(
  answersRaw: string | null,
  previewRaw: string | null,
  tier: string | undefined,
): string | null {
  if (tier === "male" || tier === "hair" || tier === "makeup" || tier === "color") return null;
  const answers = parse(answersRaw);
  if (!answersRaw || answers.gender === "남성") return null;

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
  return `/coordi-look/${look}-${COVERS[look][seed % COVERS[look].length]}.jpg`;
}
