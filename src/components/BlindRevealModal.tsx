import React, { useEffect, useRef, useState } from 'react';
import { useArtists } from '../context/ArtistContext';
import { useI18n } from '../i18n/I18nContext';
import { buildAuctionResultKey } from '../shared/sfxCues';
import { ArtistId, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PlayerCard } from './PlayerChip';

interface RevealData {
  key: string;
  artistId: ArtistId;
  lotCount: number;
  auctioneerId: string;
  bids: Record<string, number>;
  winnerId: string | null;
  tiedPlayerIds: string[];
  maxBid: number;
  overpayBy: number;
  isTieRebid: boolean;
}

function getClockwisePlayersFromLeft(
  players: SanitizedPlayerState[],
  auctioneerId: string
): SanitizedPlayerState[] {
  const seated = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const aIdx = seated.findIndex((p) => p.id === auctioneerId);
  if (aIdx < 0) return seated;
  return [...seated.slice(aIdx + 1), ...seated.slice(0, aIdx + 1)];
}

function computeOverpay(bids: Record<string, number>, maxBid: number, isTie: boolean): number {
  if (isTie || maxBid <= 0) return 0;
  const sorted = Object.values(bids).sort((a, b) => b - a);
  const runnerUp = sorted[1] ?? 0;
  return Math.max(0, maxBid - (runnerUp + 1));
}

function extractCurrentReveal(state: SanitizedGameState): RevealData | null {
  if (
    state.auction?.kind === 'HIDDEN' &&
    state.auction.rebid &&
    state.auction.revealedBids
  ) {
    const bids = state.auction.revealedBids;
    const tiedPlayerIds = state.auction.rebid.tiedPlayerIds;
    const maxBid = state.auction.rebid.baseBid;
    const cardIds = state.auction.lotCards.map((c) => c.id).join(',');
    return {
      key: `rebid:${state.round}:${state.auction.auctioneerId}:${maxBid}:${cardIds}`,
      artistId: state.auction.lotCards[0].artist,
      lotCount: state.auction.lotCards.length,
      auctioneerId: state.auction.auctioneerId,
      bids,
      winnerId: null,
      tiedPlayerIds,
      maxBid,
      overpayBy: 0,
      isTieRebid: true,
    };
  }

  if (
    state.lastAuctionResult?.auctionType === 'HIDDEN' &&
    state.lastAuctionResult.hiddenBidsRevealed
  ) {
    const result = state.lastAuctionResult;
    const bids = result.hiddenBidsRevealed!;
    return {
      key: `settled:${buildAuctionResultKey(result)}`,
      artistId: result.lotCards[0].artist,
      lotCount: result.lotCards.length,
      auctioneerId: result.auctioneerId,
      bids,
      winnerId: result.winnerId,
      tiedPlayerIds: [],
      maxBid: result.price,
      overpayBy: computeOverpay(bids, result.price, false),
      isTieRebid: false,
    };
  }

  return null;
}

interface BlindRevealModalProps {
  state: SanitizedGameState;
  viewerPlayerId: string | null;
}

