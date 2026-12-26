import { dayKey, diverseOrder } from "./order";
import type { Chunk } from "./types";

// New can start at any month: `from` ("2019-06") shows posts from the end of that month back. All
// months and quarters here are the device's own.

export type Load = "pending" | "loading" | "done" | "failed";
type Loadable = { chunk: Pick<Chunk, "oldest">; load: Load };

const settled = ({ load }: Loadable) => load === "done" || load === "failed";

export function parseFrom(value: string | null, now: Date): string {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return "";
  return endOf(value) <= now ? value : "";
}

// The first moment after the month.
export function endOf(month: string): Date {
  const [year, index] = month.split("-").map(Number) as [number, number];
  return new Date(year, index, 1);
}

// The years New can show without a gap, newest first: from the chunk `from` falls in to the last one
// before a year that has not loaded. A jump can load 2019 while 2025 is still missing, and 2019 must
// not then sit right under 2026. `next` is the chunk that would extend the run.
export function runFrom<T extends Loadable>(chunks: readonly T[], from: string): { first?: T; next?: T; shows: (publishedAt: string) => boolean } {
  const before = from ? endOf(from).toISOString() : undefined;
  const start = before ? chunks.findIndex(({ chunk }) => chunk.oldest < before) : 0;
  if (start < 0 || chunks.length === 0) return { shows: () => false };
  const gap = chunks.findIndex((entry, i) => i >= start && !settled(entry));
  const floor = gap < 0 ? "" : gap === start ? undefined : chunks[gap - 1]!.chunk.oldest;
  return {
    first: chunks[start],
    ...(gap < 0 ? {} : { next: chunks[gap] }),
    shows: (at) => floor !== undefined && at >= floor && (!before || at < before),
  };
}

export const monthOf = (publishedAt: string) => dayKey(new Date(publishedAt)).slice(0, 7);

type Datable = { author: string; publishedAt: string };

// Posts under a heading for each day or month, newest first. Spreading out a busy author stays inside
// the group, so every post sits under its own heading.
export function groupPosts<T extends Datable>(items: readonly T[], keyOf: (publishedAt: string) => string): [key: string, items: T[]][] {
  return [...Map.groupBy(items, (item) => keyOf(item.publishedAt))].sort(([a], [b]) => b.localeCompare(a)).map(([key, posts]) => [key, diverseOrder(posts)]);
}

export const byMonth = <T extends Datable>(items: readonly T[]) => groupPosts(items, monthOf);

// Where the handle can land. The first stop is today (`from` is ""), then one per quarter. The
// earliest years, which together hold under 1% of the posts, share the last stop.
export type Stop = { from: string; start: Date; end: Date; rest?: boolean };
const REST_SHARE = 0.01;

export function stopsFor(chunks: readonly Pick<Chunk, "oldest" | "newest" | "count">[], now: Date): Stop[] {
  const last = chunks.at(-1);
  if (!last) return [];
  const spare = chunks.reduce((sum, { count }) => sum + count, 0) * REST_SHARE;
  let held = 0;
  let restYear: number | undefined;
  for (const chunk of chunks.toReversed()) {
    held += chunk.count;
    if (held > spare) break;
    restYear = new Date(chunk.newest).getFullYear();
  }
  const oldest = new Date(last.oldest);
  const limit = restYear === undefined ? oldest : new Date(restYear + 1, 0, 1);
  const stops: Stop[] = [];
  let start = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  let end = now;
  while (end > limit) {
    stops.push({ from: stops.length === 0 ? "" : lastMonth(end), start, end });
    end = start;
    start = new Date(start.getFullYear(), start.getMonth() - 3, 1);
  }
  if (restYear !== undefined) stops.push({ from: `${restYear}-12`, start: oldest, end: limit, rest: true });
  return stops;
}

const lastMonth = (end: Date) => dayKey(new Date(end.getTime() - 1)).slice(0, 7);

// Where a date sits among the stops: 2.5 is halfway through the third.
export function positionOf(stops: readonly Stop[], date: Date): number {
  const i = stops.findIndex(({ start }) => date >= start);
  if (i < 0) return Math.max(0, stops.length - 1);
  const { start, end } = stops[i]!;
  const through = (end.getTime() - date.getTime()) / Math.max(1, end.getTime() - start.getTime());
  return Math.min(stops.length - 1, i + Math.max(0, through));
}
