import type { Page } from "@playwright/test";
import { expect, item, publishFeed, serveFeed, test } from "./fixtures";

// Saturday, December 26, 2026 in Bangkok, seven hours ahead of the UTC days that split the chunks.
test.use({ timezoneId: "Asia/Bangkok", locale: "en-US" });
const NOW = new Date("2026-12-26T12:00:00+07:00");

const path = (label: string | number) => `feed/items-${label}-0000abcd.json`;
const post = (local: string, author: string, title: string, fields: { tags?: string[] } = {}) =>
  item({ id: `rss:${title}`, kind: "rss", title, author, tags: ["Play"], publishedAt: new Date(`${local}+07:00`).toISOString(), ...fields }, 0);
const busy = Array.from({ length: 30 }, (_, i) => post(`2026-12-${String(13 - Math.floor(i / 5)).padStart(2, "0")}T${20 - (i % 5)}:00`, ["Ada", "Ben", "Cleo"][i % 3]!, `Busy ${i}`));
const FEED = publishFeed(
  {
    [path("recent")]: [
      post("2026-12-25T09:00", "Ada", "Christmas"),
      post("2026-12-20T21:00", "Ada", "Sunday late"),
      post("2026-12-20T08:00", "Ben", "Sunday early", { tags: ["HCI"] }),
      post("2026-12-16T12:00", "Cleo", "Midweek"),
      ...busy,
    ],
    [path(2026)]: [post("2026-06-10T12:00", "Ada", "June"), post("2026-01-04T23:30", "Ben", "First Sunday"), post("2026-01-02T12:00", "Cleo", "Second")],
    // Early on New Year's Day in Bangkok is still 2025 in UTC, so this one sits in the older chunk.
    [path(2025)]: [post("2026-01-01T02:00", "Ada", "New Year"), post("2025-12-30T12:00", "Ben", "Last days"), post("2025-12-24T12:00", "Ben", "Quiet week", { tags: ["HCI"] })],
    [path(2012)]: [post("2012-06-20T12:00", "Ada", "Leap June"), post("2012-06-02T12:00", "Ben", "Early June")],
    [path(2006)]: [post("2006-11-07T12:00", "Ada", "Old November"), post("2006-03-01T12:00", "Ada", "Old March")],
  },
  { tags: ["HCI", "Play"], kinds: ["rss"], errors: [] },
);

const cards = (page: Page) => page.getByRole("main").getByRole("article");
const titles = (page: Page) => cards(page).locator(".title");
const end = (page: Page) => page.locator(".rewind-end");
// Rewind is in the three-dots menu, and its name joins New and Anytime only while it is open.
const openRewind = async (page: Page) => {
  await expect(page.locator(".mode:visible")).toHaveText(["New", "Anytime"]);
  await page.getByRole("button", { name: "More options" }).click();
  await page.locator(".more-menu").getByRole("button", { name: "Rewind" }).click();
  await expect(page.locator(".mode:visible")).toHaveText(["New", "Anytime", "Rewind"]);
  await expect(page.locator('.mode[aria-pressed="true"]')).toHaveText("Rewind");
};
const date = (page: Page) => page.locator(".rewind-date");
const older = (page: Page) => page.locator('[data-step="older"]');
const newer = (page: Page) => page.locator('[data-step="newer"]');
const month = (page: Page, name: string) => page.locator(".map-sheet").getByRole("button", { name: new RegExp(`^${name}`) });

async function open(page: Page, url: string, feed = FEED): Promise<string[]> {
  const years: string[] = [];
  page.on("request", (request) => {
    const label = /items-(\d{4})-/.exec(request.url())?.[1];
    if (label) years.push(label);
  });
  await page.clock.setFixedTime(NOW);
  await serveFeed(page, feed);
  await page.goto(url);
  return years;
}

test("the first visit opens last week by day, and it ends there until you tap", async ({ page }) => {
  const years = await open(page, "/");
  await openRewind(page);
  await expect(date(page)).toHaveText("Dec 14–20, 2026");
  await expect(page).toHaveURL("/?feed=rewind&at=2026-12-14");
  await expect(page.locator(".day")).toHaveText(["Sunday, December 20", "Wednesday, December 16"]);
  await expect(titles(page)).toHaveText(["Sunday late", "Sunday early", "Midweek"]);
  await expect(cards(page).first().locator("time")).toHaveText("Dec 20, 2026");
  await expect(newer(page)).toBeDisabled();

  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(250);
  await expect(cards(page)).toHaveCount(3);

  await expect(page.locator(".moment")).toHaveCount(0);
  await end(page).getByRole("button", { name: "Rewind to Dec 7–13, 2026" }).click();
  await expect(date(page)).toHaveText("Dec 7–13, 2026");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(end(page).getByRole("button")).toBeInViewport({ timeout: 100 });
  }).toPass();
  await expect(cards(page)).toHaveCount(30);
  await expect(page.locator(".day")).toHaveCount(6);
  await expect(page.locator("time.dealt")).toHaveCount(0);
  expect(years).toEqual([]);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("library:v1") ?? "{}").dealt ?? {}))).toEqual([]);
});

