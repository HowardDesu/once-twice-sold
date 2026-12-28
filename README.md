# Once, Twice, Sold!

[![Play Live](https://img.shields.io/badge/Play_Live-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)](https://once-twice-sold.howardata-py.workers.dev/)
[![CI](https://github.com/HowardDesu/once-twice-sold/actions/workflows/ci.yml/badge.svg)](https://github.com/HowardDesu/once-twice-sold/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![100% Vibe-Coded with Gemini](https://img.shields.io/badge/100%25_Vibe--Coded-with_Gemini-4285F4?logo=googlegemini&logoColor=white)

**Play now:** https://once-twice-sold.howardata-py.workers.dev/

A mobile-first React + TypeScript tabletop **art-auction** companion web app — built for playing around a real table with friends on their phones (no app install required).

> **100% Vibe-Coded:** This entire repository was vibe-coded with **Google Gemini** (via Google Antigravity) — directed, playtested, and iterated by Howard without hand-writing the code.

> *An independent, non-commercial open-source project inspired by classic art-auction tabletop mechanics. Not affiliated with or endorsed by any board game publisher. All artwork, artist names, audio synthesis, and code in this repository are original.*

## Features
- **5 Auction Styles** across **4 Seasons**:
  - **Open Bid** (live rolling auction with `GOING ONCE → GOING TWICE → SOLD!`)
  - **Once Around** (one clockwise offer each, ending with the Auctioneer)
  - **Blind Bid** (secret bids with a dramatic **Fist-Open** reveal, `+$1` tie rebid, and official Seller-first tiebreaker — else closest clockwise)
  - **Fixed Price** (Auctioneer names a price capped by cash; low-cash warning & `$0` preset included)
  - **Double Auction** (pair with a matching artist or pass clockwise for takeover)
- **70-Card Original Gallery Deck** (`12 Crimson Vale · 13 Sora Ren · 14 Mina Verde · 15 Otis Vance · 16 Nyx Moreau`) with `$30 / $20 / $10` seasonal top-3 payouts and left-to-right tiebreakers.
- **Standard (3–5P) & Experimental Expansion (3–10P)** modes with configurable deal counts, round-end limit, deck multiplier (`1× / 2× / 3×`, auto `2×` for `6–10P`), and starting cash.
- **Tabletop TV / Big Screen + Phone Controller View**: 1-tap `Full | Pad | TV` switcher (`?view=tv` / `?view=controller`) for Jackbox-style play where everyone watches one shared easel/collector board while bidding privately on their phones.
- **Multi-Language Support (i18n)**: full **English (`en`)**, **Simplified Chinese (`zh-CN`)**, and **Japanese (`ja`)** UI, rules, announcements, and ledger logs with a persisted language switcher.
- **Private Cash & Secret Mid-Game Totals**: player cash stays hidden mid-game (even from the Host) unless `Public Cash` is toggled on, and Season Summaries show only `$` earned until final Game Over reveal.
- **Interactive 📖 Rules & How-to-Play Guide**: 5-step onboarding tour, all 5 auction rules, tiebreakers, a worked scoring example, and an animated turn demo right inside the app.
- **End-of-Game Awards & Shareable Recap**: automated superlatives (`Biggest Spender`, `Bargain Hunter`, `Most Overpaid Blind Bid`, `Top Seller`) plus 1-tap **Copy Recap** for sharing results after game night.
- **Reusable Custom Art Packs**: upload your own artwork and export/import reusable JSON art packs for `12/13/14/15/16` themed decks, alongside **3 Preset Art Packs** (Classic Bauhaus, Cozy Gallery Motifs, 8-Bit Pixel Gallery).
- **PWA "Add to Home Screen"**: installable mobile web app support for full-screen, distraction-free play on iOS and Android.
- **Built for Real Table Nights**:
  - **Relaxed Table (Untimed)** default with manual post-auction **SOLD! / NO SALE** spotlight hold, plus optional **Timed Party** mode with countdowns.
  - **8 Switchable UI Themes**: Cozy Gallery, Woodland Table, Sakura Café, Retro Toybox, Original Mono, 8-Bit Arcade, Animated Pop, and Art Deco Gala.
  - **Procedural Web Audio Tabletop Foley + In-App SFX Soundboard**: wooden gavel bang, card snap, coin clink, blind reveal countdown, subtle pitch variation, Master Volume slider, `ALL / MINE / OFF` modes, mobile haptics, optional custom `.mp3` / `.wav` samples ([`public/sfx/README.md`](public/sfx/README.md)), and drop-in Lottie hero animations ([`public/animations/README.md`](public/animations/README.md)).
  - **Lobby QR Code**, seat reordering / randomize / **Reindex (`P1..PN`)**, returning player name memory, **Host 5-step Undo**, **Pause / Resume**, disconnected auto-pilot, **Test Bots** (optional Bot Auto-Play), and one-tap **Rematch (Rotate 1st Seat)**.
- **Resilient Hosting & Sync**:
  - **Cloudflare Durable Object SQLite Persistence, WebSocket Hibernation & Idle Auto-Reset** for low-cost, durable room state across deployments and quiet periods.
  - **Mobile Lock-Screen Auto-Reconnect** so players seamlessly rejoin the table after waking their phones.
  - **Shared Pure TypeScript Engine** running across local PC + Wi-Fi (embedded Vite WebSocket server), Offline Hot-Seat sandbox (pure React `useReducer`, zero backend), standalone Node server (`server/index.ts`), and Cloudflare Workers + Durable Objects (`cloudflare/worker.ts`, one Durable Object per room).
- **Multi-Room Lobby & Per-Room Host**:
  - **Create / Join by 4-Character Room Code** (`?room=XXXX`) with shareable QR links (including `?room=XXXX&view=controller` from the TV screen) so 10 friends can split into two independent `3–5P` tables simultaneously.
  - **Creator Auto-Host, Optional Room PIN & Host Transfer**: the player who creates a room becomes Host automatically, can set/clear a per-room PIN, or transfer Host controls to another connected player anytime (`Switch Room` auto-hands off Host when leaving).

## Documentation
- **[Core Game Loop & State Machines (`docs/GAME_LOOP.md`)](docs/GAME_LOOP.md)** — Mermaid flowcharts for the 4-season lifecycle, all 5 auction state machines, tiebreakers, cumulative scoring, timers, and privacy boundaries.
- **[Private Party Easter Egg & Cloudflare Secrets Guide (`docs/EASTER_EGG_SETUP.md`)](docs/EASTER_EGG_SETUP.md)** — Step-by-step setup for `EASTER_EGG_PIN`, `EASTER_EGG_CONFIG`, per-artist 70-photo packs, Google Drive / R2 hosting, Cloudflare Secrets, and troubleshooting.
- **[Optional Custom Audio Samples (`public/sfx/README.md`)](public/sfx/README.md)** — How to drop custom `.mp3` / `.wav` foley files into `public/sfx/manifest.json` with automatic Web Audio fallback.
- **[Hero Animations (`public/animations/README.md`)](public/animations/README.md)** — Bundled Bodymovin / Lottie v5.7.4 hero animations, drop-in LottieFiles overrides via `public/animations/manifest.json`, and automatic SVG / reduced-motion fallback.

## Quick Start (Local PC & Mobile Wi-Fi)
```bash
npm install
npm run dev
```
1. Open `http://localhost:5173` on your PC and click **Create Room** (you become Host automatically — or enter a 4-letter code to join an existing table).
2. Scan the Lobby **QR Code** (it embeds `?room=XXXX`) on phones on the same Wi-Fi.
3. Optional: set a per-room PIN in the Host Console, or click **+ Add Test Player** to fill seats and solo-test with the **SEAT** bar or **Bot Auto-Play**.
4. Fallback server PIN defaults to `1234` (override anytime via the `HOST_PIN` env var).

## Scripts
- `npm run dev` — Vite dev server + embedded `/ws?room=XXXX` multi-room WebSocket server
- `npm test` — Run Vitest unit tests (`src/shared/__tests__/`)
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm run build` — Build static frontend into `dist/`
- `npm start` — Run standalone Node HTTP + multi-room WebSocket server serving `dist/` on `PORT` (default `8787`)

## Deploy to Cloudflare Workers + Durable Objects (Free Tier)
```bash
npm run build
npx wrangler secret put HOST_PIN
npx wrangler deploy
```
Uses `wrangler.jsonc` and `cloudflare/worker.ts` to host both static assets (`./dist`) and isolated SQLite-backed Durable Object rooms routed by `/ws?room=XXXX` (including isolated Durable Object previews for pull requests via the `previews` block in `wrangler.jsonc`). When connected to GitHub via Cloudflare Workers Git integration, merges to `main` deploy automatically; set `HOST_PIN` under **Settings → Runtime variables and secrets** as an optional admin fallback PIN (default `1234`).

### Optional Private Party Easter Egg (Cloudflare Secrets)
You can optionally unlock a private custom theme, friend artist names, and private photo pack for rooms created or configured with a matching secret PIN. Public rooms with no PIN or any other PIN never receive any Easter Egg metadata, overrides, or hints.

> For the complete step-by-step walkthrough (Lobby 1-click slot builder, Google Drive / R2 hosting, single-line JSON formatting, local dev testing, and troubleshooting), see **[`docs/EASTER_EGG_SETUP.md`](docs/EASTER_EGG_SETUP.md)**.

- `EASTER_EGG_PIN` *(required to enable)* — Secret room PIN (e.g., `my-party-pin`).
- `EASTER_EGG_CONFIG` *(optional)* — JSON object customizing `label`, `badge`, and any of the 5 `artists` keyed by `lite_metal`, `yoko`, `christin_p`, `karl_gitter`, `krypto`:
  ```json
  {
    "label": "Friday Party Edition",
    "badge": "🎉 VIP",
    "artists": {
      "lite_metal": { "name": "Friend One", "shortName": "FR1", "accentColor": "#DC2626" },
      "yoko": { "name": "Friend Two" },
      "christin_p": { "name": "Friend Three" },
      "karl_gitter": { "name": "Friend Four" },
      "krypto": { "name": "Friend Five" }
    }
  }
  ```
- `EASTER_EGG_ART_PACK_URL` *(optional)* — Private Art Pack JSON URL (e.g., `https://your-private-bucket.example.com/party-pack.json`) supporting `data:image/` or `https://` items. Export a ready-to-host JSON file directly from the Lobby's **Export Pack** button, or group photos per secret artist by canonical ID (`lite_metal`..`krypto`) or configured artist name/unique shortName:
  ```json
  {
    "version": 1,
    "packName": "Friday Party Pack",
    "artists": {
      "lite_metal": [{ "id": "p1", "title": "Photo 1", "dataUrl": "https://example.com/1.jpg" }],
      "Friend Two": ["https://example.com/2.jpg"]
    }
  }
  ```
- `EASTER_EGG_ART_PACK_TOKEN` *(optional)* — Bearer token sent as `Authorization: Bearer <token>` when fetching the art pack URL.

```bash
npx wrangler secret put EASTER_EGG_PIN
npx wrangler secret put EASTER_EGG_CONFIG
npx wrangler secret put EASTER_EGG_ART_PACK_URL
npx wrangler secret put EASTER_EGG_ART_PACK_TOKEN
```

## Contributing / Development Workflow
Changes follow a safe PR flow before going live:

`Feature branch → Pull Request → GitHub CI (typecheck, tests, build) → Merge to main → Cloudflare Workers auto-deploy`

Before opening a PR, run `npm run typecheck`, `npm test`, and `npm run build` locally.

## License
Released under the [MIT License](LICENSE).
