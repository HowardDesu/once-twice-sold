import { ARTISTS } from './constants';
import { getCumulativeArtistValue } from './engine';
import { Card, GameAction, GameState } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function estimateLotValue(state: GameState, lotCards: Card[], rng: () => number): number {
  if (lotCards.length === 0) return 0;
  const artist = lotCards[0].artist;
  const historicalPerCard = getCumulativeArtistValue(state.marketValues, artist, state.round);
  const currentRoundCount = state.roundArtistCounts[artist] ?? 0;

  const counts = ARTISTS.map((a, idx) => ({
    id: a.id,
    idx,
    count: state.roundArtistCounts[a.id] ?? 0,
  }));
  const maxCount = counts.reduce((m, c) => Math.max(m, c.count), 0);
  const rankedPlayed = counts
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.idx - b.idx);
  const rankIdx = rankedPlayed.findIndex((c) => c.id === artist);

  // Projected current-season payout based on rank among played artists.
  let projectedSeasonVal = 0;
  if (currentRoundCount > 0) {
    if (rankIdx === 0) projectedSeasonVal = 30;
    else if (rankIdx === 1) projectedSeasonVal = 20;
    else if (rankIdx === 2) projectedSeasonVal = 10;
    else if (maxCount - currentRoundCount <= 1) projectedSeasonVal = 10;
  } else if (maxCount <= 2) {
    // Early in the season, any unplayed artist still has a plausible shot at Top 3.
    projectedSeasonVal = state.round === 1 ? 18 : 12;
  }

  // Only count full historical cumulative value when the artist is on the board or contending.
  const isDeadLateUnplayed = currentRoundCount === 0 && maxCount >= 3;
  const isContending = currentRoundCount > 0 || maxCount <= 2;
  const historicalWeight = isDeadLateUnplayed
    ? 0.15
    : rankIdx >= 0 && rankIdx < 3
      ? 1.0
      : isContending
        ? 0.55
        : 0.25;

  let perCardValue: number;
  if (state.round === 1) {
    // Boost Season 1 slightly so bots bid competitively for the $30 leader.
    const s1Base =
      currentRoundCount > 0
        ? Math.max(18, projectedSeasonVal * 0.85)
        : 16;
    const momentum =
      currentRoundCount * 3 + (currentRoundCount >= state.config.fifthCardLimit - 1 ? 5 : 0);
    perCardValue = Math.max(10, Math.round(s1Base + momentum));
  } else if (isDeadLateUnplayed) {
    // Avoid overbidding $80+ on an unplayed 0-card artist late in S2-S4.
    perCardValue = Math.max(2, Math.round(historicalPerCard * historicalWeight));
  } else {
    const momentum =
      currentRoundCount * 3 + (currentRoundCount >= state.config.fifthCardLimit - 1 ? 5 : 0);
    perCardValue = Math.max(
      4,
      Math.round(historicalPerCard * historicalWeight + projectedSeasonVal * 0.6 + momentum)
    );
  }

  const jitter = Math.floor(rng() * 8) - 2;
  return Math.max(1, perCardValue * lotCards.length + jitter);
}

function getLotValuation(
  state: GameState,
  lotCards: Card[],
  cash: number,
  rng: () => number
): { fairValue: number; maxBid: number } {
  const rawEstimate = estimateLotValue(state, lotCards, rng);
  const fairValue = clamp(rawEstimate, 4, Math.max(4, cash));
  const maxBid = Math.min(cash, Math.max(1, Math.floor(fairValue * (0.7 + rng() * 0.45))));
  return { fairValue, maxBid };
}

function pickRandomIndex(length: number, rng: () => number): number {
  return clamp(Math.floor(rng() * length), 0, Math.max(0, length - 1));
}

/**
 * Choose a valid, engine-accepted action for a bot player in the current GameState,
 * or null if the bot cannot act right now (including during BEAT announcement timers).
 */
