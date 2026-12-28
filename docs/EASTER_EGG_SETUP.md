# Private Party Easter Egg & Cloudflare Secrets Setup Guide

This guide walks through configuring the optional **Secret Room PIN Easter Egg** for **Once, Twice, Sold!** — allowing a private friend group to unlock custom artist names, a VIP banner, and a dedicated 70-photo deck while keeping the public open-source repo and public rooms 100% generic.

> [!NOTE]
> All examples in this guide use placeholder values (`my-party-pin`, `Friend One`..`Friend Five`, `example.com`). Never commit real friend names, PINs, tokens, or private photo URLs to Git.

---

## 1. How It Works & Privacy Model

```mermaid
flowchart LR
    PUB["Public Room (no PIN / other PIN)"] --> WORKER["Cloudflare Worker"]
    VIP["Private Room (matches EASTER_EGG_PIN)"] --> WORKER
    WORKER --> DO_PUB["Durable Object (Default Artists, No VIP Hints)"]
    WORKER --> DO_VIP["Durable Object (Loads EASTER_EGG_CONFIG)"]
    DO_VIP -->|"HTTPS GET (15s timeout)"| PACK["Private JSON Photo Pack (Google Drive / R2)"]
    PACK -->|"customArtId deduplicated in SQLite"| DO_VIP
```

- **Public rooms** never receive any Easter Egg metadata, overrides, banner, or hints that an Easter Egg exists.
- **Zero personal data in Git**: All custom names, badges, PINs, and photo URLs live exclusively in **Cloudflare Workers Runtime Secrets** (or local shell environment variables).
- **No secret leakage**: `EASTER_EGG_PIN`, `EASTER_EGG_ART_PACK_URL`, and `EASTER_EGG_ART_PACK_TOKEN` are never broadcast over WebSockets and never saved inside Durable Object snapshots.
- **Storage-safe**: Uploaded and fetched photos are stored as separate rows in the Durable Object's `custom_art` SQLite table and referenced from cards via `customArtId`, keeping room state snapshots tiny (`< 25 KB`).

---

## 2. Environment Variables & Secrets Reference

| Name | Required | Purpose |
| --- | --- | --- |
| `EASTER_EGG_PIN` | Yes *(to enable)* | Secret room PIN that activates the Easter Egg when a room is created with it or unlocked with it under **Room Host PIN**. |
| `EASTER_EGG_CONFIG` | Optional | Single-line JSON customizing the VIP banner `label`, `badge`, and any of the 5 `artists`. Defaults to `Party Edition`, `🎉 VIP`, and standard artist names if omitted or malformed. |
| `EASTER_EGG_ART_PACK_URL` | Optional | HTTPS URL pointing to a `version: 1` Art Pack JSON file (`http://localhost` / `http://127.0.0.1` also allowed for local testing). Fetched with a `15s` timeout. |
| `EASTER_EGG_ART_PACK_TOKEN` | Optional | Secret sent as `Authorization: Bearer <token>` when fetching `EASTER_EGG_ART_PACK_URL` from a protected endpoint. |

> [!TIP]
> `HOST_PIN` is separate from `EASTER_EGG_PIN`. `HOST_PIN` is the optional server-wide admin fallback PIN for claiming Host controls (defaults to `1234`). Using `EASTER_EGG_PIN` as a room's PIN unlocks both Host controls for that room **and** the Easter Egg.

---

## 3. Step 1 — Configure `EASTER_EGG_CONFIG`

Map your 5 custom artist names to the 5 canonical artist slots. **Board order, card counts, and tiebreakers never change** — only display fields (`name`, `shortName`, `accentColor`, `secondaryColor`) are overlaid.

| Canonical ID | Board Order | Cards (1× Deck) | Default Artist | Default Color |
| --- | --- | --- | --- | --- |
| `lite_metal` | 1st *(wins ties)* | 12 | Crimson Vale | `#DC2626` |
| `yoko` | 2nd | 13 | Sora Ren | `#D97706` |
| `christin_p` | 3rd | 14 | Mina Verde | `#059669` |
| `karl_gitter` | 4th | 15 | Otis Vance | `#2563EB` |
| `krypto` | 5th | 16 | Nyx Moreau | `#7C3AED` |

### Validation & Formatting Limits
- `label`: up to `40` characters (shown in the Lobby banner and room title).
- `badge`: up to `16` characters (short tag beside the label, e.g. `🎉 VIP`).
- `name`: up to `24` characters.
- `shortName`: up to `6` characters, auto-uppercased. **Keep each `shortName` unique** (if omitted, it auto-derives from the first 6 non-space characters of `name` — e.g. `Friend One` and `Friend Two` would both become `FRIEND`, so set explicit unique `shortName` values!).
- `accentColor` / `secondaryColor`: strict 6-digit hex color (`#RRGGBB`). Invalid colors safely fall back to defaults.

