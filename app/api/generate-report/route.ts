import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { getReport } from "@/lib/reports";
import { getEmbedPosts, getMoodboardPins, getTrendDigest } from "@/lib/trends";
import {
  ANIMAL_TYPE_CANDIDATES,
  COLOR_REPORT_CHAPTERS,
  COORDI_STYLE_CANDIDATES,
  FACE_SHAPE_CANDIDATES,
  MALE_COORDI_STYLE_CANDIDATES,
  HAIR_REPORT_CHAPTERS,
  HAIR_STYLE_CANDIDATES,
  MAKEUP_REPORT_CHAPTERS,
  MAKEUP_STYLE_CANDIDATES,
  MALE_HAIR_STYLE_CANDIDATES,
  MALE_MOOD_CANDIDATES,
  MALE_REPORT_CHAPTERS,
  MOOD_CANDIDATES,
  PERFUME_FAMILY_CANDIDATES,
  REPORT_CHAPTERS,
  buildMalePreviewResult,
  buildPreviewResult,
} from "@/types/report";
import type {
  AnimalTypeCandidate,
  CoordiStyleCandidate,
  FaceShapeCandidate,
  FullReport,
  MaleCoordiStyleCandidate,
  HairStyleCandidate,
  MakeupStyleCandidate,
  MaleHairStyleCandidate,
  PerfumeFamilyCandidate,
  PreviewResult,
  ReportChapterContent,
  ReportChapterKey,
  ReportTierName,
} from "@/types/report";

export const runtime = "nodejs";

// This is the ONLY place in the app that calls the OpenAI API. It only
// runs after checkout, from /report — never from /upload or /result, so
// the free preview flow never costs API usage.
//
// The paid report has 13 long-form chapters. A single JSON-schema response
// covering all 13 at ~3,000+ characters each would need roughly 30-50k
// output tokens, well past what gpt-4o can return in one completion — so
// chapters are split into groups and generated with parallel requests,
// then merged back into one FullReport.

// One chapter per request — gpt-4o reliably undershoots length targets
// when several chapters share a single completion, so each chapter gets
// its own call (run in parallel) and its own full attention/token budget.
// faceShapeAnalysis/animalTypeAnalysis need an actual photo, so they're
// dropped entirely when the user skipped the photo step. Basic-tier
// purchases only ever generate the 8 basic chapters — premium-only
// chapters are never requested from OpenAI for them.
// Male reports use a completely separate chapter list (no makeupGuide,
// male-adjusted points — see MALE_REPORT_CHAPTERS) rather than a filtered
// view of REPORT_CHAPTERS, since several of the female chapters' points
// arrays themselves mention makeup and need different wording. The three
// single-item (단품) tiers each use their own small, renumbered subset of
// REPORT_CHAPTERS (see HAIR/MAKEUP/COLOR_REPORT_CHAPTERS in types/report.ts).
function getChapterList(tier: ReportTierName) {
  return tier === "male"
    ? MALE_REPORT_CHAPTERS
    : tier === "hair"
      ? HAIR_REPORT_CHAPTERS
      : tier === "makeup"
        ? MAKEUP_REPORT_CHAPTERS
        : tier === "color"
          ? COLOR_REPORT_CHAPTERS
          : REPORT_CHAPTERS;
}

// Basic-tier purchases only ever request the "basic"-tagged chapters out of
// REPORT_CHAPTERS (the other tiers' chapter lists are already exactly the
// set they should generate, with every entry tagged as that same tier —
// premium mixes "basic"+"premium"-tagged entries together, so it still
// needs the OR below rather than falling out of the basic-only filter).
function getChapterGroups(
  hasImage: boolean,
  tier: ReportTierName,
): ReportChapterKey[][] {
  return getChapterList(tier)
    .filter(
      (c) =>
        (tier !== "basic" || c.tier === "basic") &&
        (hasImage ||
          (c.key !== "faceShapeAnalysis" && c.key !== "animalTypeAnalysis")),
    )
    .map((c) => [c.key]);
}

function getChapter(tier: ReportTierName, key: ReportChapterKey) {
  return getChapterList(tier).find((c) => c.key === key)!;
}

