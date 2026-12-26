import { describe, expect, test } from "bun:test";
import { byMonth, endOf, type Load, parseFrom, positionOf, runFrom, stopsFor } from "./timeline";

const NOW = new Date(2026, 11, 26, 12);
const chunk = (label: string, count: number, newest: string, oldest: string) => ({ label, count, newest: `${newest}T12:00:00.000Z`, oldest: `${oldest}T12:00:00.000Z` });
const year = (y: number, count: number) => chunk(String(y), count, `${y}-12-20`, `${y}-01-10`);
const RECENT = chunk("recent", 700, "2026-12-26", "2026-11-02");
const with_ = (...loads: [ReturnType<typeof chunk>, Load][]) => loads.map(([chunk, load]) => ({ chunk, load }));

describe("parseFrom", () => {
  test("takes a past month and nothing else", () => {
    expect(parseFrom("2019-06", NOW)).toBe("2019-06");
    for (const bad of [null, "", "2019", "2019-13", "2019-6", "2026-12", "2031-01", "2019-06-01"]) expect(parseFrom(bad, NOW)).toBe("");
  });
});

describe("runFrom", () => {
  const chunks = with_([RECENT, "done"], [year(2025, 300), "pending"], [year(2024, 300), "done"], [year(2023, 300), "pending"]);

  test("today's run stops at the first year that has not loaded, even with older ones in", () => {
    const run = runFrom(chunks, "");
    expect(run.next?.chunk.label).toBe("2025");
    expect(run.shows("2026-12-01T00:00:00.000Z")).toBe(true);
    expect(run.shows("2024-06-01T00:00:00.000Z")).toBe(false);
  });

  test("a run from a month starts in its year and leaves out newer posts", () => {
    const run = runFrom(chunks, "2024-06");
    expect([run.first?.chunk.label, run.next?.chunk.label]).toEqual(["2024", "2023"]);
    expect(run.shows("2024-06-15T00:00:00.000Z")).toBe(true);
    expect(run.shows("2024-07-15T00:00:00.000Z")).toBe(false);
    expect(run.shows("2026-12-01T00:00:00.000Z")).toBe(false);
  });

  test("a month whose year has not loaded shows nothing and asks for that year", () => {
    const run = runFrom(chunks, "2025-03");
    expect(run.next?.chunk.label).toBe("2025");
    expect(run.shows("2024-06-15T00:00:00.000Z")).toBe(false);
  });

  test("a failed year does not hold the run up, and a full run has no next", () => {
    const run = runFrom(with_([RECENT, "done"], [year(2025, 300), "failed"], [year(2024, 300), "done"]), "");
    expect(run.next).toBeUndefined();
    expect(run.shows("2024-06-01T00:00:00.000Z")).toBe(true);
  });

  test("a month before the first post has nothing", () => {
    const run = runFrom(chunks, "1999-01");
    expect([run.first, run.next, run.shows("2024-06-15T00:00:00.000Z")]).toEqual([undefined, undefined, false]);
  });
});

describe("byMonth", () => {
  test("keeps posts under their own month while spreading out a busy author", () => {
    const at = (author: string, m: number, d: number) => ({ author, publishedAt: new Date(2019, m, d, 12).toISOString() });
    const months = byMonth([at("Ben", 4, 30), at("Ada", 5, 9), at("Ada", 5, 8), at("Ada", 5, 7), at("Ben", 5, 1)]);
    expect(months.map(([month, posts]) => [month, posts.map((post) => post.author).join(" ")])).toEqual([
      ["2019-06", "Ada Ada Ben Ada"],
      ["2019-05", "Ben"],
    ]);
  });
});

describe("stopsFor", () => {
  const stops = stopsFor([RECENT, year(2026, 2800), year(2025, 2800), year(2024, 2200), year(2008, 30), year(2007, 20)], NOW);

  test("starts at today, goes back by quarter, and gathers the thinnest years into one stop", () => {
    expect(stops.slice(0, 3).map((stop) => stop.from)).toEqual(["", "2026-09", "2026-06"]);
    expect(stops.at(-2)!.from).toBe("2009-03");
    expect(stops.at(-1)).toMatchObject({ from: "2008-12", rest: true });
  });

  test("covers the first post when no year is thin", () => {
    const even = stopsFor([RECENT, year(2026, 300), year(2025, 300)], NOW);
    expect(even.map((stop) => stop.from)).toEqual(["", "2026-09", "2026-06", "2026-03", "2025-12", "2025-09", "2025-06", "2025-03"]);
  });

  test("every stop lands on its own position", () => {
    stops.forEach((stop, i) => {
      if (stop.from) expect(positionOf(stops, new Date(endOf(stop.from).getTime() - 1))).toBeCloseTo(i, 4);
    });
    expect(positionOf(stops, NOW)).toBe(0);
    expect(positionOf(stops, new Date(1990, 0, 1))).toBe(stops.length - 1);
  });
});
