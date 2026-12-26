import { dayKey, diverseOrder } from "./order";
import { groupPosts, type Load, monthOf } from "./timeline";
import { FORMAT_OF, type Chunk, type FeedItem, type Format, type MonthCounts } from "./types";

// Rewind goes back one stop at a time. Stops grow as the archive thins, so each one holds a sitting's
// worth of posts: weeks (Monday to Sunday) back to 2015, months back to 2008, then whole years. They
// meet with no gap and no overlap, so the week that crosses into 2015 starts on January 1.
// Days, weeks and months here are the device's own.
const WEEKS_FROM = new Date(2015, 0, 1);
const MONTHS_FROM = new Date(2008, 0, 1);

export type Unit = "week" | "month" | "year";
// `key` names the stop in the URL: "2026-12-14", "2014-06" or "2007". `end` is the first moment after it.
export type RewindStop = { key: string; unit: Unit; start: Date; end: Date };

const startOfWeek = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));

// Every stop from the last whole week back to the first post, newest first. The week we are in is New's.
export function rewindStops(oldest: Date, now: Date): RewindStop[] {
  const stops: RewindStop[] = [];
  let end = startOfWeek(now);
  while (end > oldest) {
    const last = new Date(end.getTime() - 1);
    const [year, month] = [last.getFullYear(), last.getMonth()];
    const week = startOfWeek(last);
    const stop: Omit<RewindStop, "end"> =
      last >= WEEKS_FROM
        ? { unit: "week", start: week < WEEKS_FROM ? WEEKS_FROM : week, key: dayKey(week < WEEKS_FROM ? WEEKS_FROM : week) }
        : last >= MONTHS_FROM
          ? { unit: "month", start: new Date(year, month, 1), key: dayKey(last).slice(0, 7) }
          : { unit: "year", start: new Date(year, 0, 1), key: String(year) };
    stops.push({ ...stop, end });
    end = stop.start;
  }
  return stops;
}

export function parseAt(value: string | null): string {
  return value && /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(value) ? value : "";
}

// The stop a day, month or year falls in, by its last day. A date past either end gets the nearest
// stop, and no date gets the newest.
export function stopAt(stops: readonly RewindStop[], at: string): RewindStop | undefined {
  if (!at) return stops[0];
  const [year, month, day] = at.split("-").map(Number) as [number, number?, number?];
  const date = day ? new Date(year, month! - 1, day) : new Date(year, month ?? 12, 0);
  return stops.find(({ start }) => date >= start) ?? stops.at(-1);
}

// The stops a month on the map opens, newest first. A week belongs to the month its Thursday is in, so
// each has one month; a year stop answers for all twelve.
export function stopsIn(stops: readonly RewindStop[], month: string): RewindStop[] {
  return stops.filter((stop) => (stop.unit === "year" ? month.startsWith(stop.key) : monthOfStop(stop) === month));
}

export function monthOfStop({ unit, start }: RewindStop): string {
  if (unit !== "week") return dayKey(start).slice(0, 7);
  const monday = startOfWeek(start);
  return dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3)).slice(0, 7);
}

export type Entry = { chunk: Pick<Chunk, "oldest" | "newest">; load: Load };

// The chunks holding any of a stop's posts. Chunks split at UTC months and years, so a week, or a month
// far from UTC, can need two.
export function chunksFor<T extends Entry>(entries: readonly T[], { start, end }: Pick<RewindStop, "start" | "end">): T[] {
  const [from, before] = [start.toISOString(), end.toISOString()];
  return entries.filter(({ chunk }) => chunk.oldest < before && chunk.newest >= from);
}

// Each stop's posts, without the stops that have none.
export function postsByStop<T extends { publishedAt: string }>(stops: readonly RewindStop[], items: readonly T[]): Map<string, T[]> {
  const starts = stops.map(({ start }) => start.toISOString());
  const newest = stops[0]?.end.toISOString() ?? "";
  const held = new Map<string, T[]>();
  for (const item of items) {
    if (item.publishedAt >= newest) continue;
    let low = 0;
    let high = stops.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (starts[middle]! <= item.publishedAt) high = middle;
      else low = middle + 1;
    }
    const key = stops[low]?.key;
    if (key === undefined) continue;
    const posts = held.get(key);
    if (posts) posts.push(item);
    else held.set(key, [item]);
  }
  return held;
}