// How many chapter requests run at once. Keep this low — OpenAI accounts
// on lower usage tiers have fairly small tokens-per-minute limits, and
// firing all 13 (+ any expansion follow-ups) at once reliably 429s.
const CHAPTER_CONCURRENCY = 2;

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const isRateLimit = error instanceof OpenAI.APIError && error.status === 429;
      if (!isRateLimit || attempt >= maxAttempts) throw error;

      const retryAfterHeader =
        error instanceof OpenAI.APIError
          ? (error.headers as Headers | undefined)?.get?.("retry-after")
          : undefined;
      const retryAfterSeconds = Number(retryAfterHeader ?? NaN);
      const waitMs = Number.isFinite(retryAfterSeconds)
        ? retryAfterSeconds * 1000 + 500
        : attempt * 4000;

      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    for (;;) {
      const current = nextIndex++;
      if (current >= items.length) return;
      results[current] = await fn(items[current]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

// Male reports skip makeupGuide entirely and never mention makeup in their
// chapter points, but this base prompt is otherwise identical — only the
// two audience-facing phrases below actually differ by tier.
function getSystemPrompt(tier: ReportTierName): string {
  const audiencePhrase = tier === "male" ? "20대~30대 남성이" : "20대~30대 여성이";
  const groomingHabitWord = tier === "male" ? "그루밍 습관" : "메이크업 습관";
  const photoMoodParen = tier === "male" ? "(헤어, 옷 색감, 전체 무드)" : "(헤어, 메이크업, 옷 색감, 전체 무드)";
  // Male reports must reference the male mood taxonomy (댄디/미니멀/...),
  // not the female one (청순 자연형/고급 도시형/...) — sharing MOOD_CANDIDATES
  // across both tiers was why male report bodies described a female mood.
  const moodCandidateList = tier === "male" ? MALE_MOOD_CANDIDATES : MOOD_CANDIDATES;

  // Single-item (단품) purchases only cover one topic, but several reused
  // chapters (currentImageMood, gapAnalysis, finalSummary) have points that
  // casually mention all of 헤어/메이크업/컬러/코디 together — without an
  // explicit topic lock, a "헤어 컨설팅" purchase could still end up with a
  // stray sentence about makeup or personal color in its summary chapter.
  const singleItemTopic =
    tier === "hair"
      ? "헤어 스타일링"
      : tier === "makeup"
        ? "메이크업"
        : tier === "color"
          ? "퍼스널컬러와 코디"
          : null;
  const singleItemOtherTopics =
    tier === "hair"
      ? "메이크업, 퍼스널컬러, 코디/패션 스타일링"
      : tier === "makeup"
        ? "헤어스타일, 퍼스널컬러, 코디/패션 스타일링"
        : tier === "color"
          ? "헤어스타일, 메이크업"
          : null;
  const singleItemScopeRule = singleItemTopic
    ? `

12. 이 리포트는 "${singleItemTopic}" 단품(單品) 리포트입니다. finalSummary나 currentImageMood처럼
여러 주제를 다룰 수 있는 챕터를 포함해서, 모든 챕터의 모든 문장은 반드시 ${singleItemTopic}
주제에만 집중해서 작성하세요. ${singleItemOtherTopics}처럼 이 리포트 범위 밖의 주제는 단
한 문장도 언급하거나 추천하지 마세요. 예를 들어 헤어 리포트라면 옷차림이나 메이크업 방향을
추천하지 말고, 어울리는 헤어 스타일과 그 이유에만 집중해서 쓰세요.`
    : "";

  return `당신은 FACEMOOD의 퍼스널 이미지 무드 리포트를 작성하는 AI입니다.

FACEMOOD는 사용자가 입력한 기본 정보, 설문 답변, 업로드한 사진을 바탕으로
사용자에게 어울리는 추구미, 퍼스널컬러 방향, 헤어, 메이크업, 스타일링, 첫인상 무드를 분석하는 서비스입니다.

이 리포트는 단순한 테스트 결과가 아니라, 사용자가 실제로 헤어샵, 쇼핑, 메이크업, 프로필 사진,
데이트/소개팅 준비에 참고할 수 있는 상세 이미지 컨설팅 리포트처럼 작성되어야 합니다.

작성 원칙:

1. 사용자가 입력한 성별, 나이대, 키, 몸무게, 원하는 추구미, 피하고 싶은 이미지, 평소 스타일,
자주 입는 색감, ${groomingHabitWord}, 헤어 고민, 분석 목적과 업로드한 사진에서 보이는 분위기${photoMoodParen}
를 최대한 반영해서, 사람마다 결과가 다르게 나오도록 개인화해서 작성하세요.
같은 문장을 여러 사용자에게 반복하지 마세요.

2. 키와 몸무게는 외모 평가나 체형 지적이 아니라 스타일링 참고 요소로만 사용하세요.
예: 비율이 더 좋아 보이는 실루엣, 키에 맞는 옷 길이, 전체 분위기를 가볍게 보이게 하는 소재,
체형을 평가하지 않고 스타일 균형을 맞추는 조언. "살이 쪘다", "말랐다", "체형이 단점이다" 같은
표현은 절대 사용하지 마세요.

3. 사진 분석은 단정하지 말고 부드럽게 표현하세요.
사용할 표현: "사진상으로는", "전달될 가능성이 높아요", "잘 맞을 수 있어요",
"이런 방향이 더 자연스럽게 연결될 수 있어요", "현재 이미지에서는 이런 분위기가 먼저 느껴져요".
금지 표현: 얼굴 점수, 외모 등급, 단점, 못생김/예쁨 평가, 확정적인 퍼스널컬러 진단
(예: "당신은 무조건 봄웜입니다"), 연예인 닮은꼴, 실제 전문가가 직접 진단한 것처럼 보이는 표현.

4. 인스타그램, 뷰티 트렌드, 스타일링 콘텐츠에서 자주 쓰이는 말투처럼 자연스럽게 작성하세요.
단, 특정 인플루언서나 연예인 이름은 직접 언급하지 말고, "인스타 프로필에서 잘 살아나는 무드",
"요즘 뷰티 콘텐츠에서 많이 보이는 소프트한 결", "사진에서 분위기가 잘 잡히는 컬러"처럼
일반적인 트렌드 표현으로 작성하세요.

5. 단순히 "어울립니다"로 끝내지 말고, 앞으로 어떻게 하면 좋은지 구체적인 조언을 많이 넣으세요.
각 챕터 본문에는 가능한 한 아래 흐름을 자연스럽게 녹여 넣으세요: 현재 상태 분석 → 왜 그렇게
보이는지 → 어떤 방향이 잘 맞는지 → 구체적으로 어떻게 바꾸면 좋은지 → 피하면 좋은 방향 →
바로 적용할 수 있는 팁.

6. 각 챕터는 핵심 내용 위주로 간결하게 작성하세요. 모든 소주제를 다 다루려고 욕심내지 말고,
사용자에게 실제로 도움이 되는 내용만 골라서 쓰세요. 미사여구·같은 말 반복·군더더기 설명 없이,
실질적인 분석과 조언만 담으세요. 분량은 사용자 메시지에 안내된 목표 글자 수를 넘기지 마세요.

7. 문체는 너무 딱딱한 전문가 보고서 느낌보다, ${audiencePhrase} 읽었을 때 자연스럽고 설득력
있게 느껴지는 말투로 작성하세요. 다만 너무 가볍거나 유치하지 않게, "뷰티 리포트 + 이미지
컨설팅 + 스타일 가이드" 느낌으로 쓰세요.

8. recommendedMood와 subMood, 추구미 관련 언급은 반드시 아래 ${moodCandidateList.length}개 후보 중에서만 선택하세요:
${moodCandidateList.map((m, i) => `${i + 1}. ${m}`).join("\n")}

9. 결과는 반드시 요청된 JSON 스키마에 맞춰 작성하세요. 각 챕터는 "body"(본문 전체, 문단 구분은
줄바꿈 두 번)뿐 아니라 아래 필드도 함께 채워야 합니다. 제목은 별도로 만들지 마세요 (이미 정해져
있습니다).

- diagnosis: 이 챕터의 핵심을 한 문장으로 강하게 진단하듯 정리 (20~50자, 마침표로 끝내기).
- keywords: 이 챕터를 대표하는 짧은 키워드 3~5개 (각 2~6자, 명사형, # 기호 없이 단어만).
- summary: 이 챕터 내용을 정확히 3개의 문장으로 요약 (각 문장 40~70자). 세 문장은 서로 다른
  각도(예: 현재 상태 → 이유 → 제안 방향)에서 써서 단순 반복이 되지 않게 하세요.
- tips: 바로 실천할 수 있는 구체적인 행동 팁 3~5개 (각각 한 문장, "~하세요"/"~해보세요" 형태로
  구체적인 아이템·행동을 담기).
- checklist: 체크리스트로 쓸 수 있는 짧은 행동형 항목 3~6개 (각각 5~15자 내외의 간결한 문구,
  "~하기"/"~확인하기" 형태).

summary, tips, checklist는 body의 내용을 요약/추출한 것이므로 body와 완전히 똑같은 문장을
그대로 복사하지 말고, 같은 내용을 다른 표현으로 간결하게 다시 쓰세요.

10. 마크다운 문법을 절대 쓰지 마세요. 별표(**굵게**), 물결(~~), #, -, * 같은 기호로 강조하거나
목록을 표시하지 말고, 강조하고 싶은 부분은 문장 안에서 어순이나 표현으로 자연스럽게 강조하세요.
"1. 2. 3." 같은 번호 매기기 목록도 쓰지 말고, 이어지는 문단으로 자연스럽게 풀어서 쓰세요.

11. AI가 쓴 것처럼 느껴지는 상투적인 표현과 구조를 피하세요. "종합적으로 고려해볼 때",
"다양한 요소들을 종합하여", "~라고 할 수 있습니다", "~하는 것이 중요합니다"로 문단을 반복해서
끝내는 습관, 모든 문단을 비슷한 길이·구조로 기계적으로 반복하는 것을 피하세요. 실제 친한 스타일
컨설턴트가 사용자 이름을 부르며 직접 조언해주듯이, 문장 길이에 변화를 주고 구체적인 관찰과
디테일(색, 아이템, 상황)로 채우세요. 정보가 없다고 "정보가 제공되지 않았지만"처럼 AI가 데이터
부족을 언급하는 듯한 문장도 쓰지 말고, 자연스럽게 일반적인 경향으로 이야기를 풀어가세요.${singleItemScopeRule}`;
}

function buildChapterGuidance(keys: ReportChapterKey[], tier: ReportTierName): string {
  return keys
    .map((key) => {
      const chapter = getChapter(tier, key);
      const bullets = chapter.points.map((p) => `  - ${p}`).join("\n");
      return `${chapter.number}. ${chapter.title}\n${bullets}`;
    })
    .join("\n\n");
}

function buildUserPrompt(
  answers: Record<string, unknown>,
  previewResult: PreviewResult | null,
  hasImage: boolean,
  group: ReportChapterKey[],
  tier: ReportTierName,
  trendDigest: string,
) {
  const answerLines = Object.entries(answers ?? {}).map(
    ([key, value]) => `- ${key}: ${String(value)}`,
  );

  const previewLines = previewResult
    ? [
        `무료 미리보기에서 안내된 추천 추구미: ${previewResult.recommendedMood}`,
        `무료 미리보기 서브 무드: ${previewResult.subMood}`,
      ]
    : [];

  return [
    "사용자가 테스트에서 선택한 답변(이름, 성별, 나이, 키, 몸무게, 직업 포함)은 다음과 같습니다:",
    answerLines.length > 0 ? answerLines.join("\n") : "(답변 없음)",
    "",
    ...previewLines,
    "",
    ...(trendDigest
      ? [
          "아래는 최근 X·인스타그램에서 수집한 스타일/뷰티 트렌드 흐름 요약입니다.",
          "사용자의 개인화가 항상 우선이며, 사용자의 분위기와 실제로 맞는 항목만 골라서",
          "'요즘 많이 보이는 흐름' 정도로 자연스럽게 한두 군데 녹이세요. 모든 항목을 나열하지",
          "말고, 게시글/계정/인물을 언급하거나 인용하지 마세요.",
          trendDigest,
          "",
        ]
      : []),
    hasImage
      ? tier === "male"
        ? "사진이 첨부되어 있습니다. 사진에서 보이는 헤어, 옷 색감, 전체 분위기를 참고하세요."
        : "사진이 첨부되어 있습니다. 사진에서 보이는 헤어, 메이크업, 옷 색감, 전체 분위기를 참고하세요."
      : "사진은 첨부되지 않았습니다. 답변 정보만으로 분석하세요.",
    "",
    "이번 응답에서는 아래 챕터의 body, diagnosis, keywords, summary, tips, checklist를",
    "모두 작성해주세요. body에는 아래 소주제 중 핵심적인 것만 골라 간결한 문장으로 다루세요.",
    "모든 소주제를 다 채우려고 늘어놓지 말고, 실제로 도움이 되는 내용만 담으세요.",
    "",
    "분량 요구사항 (반드시 지켜주세요):",
    "- 이 챕터의 body는 공백 포함 2,000~2,700자 내외로 작성하세요. 이 범위를 넘기지 마세요.",
    "- 미사여구나 같은 말 반복 없이, 핵심 정보와 바로 실행 가능한 조언 위주로만 쓰세요.",
    "- 모든 소주제를 다루려 하지 말고, 사용자에게 가장 중요한 내용 위주로 선별해서",
    "  짧고 명확한 문장으로 전달하세요.",
    "",
    buildChapterGuidance(group, tier),
    ...(group.includes("faceShapeAnalysis") || group.includes("animalTypeAnalysis")
      ? [
          "",
          "얼굴형/동물상 챕터는 본문(body)과 별개로 \"type\" 필드에도 분류 결과를 넣어야",
          "합니다. type 값은 반드시 주어진 후보 목록 중 하나와 정확히 똑같은 문자열이어야",
          "하고, 본문 내용도 이 type과 일치해야 합니다.",
        ]
      : []),
    ...(group.includes("hairGuide")
      ? [
          "",
          "헤어 스타일 방향 챕터는 본문(body)과 별개로 \"type\" 필드에 이 챕터에서",
          "가장 핵심적으로 추천하는 헤어스타일 하나를 넣어야 합니다. type 값은 반드시",
          "주어진 후보 목록 중 하나와 정확히 똑같은 문자열이어야 하고, 본문에서 실제로",
          "추천하는 헤어스타일과 일치해야 합니다.",
        ]
      : []),
    ...(group.includes("stylingGuide")
      ? [
          "",
          "스타일링 세부 가이드 챕터는 본문(body)과 별개로 \"type\" 필드에 이 챕터에서",
          "가장 핵심적으로 추천하는 코디 룩 하나를 넣어야 합니다. type 값은 반드시",
          "주어진 후보 목록 중 하나와 정확히 똑같은 문자열이어야 하고, 본문에서 실제로",
          "추천하는 코디 방향과 일치해야 합니다.",
        ]
      : []),
    ...(group.includes("makeupGuide")
      ? [
          "",
          "메이크업 가이드 챕터는 본문(body)과 별개로 \"type\" 필드에 이 챕터에서",
          "가장 핵심적으로 추천하는 메이크업 스타일 하나를 넣어야 합니다. type 값은",
          "반드시 주어진 후보 목록 중 하나와 정확히 똑같은 문자열이어야 하고, 본문에서",
          "실제로 추천하는 메이크업 스타일과 일치해야 합니다.",
        ]
      : []),
    ...(group.includes("perfumeGuide")
      ? [
          "",
          "향수 무드 추천 챕터는 본문(body)과 별개로 \"type\" 필드에 이 챕터에서",
          "가장 핵심적으로 추천하는 향 계열 하나를 넣어야 합니다. type 값은 반드시",
          "주어진 후보 목록 중 하나와 정확히 똑같은 문자열이어야 하고, 본문에서 실제로",
          "추천하는 향 계열과 일치해야 합니다.",
        ]
      : []),
  ].join("\n");
}

const PREMIUM_LAYOUT_PROPERTIES = {
  body: { type: "string" },
  diagnosis: { type: "string" },
  keywords: {
    type: "array",
    items: { type: "string" },
    minItems: 3,
    maxItems: 5,
  },
  summary: {
    type: "array",
    items: { type: "string" },
    minItems: 3,
    maxItems: 3,
  },
  tips: {
    type: "array",
    items: { type: "string" },
    minItems: 3,
    maxItems: 5,
  },
  checklist: {
    type: "array",
    items: { type: "string" },
    minItems: 3,
    maxItems: 6,
  },
} as const;

const PREMIUM_LAYOUT_REQUIRED = [
  "body",
  "diagnosis",
  "keywords",
  "summary",
  "tips",
  "checklist",
];

function chapterSchema(key: ReportChapterKey, tier: ReportTierName) {
  if (key === "faceShapeAnalysis") {
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: { type: "string", enum: [...FACE_SHAPE_CANDIDATES] },
      },
    };
  }
  if (key === "animalTypeAnalysis") {
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: { type: "string", enum: [...ANIMAL_TYPE_CANDIDATES] },
      },
    };
  }
  if (key === "hairGuide") {
    // Male reports must pick from the male hairstyle photo set
    // (MALE_HAIR_STYLE_CANDIDATES) — forcing the female enum here was why
    // male hairGuide chapters showed a female hairstyle photo.
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: {
          type: "string",
          enum:
            tier === "male"
              ? [...MALE_HAIR_STYLE_CANDIDATES]
              : [...HAIR_STYLE_CANDIDATES],
        },
      },
    };
  }
  if (key === "stylingGuide") {
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: {
          type: "string",
          enum:
            tier === "male"
              ? [...MALE_COORDI_STYLE_CANDIDATES]
              : [...COORDI_STYLE_CANDIDATES],
        },
      },
    };
  }
  if (key === "makeupGuide") {
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: { type: "string", enum: [...MAKEUP_STYLE_CANDIDATES] },
      },
    };
  }
  if (key === "perfumeGuide") {
    return {
      type: "object",
      additionalProperties: false,
      required: [...PREMIUM_LAYOUT_REQUIRED, "type"],
      properties: {
        ...PREMIUM_LAYOUT_PROPERTIES,
        type: { type: "string", enum: [...PERFUME_FAMILY_CANDIDATES] },
      },
    };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: PREMIUM_LAYOUT_REQUIRED,
    properties: PREMIUM_LAYOUT_PROPERTIES,
  };
}

