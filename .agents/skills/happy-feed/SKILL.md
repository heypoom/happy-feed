---
name: happy-feed
description: Develop the Happy Feed repo (feed.poom.dev). Use when adding sources to the collection, changing the feed client, design or sidebar, touching the build/fetch pipeline, or deploying.
---

# Happy Feed

A personal, calm feed for one owner (Poom) who is escaping doomscrolling. Read first, every time:

- `PRODUCT.md`: who it's for and the product principles. Every change serves "calm, curated, honest about freshness".
- `DESIGN.md`: the visual system (tokens, ten tag hues, components). Update it whenever a component changes.
- `README.md`: sources, collection schema, commands, deploy.

## Map

- `worker/index.ts` is the Worker: an hourly cron runs `refresh()` (`scripts/sources.ts`: one `SourceRecord` per source in R2 `sources/`, merged by id, head depth once a source has worked) then `publish()` (`scripts/publish.ts`: dedupe, `dearrow.ts`, `recent` and per-year chunks in the trimmed wire format of `src/shared/wire.ts`, a deck per UTC day around now, `feed/manifest.json` last). Its `fetch` serves `/feed/*` from the `FEED` bucket. One provider per file in `scripts/providers/`; `http.ts` retries once.
- `scripts/refresh.ts` (`bun run refresh`) runs the same refresh and publish from the laptop, through the `cf` CLI for the live bucket (`scripts/cf-store.ts`); `--local` fills the bucket `bun run dev` serves through one Miniflare runtime that `scripts/local-r2.mjs` keeps up under Node (`scripts/local-store.ts`), since `cf --local` boots a runtime per object and now and then never exits. An empty local bucket shows "The feed is napping"; `bun run seed` (`scripts/seed.ts`) copies the published feed into it without touching sources, so prefer it unless the fetch or publish code is what you're testing. All logic is tested over `MemoryStore` in `scripts/feed.test.ts`.
- `src/main.ts` is the whole vanilla-TS client: `start()` loads the manifest, the `recent` chunk and today's deck; `loadArchive()` loads year chunks (the next one as New runs out, all of them for a tag, source or person filter) and `addArchive()` folds them in; `render()` → `viewItems()` → `renderControls()` / `renderCard()`, `openViewer()` for Bluesky/Mastodon, `h()` builds DOM. Pure, tested logic lives in `src/shared/`.
- `scrubTimeline()` is New's scrubber; its stops and `runFrom()` live in `src/shared/timeline.ts`. A jump can load 2019 while 2025 is missing, so New shows only posts `runFrom()` allows: an unbroken run of loaded years. Keep any new use of `feed.items` in New behind it.
- State: filters in the URL (`from`, `show`, `tags`, `kind`, `people`, `view`); No AI in `localStorage.hide`; favourites/archive in `localStorage["library:v1"]`, with removal times in `removed` so merges are last-write-wins per post; optional sync words (`localStorage.sync`) hash to a key, and `POST /sync/<key>` (`worker/sync.ts`) merges into R2 `sync/<key>.json` and returns the result. Both are keyed on item ids (`kind:<provider id>`), which must never change.
- R2 `state/` holds YouTube ids, scraped archive pages and DeArrow lookups between runs. Builds look up DeArrow only for the last 60 days of videos; never bulk-query it over the back catalogue.
- `YOUTUBE_API_KEY` (Worker secret, `.env` on the laptop) makes full runs list each channel's `UULF` long-form playlist. Shorts (`/shorts/` URLs) are dropped in the provider and again at publish. Credentials go in request headers, never URLs: HttpError messages reach the public manifest.

## Add a source

The owner writes `Name URL (Tag)`.

When suggesting or vetting sources, leave out anyone whose output is mostly:

- ragebait or outrage-driven takes,
- clickbait titles or thumbnails,
- AI psychosis content,
- content about using coding agents (tool walkthroughs, agent workflows, "how I ship with agents").

Playful or thoughtful writing about LLMs and AI is welcome. Only content purely about using agents is excluded. Politics isn't excluded on its own. Flag a borderline pick to the owner rather than silently dropping it.