### Pretty-Printed Example
```json
{
  "label": "Friday Party Edition",
  "badge": "🎉 VIP",
  "artists": {
    "lite_metal": { "name": "Friend One", "shortName": "FR1", "accentColor": "#DC2626" },
    "yoko": { "name": "Friend Two", "shortName": "FR2", "accentColor": "#D97706" },
    "christin_p": { "name": "Friend Three", "shortName": "FR3", "accentColor": "#059669" },
    "karl_gitter": { "name": "Friend Four", "shortName": "FR4", "accentColor": "#2563EB" },
    "krypto": { "name": "Friend Five", "shortName": "FR5", "accentColor": "#7C3AED" }
  }
}
```

### Copy-Ready Single-Line JSON (for Cloudflare Dashboard)
```json
{"label":"Friday Party Edition","badge":"🎉 VIP","artists":{"lite_metal":{"name":"Friend One","shortName":"FR1","accentColor":"#DC2626"},"yoko":{"name":"Friend Two","shortName":"FR2","accentColor":"#D97706"},"christin_p":{"name":"Friend Three","shortName":"FR3","accentColor":"#059669"},"karl_gitter":{"name":"Friend Four","shortName":"FR4","accentColor":"#2563EB"},"krypto":{"name":"Friend Five","shortName":"FR5","accentColor":"#7C3AED"}}}
```

---

## 4. Step 2 — Build Your Per-Artist Photo Pack (Up to 70 Photos)

Each photo is explicitly bound to one artist slot so cards never mix between friends.

### Option A (Recommended): Lobby Slot Builder → 1 Exported JSON
This produces **one single JSON file** (`once-twice-sold-art-pack.json`) containing all 5 artists, with photos automatically resized to `380px` JPEG (`q=0.78`, typically `~2–3.5 MB` total for all 70 photos):

1. Open your deployed site and create/unlock a room with your `EASTER_EGG_PIN`.
2. In the Lobby's **Art Deck & Custom Uploads** panel, you will see 5 clickable pills showing your custom artist names and card quotas (`0/12`, `0/13`, `0/14`, `0/15`, `0/16`).
3. Click **Artist 1's pill** and upload up to 12 photos for them (shows `12/12 ✓`).
4. Click **Artist 2's pill** and upload up to 13 photos (switching pills keeps all previously uploaded photos).
5. Repeat for Artists 3 (`14`), 4 (`15`), and 5 (`16`).
6. Use each thumbnail's dropdown to reassign any misplaced photo, or `×` to remove a single photo.
7. Confirm the VIP banner shows `✓ 5/5 artists` and no unwanted `AUTO` warning.
8. Click **⬇ Export Pack** **once**. Your browser downloads one JSON file with canonical `artistId` values (`lite_metal`..`krypto`) already stamped on every photo.

> [!NOTE]
> You do not need all 70 photos to start. If an artist has e.g. `3` dedicated photos, all of that artist's cards cycle strictly through those `3` photos and never pull from another artist or the `AUTO` pool. In **Expansion (`2×`)** mode, the same 70-photo mapping is reused automatically.

### Option B: Hand-Authored Grouped JSON (HTTPS URLs or Data URLs)
If you host individual images on an HTTPS bucket/CDN, you can write a grouped JSON file by hand using `"artists"` (or `"byArtist"`). Keys can be canonical IDs (`lite_metal`..`krypto`), your configured artist **full names**, or **unique `shortName`s**:

```json
{
  "version": 1,
  "packName": "Friday Party Pack",
  "artists": {
    "lite_metal": [
      "https://your-private-bucket.example.com/artist1-01.jpg",
      { "id": "a1-2", "title": "Memory 2", "dataUrl": "https://your-private-bucket.example.com/artist1-02.jpg" }
    ],
    "Friend Two": [
      "https://your-private-bucket.example.com/artist2-01.jpg"
    ]
  }
}
```

- Unknown or ambiguous artist keys (e.g., a typo or a `shortName` shared by two artists) are **strictly skipped** instead of silently leaking into another artist or the `AUTO` pool.
- Flat `"items"` arrays with `"artistId"` or `"artist"` are also supported.
- Maximum pack size is **70 photos** (`data:image/` items up to `350,000` chars each; `https://` URLs up to `2,048` chars each).

---

## 5. Step 3 — Host the Photo Pack JSON

### Option 1: Google Drive (Free, No Credit Card Required)
1. Upload your single `once-twice-sold-art-pack.json` file to Google Drive.
2. Right-click the file → **Share** → **General access** → change to **Anyone with the link** (**Viewer**).
3. Copy the sharing link, which looks like:
   ```text
   https://drive.google.com/file/d/<FILE_ID>/view?usp=sharing
   ```
4. Convert it into a direct download URL for `EASTER_EGG_ART_PACK_URL`:
   ```text
   https://drive.google.com/uc?export=download&id=<FILE_ID>
   ```
5. Leave `EASTER_EGG_ART_PACK_TOKEN` unset.

*Because 70 resized photos are only `~2–3.5 MB`, Google Drive serves the JSON directly without triggering a virus-scan confirmation page. To update photos later without changing the secret URL, use **Manage versions → Upload new version** on the same Drive file, then click **Reload Photos** in the Lobby.*

