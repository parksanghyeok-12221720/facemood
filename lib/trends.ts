import crypto from "crypto";
import db from "@/lib/db";
import type { ReportTierName } from "@/types/report";

export type TrendSource = "x" | "instagram" | "pinterest";
export type TrendCategory = "hair" | "makeup" | "fashion" | "color" | "general";
export type TrendGender = "female" | "male" | "all";

export type TrendItemInput = {
  category?: TrendCategory;
  gender?: TrendGender;
  mood?: string | null;
  title?: string | null;
  text?: string;
  keywords?: string[];
  url?: string | null;
  imageUrl?: string | null;
};

export type CollectResult = {
  source: TrendSource;
  status: "ok" | "skipped" | "error";
  count: number;
  message?: string;
};

export type MoodboardPin = {
  title: string;
  imageUrl: string;
  link: string;
};

// Replaces everything stored for a source in one transaction. An empty
// result never wipes existing data — a failed/empty collection run keeps
// serving the last good snapshot.
export function replaceTrendItems(
  source: TrendSource,
  items: TrendItemInput[],
): number {
  if (items.length === 0) return 0;

  const remove = db.prepare(`DELETE FROM trend_items WHERE source = ?`);
  const insert = db.prepare(
    `INSERT OR REPLACE INTO trend_items
       (id, source, category, gender, mood, title, text, keywords, url, image_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  db.transaction(() => {
    remove.run(source);
    items.forEach((item, index) => {
      const id = crypto
        .createHash("sha1")
        .update(`${source}:${item.url ?? item.title ?? ""}:${item.text ?? ""}:${index}`)
        .digest("hex");
      insert.run(
        id,
        source,
        item.category ?? "general",
        item.gender ?? "all",
        item.mood ?? null,
        item.title ?? null,
        item.text ?? "",
        JSON.stringify(item.keywords ?? []),
        item.url ?? null,
        item.imageUrl ?? null,
      );
    });
  })();

  return items.length;
}

// Single-item (단품) reports are topic-locked in the system prompt, so their
// digest only ever carries that exact topic — never "general" items that
// might casually mention the other topics.
const TIER_CATEGORIES: Record<ReportTierName, TrendCategory[]> = {
  basic: ["hair", "makeup", "fashion", "color", "general"],
  premium: ["hair", "makeup", "fashion", "color", "general"],
  male: ["hair", "fashion", "color", "general"],
  hair: ["hair"],
  makeup: ["makeup"],
  color: ["color", "fashion"],
};

const SOURCE_LABEL: Record<TrendSource, string> = {
  x: "X",
  instagram: "인스타그램",
  pinterest: "핀터레스트",
};

type TrendRow = {
  source: TrendSource;
  title: string | null;
  text: string;
  keywords: string | null;
};

const MAX_DIGEST_CHARS = 1800;

// Compact text block injected into every chapter prompt. Empty string when
// nothing has been collected yet (or nothing matches the tier), in which
// case reports generate exactly as before.
export function getTrendDigest(tier: ReportTierName): string {
  const categories = TIER_CATEGORIES[tier];
  const genders = tier === "male" ? ["male", "all"] : ["female", "all"];

  const rows = db
    .prepare(
      `SELECT source, title, text, keywords FROM trend_items
       WHERE source IN ('x', 'instagram')
         AND url IS NULL
         AND category IN (${categories.map(() => "?").join(",")})
         AND gender IN (${genders.map(() => "?").join(",")})
         AND fetched_at >= datetime('now', '-30 days')
       ORDER BY fetched_at DESC
       LIMIT 14`,
    )
    .all(...categories, ...genders) as TrendRow[];

  const lines: string[] = [];
  let total = 0;
  for (const row of rows) {
    let keywords: string[] = [];
    try {
      keywords = row.keywords ? (JSON.parse(row.keywords) as string[]) : [];
    } catch {
      keywords = [];
    }
    const head = row.title ? `${row.title}: ` : "";
    const tail = keywords.length > 0 ? ` (키워드: ${keywords.join(", ")})` : "";
    const line = `- [${SOURCE_LABEL[row.source]}] ${head}${row.text}${tail}`;
    if (total + line.length > MAX_DIGEST_CHARS) break;
    lines.push(line);
    total += line.length;
  }

  return lines.join("\n");
}

export type EmbedPost = {
  source: "instagram" | "x";
  url: string;
};

// Public post links (Instagram permalinks / X status URLs) to show through
// each platform's official embed. Photos are never copied or re-hosted —
// only the link is stored, so the post stays under its owner's control.
// Mixes both sources (up to half the limit from each) and respects the
// same category/gender rules as the text digest.
export function getEmbedPosts(tier: ReportTierName, limit = 4): EmbedPost[] {
  const categories = TIER_CATEGORIES[tier];
  const genders = tier === "male" ? ["male", "all"] : ["female", "all"];

  const pick = (source: "instagram" | "x", count: number): EmbedPost[] =>
    (
      db
        .prepare(
          `SELECT url FROM trend_items
           WHERE source = ? AND url IS NOT NULL
             AND category IN (${categories.map(() => "?").join(",")})
             AND gender IN (${genders.map(() => "?").join(",")})
             AND fetched_at >= datetime('now', '-30 days')
           ORDER BY RANDOM() LIMIT ?`,
        )
        .all(source, ...categories, ...genders, count) as { url: string }[]
    ).map((row) => ({ source, url: row.url }));

  const half = Math.ceil(limit / 2);
  return [...pick("instagram", half), ...pick("x", half)].slice(0, limit);
}

type PinRow = {
  title: string | null;
  image_url: string | null;
  url: string | null;
};

// Pins from the Pinterest boards we curate ourselves, filtered to the
// user's recommended mood. Falls back to any synced pin so the section
// still renders when only some moods have a board.
export function getMoodboardPins(
  mood: string | null,
  limit = 6,
): MoodboardPin[] {
  const toPins = (rows: PinRow[]): MoodboardPin[] =>
    rows
      .filter((row) => row.image_url && row.url)
      .map((row) => ({
        title: row.title ?? "",
        imageUrl: row.image_url as string,
        link: row.url as string,
      }));

  if (mood) {
    const matched = toPins(
      db
        .prepare(
          `SELECT title, image_url, url FROM trend_items
           WHERE source = 'pinterest' AND mood = ?
           ORDER BY RANDOM() LIMIT ?`,
        )
        .all(mood, limit) as PinRow[],
    );
    if (matched.length > 0) return matched;
  }

  return toPins(
    db
      .prepare(
        `SELECT title, image_url, url FROM trend_items
         WHERE source = 'pinterest'
         ORDER BY RANDOM() LIMIT ?`,
      )
      .all(limit) as PinRow[],
  );
}
