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

## Testing Animations In-App

Open the in-app **SFX Soundboard → Hero Animations (Lottie / SVG)** section to preview each core slot alongside its live `LOTTIE` or `SVG` badge and paired audio cue.
