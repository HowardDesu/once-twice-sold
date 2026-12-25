# Core Game Loop & State Machines

This document describes the complete **Once, Twice, Sold!** game loop implemented by the shared pure TypeScript engine ([`src/shared/engine.ts`](../src/shared/engine.ts)), constants ([`src/shared/constants.ts`](../src/shared/constants.ts)), timer definitions ([`src/shared/timers.ts`](../src/shared/timers.ts)), and room orchestrator ([`server/roomManager.ts`](../server/roomManager.ts)).

Every client mode — local PC + Wi-Fi, Offline Hot-Seat sandbox, TV / Phone Controller view, and Cloudflare Workers + Durable Objects — executes this exact state machine.

---

## 1. Architecture at a Glance

```mermaid
flowchart LR
    UI["Client UI / Bot AI / Timer"] -->|"GameAction"| Engine["Pure Engine (applyGameAction / advanceTimer)"]
    Engine -->|"TransitionResult (immutable GameState)"| Room["RoomManager / Offline Reducer"]
    Room -->|"sanitizeStateForViewer(state, viewerId)"| View["Viewer-Scoped SanitizedGameState"]
    View --> UI
```

- **Pure transitions**: `applyGameAction(state, action, options)`, `advanceTimer(state, now)`, and `togglePauseTimer(state, now)` clone state and return `{ ok: true, state }` or `{ ok: false, error }`.
- **Viewer privacy boundary**: `sanitizeStateForViewer` masks private hands, hidden cash balances, unrevealed Blind Bids, and mid-game `endingCash` totals before broadcasting to each socket.

---

## 2. Master 4-Season Game Loop

A full match spans **4 Seasons** (`round = 1..4`). Each turn, one collector plays a painting from their hand to auction; seasons end when any artist hits `fifthCardLimit` (default `5` in Standard, `7` in Expansion) or when all hands are empty.

```mermaid
flowchart TD
    LOBBY["LOBBY (Wait for 3-5P Standard / 3-10P Expansion)"]
    START["startNewGame: Normalize config, enforce 2x deck for 6-10P, deal Season 1"]
    PICK["AWAITING_CARD_PLAY (currentTurnPlayerId chooses 1 card)"]
    CHECK_LIMIT{"roundArtistCounts[artist] >= fifthCardLimit?"}
    UNAUCTIONED["Push card to unauctionedRoundEndCards (NOT auctioned)"]
    CHECK_DOUBLE{"card.auctionType == DOUBLE?"}
    DOUBLE["AUCTION_DOUBLE_OFFER (Pair 2nd card or pass clockwise)"]
    AUCTION["Run Auction (OPEN / ONCE_AROUND / HIDDEN / FIXED_PRICE)"]
    SETTLE["settleAuction: Transfer cash, grant lotCards, log result, BID_WINNER hold/beat"]
    NEXT_CHECK{"findNextPlayerWithCards(after = auctioneerId)"}
    ROUND_END["resolveEndOfRound: Rank top-3 artists, pay cumulative values, clear roundPaintings"]
    SUMMARY["ROUND_SUMMARY (Host reviews payouts; hands kept)"]
    ADVANCE{"ADVANCE_ROUND: round < 4?"}
    NEXT_SEASON["round += 1, deal DEAL_SCHEDULE cards (S4 = 0), starter = next clockwise with cards"]
    GAME_OVER["GAME_OVER (Rank winners by cash desc then joinOrder asc; reveal cash & awards)"]
    REMATCH["HOST_REMATCH (Rotate 1st seat) or HOST_RESET_TO_LOBBY"]

    LOBBY -->|"HOST_START_GAME"| START
    START --> PICK
    PICK -->|"PLAY_CARD"| CHECK_LIMIT
    CHECK_LIMIT -->|"Yes"| UNAUCTIONED
    UNAUCTIONED -->|"LIMIT_REACHED"| ROUND_END
    CHECK_LIMIT -->|"No"| CHECK_DOUBLE
    CHECK_DOUBLE -->|"Yes"| DOUBLE
    CHECK_DOUBLE -->|"No"| AUCTION
    DOUBLE -->|"Paired and < limit"| AUCTION
    DOUBLE -->|"Paired hits limit (both unauctioned)"| ROUND_END
    DOUBLE -->|"Nobody pairs ($0 free to initiator)"| SETTLE
    AUCTION --> SETTLE
    SETTLE --> NEXT_CHECK
    NEXT_CHECK -->|"Player found"| PICK
    NEXT_CHECK -->|"ALL_HANDS_EMPTY"| ROUND_END
    ROUND_END --> SUMMARY
    SUMMARY -->|"ADVANCE_ROUND"| ADVANCE
    ADVANCE -->|"Yes (S1 -> S2 -> S3 -> S4)"| NEXT_SEASON
    NEXT_SEASON -->|"Hands non-empty"| PICK
    NEXT_SEASON -->|"All hands empty"| ROUND_END
    ADVANCE -->|"No (after S4)"| GAME_OVER
    GAME_OVER --> REMATCH
    REMATCH -->|"Rematch"| START
    REMATCH -->|"Lobby"| LOBBY
```