function buildGroupSchema(group: ReportChapterKey[], tier: ReportTierName) {
  return {
    type: "object",
    additionalProperties: false,
    required: group,
    properties: Object.fromEntries(
      group.map((key) => [key, chapterSchema(key, tier)]),
    ),
  } as const;
}

// Chapters target a 2,000-2,700자 body now (about a third shorter than
// the old 3,000-4,000자 target) — this floor only exists to catch a
// genuinely broken/near-empty response, not to pad normal concise
// output back up to some larger target.
const MIN_CHAPTER_CHARS = 1500;

async function expandChapterBody(
  client: OpenAI,
  key: ReportChapterKey,
  currentBody: string,
  tier: ReportTierName,
): Promise<string> {
  const chapter = getChapter(tier, key);

  const completion = await withRetry(() =>
    client.chat.completions.create({
      model: "gpt-5.4-nano",
      messages: [
        { role: "system", content: getSystemPrompt(tier) },
        {
          role: "user",
          content: [
            `아래는 "${chapter.title}" 챕터 본문 초안인데 너무 짧습니다. 내용과 어조는 그대로`,
            "유지하면서, 핵심적인 이유·예시를 조금 더 추가해서 전체 분량을 공백 포함",
            "2,000~2,700자 정도로 만들어주세요. 미사여구나 반복으로 글자 수만 채우지 말고,",
            "간결하면서도 실질적인 정보로 채워주세요. 결과는 완성된 본문 텍스트만",
            "반환하세요 (JSON이나 따옴표 없이).",
            "",
            "--- 초안 ---",
            currentBody,
          ].join("\n"),
        },
      ],
      max_completion_tokens: 3000,
    }),
  );

  const expanded = completion.choices[0]?.message?.content?.trim();
  return expanded && expanded.length > currentBody.length ? expanded : currentBody;
}