1. Append one line per entry at the end of `collection/phoomparin.json`, keeping the name exactly as written. One person with several sources is one entry with several keys.
2. Resolve the URL to a working source key: `youtube` for `@handle`; a Substack profile (`substack.com/@x`) is not a feed, so use the publication domain; X has no free route, so follow the person on `bluesky` or `mastodon` instead; a blog whose RSS holds only recent posts gets an `archive` index page too.
3. Done when `bun run refresh -- --local --author "<Name>"` lists the new author with a nonzero count and no failure. After the owner deploys, the next hourly run picks the source up; `bun run refresh -- --author "<Name>"` publishes it right away.
4. Any collection edit (a new source, a tag, a rename, a mute word) needs a deploy to stick. The Worker bundles the collection at deploy time and every hourly run publishes from that copy, so a laptop refresh without a deploy is undone at the next :17. Pushing `main` deploys through the GitHub workflow.

An eleventh tag would reuse a hue: add a hue to the `:root`, dark-media and `[data-theme="dark"]` token blocks plus `HUES` in `src/shared/hues.ts`, with ink-on-wash and on-jewel contrast at 4.5:1 or more in both themes.

## Change the UI

Phones are the primary scene (one-handed, at night). Desktop is a 300px sticky rail plus a 2–3 column grid, all inside `@media (min-width: 1024px)`.

1. For design work, use the installed `impeccable` skill; its detector hook runs on UI edits.
2. Verify on the real render, not by reasoning: a puppeteer script (`createRequire("<repo>/package.json")("puppeteer")` against `bun run build` + `vite preview` on :4173) at 390px and 1280px, light and dark. Measure: horizontal overflow is 0, element positions, counts, no page errors. Look at the screenshots.
3. Done when the measurements match the intent, `bun test` shows `0 fail`, `bun run e2e` shows `0 failed`, and `DESIGN.md` describes what shipped.

## Deploy

`bun run deploy` builds the site and the Worker and runs `cf deploy`. A deploy changes code only; the feed refreshes on the Worker's cron. If `cf` reports it is not authenticated, the owner runs `npx cf auth login` (it opens a browser). The GitHub workflow only deploys once a `CLOUDFLARE_API_TOKEN` repo secret exists; check `gh secret list`.

Done when the live site serves the change: `curl -s https://feed.poom.dev/feed/manifest.json | jq '.generatedAt, .errors'` for data, or grep the live JS bundle for UI. Cloudflare serves a mix of old and new files for a few seconds after deploy, so poll before calling it a failure. Substack rate-limits Cloudflare's network, so its sources can show as errors after a cron run; `bun run refresh -- --kind substack` refreshes them from the laptop. Bob Nystrom's blog (journal.stuffwithstuff.com) answers every Worker fetch with an nginx 403 but serves the laptop, so his error after a cron run is expected; `bun run refresh -- --author "Bob Nystrom"` picks up new posts. The publish step lists every stored source's last error, so read a source's `status.at` before blaming the run you just made.

## Working agreements

- Commit each verified unit with a scoped prefix (`collection:`, `client:`, `feed:`, `rail:`, `cards:`, `design:`, `docs:`, `deploy:`). The owner pushes.
- E2E specs in `e2e/*.e2e.ts` (not `.spec.ts`, which `bun test` would collect) use `e2e/fixtures.ts`: a fixture manifest with a recent and an older chunk, and every non-localhost request aborted. Never let an e2e test load the real feed or refetch sources; that sends traffic to other people's sites.
- Read test results by the counts line (`grep -E "(pass|fail)"`); a `tail -1` hid a failing test once.
- Product rules that are easy to break: the viewer never shows replies, and mentions or hashtags are plain text; No AI checks the title, original title and summary, but a title saying "No AI" keeps the post; dedupe keys include the URL query (every YouTube video is `watch?v=`); the feed has no age cutoff.
- Contrast: compute it from the hex tokens. Values built with `color-mix()` come back from `getComputedStyle` as `color(srgb …)` and break naive parsers.
- Put multi-line scripts in a file rather than inline heredocs; the command safety check rejects some inline ones.
- Replies to the owner: short, measured numbers, before/after tables for layout or data changes, and say plainly when something was not verified.
