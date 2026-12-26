import { describe, expect, test } from "bun:test";
import { chunksFor, foldBusy, headed, isEmptyStop, monthCounts, monthOfStop, parseAt, postsByStop, rewindStops, shadeOf, stopAt, stopsIn } from "./rewind";
import type { Load } from "./timeline";

// A Saturday; the week it is in began on Monday, December 21.
const NOW = new Date(2026, 11, 26, 12);
const STOPS = rewindStops(new Date(2005, 4, 9), NOW);
const keys = (from: string, count: number) => {
  const i = STOPS.findIndex((stop) => stop.key === from);
  return STOPS.slice(i, i + count).map((stop) => stop.key);
};
const at = (y: number, m: number, d: number, author = "Ada") => ({ author, publishedAt: new Date(y, m - 1, d, 12).toISOString() });
const entry = (label: string, oldest: string, newest: string, load: Load) => ({ chunk: { label, oldest: `${oldest}T06:00:00.000Z`, newest: `${newest}T18:00:00.000Z` }, load });

describe("rewindStops", () => {
  test("starts at the last whole week, and still does on its Sunday and the Monday after", () => {
    expect(STOPS[0]).toMatchObject({ key: "2026-12-14", unit: "week", end: new Date(2026, 11, 21) });
    expect(rewindStops(new Date(2020, 0, 1), new Date(2026, 11, 27, 23, 59))[0]!.key).toBe("2026-12-14");
    expect(rewindStops(new Date(2020, 0, 1), new Date(2026, 11, 28))[0]!.key).toBe("2026-12-21");
  });

  test("goes from weeks to months at 2015 and to years at 2008", () => {
    expect(keys("2015-01-12", 5)).toEqual(["2015-01-12", "2015-01-05", "2015-01-01", "2014-12", "2014-11"]);
    expect(keys("2008-02", 5)).toEqual(["2008-02", "2008-01", "2007", "2006", "2005"]);
    expect(STOPS.at(-1)!.key).toBe("2005");
  });

  test("leaves no gap and no overlap", () => {
    STOPS.slice(1).forEach((stop, i) => expect(stop.end).toEqual(STOPS[i]!.start));
    expect(new Set(STOPS.map((stop) => stop.key)).size).toBe(STOPS.length);
  });

  test("a feed younger than a week has none", () => {
    expect(rewindStops(new Date(2026, 11, 22), NOW)).toEqual([]);
  });
});

describe("the date in the URL", () => {
  test("takes a day, a month or a year", () => {
    for (const good of ["2026-12-14", "2014-06", "2007"]) expect(parseAt(good)).toBe(good);
    for (const bad of [null, "", "last-week", "2014-13", "2014-6", "2014-06-32"]) expect(parseAt(bad)).toBe("");
  });

  test("finds the stop it falls in, or the nearest", () => {
    const found = (value: string) => stopAt(STOPS, value)!.key;
    expect(STOPS.every((stop) => found(stop.key) === stop.key)).toBe(true);
    expect([found(""), found("2026-12-16"), found("2031-01-01")]).toEqual(["2026-12-14", "2026-12-14", "2026-12-14"]);
    expect([found("2019-06"), found("2010-06-15"), found("2007-03"), found("1999")]).toEqual(["2019-06-24", "2010-06", "2007", "2005"]);
    expect(stopAt([], "2019")).toBeUndefined();
  });
});

describe("the map's months", () => {
  test("give every week to the month of its Thursday", () => {
    // Wednesday, July 31, 2019 ends the month in a week that is mostly August.
    expect(stopsIn(STOPS, "2019-07").map((stop) => stop.key)).toEqual(["2019-07-22", "2019-07-15", "2019-07-08", "2019-07-01"]);
    expect(stopsIn(STOPS, "2019-08")[0]!.key).toBe("2019-08-26");
    expect(monthOfStop(stopAt(STOPS, "2015-01-01")!)).toBe("2015-01");
  });

  test("open the month itself, or the year, further back", () => {
    expect(stopsIn(STOPS, "2014-06").map((stop) => stop.key)).toEqual(["2014-06"]);
    expect(stopsIn(STOPS, "2006-03").map((stop) => stop.key)).toEqual(["2006"]);
    expect(stopsIn(STOPS, "2027-01")).toEqual([]);
  });
});

