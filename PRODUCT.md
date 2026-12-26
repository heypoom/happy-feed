# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One user: Poom. They are prone to doomscrolling and keep landing on feeds that leave them sad (AI psychosis, politics). They open Happy Feed when the urge to scroll hits. That happens on the phone in bed late at night, on the phone in short bursts on the go, and in a desktop tab between work. Other people are not an audience. Other collection files are Poom's own themed lists.

## Product Purpose

Happy Feed lets Poom keep the scrolling habit and replaces what fills it. Everything in the feed comes from creators Poom chose by hand in `collection/*.json`. YouTube, blogs and RSS, and X (through a bridge) all become one kind of card. Success means a session that feels worth having and ends with a gentle cue to stop once Poom is caught up. A session that went on forever does not count as success.

## Positioning

There is no ranking for engagement. Only hand-picked sources are shown, plus a mute list that drops topics that cause harm. The feed is varied (no more than two cards in a row from one creator) and honest about freshness ("You're caught up").

## Operating Context

- A Cloudflare Worker at https://feed.poom.dev refreshes every source hourly and publishes the feed to R2, so it stays fresh without a deploy. A phone first loads a small manifest, the last month or so of posts, and today's deck, the older posts the hand and the stacks deal from (about 85 KB). Older years load as the scroll reaches them, or all at once when a filter needs every post. Substack rate-limits Cloudflare's network, so Poom refreshes it from the laptop (`bun run refresh -- --kind substack`).
- Collections are edited by hand as JSON. Each entry has a name, tags, and provider URLs (`youtube`, `rss`, `substack`, `website`, `twitter`, `facebook`).
- Filters by tag, source, and person live in the URL, so they can be bookmarked.
- New can start from an earlier month (`?from=2019-06`), set by dragging the scrubber on the right edge. The scrubber is off until it is turned on in the three-dots menu, and the choice stays on the device. It then runs newest first from the end of that month, with nothing dealt, and loads only the years it reaches.
- Search (`?q=`) sits on top of whatever filter is on, and with none it searches everything. In the feed it looks through every post of every year, newest first, with nothing dealt; posts marked read and people on pause still show, marked, since a search is often for something seen before. It matches every word typed in the title, the original YouTube title, the summary and the person's name, inside words and without regard to case or Latin accents. No AI still applies.
- YouTube titles and thumbnails are replaced with DeArrow's crowdsourced, non-sensational versions when a trusted one exists (top submission, locked or not downvoted); the original title stays on hover, and the No AI filter still checks it. DeArrow data is CC BY-NC-SA 4.0, fine for this personal, non-commercial feed with credit.
- Tapping a Bluesky or Mastodon post opens it in an in-app viewer (a bottom sheet on phones, a side panel on desktop) with the full text, images, link card, and quoted post, fetched from each network's public API. Replies are never shown, and mentions and hashtags are not links, so the viewer never leads back into the network. One "Open on Bluesky/Mastodon" link is the only exit.
- Every card can be favourited or marked read/watched. Marked posts leave the feed and rest in the Archive; Favourites and Archive are their own lists (`?view=favourites`, `?view=archive`). Both live in the browser's storage with a copy of each post, so they survive the post aging out of the feed. Optional sync words (no account, no email, not a secret) sync them between devices: each change is sent at once, and a device pulls when it comes back into view and every minute while open. The latest change per post wins, removals included. Without sync words, they stay on the device as before.
- Each person can be tuned to **More**, **Normal**, **Less** or **Pause** from the person button on any of their cards, or from the head of a feed filtered to them (which is where a paused person is resumed). The setting lives in the library by collection name, so it syncs with the sync words (latest change per person wins; on a tie, the one that shows less), and the collection JSON never changes. Pause takes a person out of New, the hand and Anytime until resumed. Less keeps their newest post of each local day in New and deals them a quarter as often. More deals them three times as often; New stays chronological. A person asked for by name shows in full whatever their level, and Favourites and Archive ignore tuning.
- Topic excludes are presets toggled in the app (today: "No AI", which hides posts whose title or summary mentions AI, AGI, Artificial Intelligence, Superintelligence, ChatGPT, GPT (GPT-5, GPTs), Claude, OpenAI, Anthropic, DeepSeek, Mistral, Gemini or Codex as a whole word, except posts whose title says "No AI", which stay visible. Claude Shannon, Claude Monet, Claude Debussy and Astral Codex are spared, so a post that only names them stays). The choice persists on the device, unlike the URL filters. The build-time `mute` list in a collection still removes posts for everyone.