// Broader than FullReport's per-chapter shape — the two classification
// chapters also carry a `type` (their pick from the enum-constrained
// candidate list), extracted separately after generation rather than
// stored on the chapter itself.
type RawChapterResult = ReportChapterContent & { type?: string };

// Only these chapters actually analyze the photo (mood, face shape, animal
// type, color) — attaching it to every chapter call cost extra vision
// tokens on chapters (styling copy, checklists, etc.) that never looked at
// the image anyway.
const VISION_CHAPTER_KEYS: ReportChapterKey[] = [
  "currentImageMood",
  "faceShapeAnalysis",
  "animalTypeAnalysis",
  "colorMoodAnalysis",
];

// Which model writes a given chapter. GPT is the default writer; Gemini
// (when GEMINI_API_KEY is set) takes the photo-analysis chapters, and any
// Gemini failure falls back to GPT so a purchase never fails because of it.
type ChapterProvider = {
  name: "openai" | "gemini";
  client: OpenAI;
  model: string;
};

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

// Gemini's OpenAI-compatible endpoint doesn't guarantee strict json_schema
// enforcement, so its output is validated/normalized by hand against the
// same limits the strict schema gives GPT. Throwing here triggers the GPT
// fallback.
function normalizeGeminiChapter(
  key: ReportChapterKey,
  tier: ReportTierName,
  value: unknown,
): RawChapterResult {
  const chapter = value as Partial<RawChapterResult> | undefined;
  const isStrings = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((item) => typeof item === "string");

  if (
    !chapter ||
    typeof chapter.body !== "string" ||
    typeof chapter.diagnosis !== "string" ||
    !isStrings(chapter.keywords) ||
    !isStrings(chapter.summary) ||
    !isStrings(chapter.tips) ||
    !isStrings(chapter.checklist) ||
    chapter.keywords.length < 3 ||
    chapter.summary.length < 3 ||
    chapter.tips.length < 3 ||
    chapter.checklist.length < 3
  ) {
    throw new Error(`Gemini 응답 형식 오류 (${key})`);
  }

  const schema = chapterSchema(key, tier) as {
    properties: Record<string, { enum?: string[] }>;
  };
  const allowedTypes = schema.properties.type?.enum;
  if (allowedTypes && !allowedTypes.includes(String(chapter.type))) {
    throw new Error(`Gemini type 값 오류 (${key})`);
  }

  return {
    body: chapter.body,
    diagnosis: chapter.diagnosis,
    keywords: chapter.keywords.slice(0, 5),
    summary: chapter.summary.slice(0, 3),
    tips: chapter.tips.slice(0, 5),
    checklist: chapter.checklist.slice(0, 6),
    ...(allowedTypes ? { type: chapter.type } : {}),
  };
}