### Key Loop Invariants
- **Hands persist between seasons**: Only `roundPaintings` (paintings bought during the season) are sold to the Bank and cleared at season end; unplayed cards in hand carry forward into the next season.
- **Season 4 deals `0` new cards**: Collectors play exclusively from their leftover hands. If the deck runs dry earlier in Season 2 or 3, the beat kicker displays `DECK EXHAUSTED — NO NEW CARDS` (reserving `FINAL SEASON — NO NEW CARDS` strictly for Season 4).
- **Turn order after a season ends**: The next season starts with the first player clockwise after `lastRoundEndedByPlayerId` who still holds at least one card.
- **Self-purchase rule**: Whenever the Auctioneer wins their own painting (any auction type, including Fixed Price all-pass or Blind Bid tie), they pay the **Bank** (`paidToBank: true`) instead of themselves.

---

## 3. The 5 Auction State Machines

### 3.1 Open Bid (`AUCTION_OPEN`)

Free-for-all ascending bid. Any player other than the current highest bidder may raise (`OPEN_BID`), which clears `passedPlayerIds` so previously passed players can jump back in and resets `gavelStage` to `0` (and resets the rolling `OPEN_BID` clock if timers are on).

```mermaid
flowchart TD
    OPEN_START["AUCTION_OPEN (currentBid = 0, gavelStage = 0)"]
    BID["OPEN_BID (amount > currentBid and <= cash)"]
    RESET["Update highestBidderId, clear passedPlayerIds, reset gavelStage = 0 & clock"]
    PASS["OPEN_PASS (record in passedPlayerIds)"]
    PASS_CHECK{"All other players passed?"}
    GAVEL["OPEN_CALL_GAVEL (Auctioneer only): gavelStage 0 -> 1 -> 2 -> 3"]
    GAVEL_CHECK{"gavelStage == 3?"}
    TIMEOUT["OPEN_BID timer expires"]
    RESOLVE{"highestBidderId != null?"}
    SOLD["settleAuction(highestBidderId, currentBid) — SOLD!"]
    NOSALE["settleAuction(auctioneerId, $0) — NO SALE (keeps free)"]

    OPEN_START --> BID
    OPEN_START --> PASS
    OPEN_START --> GAVEL
    OPEN_START --> TIMEOUT

    BID --> RESET --> OPEN_START
    PASS --> PASS_CHECK
    PASS_CHECK -->|"No"| OPEN_START
    PASS_CHECK -->|"Yes"| RESOLVE

    GAVEL --> GAVEL_CHECK
    GAVEL_CHECK -->|"1 (Going Once) or 2 (Going Twice)"| OPEN_START
    GAVEL_CHECK -->|"Yes (3 = SOLD!)"| RESOLVE

    TIMEOUT --> RESOLVE
    RESOLVE -->|"Yes"| SOLD
    RESOLVE -->|"No"| NOSALE
```