describe("a stop's chunks and posts", () => {
  // Monday, December 29, 2025 to Sunday, January 4, 2026.
  const crossing = stopAt(STOPS, "2025-12-29")!;
  const chunks = (newer: Load, older: Load) => [entry("2026", "2026-01-02", "2026-10-31", newer), entry("2025", "2025-01-03", "2025-12-30", older), entry("2024", "2024-01-01", "2024-12-30", "pending")];

  test("a week across New Year needs both years, and a week inside one needs only that", () => {
    const labels = (key: string) => chunksFor(chunks("done", "pending"), stopAt(STOPS, key)!).map(({ chunk }) => chunk.label);
    expect(labels("2025-12-29")).toEqual(["2026", "2025"]);
    expect(labels("2026-03-02")).toEqual(["2026"]);
    expect(labels("2025-12-22")).toEqual(["2025"]);
  });

  test("a stop is empty only once every chunk it touches is in", () => {
    const none = new Map();
    expect(isEmptyStop(crossing, chunks("done", "done"), none)).toBe(true);
    for (const load of ["pending", "loading", "failed"] as const) expect(isEmptyStop(crossing, chunks("done", load), none)).toBe(false);
    expect(isEmptyStop(crossing, chunks("done", "done"), new Map([[crossing.key, []]]))).toBe(false);
  });

  test("posts land in their stop to the minute, and this week's are left to New", () => {
    const post = (date: Date) => ({ publishedAt: date.toISOString() });
    const [first, last, before, thisWeek] = [new Date(2025, 11, 29), new Date(2026, 0, 4, 23, 59), new Date(2025, 11, 28, 23, 59), new Date(2026, 11, 21)].map(post) as [ReturnType<typeof post>, ReturnType<typeof post>, ReturnType<typeof post>, ReturnType<typeof post>];
    expect([...postsByStop(STOPS, [thisWeek, last, first, before])]).toEqual([
      ["2025-12-29", [last, first]],
      ["2025-12-22", [before]],
    ]);
  });

  test("days head a week or a month, and months head a year", () => {
    const posts = [at(2007, 5, 2), at(2007, 3, 9), at(2007, 5, 20)];
    expect(headed(posts, "month").map(([key]) => key)).toEqual(["2007-05-20", "2007-05-02", "2007-03-09"]);
    expect(headed(posts, "year").map(([key, held]) => [key, held.length])).toEqual([["2007-05", 2], ["2007-03", 1]]);
  });
});

describe("foldBusy", () => {
  const day = [...Array.from({ length: 5 }, (_, i) => ({ id: `ada${i}`, ...at(2026, 12, 14) })), { id: "ben", ...at(2026, 12, 14, "Ben") }].map((post, i) => ({ ...post, publishedAt: new Date(2026, 11, 14, 20 - i).toISOString() }));

  test("keeps a person's newest three and folds the rest", () => {
    const { shown, folded } = foldBusy(day);
    expect(shown.map((post) => post.id)).toEqual(["ada0", "ada1", "ben", "ada2"]);
    expect(folded.map(([author, posts]) => [author, posts.map((post) => post.id)])).toEqual([["Ada", ["ada3", "ada4"]]]);
  });

  test("folds nobody at three, nor anyone shown in full", () => {
    expect(foldBusy(day.slice(2)).folded).toEqual([]);
    expect(foldBusy(day, (author) => author === "Ada")).toMatchObject({ shown: { length: 6 }, folded: [] });
  });
});

describe("monthCounts", () => {
  const months = { watch: { "2025-06": 3, "2026-01": 1 }, read: { "2025-06": 4 }, post: {} };
  const half = [entry("2026", "2026-01-02", "2026-02-20", "done"), entry("2025", "2025-05-03", "2025-07-30", "pending")];
  const whole = half.map((each) => ({ ...each, load: "done" as const }));
  const shown = [at(2026, 1, 9), at(2026, 1, 20)];

  test("counts what shows once every chunk is in", () => {
    expect([...monthCounts(shown, whole, { months, show: "" })]).toEqual([["2026-01", 2]]);
  });

  test("before that, takes the manifest's word, by format", () => {
    expect([...monthCounts(shown, half, { months, show: "" })]).toEqual([["2025-06", 7], ["2026-01", 1]]);
    expect(monthCounts(shown, half, { months, show: "read" }).get("2025-06")).toBe(4);
  });

  test("without counts, the months of a missing chunk are unknown rather than empty", () => {
    expect([...monthCounts(shown, half, { show: "" })]).toEqual([["2026-01", 2], ["2025-05", undefined], ["2025-06", undefined], ["2025-07", undefined]]);
  });

  test("shades a thin month above nothing and the fullest at the top", () => {
    expect([shadeOf(0, 400), shadeOf(1, 400), shadeOf(60, 400), shadeOf(400, 400)]).toEqual([0, 1, 2, 5]);
  });
});