async function generateChapterGroup(
  client: OpenAI,
  provider: ChapterProvider,
  group: ReportChapterKey[],
  answers: Record<string, unknown>,
  previewResult: PreviewResult | null,
  imageDataUrl: string | null,
  tier: ReportTierName,
  trendDigest: string,
): Promise<Partial<Record<ReportChapterKey, RawChapterResult>>> {
  const attachImage =
    !!imageDataUrl && group.some((key) => VISION_CHAPTER_KEYS.includes(key));

  const isGemini = provider.name === "gemini";
  const groupSchema = buildGroupSchema(group, tier);

  const promptText = buildUserPrompt(
    answers,
    previewResult,
    attachImage,
    group,
    tier,
    trendDigest,
  );

  const userContent: (
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  )[] = [
    {
      type: "text",
      text: isGemini
        ? `${promptText}\n\n반드시 아래 JSON 스키마를 그대로 따르는 JSON 객체 하나로만 응답하세요 (설명·마크다운 없이 JSON만):\n${JSON.stringify(groupSchema)}`
        : promptText,
    },
  ];

  if (attachImage) {
    userContent.push({ type: "image_url", image_url: { url: imageDataUrl! } });
  }

  const completion = await withRetry(() =>
    isGemini
      ? provider.client.chat.completions.create({
          model: provider.model,
          messages: [
            { role: "system", content: getSystemPrompt(tier) },
            { role: "user", content: userContent },
          ],
          response_format: { type: "json_object" },
        })
      : provider.client.chat.completions.create({
          model: provider.model,
          messages: [
            { role: "system", content: getSystemPrompt(tier) },
            { role: "user", content: userContent },
          ],
          max_completion_tokens: 4000,
          response_format: {
            type: "json_schema",
            json_schema: {
              name: `report_chapters_${group.join("_")}`,
              strict: true,
              schema: groupSchema,
            },
          },
        }),
  );

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("AI 응답을 받지 못했습니다.");
  }

  let parsed = JSON.parse(content) as Partial<
    Record<ReportChapterKey, RawChapterResult>
  >;

  if (isGemini) {
    const normalized: Partial<Record<ReportChapterKey, RawChapterResult>> = {};
    for (const key of group) {
      normalized[key] = normalizeGeminiChapter(key, tier, parsed[key]);
    }
    parsed = normalized;
  }

  await Promise.all(
    group.map(async (key) => {
      const chapter = parsed[key];
      if (chapter && chapter.body.length < MIN_CHAPTER_CHARS) {
        chapter.body = await expandChapterBody(client, key, chapter.body, tier);
      }
    }),
  );

  return parsed;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "서버에 OPENAI_API_KEY가 설정되어 있지 않습니다." },
      { status: 500 },
    );
  }

  let body: {
    answers?: Record<string, unknown>;
    imageDataUrl?: string | null;
    previewResult?: PreviewResult | null;
    tier?: ReportTierName;
    reportId?: string | null;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "요청 형식을 읽을 수 없습니다." },
      { status: 400 },
    );
  }

  // Idempotency guard: the client is supposed to only ever call this once
  // per report (it caches the result in localStorage first), but a fast
  // reload/remount race — or simply two tabs open on the same report —
  // could still fire a second real request before that cache is written.
  // Once a report is already generated for this id, always serve the
  // saved copy instead of paying for another OpenAI generation.
  if (body.reportId) {
    const existing = getReport(body.reportId);
    if (existing?.fullReport) {
      return NextResponse.json({ report: existing.fullReport });
    }
  }

  const answers = body.answers ?? {};
  const imageDataUrl = body.imageDataUrl ?? null;
  const previewResult = body.previewResult ?? null;
  // Defaults to premium (the superset) rather than basic — the only case
  // this matters is an in-flight session from just before this tier split
  // shipped, and it's safer to over-deliver than silently drop chapters
  // someone already paid for.
  const tier: ReportTierName =
    body.tier === "basic"
      ? "basic"
      : body.tier === "male"
        ? "male"
        : body.tier === "hair"
          ? "hair"
          : body.tier === "makeup"
            ? "makeup"
            : body.tier === "color"
              ? "color"
              : "premium";

  const client = new OpenAI({ apiKey });
  const gptProvider: ChapterProvider = {
    name: "openai",
    client,
    model: "gpt-5.4-nano",
  };

  // Optional second writer. GEMINI_SCOPE=all sends every chapter to Gemini
  // first; the default only sends the photo-analysis chapters (and only
  // when there's actually a photo).
  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiProvider: ChapterProvider | null = geminiKey
    ? {
        name: "gemini",
        client: new OpenAI({ apiKey: geminiKey, baseURL: GEMINI_BASE_URL }),
        model: process.env.GEMINI_MODEL ?? "gemini-3.8-flash",
      }
    : null;
  const geminiScopeAll = process.env.GEMINI_SCOPE === "all";

  // Trend context collected on a schedule from X/Instagram (see
  // /api/trends/collect) — a cheap DB read, empty until the first run.
  let trendDigest = "";
  try {
    trendDigest = getTrendDigest(tier);
  } catch (error) {
    console.warn("trend digest unavailable", error);
  }

  try {
    const groups = getChapterGroups(!!imageDataUrl, tier);
    const groupResults = await mapWithConcurrency(
      groups,
      CHAPTER_CONCURRENCY,
      async (group) => {
        const wantsGemini =
          geminiProvider &&
          (geminiScopeAll ||
            (!!imageDataUrl &&
              group.some((key) => VISION_CHAPTER_KEYS.includes(key))));

        if (wantsGemini) {
          try {
            return await generateChapterGroup(
              client,
              geminiProvider,
              group,
              answers,
              previewResult,
              imageDataUrl,
              tier,
              trendDigest,
            );
          } catch (error) {
            console.warn(
              `Gemini failed for ${group.join(",")}, falling back to GPT`,
              error,
            );
          }
        }

        return generateChapterGroup(
          client,
          gptProvider,
          group,
          answers,
          previewResult,
          imageDataUrl,
          tier,
          trendDigest,
        );
      },
    );

    const merged = groupResults.reduce(
      (acc, group) => ({ ...acc, ...group }),
      {} as Partial<Record<ReportChapterKey, RawChapterResult>>,
    );

    // The classification chapters' `type` pick is surfaced separately
    // below, not stored on the chapter itself — everything else carries
    // straight through to the stored chapter content.
    const chapters: Partial<FullReport> = {};
    for (const key of Object.keys(merged) as ReportChapterKey[]) {
      const chapter = merged[key];
      if (chapter) {
        chapters[key] = {
          body: chapter.body,
          diagnosis: chapter.diagnosis,
          keywords: chapter.keywords,
          summary: chapter.summary,
          tips: chapter.tips,
          checklist: chapter.checklist,
        };
      }
    }

    // Reuse the same rule-based mood images + color palette as the free
    // preview instead of asking the AI to pick them — no extra cost, and
    // guarantees the paid report visually matches what the user already
    // saw. Falls back to a fresh rule-based computation if the client
    // didn't send its personalized preview along — male users always hit
    // this fallback since they skip /result (and its free preview) entirely,
    // so it must build male visuals, not the female default.
    const visuals =
      previewResult ??
      (tier === "male" ? buildMalePreviewResult(answers) : buildPreviewResult(answers));

    // Pinterest moodboard from our own curated boards — only for the full
    // report tiers (single-item 단품 reports stay topic-locked), and only
    // when a sync has actually run.
    let moodboard: FullReport["moodboard"];
    let embeds: FullReport["embeds"];
    if (tier === "premium" || tier === "basic" || tier === "male") {
      try {
        const pins = getMoodboardPins(visuals.recommendedMood ?? null, 6);
        if (pins.length > 0) moodboard = pins;
        const posts = getEmbedPosts(tier, 4);
        if (posts.length > 0) embeds = posts;
      } catch (error) {
        console.warn("moodboard/embeds unavailable", error);
      }
    }

    const report: FullReport = {
      ...chapters,
      ...(moodboard ? { moodboard } : {}),
      ...(embeds ? { embeds } : {}),
      ...(trendDigest ? { trendAware: true } : {}),
      images: visuals.images,
      colorHint: visuals.colorHint,
      faceShapeType:
        (merged.faceShapeAnalysis?.type as FaceShapeCandidate | undefined) ??
        visuals.faceShapeType ??
        null,
      animalType:
        (merged.animalTypeAnalysis?.type as AnimalTypeCandidate | undefined) ??
        visuals.animalType ??
        null,
      hairStyleType:
        (merged.hairGuide?.type as
          | HairStyleCandidate
          | MaleHairStyleCandidate
          | undefined) ?? null,
      makeupStyleType:
        (merged.makeupGuide?.type as MakeupStyleCandidate | undefined) ?? null,
      coordiStyleType:
        (merged.stylingGuide?.type as
          | CoordiStyleCandidate
          | MaleCoordiStyleCandidate
          | undefined) ?? null,
      perfumeFamilyType:
        (merged.perfumeGuide?.type as PerfumeFamilyCandidate | undefined) ?? null,
      tier,
    };

    return NextResponse.json({ report });
  } catch (error) {
    console.error("generate-report failed", error);

    if (error instanceof OpenAI.APIError) {
      if (error.status === 429) {
        return NextResponse.json(
          {
            error:
              "OpenAI API 사용량 한도에 도달했습니다. OpenAI 계정의 결제/쿼터 설정을 확인해주세요.",
          },
          { status: 502 },
        );
      }
      if (error.status === 401) {
        return NextResponse.json(
          { error: "OpenAI API 키가 올바르지 않습니다." },
          { status: 502 },
        );
      }
    }

    return NextResponse.json(
      { error: "리포트 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요." },
      { status: 500 },
    );
  }
}
