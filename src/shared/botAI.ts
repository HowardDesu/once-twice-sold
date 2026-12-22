import { getCumulativeArtistValue } from './engine';
import { Card, GameAction, GameState } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function estimateLotValue(state: GameState, lotCards: Card[], rng: () => number): number {
  if (lotCards.length === 0) return 0;
  const artist = lotCards[0].artist;
  const basePerCard = getCumulativeArtistValue(state.marketValues, artist, state.round);
  const currentRoundCount = state.roundArtistCounts[artist] ?? 0;
  const momentum =
    currentRoundCount * 4 + (currentRoundCount >= state.config.fifthCardLimit - 1 ? 6 : 0);
  const perCardValue = Math.max(8, basePerCard + momentum);
  const jitter = Math.floor(rng() * 8) - 2;
  return perCardValue * lotCards.length + jitter;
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
      const card = player.hand[pickRandomIndex(player.hand.length, rng)];
      return { type: 'PLAY_CARD', playerId, cardId: card.id };
    }

    case 'AUCTION_DOUBLE_OFFER': {
      const auction = state.auction;
      if (!auction || auction.kind !== 'DOUBLE_OFFER' || auction.offerTurnPlayerId !== playerId) {
        return null;
      }
      const eligible = player.hand.filter(
        (c) => c.artist === auction.firstCard.artist && c.auctionType !== 'DOUBLE'
      );
      if (eligible.length > 0 && rng() < 0.55) {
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
      const increment = rng() < 0.5 ? 2 : 5;
      const nextBid = auction.currentBid + increment;
      const stopEarly = auction.currentBid > 0 && rng() < 0.1;
      if (!stopEarly && nextBid <= maxBid && nextBid <= player.cash) {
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
      const increment = rng() < 0.5 ? 2 : 4;
      const nextBid = auction.currentBid + increment;
      if (nextBid <= maxBid && nextBid <= player.cash) {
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
