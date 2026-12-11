import { replaceTrendItems } from "@/lib/trends";
import type { CollectResult, TrendCategory, TrendItemInput } from "@/lib/trends";

// Uses Instagram's official Graph API hashtag search (requires an Instagram
// Business/Creator account linked to a Facebook Page, plus the "Instagram
// Public Content Access" feature approved for the app). We only derive
// aggregate signals — which hashtags are used together with each tracked
// hashtag — and never store captions, usernames, or media.

const DEFAULT_HASHTAGS = [
  "ootd",
  "데일리룩",
  "남자코디",
  "여자코디",
  "헤어스타일",
  "메이크업",
  "퍼스널컬러",
];

function categoryFor(hashtag: string): TrendCategory {
  const tag = hashtag.toLowerCase();
  if (/헤어|hair|펌|앞머리/.test(tag)) return "hair";
  if (/메이크업|makeup|뷰티|beauty|립|아이섀도/.test(tag)) return "makeup";
  if (/퍼스널컬러|personalcolor|컬러/.test(tag)) return "color";
  if (/ootd|룩|코디|패션|fashion|style/.test(tag)) return "fashion";
  return "general";
}

function genderFor(hashtag: string): "female" | "male" | "all" {
  if (/남자|남성|men|male/i.test(hashtag)) return "male";
  if (/여자|여성|women|female/i.test(hashtag)) return "female";
  return "all";
}

type GraphList<T> = { data?: T[]; error?: { message?: string } };

export async function collectInstagramTrends(): Promise<CollectResult> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  const userId = process.env.INSTAGRAM_USER_ID;
  if (!token || !userId) {
    return {
      source: "instagram",
      status: "skipped",
      count: 0,
      message: "INSTAGRAM_ACCESS_TOKEN / INSTAGRAM_USER_ID가 설정되지 않았습니다.",
    };
  }

  const version = process.env.INSTAGRAM_GRAPH_VERSION ?? "v21.0";
  const base = `https://graph.facebook.com/${version}`;
  const hashtags = (process.env.INSTAGRAM_HASHTAGS ?? DEFAULT_HASHTAGS.join(","))
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, ""))
    .filter(Boolean);

  const items: TrendItemInput[] = [];
  const errors: string[] = [];

  for (const hashtag of hashtags) {
    try {
      const search = (await (
        await fetch(
          `${base}/ig_hashtag_search?user_id=${encodeURIComponent(userId)}&q=${encodeURIComponent(hashtag)}&access_token=${encodeURIComponent(token)}`,
          { signal: AbortSignal.timeout(30_000) },
        )
      ).json()) as GraphList<{ id: string }>;

      const hashtagId = search.data?.[0]?.id;
      if (!hashtagId) {
        errors.push(`#${hashtag}: ${search.error?.message ?? "검색 결과 없음"}`);
        continue;
      }

      const media = (await (
        await fetch(
          `${base}/${hashtagId}/top_media?user_id=${encodeURIComponent(userId)}&fields=caption,permalink,media_type&limit=30&access_token=${encodeURIComponent(token)}`,
          { signal: AbortSignal.timeout(30_000) },
        )
      ).json()) as GraphList<{
        caption?: string;
        permalink?: string;
        media_type?: string;
      }>;

      // Count co-occurring hashtags across the top posts, then keep only
      // the tag counts — the captions themselves are discarded here.
      const counts = new Map<string, number>();
      for (const post of media.data ?? []) {
        const tags = new Set(
          (post.caption?.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) =>
            t.slice(1).toLowerCase(),
          ),
        );
        for (const tag of tags) {
          if (tag === hashtag.toLowerCase()) continue;
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }

      const top = [...counts.entries()]
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag]) => tag);

      // Only the public permalink is kept (never media_url) — the report
      // shows these through Instagram's own embed, which keeps the post
      // under its owner's control and credited to them.
      for (const post of (media.data ?? [])
        .filter(
          (p) =>
            p.permalink &&
            (p.media_type === "IMAGE" || p.media_type === "CAROUSEL_ALBUM"),
        )
        .slice(0, 3)) {
        items.push({
          category: categoryFor(hashtag),
          gender: genderFor(hashtag),
          url: post.permalink,
        });
      }

      if (top.length === 0) continue;

      items.push({
        category: categoryFor(hashtag),
        gender: genderFor(hashtag),
        title: `인스타그램 #${hashtag} 인기 게시물에 함께 쓰인 태그`,
        text: `#${hashtag} 인기 게시물에서 자주 함께 등장한 흐름: ${top.slice(0, 8).map((t) => `#${t}`).join(" ")}`,
        keywords: top.slice(0, 6),
      });
    } catch (error) {
      errors.push(
        `#${hashtag}: ${error instanceof Error ? error.message : "알 수 없는 오류"}`,
      );
    }
  }

  if (items.length === 0) {
    return {
      source: "instagram",
      status: "error",
      count: 0,
      message: errors.slice(0, 3).join(" / ") || "수집된 항목이 없습니다.",
    };
  }

  return {
    source: "instagram",
    status: "ok",
    count: replaceTrendItems("instagram", items),
    message: errors.length > 0 ? `일부 실패: ${errors.slice(0, 2).join(" / ")}` : undefined,
  };
}
