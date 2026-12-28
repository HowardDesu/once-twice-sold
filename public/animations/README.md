# Hero Animations (Lottie / Bodymovin JSON)

By default, **Once, Twice, Sold!** bundles 4 lightweight Bodymovin / Lottie v5.7.4 vector animations in this folder (`public/animations/`) and loads them lazily via `lottie-web`'s light SVG player (`lottie_light`).

## Available Animation Slots

| Slot ID | Bundled File | Used For |
| --- | --- | --- |
| `GAVEL_SLAM` | `gavel_slam.json` | Final gavel slam on **SOLD!** spotlight |
| `COIN_FOUNTAIN` | `coin_fountain.json` | Gold coin burst on **SOLD!** and Season Payout |
| `WINNER_TROPHY` | `winner_trophy.json` | Animated gallery chalice on **Game Over** podium |
| `BLIND_ENVELOPE` | `blind_envelope.json` | Shaking wax-seal envelope on **Blind Bid** stinger & reveal |
| `GOING_ONCE` | *(optional — SVG fallback)* | Stage 1 Open Bid gavel call |
| `GOING_TWICE` | *(optional — SVG fallback)* | Stage 2 Open Bid gavel call |

## Replacing or Adding Custom Lottie Animations

You can override any slot (or fill `GOING_ONCE` / `GOING_TWICE`) with your own free **CC0** or **Lottie Simple License** animation from [LottieFiles](https://lottiefiles.com/):

1. Download the animation in **Lottie JSON (`.json`)** format (keep files lightweight, ideally under ~30 KB, with transparent background).
2. Drop the `.json` file into this folder (`public/animations/`), e.g. `going_once.json`.
3. Map its slot ID in `public/animations/manifest.json`:

```json
{
  "files": {
    "GAVEL_SLAM": "/animations/gavel_slam.json",
    "COIN_FOUNTAIN": "/animations/coin_fountain.json",
    "WINNER_TROPHY": "/animations/winner_trophy.json",
    "BLIND_ENVELOPE": "/animations/blind_envelope.json",
    "GOING_ONCE": "/animations/going_once.json",
    "GOING_TWICE": "/animations/going_twice.json"
  }
}
```

## Automatic SVG Fallback & Accessibility

- Any unmapped slot, removed file, invalid JSON, or offline load failure automatically falls back to the built-in Phase 1 inline SVG animation with zero errors.
- When **`prefers-reduced-motion: reduce`** is enabled on the user's device, the app skips loading Lottie entirely and renders the calm static SVG fallback.
- Manifest URLs are validated strictly (only local `/animations/*.json` paths or `https://*.json` URLs are accepted).

## Phase 3: Browser-Only 3D Showpieces (TV & Desktop)

Three centerpiece slots (`GAVEL_SLAM`, `WINNER_TROPHY`, and `COIN_FOUNTAIN`) automatically play built-in real-time WebGL 3D showpieces in **TV Mode** and on **Desktop (`>= 900px`)** with zero software install required. Phones in **Pad** mode (and narrow viewports) stay on Lottie/SVG and never download `three`.

### 4-Tier Fallback Cascade

Each slot automatically resolves through this cascade until a tier succeeds:

`tvClips → Built-in WebGL 3D → Lottie JSON → Phase 1 SVG`

- Reduced-motion (`prefers-reduced-motion: reduce`) skips both 3D/clips and Lottie, rendering the calm Phase 1 SVG fallback.

### Custom Transparent Clips (`tvClips`)

To replace any slot with a custom transparent video or animated image exported from browser-only 3D tools — such as **[Spline](https://spline.design)** (`spline.design`) or **[Jitter](https://jitter.video)** (`jitter.video`):

1. Export a **transparent WebM (VP9 alpha)** clip, plus optional **HEVC `.mov`** (for Safari alpha) and/or an animated **`.webp`** / **`.apng`** / **`.png`** / **`.gif`** fallback image (`.mp4` is also accepted).
2. Drop the files into this folder (`public/animations/`), e.g. `gavel_slam.webm`, `gavel_slam.mov`, `gavel_slam.webp`.
3. Map them under `"tvClips"` in `public/animations/manifest.json` (shorthand single URL strings are also supported):

```json
{
  "files": {
    "GAVEL_SLAM": "/animations/gavel_slam.json",
    "COIN_FOUNTAIN": "/animations/coin_fountain.json",
    "WINNER_TROPHY": "/animations/winner_trophy.json",
    "BLIND_ENVELOPE": "/animations/blind_envelope.json"
  },
  "tvClips": {
    "GAVEL_SLAM": {
      "webm": "/animations/gavel_slam.webm",
      "mov": "/animations/gavel_slam.mov",
      "fallbackImage": "/animations/gavel_slam.webp"
    }
  }
}
```

As with `"files"`, clip URLs are validated strictly: only local `/animations/*` paths or `https://*` URLs with matching extensions (`.webm`, `.mov`, `.mp4`, `.webp`, `.apng`, `.png`, `.gif`) are accepted.

## Testing Animations In-App

Open the in-app **Test SFX → Hero Animations** section to preview each core slot alongside its live badge (`CLIP`, `3D`, `LOTTIE`, or `SVG`) and paired audio cue. Use the **`3D TV`** / **`Lottie`** toggle right in that section to compare modes live.