## Capabilities and Constraints

- YouTube, RSS and website (feed autodiscovery) work without credentials. A YouTube API key adds each channel's back catalogue.
- X and Facebook need a self-hosted RSS bridge (`RSS_BRIDGE`, `RSS_BRIDGE_FACEBOOK`). No free route exists. That was measured 2026-11-11: nitter 410, xcancel 451, X syndication 429, and 10 public Nitter instances returned no tweets (nitter.net now shows X's cease-and-desist notice). People who also post on Bluesky or Mastodon are followed there instead, through their free public RSS.
- There is no age cutoff or per-source cap: the feed keeps every post a source publishes, and infinite scroll reaches all of it. Substack, Bluesky and Mastodon are backfilled through their public archive APIs (every post, without replies or reposts), falling back to RSS if an API fails. A blog whose RSS holds only recent posts can add an `archive` index page, which is scraped for dated post links. YouTube channel feeds hold only the latest 15 videos, so a YouTube Data API key (`YOUTUBE_API_KEY`) lets the weekly full run list every long-form upload. No short-form video: Shorts are never in the feed.
- Stack: Bun, TypeScript, Vite, vanilla TS client, static hosting on a Cloudflare Worker (deployed with the `cf` CLI).
- Three feeds. **New** is this week, newest first, with a daily hand woven in: one older post after every five new ones, at most eight, one per source, sources that were quiet this week first. Each says "From Aug 2022". **Anytime** ignores newness: a daily stack of 24 posts from every year, with sources taking turns so a 2,000-video channel weighs the same as a 12-post blog. Who goes first is a weighted draw from the day's hash, so a person tuned More or Less is more or less likely to get a seat in today's stack. It ends at "That's today's stack"; "Keep digging" deals the next one only on a tap.
- **Rewind** (in the three-dots menu beside New and Anytime, with No AI) goes back one bounded stop at a time, for when Poom wants to keep going back without an endless scroll. A stop is a week back to 2015, a month for 2008 to 2014 and a year before that, because the archive thins from about 68 posts a week to 2. Each ends with its last post, and the stop before is a tap away. A day shows at most three posts from one person, with the rest a tap away ("5 more from kottke.org"). Tapping the date opens a map of every month, shaded by how much was posted. It reopens at the last stop visited (kept on the device; the first visit starts at last week). Filters, No AI, tuning and read posts work as in New, and nothing is dealt. This week belongs to New.
- Dealing is by the device's local day and a hash of each post, so a reload deals the same cards and a new hand arrives at midnight. The pool is every post from before that day's week, counted in whole UTC days, so the build can publish each day's deck ahead. Nothing reshuffles on reload. Dealt posts are remembered (in the library, synced with the sync words) and sit out for 90 days once their day has passed. Favourites and archived posts are never dealt.
- Pull to refresh (touch screens) checks for a newer feed; in Anytime it also deals the next stack, exactly as "Keep digging" does.
- Older YouTube videos in a hand or a stack get their DeArrow title and thumbnail on demand: the client asks the Worker (`/dearrow/<videoId>`), which keeps one answer per video in R2 and asks DeArrow at most once a month per video. Builds only look up the last 60 days.

## Brand Commitments

The working name is "Happy Feed". The tone is calm and warm, never guilt-inducing.

## Evidence on Hand

The real content is Poom's collection in `collection/phoomparin.json`, which covers creative coding, coding, HCI and computer science creators. There are no testimonials or users beyond Poom, and none should be invented.

## Product Principles

1. **Curated over clever.** The feed only shows what Poom chose, and nothing is recommended by an algorithm.
2. **Nudge, don't nag.** Stopping cues are gentle and honest about freshness. They never shame or block.
3. **Variety is calming.** No single creator or topic dominates a stretch of the scroll.
4. **Sad stays out.** The mute list and the choice of sources protect mood before novelty.
5. **Works one-handed in the dark.** Phone at night is the hardest case to get right.

## Accessibility & Inclusion

Night-time reading on a phone needs comfortable dark mode and readable type at arm's length. Respect `prefers-reduced-motion`.