---

### 3.2 Once Around (`AUCTION_ONCE_AROUND`)

One strict clockwise pass: `turnQueue` starts immediately left of the Auctioneer and ends with the Auctioneer. Each player gets one chance to beat `currentBid` or pass.

```mermaid
flowchart TD
    ONCE_START["AUCTION_ONCE_AROUND (turnQueue = clockwise from left of Auctioneer, Auctioneer last)"]
    TURN["Current player: turnQueue[queueIndex]"]
    ACT{"ONCE_BID (> currentBid) or ONCE_PASS / timeout?"}
    UPDATE["Update currentBid & highestBidderId"]
    ADV["queueIndex += 1"]
    DONE{"queueIndex >= turnQueue.length?"}
    RESOLVE{"highestBidderId != null?"}
    SOLD["settleAuction(highestBidderId, currentBid)"]
    NOSALE["settleAuction(auctioneerId, $0) — NO SALE"]

    ONCE_START --> TURN --> ACT
    ACT -->|"ONCE_BID"| UPDATE --> ADV
    ACT -->|"ONCE_PASS / timeout"| ADV
    ADV --> DONE
    DONE -->|"No"| TURN
    DONE -->|"Yes"| RESOLVE
    RESOLVE -->|"Yes"| SOLD
    RESOLVE -->|"No"| NOSALE
```

---

### 3.3 Blind Bid (`AUCTION_HIDDEN`) + Tie Rebid & Official Tiebreaker

Everyone simultaneously locks a secret whole-dollar bid (`$0..cash`). Bids remain masked until all players submit (or the `BLIND_BID` timer auto-submits `$0` for missing players).

Under **official Reiner Knizia *Modern Art* rules**, when a tie resolves without a higher rebid (all tied players pass, the tie rebid clock expires, or all tied players are all-in at max cash), the **Seller/Auctioneer wins the tie first and pays the Bank**; otherwise, the tied player **closest clockwise left of the Seller** wins.

```mermaid
flowchart TD
    HIDDEN_START["AUCTION_HIDDEN (Wait for all players to HIDDEN_SUBMIT_BID)"]
    REVEAL["All bids locked -> Reveal submittedBids"]
    CHECK_ZERO{"maxBid == 0?"}
    ZERO_FREE["settleAuction(auctioneerId, $0) — NO SALE"]
    CHECK_TIE{"2+ players tied at maxBid?"}
    UNIQUE["settleAuction(uniqueWinner, maxBid) — SOLD!"]
    ORDER["Order tiedPlayerIds: Seller FIRST if tied, then clockwise left of Seller"]
    CAN_RAISE{"Any tied player has cash > maxBid?"}
    REBID["Tie Rebid: open +$1 min among tiedPlayerIds only"]
    REBID_ACT{"HIDDEN_REBID / HIDDEN_REBID_PASS / timeout?"}
    REBID_WIN["settleAuction(rebid.highestBidderId, rebid.currentBid) — Won tie rebid"]
    OFFICIAL_TIE["Official Tiebreaker: settleAuction(tiedPlayerIds[0], maxBid) — Seller first, else closest clockwise"]

    HIDDEN_START --> REVEAL --> CHECK_ZERO
    CHECK_ZERO -->|"Yes"| ZERO_FREE
    CHECK_ZERO -->|"No"| CHECK_TIE
    CHECK_TIE -->|"No (1 winner)"| UNIQUE
    CHECK_TIE -->|"Yes"| ORDER --> CAN_RAISE
    CAN_RAISE -->|"No (all-in at max cash)"| OFFICIAL_TIE
    CAN_RAISE -->|"Yes"| REBID --> REBID_ACT
    REBID_ACT -->|"Raise + remaining pass or timeout"| REBID_WIN
    REBID_ACT -->|"All tied pass or timeout with no raise"| OFFICIAL_TIE
```

