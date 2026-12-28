import { LocaleId, t } from '../i18n';
import { resolveArtist } from './artists';
import { ArtistId, ArtistOverrides, SanitizedGameState } from './types';

export type GameAwardId =
  | 'biggest_spender'
  | 'bargain_hunter'
  | 'most_overpaid_blind'
  | 'top_seller';

export interface GameAward {
  id: GameAwardId;
  icon: string;
  title: string;
  playerId: string;
  playerName: string;
  joinOrder: number;
  stat: string;
  detail: string;
}

const SHARE_URL = 'https://once-twice-sold.howardata-py.workers.dev/';

function formatLotLabel(
  artistId: ArtistId,
  count: number,
  artistOverrides?: ArtistOverrides
): string {
  const artistName = resolveArtist(artistId, artistOverrides)?.name ?? artistId;
  return count > 1 ? `${count}× ${artistName}` : artistName;
}

export function computeGameAwards(
  state: SanitizedGameState,
  locale: LocaleId = 'en'
): GameAward[] {
  const history = state.auctionHistory ?? [];
  if (history.length === 0 || state.players.length === 0) {
    return [];
  }

  const playersById = new Map(state.players.map((p) => [p.id, p]));
  const summaryByRound = new Map(state.roundSummaries.map((s) => [s.round, s]));
  const awards: GameAward[] = [];

  // 1. Biggest Spender: most total $ spent winning auctions (price > 0)
  const spentTotals = new Map<string, { amount: number; lots: number }>();
  for (const res of history) {
    if (res.price <= 0) continue;
    const entry = spentTotals.get(res.winnerId) ?? { amount: 0, lots: 0 };
    entry.amount += res.price;
    entry.lots += 1;
    spentTotals.set(res.winnerId, entry);
  }

  let topSpender: { playerId: string; amount: number; lots: number; joinOrder: number } | null =
    null;
  for (const [playerId, stats] of spentTotals.entries()) {
    const player = playersById.get(playerId);
    if (!player || stats.amount <= 0) continue;
    if (
      !topSpender ||
      stats.amount > topSpender.amount ||
      (stats.amount === topSpender.amount && player.joinOrder < topSpender.joinOrder)
    ) {
      topSpender = { playerId, amount: stats.amount, lots: stats.lots, joinOrder: player.joinOrder };
    }
  }
  if (topSpender) {
    const player = playersById.get(topSpender.playerId)!;
    awards.push({
      id: 'biggest_spender',
      icon: '💸',
      title: t(locale, 'award.biggestSpender.title'),
      playerId: player.id,
      playerName: player.name,
      joinOrder: player.joinOrder,
      stat: `$${topSpender.amount}`,
      detail: t(locale, 'award.biggestSpender.detail', {
        lots: topSpender.lots,
        lotWord: t(locale, topSpender.lots === 1 ? 'award.lotWordOne' : 'award.lotWordMany'),
      }),
    });
  }

  // 2. Bargain Hunter: single highest net profit on a purchased lot (profit > 0)
  let bestBargain: {
    playerId: string;
    profit: number;
    price: number;
    lotValue: number;
    round: number;
    lotLabel: string;
  } | null = null;
  for (const res of history) {
    if (res.lotCards.length === 0) continue;
    const roundSummary = summaryByRound.get(res.round);
    if (!roundSummary) continue;
    const artist = res.lotCards[0].artist;
    const payoutPerCard = roundSummary.payoutPerCard[artist] ?? 0;
    const lotValue = res.lotCards.length * payoutPerCard;
    const profit = lotValue - res.price;
    if (profit <= 0) continue;
    const player = playersById.get(res.winnerId);
    if (!player) continue;
    if (!bestBargain || profit > bestBargain.profit) {
      bestBargain = {
        playerId: res.winnerId,
        profit,
        price: res.price,
        lotValue,
        round: res.round,
        lotLabel: formatLotLabel(artist, res.lotCards.length, state.artistOverrides),
      };
    }
  }
  if (bestBargain) {
    const player = playersById.get(bestBargain.playerId)!;
    awards.push({
      id: 'bargain_hunter',
      icon: '🏷️',
      title: t(locale, 'award.bargainHunter.title'),
      playerId: player.id,
      playerName: player.name,
      joinOrder: player.joinOrder,
      stat: `+$${bestBargain.profit}`,
      detail: t(locale, 'award.bargainHunter.detail', {
        lot: bestBargain.lotLabel,
        round: bestBargain.round,
        price: bestBargain.price,
        value: bestBargain.lotValue,
      }),
    });
  }

  // 3. Most Overpaid Blind Bid: highest price - (runnerUp + 1) on HIDDEN auction (overpay > 0)
  let worstOverpay: {
    playerId: string;
    overpay: number;
    price: number;
    runnerUp: number;
    round: number;
    lotLabel: string;
  } | null = null;
  for (const res of history) {
    if (res.auctionType !== 'HIDDEN' || !res.hiddenBidsRevealed || res.wasTieRebid) continue;
    const bidValues = Object.values(res.hiddenBidsRevealed).sort((a, b) => b - a);
    if (bidValues.length < 2) continue;
    const runnerUp = bidValues[1];
    const overpay = res.price - (runnerUp + 1);
    if (overpay <= 0) continue;
    const player = playersById.get(res.winnerId);
    if (!player) continue;
    if (!worstOverpay || overpay > worstOverpay.overpay) {
      const artist = res.lotCards[0]?.artist;
      worstOverpay = {
        playerId: res.winnerId,
        overpay,
        price: res.price,
        runnerUp,
        round: res.round,
        lotLabel: artist
          ? formatLotLabel(artist, res.lotCards.length, state.artistOverrides)
          : 'Lot',
      };
    }
  }
  if (worstOverpay) {
    const player = playersById.get(worstOverpay.playerId)!;
    awards.push({
      id: 'most_overpaid_blind',
      icon: '🫣',
      title: t(locale, 'award.mostOverpaid.title'),
      playerId: player.id,
      playerName: player.name,
      joinOrder: player.joinOrder,
      stat: t(locale, 'award.mostOverpaid.stat', { amount: worstOverpay.overpay }),
      detail: t(locale, 'award.mostOverpaid.detail', {
        price: worstOverpay.price,
        runnerUp: worstOverpay.runnerUp,
        round: worstOverpay.round,
        lot: worstOverpay.lotLabel,
      }),
    });
  }

  // 4. Top Seller: most $ earned from OTHER players buying their auctioned paintings
  const sellerTotals = new Map<string, { amount: number; sales: number }>();
  for (const res of history) {
    if (res.paidToBank || res.price <= 0) continue;
    const entry = sellerTotals.get(res.auctioneerId) ?? { amount: 0, sales: 0 };
    entry.amount += res.price;
    entry.sales += 1;
    sellerTotals.set(res.auctioneerId, entry);
  }

  let topSeller: { playerId: string; amount: number; sales: number; joinOrder: number } | null =
    null;
  for (const [playerId, stats] of sellerTotals.entries()) {
    const player = playersById.get(playerId);
    if (!player || stats.amount <= 0) continue;
    if (
      !topSeller ||
      stats.amount > topSeller.amount ||
      (stats.amount === topSeller.amount && player.joinOrder < topSeller.joinOrder)
    ) {
      topSeller = { playerId, amount: stats.amount, sales: stats.sales, joinOrder: player.joinOrder };
    }
  }
  if (topSeller) {
    const player = playersById.get(topSeller.playerId)!;
    awards.push({
      id: 'top_seller',
      icon: '🏛️',
      title: t(locale, 'award.topSeller.title'),
      playerId: player.id,
      playerName: player.name,
      joinOrder: player.joinOrder,
      stat: `$${topSeller.amount}`,
      detail: t(locale, 'award.topSeller.detail', {
        sales: topSeller.sales,
        saleWord: t(locale, topSeller.sales === 1 ? 'award.saleWordOne' : 'award.saleWordMany'),
      }),
    });
  }

  return awards;
}

