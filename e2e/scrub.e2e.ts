import type { Page } from "@playwright/test";
import { expect, item, publishFeed, serveFeed, test } from "./fixtures";

const NOW = new Date();
const SOURCES = ["Ada", "Ben", "Cleo", "Dana", "Eli"];
const Y = NOW.getFullYear();
// Three whole years, two posts a month, set back far enough that none of them is ever recent.
const YEARS = [Y - 2, Y - 3, Y - 4] as const;
const path = (label: string | number) => `feed/items-${label}-0000abcd.json`;
const post = (date: Date, i: number) =>
  item({ id: `rss:${date.toISOString()}`, kind: i % 4 === 0 ? "youtube" : "rss", title: `Post of ${date.toISOString().slice(0, 10)}`, author: SOURCES[i % 5]!, tags: ["Play"], publishedAt: date.toISOString() }, 0);
const yearOf = (year: number) => Array.from({ length: 24 }, (_, i) => post(new Date(Date.UTC(year, 11 - Math.floor(i / 2), i % 2 ? 10 : 20, 12)), i));
const FEED = publishFeed(
  {
    [path("recent")]: Array.from({ length: 30 }, (_, i) => post(new Date(NOW.getTime() - (i + 1) * 12 * 3_600_000), i)),
    ...Object.fromEntries(YEARS.map((year) => [path(year), yearOf(year)])),
  },
  { tags: ["Play"], kinds: ["rss", "youtube"], errors: [] },
);

const thumb = (page: Page) => page.getByRole("slider", { name: "Go back in time" });
const month = (page: Page) => page.locator(".month").first();
const monthName = (year: number, index: number) => new Date(year, index, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
// The stop for the quarter ending in `endMonth` (1 to 12): stop 0 is the quarter we are in.
const stopFor = (year: number, endMonth: number) => (Y - year) * 4 + Math.floor(NOW.getMonth() / 3) - (endMonth / 3 - 1);

function yearRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const label = /items-(\d{4})-/.exec(request.url())?.[1];
    if (label) seen.push(label);
  });
  return seen;
}

// The scrubber is off until the menu turns it on, so every test but the menu's starts with it on.
async function open(page: Page, url = "/", scrubber = true): Promise<void> {
  if (scrubber) await page.addInitScript(() => localStorage.setItem("scrubber", "on"));
  await serveFeed(page, FEED);
  await page.goto(url);
  await expect(page.getByRole("article").first()).toBeVisible();
}

// Where the handle's middle goes to land on a stop.
async function pointFor(page: Page, stop: number): Promise<{ x: number; from: number; to: number }> {
  const handle = (await thumb(page).boundingBox())!;
  const track = (await page.locator(".scrub").boundingBox())!;
  const last = Number(await thumb(page).getAttribute("aria-valuemax"));
  const middle = handle.height / 2;
  return { x: handle.x + handle.width / 2, from: handle.y + middle, to: track.y + middle + ((track.height - handle.height) * stop) / last };
}

async function dragTo(page: Page, stop: number): Promise<void> {
  await page.evaluate(() => scrollTo(0, innerHeight * 2));
  await expect(page.locator(".scrub")).toHaveClass(/shown/);
  const { x, from, to } = await pointFor(page, stop);
  await page.mouse.move(x, from);
  await page.mouse.down();
  await page.mouse.move(x, (from + to) / 2);
  await page.mouse.move(x, to);
}

test("dragging the handle starts New from that quarter, loading only its year", async ({ page }) => {
  const years = yearRequests(page);
  await open(page);
  await dragTo(page, stopFor(YEARS[1], 6));
  await expect(page.locator(".scrub-bubble")).toHaveText(new RegExp(`Apr.*Jun ${YEARS[1]}`));
  expect(years).toEqual([]);
  await page.mouse.up();

  await expect(month(page)).toHaveText(monthName(YEARS[1], 5));
  await expect(page).toHaveURL(`/?from=${YEARS[1]}-06`);
  await expect(page.getByRole("article").first()).toContainText(`Post of ${YEARS[1]}-06-20`);
  await expect(page.locator("time.dealt")).toHaveCount(0);
  expect(years[0]).toBe(String(YEARS[1]));
  expect(years).not.toContain(String(YEARS[0]));
});

test("back at today, a year loaded by a jump never sits under a year that is missing", async ({ page }) => {
  // The newest of the older years never arrives.
  await open(page);
  await page.route(`**/${path(YEARS[0])}`, () => {});
  await dragTo(page, stopFor(YEARS[1], 6));
  await page.mouse.up();
  await expect(month(page)).toBeVisible();
  await page.getByRole("button", { name: "Back to today" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.locator(".month")).toHaveCount(0);
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(60);
  }
  await expect(page.getByText("You're all caught up!")).toBeAttached();
  await expect(page.getByRole("main").getByText(`Post of ${YEARS[1]}-06-20`)).toHaveCount(0);
  await expect(page.getByText("That's everything")).toHaveCount(0);
});