---

### 3.4 Fixed Price (`AUCTION_FIXED_PRICE`)

The Auctioneer sets a single asking price capped at their own `cash` (`$1..cash`, or `$0` if `cash == 0`). Starting clockwise left of the Auctioneer, the first rival to buy ends the auction immediately. If every rival passes, the Auctioneer must buy their own lot from the Bank at that price.

```mermaid
flowchart TD
    FP_START["AUCTION_FIXED_PRICE (substep = SET_PRICE)"]
    SET["Auctioneer calls FIXED_SET_PRICE ($1..cash, or $0 if cash == 0)"]
    OFFER["substep = OFFER_AROUND (turnQueue = rivals clockwise from left of Auctioneer)"]
    DECIDE{"Current rival: FIXED_BUY or FIXED_PASS / timeout?"}
    RIVAL_BUY["settleAuction(rivalId, price) — SOLD! (even at $0: isNoSale = false)"]
    NEXT{"More rivals in turnQueue?"}
    SELF_BUY["All rivals passed -> settleAuction(auctioneerId, price, paidToBank = true)"]

    FP_START --> SET --> OFFER --> DECIDE
    DECIDE -->|"FIXED_BUY"| RIVAL_BUY
    DECIDE -->|"FIXED_PASS / timeout"| NEXT
    NEXT -->|"Yes"| OFFER
    NEXT -->|"No"| SELF_BUY
```

> **Note on `$0` Fixed Price**: If a broke Auctioneer (`cash = $0`) sets `$0` and a rival clicks **Buy**, `isNoSale` is `false` (it displays as `SOLD! — $0` to the rival). Only when `price == 0 && winnerId == auctioneerId` is a result treated as `NO SALE`.

---

### 3.5 Double Auction (`AUCTION_DOUBLE_OFFER`)

Playing a `DOUBLE` card gives the initiator first chance to pair a second non-`DOUBLE` card of the same artist. Declining passes the pairing opportunity clockwise — the first collector who pairs becomes the new **Auctioneer** for both paintings under the second card's auction style.

```mermaid
flowchart TD
    D_START["AUCTION_DOUBLE_OFFER (offerTurnPlayerId = initiatorId)"]
    OFFER{"offerTurnPlayerId: OFFER_DOUBLE_SECOND (same artist, non-DOUBLE) or DECLINE_DOUBLE_SECOND?"}
    INC["Increment roundArtistCounts[artist] += 1; auctioneerId = pairing player"]
    D_LIMIT{"roundArtistCounts[artist] >= fifthCardLimit?"}
    D_CANCEL["Both cards -> unauctionedRoundEndCards (NEITHER auctioned) -> resolveEndOfRound"]
    D_OPEN["Launch 2-card lot under 2nd card's style (OPEN / ONCE_AROUND / HIDDEN / FIXED_PRICE)"]
    NEXT_OFFER{"Next clockwise player with hand.length > 0 not yet asked?"}
    D_FREE["Nobody paired -> settleAuction(initiatorId, $0, [firstCard]) — Unpaired Double"]

    D_START --> OFFER
    OFFER -->|"OFFER_DOUBLE_SECOND"| INC --> D_LIMIT
    D_LIMIT -->|"Yes"| D_CANCEL
    D_LIMIT -->|"No"| D_OPEN
    OFFER -->|"DECLINE_DOUBLE_SECOND / timeout"| NEXT_OFFER
    NEXT_OFFER -->|"Yes"| D_START
    NEXT_OFFER -->|"No"| D_FREE
```

---

## 4. Deck, Artists, Tiebreakers & Scoring

### 4.1 Gallery Artists (Left-to-Right Tiebreak Order)