### Option 2: Cloudflare R2 / Private HTTPS Server
1. Upload the JSON to your bucket or private API endpoint served over `https://`.
2. Set `EASTER_EGG_ART_PACK_URL` to that HTTPS URL.
3. If the endpoint requires authentication, set `EASTER_EGG_ART_PACK_TOKEN` (sent as `Authorization: Bearer <token>`).

---

## 6. Step 4 — Set Secrets in Cloudflare Workers

### Method A: Cloudflare Dashboard UI
1. Go to **Workers & Pages** → select your Worker (`once-twice-sold`).
2. Open **Settings** → **Variables and Secrets**.
3. Ensure **Production** is selected (not *Previews Base*, unless you also want secrets on PR previews).
4. Click **+ Add** for each secret you need, choose **Type: Secret**, and double-check for **no leading/trailing spaces** in the variable name:
   - `EASTER_EGG_PIN` → e.g. `my-party-pin`
   - `EASTER_EGG_CONFIG` → single-line JSON from Step 1
   - `EASTER_EGG_ART_PACK_URL` → direct HTTPS URL from Step 3
   - `EASTER_EGG_ART_PACK_TOKEN` → *(only if your host requires Bearer auth)*
5. Save/Deploy the changes so the updated runtime secrets take effect.

### Method B: Wrangler CLI
Run from the repo root (values are entered interactively and never stored in shell history):

```bash
npx wrangler secret put EASTER_EGG_PIN
npx wrangler secret put EASTER_EGG_CONFIG
npx wrangler secret put EASTER_EGG_ART_PACK_URL
npx wrangler secret put EASTER_EGG_ART_PACK_TOKEN # optional
```

### Method C: Local Development Testing
To test the Easter Egg locally before deploying:

**Windows PowerShell:**
```powershell
$env:EASTER_EGG_PIN = "my-party-pin"
$env:EASTER_EGG_CONFIG = '{"label":"Local Party Test","badge":"🎉 VIP","artists":{"lite_metal":{"name":"Friend One","shortName":"FR1"}}}'
$env:EASTER_EGG_ART_PACK_URL = "https://your-private-bucket.example.com/party-pack.json"
npm run dev
```

**macOS / Linux (Bash):**
```bash
EASTER_EGG_PIN="my-party-pin" \
EASTER_EGG_CONFIG='{"label":"Local Party Test","badge":"🎉 VIP","artists":{"lite_metal":{"name":"Friend One","shortName":"FR1"}}}' \
EASTER_EGG_ART_PACK_URL="https://your-private-bucket.example.com/party-pack.json" \
npm run dev
```

---

## 7. Step 5 — Trigger & Verify Live

1. Hard-refresh the live site (`Ctrl+Shift+R` on Windows/Linux, `Cmd+Shift+R` on macOS) to ensure your browser loads the latest bundle.
2. Click **Create Room** and enter your `EASTER_EGG_PIN` into **Optional Room PIN** (or unlock an existing room with that PIN under **Room Host PIN**).
3. Verify the Lobby checklist:
   - VIP banner displays your custom `badge` and `label`.
   - Status transitions from **Loading party photos…** to **`{count} party photos loaded`**.
   - Coverage badge shows **`✓ 5/5 artists`** (not `⚠ X/5 artists`).
   - All 5 artist pills, the distribution line, cards, and auction board display your custom artist names.
   - As Host, you see **Reload Photos** in the VIP banner (guests and public rooms never see it).
4. Start a quick game with bots (or test players) to confirm each artist's cards display only that artist's photos.

---

## 8. Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| Secret PIN creates a normal room with no VIP banner | Typo in secret name (e.g. `EASER_EGG_PIN`), trailing space, or added under *Previews* instead of *Production*. | Re-check exact spelling under **Production → Variables and Secrets**, remove any trailing whitespace, and re-deploy. |
| VIP banner appears as `Party Edition`, but artist names stay default | `EASTER_EGG_CONFIG` is invalid JSON (e.g. doubled quotes like `""My Crew""`), or variable name has a trailing space. | Validate the single-line JSON string in a JSON linter and verify exact variable name `EASTER_EGG_CONFIG`. |
| Banner shows `Failed to load party photos` | Google Drive URL is still `/file/d/.../view` instead of `uc?export=download&id=...`, file sharing is *Restricted*, URL is `http://` instead of `https://`, or fetch timed out after `15s`. | Set Drive sharing to *Anyone with the link (Viewer)*, convert to `uc?export=download&id=<FILE_ID>`, and confirm direct HTTPS download. |
| Info toast says `X skipped` | Unknown artist name, typo, ambiguous `shortName`, invalid image URL, or more than `70` total items. | Export directly from the Lobby Slot Builder (uses canonical IDs) or verify unique `shortName`/exact artist names and keep total `<= 70`. |
| Banner shows `⚠ 2/5 artists` | Only 2 of the 5 artists have dedicated photos assigned. | Click the empty artist pills in the Lobby, upload or reassign photos via thumbnail dropdowns, and re-export the JSON pack. |
| New server name appears in banners/logs, but cards still show default names | Browser tab is running a cached pre-deploy JS bundle. | Hard-refresh the tab (`Ctrl+Shift+R` / `Cmd+Shift+R`). |