export function chooseBotAction(
  state: GameState,
  playerId: string,
  rng: () => number = Math.random
): GameAction | null {
  if (state.activeTimer?.kind === 'BEAT') {
    return null;
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return null;
  }

  switch (state.phase) {
    case 'AWAITING_CARD_PLAY': {
      if (state.currentTurnPlayerId !== playerId || player.hand.length === 0) {
        return null;
      }
      const preferred = player.hand.filter(
        (c) =>
          c.auctionType !== 'DOUBLE' ||
          player.hand.some(
            (other) => other.id !== c.id && other.artist === c.artist && other.auctionType !== 'DOUBLE'
          )
      );
      const pool = preferred.length > 0 ? preferred : player.hand;
      const card = pool[pickRandomIndex(pool.length, rng)];
      return { type: 'PLAY_CARD', playerId, cardId: card.id };
    }

    case 'AUCTION_DOUBLE_OFFER': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'DOUBLE_OFFER' || auction.offerTurnPlayerId !== playerId) {
        return null;
      }
      const artist = auction.firstCard.artist;
      const eligible = player.hand.filter(
        (c) => c.artist === artist && c.auctionType !== 'DOUBLE'
      );
      const wouldEndSeason =
        (state.roundArtistCounts[artist] ?? 0) >= state.config.fifthCardLimit - 1;
      const pairChance = wouldEndSeason ? 0.15 : 0.55;
      if (eligible.length > 0 && rng() < pairChance) {
        const card = eligible[pickRandomIndex(eligible.length, rng)];
        return { type: 'OFFER_DOUBLE_SECOND', playerId, cardId: card.id };
      }
      return { type: 'DECLINE_DOUBLE_SECOND', playerId };
    }

    case 'AUCTION_OPEN': {
      const auction = state.auction;
      if (
        !auction ||
        auction.kind !== 'OPEN' ||
        auction.highestBidderId === playerId ||
        auction.passedPlayerIds.includes(playerId)
      ) {
        return null;
      }
      const { maxBid } = getLotValuation(state, auction.lotCards, player.cash, rng);
      const cap = Math.min(maxBid, player.cash);
      const increment = rng() < 0.5 ? 2 : 5;
      const stopEarly = auction.currentBid > 0 && rng() < 0.1;
      if (!stopEarly && auction.currentBid < cap) {
        const nextBid = Math.min(cap, auction.currentBid + increment);
        return { type: 'OPEN_BID', playerId, amount: nextBid };
      }
      return { type: 'OPEN_PASS', playerId };
    }

    case 'AUCTION_ONCE_AROUND': {
      const auction = state.auction;
      if (
        !auction ||
        auction.kind !== 'ONCE_AROUND' ||
        auction.turnQueue[auction.queueIndex] !== playerId
      ) {
        return null;
      }
      const { maxBid } = getLotValuation(state, auction.lotCards, player.cash, rng);
      const cap = Math.min(maxBid, player.cash);
      const increment = rng() < 0.5 ? 2 : 4;
      if (auction.currentBid < cap) {
        const nextBid = Math.min(cap, auction.currentBid + increment);
        return { type: 'ONCE_BID', playerId, amount: nextBid };
      }
      return { type: 'ONCE_PASS', playerId };
    }

    case 'AUCTION_HIDDEN': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'HIDDEN') {
        return null;
      }
      if (auction.rebid) {
        const { rebid } = auction;
        if (
          !rebid.tiedPlayerIds.includes(playerId) ||
          rebid.highestBidderId === playerId ||
          rebid.passedPlayerIds.includes(playerId)
        ) {
          return null;
        }
        const { maxBid } = getLotValuation(state, auction.lotCards, player.cash, rng);
        const increment = rng() < 0.5 ? 1 : 3;
        const nextBid = rebid.currentBid + increment;
        if (nextBid <= maxBid && nextBid <= player.cash) {
          return { type: 'HIDDEN_REBID', playerId, amount: nextBid };
        }
        return { type: 'HIDDEN_REBID_PASS', playerId };
      }

      if (playerId in auction.submittedBids) {
        return null;
      }
      const { fairValue } = getLotValuation(state, auction.lotCards, player.cash, rng);
      const amount = Math.min(player.cash, Math.max(0, Math.floor(fairValue * (0.45 + rng() * 0.45))));
      return { type: 'HIDDEN_SUBMIT_BID', playerId, amount };
    }

    case 'AUCTION_FIXED_PRICE': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'FIXED_PRICE') {
        return null;
      }
      if (auction.substep === 'SET_PRICE') {
        if (auction.auctioneerId !== playerId) {
          return null;
        }
        const { fairValue } = getLotValuation(state, auction.lotCards, player.cash, rng);
        const minPrice = player.cash > 0 ? 1 : 0;
        const price = Math.min(player.cash, Math.max(minPrice, Math.floor(fairValue * 0.85)));
        return { type: 'FIXED_SET_PRICE', playerId, price };
      }

      if (auction.turnQueue[auction.queueIndex] !== playerId) {
        return null;
      }
      const { maxBid } = getLotValuation(state, auction.lotCards, player.cash, rng);
      if (auction.price !== null && auction.price <= maxBid && auction.price <= player.cash) {
        return { type: 'FIXED_BUY', playerId };
      }
      return { type: 'FIXED_PASS', playerId };
    }

    case 'LOBBY':
    case 'ROUND_SUMMARY':
    case 'GAME_OVER':
      return null;
  }
}

