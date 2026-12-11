import { replaceTrendItems } from "@/lib/trends";
import type { CollectResult, TrendItemInput } from "@/lib/trends";

// Syncs pins from Pinterest boards owned by FACEMOOD's own account (one
// board per mood, curated by us) using the official API v5. Pinterest's
// public pin search isn't available to regular apps, and the pins shown in
// reports must come from boards we control — each pin links back to its
// original Pinterest page.
//
// PINTEREST_BOARDS format: "청순 자연형:123456789,고급 도시형:987654321"

type PinterestPin = {
  id: string;
  title?: string | null;
  description?: string | null;
  alt_text?: string | null;
  media?: {
    images?: Record<string, { url?: string }>;
  };
};

type PinsPage = {
  items?: PinterestPin[];
  bookmark?: string | null;
  message?: string;
};

function pickImageUrl(pin: PinterestPin): string | null {
  const images = pin.media?.images;
  if (!images) return null;
  return (
    images["600x"]?.url ??
    images["400x300"]?.url ??
    Object.values(images).find((image) => image.url)?.url ??
    null
  );
}

export async function collectPinterestPins(): Promise<CollectResult> {
  const token = process.env.PINTEREST_ACCESS_TOKEN;
  const boardsEnv = process.env.PINTEREST_BOARDS;
  if (!token || !boardsEnv) {
    return {
      source: "pinterest",
      status: "skipped",
      count: 0,
      message: "PINTEREST_ACCESS_TOKEN / PINTEREST_BOARDS가 설정되지 않았습니다.",
    };
  }

  const apiBase = process.env.PINTEREST_API_BASE ?? "https://api.pinterest.com";
  const boards = boardsEnv
    .split(",")
    .map((entry) => {
      const separator = entry.lastIndexOf(":");
      return separator === -1
        ? null
        : {
            mood: entry.slice(0, separator).trim(),
            boardId: entry.slice(separator + 1).trim(),
          };
    })
    .filter((board): board is { mood: string; boardId: string } =>
      Boolean(board && board.mood && board.boardId),
    );

  if (boards.length === 0) {
    return {
      source: "pinterest",
      status: "error",
      count: 0,
      message: "PINTEREST_BOARDS 형식이 올바르지 않습니다 (무드:보드ID,무드:보드ID).",
    };
  }

  const items: TrendItemInput[] = [];
  const errors: string[] = [];

  for (const board of boards) {
    let bookmark: string | null | undefined;
    // Up to 3 pages (50 pins each) per board.
    for (let page = 0; page < 3; page++) {
      try {
        const url = new URL(`${apiBase}/v5/boards/${encodeURIComponent(board.boardId)}/pins`);
        url.searchParams.set("page_size", "50");
        if (bookmark) url.searchParams.set("bookmark", bookmark);

        const response = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(30_000),
        });
        const data = (await response.json()) as PinsPage;

        if (!response.ok) {
          errors.push(`${board.mood}: ${data.message ?? response.status}`);
          break;
        }

        for (const pin of data.items ?? []) {
          const imageUrl = pickImageUrl(pin);
          if (!imageUrl) continue;
          items.push({
            category: "general",
            mood: board.mood,
            title: pin.title || pin.alt_text || board.mood,
            text: pin.description ?? "",
            url: `https://www.pinterest.com/pin/${pin.id}/`,
            imageUrl,
          });
        }

        bookmark = data.bookmark;
        if (!bookmark) break;
      } catch (error) {
        errors.push(
          `${board.mood}: ${error instanceof Error ? error.message : "알 수 없는 오류"}`,
        );
        break;
      }
    }
  }

  if (items.length === 0) {
    return {
      source: "pinterest",
      status: "error",
      count: 0,
      message: errors.slice(0, 3).join(" / ") || "동기화된 핀이 없습니다.",
    };
  }

  return {
    source: "pinterest",
    status: "ok",
    count: replaceTrendItems("pinterest", items),
    message: errors.length > 0 ? `일부 실패: ${errors.slice(0, 2).join(" / ")}` : undefined,
  };
}
