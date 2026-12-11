import { replaceTrendItems } from "@/lib/trends";
import type {
  CollectResult,
  TrendCategory,
  TrendGender,
  TrendItemInput,
} from "@/lib/trends";

// X has no public read API we can use directly — Grok's built-in x_search
// tool (xAI Responses API) reads X for us and returns a synthesized summary.
// We only ask for aggregate trend summaries, never individual posts/accounts.

const CATEGORIES: TrendCategory[] = [
  "hair",
  "makeup",
  "fashion",
  "color",
  "general",
];
const GENDERS: TrendGender[] = ["female", "male", "all"];

type RawItem = {
  category?: string;
  gender?: string;
  title?: string;
  text?: string;
  keywords?: unknown;
};

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function extractResponseText(data: unknown): string {
  const body = data as {
    output_text?: unknown;
    output?: {
      type?: string;
      content?: { type?: string; text?: unknown }[];
    }[];
  };
  if (typeof body.output_text === "string") return body.output_text;

  const parts: string[] = [];
  for (const item of body.output ?? []) {
    if (item.type !== "message") continue;
    for (const content of item.content ?? []) {
      if (content.type === "output_text" && typeof content.text === "string") {
        parts.push(content.text);
      }
    }
  }
  return parts.join("\n");
}

type RawPost = { category?: string; gender?: string; url?: string };

const POST_URL_PATTERN = /^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+$/;

// Grok can hallucinate links, so every candidate is checked against X's
// public oEmbed endpoint: it must resolve (the post exists and is public)
// and its embed HTML must carry a pic.twitter.com link (the post has a
// photo). Only verified posts are kept — and only the URL is stored; the
// report shows them through X's own embed.
async function verifyPostUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(
      `https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) return false;
    const data = (await response.json()) as { html?: string };
    return typeof data.html === "string" && data.html.includes("pic.twitter.com");
  } catch {
    return false;
  }
}

async function parsePosts(text: string): Promise<TrendItemInput[]> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return [];

  let parsed: { posts?: RawPost[] };
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }

  const seen = new Set<string>();
  const posts: TrendItemInput[] = [];
  for (const raw of (parsed.posts ?? []).slice(0, 12)) {
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!POST_URL_PATTERN.test(url) || seen.has(url)) continue;
    seen.add(url);
    if (!(await verifyPostUrl(url))) continue;
    posts.push({
      category: CATEGORIES.includes(raw.category as TrendCategory)
        ? (raw.category as TrendCategory)
        : "fashion",
      gender: GENDERS.includes(raw.gender as TrendGender)
        ? (raw.gender as TrendGender)
        : "all",
      url,
    });
    if (posts.length >= 8) break;
  }
  return posts;
}

function parseItems(text: string): TrendItemInput[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return [];

  let parsed: { items?: RawItem[] };
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }

  const items: TrendItemInput[] = [];
  for (const raw of parsed.items ?? []) {
    if (typeof raw.text !== "string" || raw.text.trim().length === 0) continue;
    items.push({
      category: CATEGORIES.includes(raw.category as TrendCategory)
        ? (raw.category as TrendCategory)
        : "general",
      gender: GENDERS.includes(raw.gender as TrendGender)
        ? (raw.gender as TrendGender)
        : "all",
      title: typeof raw.title === "string" ? raw.title.trim() : null,
      text: raw.text.trim().slice(0, 300),
      keywords: Array.isArray(raw.keywords)
        ? raw.keywords
            .filter((k): k is string => typeof k === "string")
            .slice(0, 6)
        : [],
    });
  }
  return items;
}

export async function collectXTrends(): Promise<CollectResult> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    return {
      source: "x",
      status: "skipped",
      count: 0,
      message: "XAI_API_KEY가 설정되지 않았습니다.",
    };
  }

  const model = process.env.XAI_MODEL ?? "grok-4.7";
  const to = new Date();
  const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);

  const prompt = [
    "X(트위터)에서 최근 7일간 한국어 사용자들이 많이 이야기하는 패션·뷰티 스타일 트렌드를 조사해서,",
    "여성·남성 이미지 컨설팅 리포트에 참고할 수 있는 트렌드 요약 8~12개로 정리해주세요.",
    "",
    "규칙:",
    "- 특정 게시글을 그대로 인용하지 말고, 여러 게시글에서 반복되는 흐름을 요약하세요.",
    "- 계정명, 인플루언서, 연예인, 브랜드 홍보 계정은 언급하지 마세요.",
    "- 외모 평가나 신체 비하 내용은 제외하세요.",
    "- 각 항목 text는 한두 문장(150자 이내)으로 쓰세요.",
    "",
    "또한 위 트렌드를 잘 보여주는, 실제로 존재하는 인기 게시물 중 사진(착장·헤어·메이크업)이 포함된",
    "게시물을 최대 8개 posts에 넣어주세요. url은 정확한 형식(https://x.com/계정/status/숫자)이어야 하고,",
    "확신할 수 없는 링크는 절대 지어내지 말고 빼세요. 없으면 posts는 빈 배열로 두세요.",
    "광고·성적/선정적 게시물, 특정인을 조롱하거나 외모를 평가하는 게시물은 제외하세요.",
    "",
    "반드시 아래 JSON 형식으로만 응답하세요 (설명, 마크다운 없이 JSON만):",
    '{"items":[{"category":"hair|makeup|fashion|color|general","gender":"female|male|all","title":"짧은 제목","text":"트렌드 요약","keywords":["키워드1","키워드2"]}],"posts":[{"category":"hair|makeup|fashion|color|general","gender":"female|male|all","url":"https://x.com/계정/status/숫자"}]}',
  ].join("\n");

  try {
    const response = await fetch("https://api.x.ai/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        input: [{ role: "user", content: prompt }],
        tools: [
          {
            type: "x_search",
            from_date: formatDate(from),
            to_date: formatDate(to),
          },
        ],
      }),
      signal: AbortSignal.timeout(180_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        source: "x",
        status: "error",
        count: 0,
        message: `xAI 응답 오류 ${response.status}: ${detail.slice(0, 200)}`,
      };
    }

    const responseText = extractResponseText(await response.json());
    const items = parseItems(responseText);
    if (items.length > 0) {
      items.push(...(await parsePosts(responseText)));
    }
    if (items.length === 0) {
      return {
        source: "x",
        status: "error",
        count: 0,
        message: "Grok 응답에서 트렌드 항목을 읽지 못했습니다.",
      };
    }

    return { source: "x", status: "ok", count: replaceTrendItems("x", items) };
  } catch (error) {
    return {
      source: "x",
      status: "error",
      count: 0,
      message: error instanceof Error ? error.message : "알 수 없는 오류",
    };
  }
}
