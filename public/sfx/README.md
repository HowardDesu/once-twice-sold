# Optional Custom Audio Samples

By default, **Once, Twice, Sold!** synthesizes all SFX and tabletop foley live via the Web Audio API (zero audio download required, works offline immediately).

To override any cue or foley sound with your own `.mp3` or `.wav` file:

1. Drop the file into this folder (`public/sfx/`), e.g. `gavel-bang.mp3` or `card-snap.wav`.
2. Map its `SfxCueId` or `SfxFoleyKind` key in `public/sfx/manifest.json`:

```json
{
  "files": {
    "GAVEL_BANG": "/sfx/gavel-bang.mp3",
    "CARD_SNAP": "/sfx/card-snap.wav",
    "COIN_CLINK": "/sfx/coin-clink.mp3",
    "YOU_WON": "/sfx/you-won.mp3"
  }
}
```

Any unmapped cues (or failed loads while offline) automatically fall back to the built-in Web Audio synthesizer. Open the in-app **SFX Soundboard** to verify which cues show a `SAMPLE` badge.