If two artists tie in paintings played during a season, the artist with the **lower `boardOrder` (further left, rarer card count)** always wins the higher payout tile.

| `boardOrder` | Artist | `ArtistId` | Base Cards | `OPEN` | `ONCE` | `HIDDEN` | `FIXED$` | `DOUBLE` |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **0** (Highest tiebreak) | **Crimson Vale** | `lite_metal` | **12** | 3 | 3 | 2 | 2 | 2 |
| **1** | **Sora Ren** | `yoko` | **13** | 3 | 3 | 3 | 2 | 2 |
| **2** | **Mina Verde** | `christin_p` | **14** | 3 | 3 | 3 | 3 | 2 |
| **3** | **Otis Vance** | `karl_gitter` | **15** | 3 | 3 | 3 | 3 | 3 |
| **4** (Lowest tiebreak) | **Nyx Moreau** | `krypto` | **16** | 4 | 3 | 3 | 3 | 3 |
| — | **Total (1× Deck)** | — | **70** | 16 | 15 | 14 | 13 | 12 |

### 4.2 Deal Schedule (`DEAL_SCHEDULE`)

| Mode | Players | Deck Multiplier | Cards in Deck | Default Limit | S1 Deal | S2 Deal | S3 Deal | S4 Deal |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Standard** | 3 | `1×` | 70 | 5 cards | 10 | 6 | 6 | 0 |
| **Standard** | 4 | `1×` | 70 | 5 cards | 9 | 4 | 4 | 0 |
| **Standard** | 5 | `1×` | 70 | 5 cards | 8 | 3 | 3 | 0 |
| **Expansion** | 6 | `2×` (auto-enforced) | 140 | 7 cards | 10 | 5 | 5 | 0 |
| **Expansion** | 7 | `2×` (auto-enforced) | 140 | 7 cards | 9 | 5 | 4 | 0 |
| **Expansion** | 8 | `2×` (auto-enforced) | 140 | 7 cards | 8 | 4 | 4 | 0 |
| **Expansion** | 9 | `2×` (auto-enforced) | 140 | 7 cards | 7 | 4 | 4 | 0 |
| **Expansion** | 10 | `2×` (auto-enforced) | 140 | 7 cards | 7 | 3 | 3 | 0 |

### 4.3 Cumulative Season Payouts

At the end of each season, only the **Top 3 artists with at least 1 painting played** earn value tiles (`1st = $30`, `2nd = $20`, `3rd = $10`).

- If an artist finishes in the Top 3 this season, each painting of that artist pays the **sum of all tiles that artist has earned from Season 1 through the current season** (`getCurrentArtistPayout`).
- If an artist misses the Top 3 this season (`tile == $0`), paintings of that artist pay **`$0` this season** — even if they placed in earlier seasons! Their previous tiles remain on the board and stack again if they place in a later season.

**Example (Crimson Vale across 4 seasons):**

| Season | Tile Won | Cumulative Value on Board | Payout per Painting This Season |
| :---: | :---: | :---: | :---: |
| Season 1 | `$30` (1st) | `$30` | **`$30`** |
| Season 2 | `$0` (4th / unplaced) | `$30` (saved) | **`$0`** |
| Season 3 | `$20` (2nd) | `$30 + $20 = $50` | **`$50`** |
| Season 4 | `$10` (3rd) | `$30 + $20 + $10 = $60` | **`$60`** |

---

## 5. Timers, Announcement Beats & Pause Lifecycle

The game supports two pacing modes controlled by `config.timersEnabled`:

```mermaid
flowchart LR
    MODE{"config.timersEnabled?"}

    RELAXED["Relaxed Table (default: untimed)"]
    HOLD_CHECK{"pauseOnAuctionResult != false?"}
    MANUAL_HOLD["manualOnly BID_WINNER hold (cannot be paused)"]
    CONT["CONTINUE_AFTER_AUCTION (Host, next player, or any human if next is bot)"]
    DIRECT["Clear timer & resume immediately"]

    TIMED["Timed Party Mode (NORMAL 1x or FAST 0.5x)"]
    BEAT["Play beatQueue sequentially (BEAT timer)"]
    PHASE_T["Start phase countdown (CARD_SELECT / OPEN_BID / etc.)"]
    PAUSED["HOST_TOGGLE_PAUSE freezes pausedRemainingMs (ADVANCE_ROUND still allowed on ROUND_SUMMARY)"]
    EXPIRE["advanceTimer executes safe default timeout action"]

    MODE -->|"false"| RELAXED --> HOLD_CHECK
    HOLD_CHECK -->|"Yes"| MANUAL_HOLD --> CONT --> DIRECT
    HOLD_CHECK -->|"No"| DIRECT

    MODE -->|"true"| TIMED --> BEAT --> PHASE_T
    PHASE_T <-->|"Pause / Resume"| PAUSED
    PHASE_T -->|"Clock hits 0 or HOST_SKIP_TIMER"| EXPIRE
```

### Phase Timer Durations & Timeout Safe Defaults (`NORMAL` speed)

| Timer Kind | Base Duration | `FAST` (0.5×) | Timeout Safe Default (`advanceTimer`) |
| :--- | :---: | :---: | :--- |
| `CARD_SELECT` | `30s` | `15s` | Randomly plays a card from active player's hand |
| `DOUBLE_OFFER` | `10s` | `5s` | `DECLINE_DOUBLE_SECOND` for current seat |
| `OPEN_BID` | `10s` (rolling) | `5s` (rolling) | Settles to `highestBidderId`, or `$0` free to Auctioneer |
| `ONCE_AROUND` | `12s` | `6s` | `ONCE_PASS` for current seat |
| `BLIND_BID` | `25s` | `12.5s` | Auto-submits `$0` for all unsubmitted players, then reveals |
| `FIXED_SET_PRICE` | `15s` | `7.5s` | Auto-sets `(10 + floor(artistVal / 2)) * lotCount` clamped to cash |
| `FIXED_OFFER` | `12s` | `6s` | `FIXED_PASS` for current buyer |
| `SEASON_SUMMARY` | `14s` (optional) | `7s` (optional) | Only runs if `autoAdvanceSeasonSummary` is enabled; triggers `ADVANCE_ROUND` |

> Disabling `timersEnabled` mid-game safely drains any active non-manual `BEAT` queue and clears active phase timers so play transitions cleanly to Relaxed Table mode.

---

## 6. Privacy Boundaries & Live-Play Guarantees

| Data Field | Mid-Game (`publicCash: false`, default) | Mid-Game (`publicCash: true`) | `GAME_OVER` |
| :--- | :--- | :--- | :--- |
| Own `cash` & `hand` | Visible to seat owner | Visible to seat owner | Visible to all (`cash`) |
| Other players' `cash` | Masked (`null`, even from Host) | Visible to all | Visible to all |
| Other players' `hand` | Masked (`[]`, only `handCount` sent) | Masked (`[]`, only `handCount` sent) | Masked |
| Blind Bid `submittedBids` | Masked until all lock in (`mySubmittedBid` only) | Masked until all lock in | Revealed in result |
| `roundSummaries[].endingCash` | Masked (`null` — only `$ earned` shown) | Masked (`null` — only `$ earned` shown) | Revealed to all |

- **Host 5-Step Undo (`HOST_UNDO`)**: Pops the previous `GameState` snapshot while preserving live `connected`, `autoPilot`, and `config` flags so reconnected players or mid-game config toggles are never reverted.
- **Idle Auto-Reset & Hibernation**: On Cloudflare Workers + Durable Objects, room snapshots and custom art persist in SQLite while idle WebSockets hibernate. Rooms auto-reset after `6h` with `0` connected sockets (grace timer refreshes on last disconnect) or a `24h` hard inactivity cap.