export function formatShareableRecap(
  state: SanitizedGameState,
  awards: GameAward[],
  locale: LocaleId = 'en'
): string {
  const standings = [...state.players].sort((a, b) => {
    const cashDiff = (b.cash ?? 0) - (a.cash ?? 0);
    if (cashDiff !== 0) return cashDiff;
    return a.joinOrder - b.joinOrder;
  });

  const topCash = standings[0]?.cash ?? 0;
  const lines: string[] = [t(locale, 'recap.header')];

  standings.forEach((p, idx) => {
    const cash = p.cash ?? 0;
    const rankIcon =
      cash === topCash
        ? '🥇'
        : idx === 1
          ? '🥈'
          : idx === 2
            ? '🥉'
            : `${idx + 1}.`;
    lines.push(
      t(locale, 'recap.line', {
        rank: rankIcon,
        name: p.name,
        joinOrder: p.joinOrder,
        cash,
        sold: p.totalPaintingsSold,
      })
    );
  });

  if (awards.length > 0) {
    lines.push('');
    lines.push(t(locale, 'recap.awardsHeader'));
    for (const award of awards) {
      lines.push(
        `${award.icon} ${award.title}: ${award.playerName} [P${award.joinOrder}] (${award.stat}) — ${award.detail}`
      );
    }
  }

  lines.push('');
  lines.push(t(locale, 'recap.play', { url: SHARE_URL }));

  return lines.join('\n');
}