test("a week across New Year loads both years, and groups by the device's own days", async ({ page }) => {
  const years = await open(page, "/?feed=rewind&at=2025-12-29");
  await expect(date(page)).toHaveText(/Dec 29, 2025\s–\sJan 4, 2026/);
  await expect(page.locator(".day")).toHaveText(["Sunday, January 4", "Friday, January 2", "Thursday, January 1", "Tuesday, December 30"]);
  await expect(titles(page)).toHaveText(["First Sunday", "Second", "New Year", "Last days"]);
  expect(years.sort()).toEqual(["2025", "2026"]);
});

test("a week with one of its years missing never reads as whole", async ({ page }) => {
  let down = true;
  await page.clock.setFixedTime(NOW);
  await serveFeed(page, FEED);
  await page.route(`**/${path(2025)}`, (route) => (down ? route.fulfill({ status: 503 }) : route.fallback()));
  await page.goto("/?feed=rewind&at=2025-12-29");
  await expect(titles(page)).toHaveText(["First Sunday", "Second"]);
  await expect(page.getByText("Some of this week is missing")).toBeAttached();
  await expect(end(page)).toHaveCount(0);

  // The week before is all in the year that failed.
  await older(page).click();
  await expect(page.getByText("Couldn't reach Dec 22–28, 2025")).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await page.goBack();
  await expect(titles(page)).toHaveCount(2);
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(titles(page)).toHaveCount(4);
  await expect(end(page).getByRole("button", { name: "Rewind to Dec 22–28, 2025" })).toBeAttached();
  await expect(page.getByText("Some of this week is missing")).toHaveCount(0);
});