test("scrolling on from a month runs through every older month to the beginning", async ({ page }) => {
  await open(page, `/?from=${YEARS[1]}-03`);
  await expect(month(page)).toHaveText(monthName(YEARS[1], 2));
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(page.getByText("That's the very beginning")).toBeVisible({ timeout: 100 });
  }).toPass();
  await expect(page.locator(".month")).toHaveCount(3 + 12);
  await expect(page.getByRole("article")).toHaveCount(2 * (3 + 12));
});

test("arrow keys move by quarter, Enter lands, and Esc leaves the feed where it was", async ({ page }) => {
  await open(page);
  await thumb(page).focus();
  await page.keyboard.press("PageDown");
  await expect(page.locator(".scrub")).toHaveClass(/scrubbing/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".scrub")).not.toHaveClass(/scrubbing/);
  await expect(thumb(page)).toHaveAttribute("aria-valuetext", "Today");
  await expect(page).toHaveURL("/");

  for (let i = 0; i < stopFor(YEARS[0], 9); i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(month(page)).toHaveText(monthName(YEARS[0], 8));
  await expect(thumb(page)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(page.locator(".month")).toHaveCount(0);
});

test("the date holds under a format tab and leaves with Anytime", async ({ page }) => {
  await open(page, `/?from=${YEARS[0]}-06`);
  await page.locator(".tabs").getByRole("button", { name: /^Watch/ }).click();
  await expect(page).toHaveURL(`/?from=${YEARS[0]}-06&show=watch`);
  await expect(month(page)).toHaveText(monthName(YEARS[0], 5));
  await page.getByRole("button", { name: "Anytime" }).click();
  await expect(page).toHaveURL("/?feed=anytime&show=watch");
  await expect(page.locator(".scrub")).toBeHidden();
  await expect(page.getByRole("button", { name: "Back to today" })).toBeHidden();
});

test("a year that fails to load says so and can be tried again", async ({ page }) => {
  await serveFeed(page, FEED);
  let down = true;
  await page.route(`**/${path(YEARS[1])}`, (route) => (down ? route.fulfill({ status: 503 }) : route.fallback()));
  await page.goto(`/?from=${YEARS[1]}-06`);
  await expect(page.getByText(`Couldn't reach ${monthName(YEARS[1], 5)}`)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(month(page)).toHaveText(monthName(YEARS[1], 5));
});

test("a touch drag on the handle from the top of the page does not pull to refresh", async ({ page, isMobile }) => {
  test.skip(!isMobile, "touch only");
  await open(page, `/?from=${YEARS[0]}-06`);
  await expect(month(page)).toBeVisible();
  await expect(page.locator(".scrub")).toHaveClass(/shown/);
  const touch = await page.context().newCDPSession(page);
  // The handle rests after a moment, and a morph covers the page while it runs; a nudge wakes the handle.
  await expect(async () => {
    await page.evaluate(() => dispatchEvent(new Event("scroll")));
    const { x, from } = await pointFor(page, 0);
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest(".scrub"), [x, from])).toBe(true);
  }).toPass();
  const { x, from, to } = await pointFor(page, stopFor(YEARS[1], 6));
  const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  await send("touchStart", from);
  for (let i = 1; i <= 8; i++) await send("touchMove", from + ((to - from) * i) / 8);
  await expect(page.locator("html")).not.toHaveClass(/pulling/);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await send("touchEnd");
  await expect(month(page)).toHaveText(monthName(YEARS[1], 5));
});

test("the scrubber is off until the menu turns it on, only in New, and the choice is kept", async ({ page, isMobile }) => {
  const month = `${YEARS[0]}-06`;
  await open(page, `/?from=${month}`, false);
  const scrub = page.locator(".scrub");
  const more = page.getByRole("button", { name: "More options" });
  const toggle = page.locator(".more-menu").getByRole("button", { name: "Scrubber" });
  await expect(page.getByRole("button", { name: "Back to today" })).toBeVisible();
  await expect(scrub).toHaveAttribute("hidden");
  await more.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(scrub).not.toHaveAttribute("hidden");
  await expect(scrub).toHaveClass(/shown/);
  await expect(page).toHaveURL(new RegExp(`from=${month}$`));

  await page.reload();
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(scrub).not.toHaveAttribute("hidden");
  await page.getByRole("button", { name: "Anytime", exact: true }).click();
  await more.click();
  await expect(page.locator(".more-menu").getByRole("button")).toHaveText(["Rewind", "No AI"]);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await more.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  if (isMobile) await expect(scrub).toHaveCSS("visibility", "hidden");
  await toggle.click();
  await expect(scrub).toHaveAttribute("hidden");
  await page.reload();
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(scrub).toHaveAttribute("hidden");
});