/**
 * Return the first bot ID that currently needs to act in the given GameState,
 * or null if no bot needs to act or a BEAT announcement timer is active.
 */
export function getPendingBotPlayerId(
  state: GameState,
  botIds: ReadonlySet<string>
): string | null {
  if (state.activeTimer?.kind === 'BEAT' || botIds.size === 0) {
    return null;
  }

  const isEligibleBot = (playerId: string | null | undefined): playerId is string =>
    Boolean(playerId && botIds.has(playerId) && state.players.some((p) => p.id === playerId));

  switch (state.phase) {
    case 'AWAITING_CARD_PLAY': {
      if (!isEligibleBot(state.currentTurnPlayerId)) {
        return null;
      }
      const player = state.players.find((p) => p.id === state.currentTurnPlayerId);
      return player && player.hand.length > 0 ? player.id : null;
    }

    case 'AUCTION_DOUBLE_OFFER': {
      if (!state.auction || state.auction.kind !== 'DOUBLE_OFFER') {
        return null;
      }
      return isEligibleBot(state.auction.offerTurnPlayerId)
        ? state.auction.offerTurnPlayerId
        : null;
    }

    case 'AUCTION_OPEN': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'OPEN') {
        return null;
      }
      const nextBot = state.players.find(
        (p) =>
          botIds.has(p.id) &&
          p.id !== auction.highestBidderId &&
          !auction.passedPlayerIds.includes(p.id)
      );
      return nextBot ? nextBot.id : null;
    }

    case 'AUCTION_ONCE_AROUND': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'ONCE_AROUND') {
        return null;
      }
      const turnPid = auction.turnQueue[auction.queueIndex];
      return isEligibleBot(turnPid) ? turnPid : null;
    }

    case 'AUCTION_HIDDEN': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'HIDDEN') {
        return null;
      }
      if (auction.rebid) {
        const { rebid } = auction;
        const nextBotId = rebid.tiedPlayerIds.find(
          (pid) =>
            isEligibleBot(pid) &&
            pid !== rebid.highestBidderId &&
            !rebid.passedPlayerIds.includes(pid)
        );
        return nextBotId ?? null;
      }
      const nextBot = state.players.find(
        (p) => botIds.has(p.id) && !(p.id in auction.submittedBids)
      );
      return nextBot ? nextBot.id : null;
    }

    case 'AUCTION_FIXED_PRICE': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'FIXED_PRICE') {
        return null;
      }
      if (auction.substep === 'SET_PRICE') {
        return isEligibleBot(auction.auctioneerId) ? auction.auctioneerId : null;
      }
      const turnPid = auction.turnQueue[auction.queueIndex];
      return isEligibleBot(turnPid) ? turnPid : null;
    }

    case 'LOBBY':
    case 'ROUND_SUMMARY':
    case 'GAME_OVER':
      return null;
  }
}