test("a slow year says where it is going, and shows no part of the week before it arrives", async ({ page }) => {
  await open(page, "/?feed=rewind&at=2026-06-08");
  await expect(titles(page)).toHaveText(["June"]);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/${path(2025)}`, async (route) => {
    await held;
    await route.fallback();
  });
  await older(page).click();
  await expect(page.getByText(/^Going back to Dec 29, 2025/)).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  release();
  await expect(titles(page)).toHaveCount(4);
  await expect(page).toHaveURL("/?feed=rewind&at=2025-12-29");
});

test("stops grow to months and years, and pass by the ones with nothing in them", async ({ page }) => {
  await open(page, "/?feed=rewind&at=2025-12-22");
  await expect(titles(page)).toHaveText(["Quiet week"]);
  await older(page).focus();
  await page.keyboard.press("Enter");
  await expect(date(page)).toHaveText("June 2012");
  await expect(older(page)).toBeFocused();
  await expect(page.locator(".day")).toHaveText(["Wednesday, June 20", "Saturday, June 2"]);
  await expect(end(page)).toHaveText("Rewind to 2006");
  await older(page).click();
  await expect(date(page)).toHaveText("2006");
  await expect(page.locator(".month")).toHaveText(["November 2006", "March 2006"]);
  await expect(older(page)).toBeDisabled();
  await expect(end(page)).toBeHidden();
  await expect(end(page).getByRole("button")).toHaveCount(0);
  await newer(page).click();
  await expect(date(page)).toHaveText("June 2012");
});

test("a tag skips the weeks without it, and a week it empties offers the way on", async ({ page }) => {
  await open(page, "/?feed=rewind&tags=HCI");
  await expect(titles(page)).toHaveText(["Sunday early"]);
  await older(page).click();
  await expect(date(page)).toHaveText("Dec 22–28, 2025");
  await expect(page).toHaveURL("/?feed=rewind&at=2025-12-22&tags=HCI");
  await page.goto("/?feed=rewind&at=2026-12-07&tags=HCI");
  await expect(page.getByText("Nothing from Dec 7–13, 2026")).toBeVisible();
  await page.locator(".moment").getByRole("button", { name: "Rewind to Dec 22–28, 2025" }).click();
  await expect(titles(page)).toHaveText(["Quiet week"]);
});

test("marking a day's last post read takes its heading along, and paused people stay out", async ({ page }) => {
  await open(page, "/?feed=rewind");
  await cards(page).filter({ hasText: "Midweek" }).getByRole("button", { name: "Mark as read" }).click();
  await expect(page.locator(".day")).toHaveText(["Sunday, December 20"]);
  await cards(page).filter({ hasText: "Sunday early" }).getByRole("button", { name: "Tune Ben" }).click();
  await page.locator(".person-sheet").getByRole("radio", { name: "Pause" }).check();
  await page.keyboard.press("Escape");
  await expect(titles(page)).toHaveText(["Sunday late"]);
  await page.reload();
  await expect(titles(page)).toHaveText(["Sunday late"]);
});

test("the map shades every month from the manifest alone, and a tap lands there", async ({ page }) => {
  const years = await open(page, "/?feed=rewind");
  await expect(cards(page)).toHaveCount(3);
  await date(page).click();
  await expect(month(page, "December 2026")).toHaveAttribute("aria-current", "true");
  await expect(month(page, "December 2026")).toHaveAttribute("data-shade", "5");
  await expect(month(page, "June 2012, 2 posts")).toHaveAttribute("data-shade", "2");
  await expect(month(page, "July 2012, no posts")).toBeDisabled();
  expect(years).toEqual([]);
  await month(page, "January 2026").click();
  await expect(page.locator(".map-sheet")).toBeHidden();
  // January's newest week with anything in it.
  await expect(date(page)).toHaveText(/Dec 29, 2025\s–\sJan 4, 2026/);
  await expect(titles(page)).toHaveCount(4);
  expect(years.sort()).toEqual(["2025", "2026"]);
});

test("the map opens, moves and lands by keyboard, and Esc leaves the week as it was", async ({ page }) => {
  await open(page, "/?feed=rewind");
  await date(page).focus();
  await page.keyboard.press("Enter");
  await expect(month(page, "December 2026")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(date(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  await expect(month(page, "June 2026")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(month(page, "June 2012")).toBeFocused();
  await expect(page.locator(".map-note")).toHaveText("June 2012, 2 posts");
  await page.keyboard.press("Enter");
  await expect(date(page)).toHaveText("June 2012");
  await expect(date(page)).toBeFocused();
});

test("a manifest without month counts still gives a map that opens every month a year may hold", async ({ page }) => {
  const { months: _, ...manifest } = FEED.manifest;
  const years = await open(page, "/?feed=rewind", { ...FEED, manifest });
  await date(page).click();
  await expect(month(page, "December 2026")).toHaveAttribute("data-shade", "5");
  await expect(month(page, "June 2012")).toHaveAttribute("data-shade", "unknown");
  await expect(month(page, "June 2015")).toBeDisabled();
  expect(years).toEqual([]);
  await month(page, "June 2012").click();
  await expect(titles(page)).toHaveText(["Leap June", "Early June"]);
});

test("Rewind reopens where it was left, and New's caught-up moment starts it at last week", async ({ page }) => {
  await open(page, "/?feed=rewind&at=2012-06");
  await expect(titles(page)).toHaveCount(2);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.reload();
  await openRewind(page);
  await expect(date(page)).toHaveText("June 2012");
  await expect(page).toHaveURL("/?feed=rewind&at=2012-06");
  await page.goBack();
  await page.getByRole("button", { name: "Rewind to last week" }).click();
  await expect(date(page)).toHaveText("Dec 14–20, 2026");
  await page.goBack();
  await expect(page.getByText("You're all caught up!")).toBeAttached();
});

test("a search from Rewind looks everywhere, and clearing it returns to the week", async ({ page }) => {
  await open(page, "/?feed=rewind&at=2026-12-14&q=june");
  await expect(cards(page)).toHaveCount(3);
  await expect(page.locator(".rewind-head")).toHaveCount(0);
  await page.locator(".moment").getByRole("button", { name: "Clear search" }).click();
  await expect(date(page)).toHaveText("Dec 14–20, 2026");
});

test("a busy day keeps three posts a person and opens the rest in place", async ({ page }) => {
  const day = (title: string, author: string, i: number) => post(`2026-12-16T${20 - i}:00`, author, title);
  const feed = publishFeed(
    { [path("recent")]: [...Array.from({ length: 8 }, (_, i) => day(`Link ${i}`, "Kottke", i)), day("Essay", "Ben", 9), post("2026-12-15T09:00", "Ada", "Day before")] },
    { tags: ["Play"], kinds: ["rss"], errors: [] },
  );
  await open(page, "/?feed=rewind", feed);
  await expect(titles(page)).toHaveText(["Link 0", "Link 1", "Essay", "Link 2", "Day before"]);

  const fold = page.getByRole("button", { name: "5 more from Kottke" });
  await fold.focus();
  await page.keyboard.press("Enter");
  await expect(titles(page)).toHaveText(["Link 0", "Link 1", "Essay", "Link 2", "Link 3", "Link 4", "Link 5", "Link 6", "Link 7", "Day before"]);
  await expect(fold).toHaveCount(0);
  await expect(cards(page).filter({ hasText: "Link 3" }).getByRole("link")).toBeFocused();

  await page.reload();
  await expect(fold).toBeVisible();
  await cards(page).filter({ hasText: "Link 0" }).getByRole("button", { name: "Tune Kottke" }).click();
  await page.locator(".person-sheet").getByRole("radio", { name: "Pause" }).check();
  await page.keyboard.press("Escape");
  await expect(fold).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Essay", "Day before"]);

  await page.goto("/?feed=rewind&people=Kottke");
  await expect(titles(page)).toHaveCount(8);
});