// Whether to pass a stop by: everything it could hold has loaded, and none of it shows.
export const isEmptyStop = (stop: RewindStop, entries: readonly Entry[], held: ReadonlyMap<string, unknown>) =>
  !held.has(stop.key) && chunksFor(entries, stop).every(({ load }) => load === "done");

// The posts of a stop under its headings: a day each, or a month each in a stop a year long.
export function headed<T extends { author: string; publishedAt: string }>(items: readonly T[], unit: Unit): [heading: string, items: T[]][] {
  return groupPosts(items, unit === "year" ? monthOf : (at) => dayKey(new Date(at)));
}

// A day keeps each person's newest three posts and folds the rest, so one busy blog can't fill it.
// `inFull` names the people who are never folded.
export const FOLD_AFTER = 3;
export function foldBusy<T extends { author: string; publishedAt: string }>(day: readonly T[], inFull: (author: string) => boolean = () => false): { shown: T[]; folded: [author: string, items: T[]][] } {
  const shown: T[] = [];
  const folded: [string, T[]][] = [];
  for (const [author, posts] of Map.groupBy(day, (item) => item.author)) {
    const newest = posts.toSorted((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    const keep = inFull(author) ? newest.length : FOLD_AFTER;
    shown.push(...newest.slice(0, keep));
    if (newest.length > keep) folded.push([author, newest.slice(keep)]);
  }
  return { shown: diverseOrder(shown), folded };
}

// What the build publishes for the map, by UTC month.
export function countMonths(items: readonly Pick<FeedItem, "kind" | "publishedAt">[]): MonthCounts {
  const months: MonthCounts = { watch: {}, read: {}, post: {} };
  for (const { kind, publishedAt } of items) {
    const counts = months[FORMAT_OF[kind]];
    const month = publishedAt.slice(0, 7);
    counts[month] = (counts[month] ?? 0) + 1;
  }
  return months;
}

// Posts per month for the map. `shown` is what these filters show of the posts loaded so far. With every
// chunk in, it is the answer. Before that, an unnarrowed feed counts from the manifest. Without counts to
// go on (a tag's years still loading, or a manifest from before `months`), a month that a missing chunk
// covers is `undefined`: it may hold posts, but nobody has counted them.
export function monthCounts(
  shown: readonly Pick<FeedItem, "publishedAt">[],
  entries: readonly Entry[],
  { months, show }: { months?: MonthCounts; show: Format | "" },
): Map<string, number | undefined> {
  const counts = new Map<string, number | undefined>();
  const missing = entries.filter(({ load }) => load !== "done");
  if (missing.length > 0 && months) {
    for (const format of show ? [show] : [...new Set(Object.values(FORMAT_OF))]) {
      for (const [month, count] of Object.entries(months[format])) counts.set(month, (counts.get(month) ?? 0) + count);
    }
    return counts;
  }
  for (const { publishedAt } of shown) {
    const month = monthOf(publishedAt);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  for (const { chunk } of missing) {
    // Chunks split at UTC months, so a chunk's own months are UTC ones.
    const last = chunk.newest.slice(0, 7);
    for (let date = new Date(`${chunk.oldest.slice(0, 7)}-01T00:00:00`); dayKey(date).slice(0, 7) <= last; date.setMonth(date.getMonth() + 1)) {
      counts.set(dayKey(date).slice(0, 7), undefined);
    }
  }
  return counts;
}

// Five shades by the square root of the count, so 2010's handful still shows beside 2022's hundreds.
const SHADES = 5;
export const shadeOf = (count: number, max: number) => (count === 0 ? 0 : Math.ceil(SHADES * Math.sqrt(count / max)));