export const BlindRevealModal: React.FC<BlindRevealModalProps> = ({
  state,
  viewerPlayerId,
}) => {
  const { t } = useI18n();
  const { artistMap } = useArtists();
  const initializedRef = useRef(false);
  const lastRevealKeyRef = useRef<string | null>(null);
  const [activeReveal, setActiveReveal] = useState<RevealData | null>(null);
  const [phase, setPhase] = useState<'SHAKE' | 'OPEN'>('SHAKE');

  useEffect(() => {
    const candidate = extractCurrentReveal(state);

    // Seed baseline silently on mount so reload/reconnect never replays an old reveal
    if (!initializedRef.current) {
      initializedRef.current = true;
      lastRevealKeyRef.current = candidate?.key ?? null;
      return;
    }

    if (state.phase === 'LOBBY') {
      lastRevealKeyRef.current = null;
      setActiveReveal(null);
      return;
    }

    if (!candidate || candidate.key === lastRevealKeyRef.current) {
      return;
    }

    lastRevealKeyRef.current = candidate.key;
    setActiveReveal(candidate);
    setPhase('SHAKE');
  }, [state]);

  useEffect(() => {
    if (!activeReveal) return;
    const openTimer = window.setTimeout(() => setPhase('OPEN'), 850);
    const closeTimer = window.setTimeout(() => setActiveReveal(null), 4800);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(closeTimer);
    };
  }, [activeReveal]);

  if (!activeReveal) return null;

  const artist = artistMap[activeReveal.artistId];
  const ordered = getClockwisePlayersFromLeft(state.players, activeReveal.auctioneerId);
  const lotLabel = activeReveal.lotCount > 1 ? `${activeReveal.lotCount}× ${artist.name}` : artist.name;
  const winner = activeReveal.winnerId
    ? state.players.find((p) => p.id === activeReveal.winnerId)
    : undefined;
  const viewerWon = Boolean(
    activeReveal.winnerId &&
      viewerPlayerId &&
      activeReveal.winnerId === viewerPlayerId &&
      activeReveal.maxBid > 0
  );

  return (
    <div
      className="blind-reveal-backdrop"
      role="dialog"
      aria-live="assertive"
      aria-label={t('blindReveal.aria')}
      onClick={() => setActiveReveal(null)}
    >
      <div
        className="blind-reveal-card"
        style={{ borderTop: `8px solid ${artist.accentColor}` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-row" style={{ justifyContent: 'space-between', width: '100%' }}>
          <span className="badge badge-ink">
            {phase === 'SHAKE'
              ? t('blindReveal.kickerShake')
              : activeReveal.isTieRebid
                ? t('blindReveal.kickerTie')
                : t('blindReveal.kickerOpen')}
          </span>
          <button
            type="button"
            className="btn-sm"
            style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
            onClick={() => setActiveReveal(null)}
          >
            {t('app.close')}
          </button>
        </div>

        <div className={`blind-reveal-fist ${phase === 'SHAKE' ? 'is-shaking' : ''}`} aria-hidden="true">
          {phase === 'SHAKE' ? '✊' : '✋'}
        </div>

        <div className="blind-reveal-title">
          {phase === 'SHAKE'
            ? t('blindReveal.countdown')
            : activeReveal.isTieRebid
              ? t('blindReveal.tieAt', { amount: activeReveal.maxBid })
              : activeReveal.maxBid === 0
                ? t('blindReveal.noBids')
                : viewerWon
                  ? t('blindReveal.youWon', { amount: activeReveal.maxBid })
                  : winner
                    ? t('blindReveal.sold', { amount: activeReveal.maxBid })
                    : t('blindReveal.revealed')}
        </div>

        <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
          <span className="color-pip" style={{ background: artist.accentColor, marginRight: 5 }} />
          <strong>{lotLabel}</strong> · {t('blindReveal.clockwiseFromSeller')}
        </div>

        <div className="blind-reveal-grid">
          {ordered.map((p) => {
            const bid = activeReveal.bids[p.id] ?? 0;
            const isWinner = phase === 'OPEN' && p.id === activeReveal.winnerId;
            const isTied = phase === 'OPEN' && activeReveal.tiedPlayerIds.includes(p.id);
            const highlight = isWinner || isTied;
            return (
              <div
                key={p.id}
                className={`blind-reveal-row ${highlight ? 'is-winner' : ''} ${phase === 'OPEN' ? 'is-open' : ''}`}
              >
                <PlayerCard joinOrder={p.joinOrder} name={p.name} active={highlight} />
                <span className="blind-reveal-amount">
                  {phase === 'SHAKE' ? '?' : `$${bid}`}
                </span>
              </div>
            );
          })}
        </div>

        {phase === 'OPEN' && activeReveal.overpayBy > 0 && (
          <div className="badge badge-accent" style={{ marginTop: 8 }}>
            {t('blindReveal.overpaid', { amount: activeReveal.overpayBy })}
          </div>
        )}
        {phase === 'OPEN' && activeReveal.isTieRebid && (
          <div className="badge badge-alert" style={{ marginTop: 8 }}>
            {t('blindReveal.rebidStarts', { amount: activeReveal.maxBid + 1 })}
          </div>
        )}
      </div>
    </div>
  );
};
