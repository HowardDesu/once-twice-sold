import React, { useEffect, useRef, useState } from 'react';
import { useArtists } from '../context/ArtistContext';
import { useHeroAnimationData, useHeroTvClip } from '../hooks/useHeroAnimations';
import { getLocalizedAuctionInfo } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { prefersReducedMotion } from '../shared/motion';
import {
  deriveStageFxEvents,
  extractStageFxSnapshot,
  StageFxSnapshot,
} from '../shared/stageFxEvents';
import { ArtistId, AuctionType, SanitizedGameState } from '../shared/types';
import { CoinBurstSvg } from './CoinBurstSvg';
import { GavelSvgProp } from './GavelSvgProp';
import { HeroAnimationSlot } from './HeroAnimationSlot';

export interface StageFxOverlayProps {
  state: SanitizedGameState;
  viewerPlayerId: string | null;
  prefer3D?: boolean;
  onTableShake?: () => void;
}

type ActiveGavelFx =
  | {
      slot: 'CALL';
      key: string;
      stage: 1 | 2;
      accentColor: string;
    }
  | {
      slot: 'SOLD';
      key: string;
      price: number;
      accentColor: string;
      isNoSale: boolean;
      isViewerWin: boolean;
      transferLabel: string;
    };

interface ActiveStingerFx {
  key: string;
  auctionType: AuctionType;
  artistId: ArtistId;
  accentColor: string;
  isDoublePair: boolean;
}

interface ActiveFifthCardFx {
  key: string;
  count: number;
  limit: number;
  accentColor: string;
}

interface ActivePayoutFx {
  key: string;
  round: number;
  totalEarned: number;
}

const GAVEL_CALL_MS = 950;
const GAVEL_SOLD_MS = 1650;
const AUCTION_STINGER_MS = 1050;
const FIFTH_CARD_MS = 1450;
const PAYOUT_COINS_MS = 1550;

const AuctionStyleEmblem: React.FC<{ auctionType: AuctionType; accentColor: string }> = ({
  auctionType,
  accentColor,
}) => {
  switch (auctionType) {
    case 'OPEN':
      return (
        <svg viewBox="0 0 64 48" width="54" height="40" className="stage-stinger-emblem stage-stinger-open" aria-hidden="true">
          <polygon points="32,2 8,44 56,44" fill={accentColor} fillOpacity="0.22" className="stinger-spotlight" />
          <rect x="12" y="28" width="9" height="16" rx="2" fill={accentColor} className="stinger-bar stinger-bar--1" />
          <rect x="27" y="20" width="9" height="24" rx="2" fill="#facc15" className="stinger-bar stinger-bar--2" />
          <rect x="42" y="10" width="9" height="34" rx="2" fill={accentColor} className="stinger-bar stinger-bar--3" />
          <path d="M10 44 H54" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'HIDDEN':
      return (
        <HeroAnimationSlot
          slotId="BLIND_ENVELOPE"
          width={58}
          height={46}
          fallback={
            <svg viewBox="0 0 64 48" width="54" height="40" className="stage-stinger-emblem stage-stinger-hidden" aria-hidden="true">
              <g className="stinger-envelope">
                <rect
                  x="8"
                  y="10"
                  width="48"
                  height="30"
                  rx="4"
                  fill="#fff7e6"
                  stroke="#3b2618"
                  strokeWidth="2.6"
                />
                <path
                  d="M9 12 L32 28 L55 12"
                  fill="#f3e1c2"
                  stroke="#3b2618"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />
                <circle cx="32" cy="27" r="7.5" fill="#dc2626" stroke="#7f1d1d" strokeWidth="2" />
                <circle cx="32" cy="27" r="4" fill="#ef4444" stroke="#fecaca" strokeWidth="1" />
              </g>
            </svg>
          }
        />
      );

    case 'ONCE_AROUND':
      return (
        <svg viewBox="0 0 64 48" width="54" height="40" className="stage-stinger-emblem stage-stinger-compass" aria-hidden="true">
          <g className="stinger-compass-ring" transform="translate(32 24)">
            <circle cx="0" cy="0" r="17" stroke={accentColor} strokeWidth="3.5" strokeDasharray="16 7" fill="none" />
            <path d="M14 -10 L19 -2 L10 -1 Z" fill="#facc15" stroke="#3b2618" strokeWidth="1.2" />
            <path d="M-14 10 L-19 2 L-10 1 Z" fill={accentColor} stroke="#3b2618" strokeWidth="1.2" />
          </g>
          <circle cx="32" cy="24" r="5" fill="#facc15" stroke="#3b2618" strokeWidth="2" />
        </svg>
      );

    case 'FIXED_PRICE':
      return (
        <svg viewBox="0 0 64 48" width="54" height="40" className="stage-stinger-emblem stage-stinger-tag" aria-hidden="true">
          <g className="stinger-price-tag">
            <line x1="32" y1="2" x2="32" y2="11" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
            <path
              d="M22 12 H42 L50 22 L42 42 H22 L14 22 Z"
              fill="#fff3b0"
              stroke="#3b2618"
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="18" r="3" fill={accentColor} stroke="#3b2618" strokeWidth="1.5" />
            <text
              x="32"
              y="35"
              textAnchor="middle"
              fontSize="15"
              fontWeight="900"
              fill="#3b2618"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              $
            </text>
          </g>
        </svg>
      );

    case 'DOUBLE':
      return (
        <svg viewBox="0 0 64 48" width="54" height="40" className="stage-stinger-emblem stage-stinger-double" aria-hidden="true">
          <path
            d="M36 2 L20 26 H32 L26 46 L46 20 H33 Z"
            fill="#facc15"
            stroke="#3b2618"
            strokeWidth="2.2"
            strokeLinejoin="round"
            className="stinger-lightning"
          />
          <text
            x="16"
            y="29"
            textAnchor="middle"
            fontSize="18"
            fontWeight="900"
            fill={accentColor}
            stroke="#ffffff"
            strokeWidth="3"
            paintOrder="stroke fill"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            2×
          </text>
        </svg>
      );
  }
};

export const StageFxOverlay: React.FC<StageFxOverlayProps> = ({
  state,
  viewerPlayerId,
  prefer3D = false,
  onTableShake,
}) => {
  const { getArtist } = useArtists();
  const { locale, t } = useI18n();
  const coinFountainData = useHeroAnimationData('COIN_FOUNTAIN');
  const coinTvClip = useHeroTvClip('COIN_FOUNTAIN');
  const hasCoinLottie =
    !prefersReducedMotion() &&
    (Boolean(prefer3D) || coinFountainData !== null || coinTvClip !== null);

  const prevSnapshotRef = useRef<StageFxSnapshot | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());
  const onTableShakeRef = useRef(onTableShake);
  onTableShakeRef.current = onTableShake;

  const [gavelFx, setGavelFx] = useState<ActiveGavelFx | null>(null);
  const [stingerFx, setStingerFx] = useState<ActiveStingerFx | null>(null);
  const [fifthCardFx, setFifthCardFx] = useState<ActiveFifthCardFx | null>(null);
  const [payoutFx, setPayoutFx] = useState<ActivePayoutFx | null>(null);

  // Clear all scheduled timers on unmount WITHOUT wiping prevSnapshotRef (StrictMode safe!)
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  const scheduleClear = (slotKey: string, durationMs: number, clearFn: () => void) => {
    const prevTimer = timersRef.current.get(slotKey);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    const id = window.setTimeout(() => {
      timersRef.current.delete(slotKey);
      clearFn();
    }, durationMs);
    timersRef.current.set(slotKey, id);
  };

  useEffect(() => {
    const next = extractStageFxSnapshot(state);
    const prev = prevSnapshotRef.current;

    // Seed silently on mount / reconnect / StrictMode second pass
    if (prev === null) {
      prevSnapshotRef.current = next;
      return;
    }

    prevSnapshotRef.current = next;

    if (prefersReducedMotion()) {
      return;
    }

    const events = deriveStageFxEvents(prev, next, state, viewerPlayerId);
    if (events.length === 0) return;

    const resolvePlayerName = (playerId: string) =>
      state.players.find((p) => p.id === playerId)?.name ?? playerId;

    for (const ev of events) {
      switch (ev.kind) {
        case 'GAVEL_CALL': {
          const accent = next.lotArtistId ? getArtist(next.lotArtistId).accentColor : '#f5b942';
          setGavelFx({
            slot: 'CALL',
            key: ev.key,
            stage: ev.stage,
            accentColor: accent,
          });
          scheduleClear('gavel', GAVEL_CALL_MS, () => {
            setGavelFx((cur) => (cur?.key === ev.key ? null : cur));
          });
          break;
        }

        case 'GAVEL_SOLD': {
          const accent = getArtist(ev.artistId).accentColor;
          const winnerName = resolvePlayerName(ev.winnerId);
          const sellerName = resolvePlayerName(ev.sellerId);
          const transferLabel = ev.paidToBank
            ? `${winnerName} ${t('stageFx.paidToBank')}`
            : `${winnerName} → ${sellerName}`;

          setGavelFx({
            slot: 'SOLD',
            key: ev.key,
            price: ev.price,
            accentColor: accent,
            isNoSale: ev.isNoSale,
            isViewerWin: ev.isViewerWin,
            transferLabel,
          });

          if (!ev.isNoSale) {
            onTableShakeRef.current?.();
          }

          scheduleClear('gavel', GAVEL_SOLD_MS, () => {
            setGavelFx((cur) => (cur?.key === ev.key ? null : cur));
          });
          break;
        }

        case 'AUCTION_STINGER': {
          const accent = getArtist(ev.artistId).accentColor;
          setStingerFx({
            key: ev.key,
            auctionType: ev.auctionType,
            artistId: ev.artistId,
            accentColor: accent,
            isDoublePair: Boolean(ev.isDoublePair),
          });
          scheduleClear('stinger', AUCTION_STINGER_MS, () => {
            setStingerFx((cur) => (cur?.key === ev.key ? null : cur));
          });
          break;
        }

        case 'FIFTH_CARD_SLAM': {
          const accent = getArtist(ev.artistId).accentColor;
          setFifthCardFx({
            key: ev.key,
            count: ev.count,
            limit: ev.limit,
            accentColor: accent,
          });
          scheduleClear('fifth', FIFTH_CARD_MS, () => {
            setFifthCardFx((cur) => (cur?.key === ev.key ? null : cur));
          });
          break;
        }

        case 'SEASON_PAYOUT_COINS': {
          setPayoutFx({
            key: ev.key,
            round: ev.round,
            totalEarned: ev.totalEarned,
          });
          scheduleClear('payout', PAYOUT_COINS_MS, () => {
            setPayoutFx((cur) => (cur?.key === ev.key ? null : cur));
          });
          break;
        }
      }
    }
  }, [state, viewerPlayerId, getArtist, t]);

  if (prefersReducedMotion()) {
    return null;
  }

  const hasAny = Boolean(gavelFx || stingerFx || fifthCardFx || payoutFx);
  if (!hasAny) {
    return null;
  }

  return (
    <div
      className="stage-fx-overlay"
      style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 60 }}
      aria-hidden="true"
    >
      {/* Hidden auction subtle dramatic vignette */}
      {stingerFx?.auctionType === 'HIDDEN' && (
        <div key={`vig-${stingerFx.key}`} className="stage-hidden-vignette" />
      )}

      {/* Fifth-card crimson gallery-alarm vignette + slam stamp */}
      {fifthCardFx && (
        <div
          key={fifthCardFx.key}
          className="stage-fifth-card-layer"
          style={{ '--stage-accent': fifthCardFx.accentColor } as React.CSSProperties}
        >
          <div className="stage-alarm-vignette" />
          <div className="stage-fifth-card-center">
            <div className="stage-season-over-stamp">{t('stageFx.seasonOverStamp')}</div>
            <div className="stage-fifth-card-pill">
              {t('stageFx.fifthCardHit', {
                count: fifthCardFx.count,
                limit: fifthCardFx.limit,
              })}
            </div>
          </div>
        </div>
      )}

      {/* Auction-style splash stinger banner */}
      {stingerFx && (() => {
        const info = getLocalizedAuctionInfo(stingerFx.auctionType, locale);
        const artist = getArtist(stingerFx.artistId);
        return (
          <div
            key={stingerFx.key}
            className="stage-stinger-banner"
            style={{ '--stage-accent': stingerFx.accentColor } as React.CSSProperties}
          >
            <AuctionStyleEmblem
              auctionType={stingerFx.auctionType}
              accentColor={stingerFx.accentColor}
            />
            <div className="stage-stinger-text">
              <div className="stage-stinger-kicker">
                {stingerFx.isDoublePair && <span className="stage-stinger-double-pill">2×</span>}
                <span>{artist.name}</span>
              </div>
              <div className="stage-stinger-title">{info.name}</div>
            </div>
          </div>
        );
      })()}

      {/* Gavel calls (Going Once / Going Twice) and Gavel Sold / No Sale stamp + coin burst */}
      {gavelFx && gavelFx.slot === 'CALL' && (
        <div
          key={gavelFx.key}
          className="stage-gavel-stage stage-gavel-stage--call"
          style={{ '--stage-accent': gavelFx.accentColor } as React.CSSProperties}
        >
          <HeroAnimationSlot
            slotId={gavelFx.stage === 2 ? 'GOING_TWICE' : 'GOING_ONCE'}
            width={128}
            height={112}
            fallback={
              <GavelSvgProp
                mode={gavelFx.stage === 2 ? 'TWICE' : 'ONCE'}
                accentColor={gavelFx.accentColor}
                size={156}
              />
            }
          />
          <div
            className={`stage-gavel-callout ${gavelFx.stage === 2 ? 'stage-gavel-callout--twice' : 'stage-gavel-callout--once'}`}
          >
            {gavelFx.stage === 2 ? t('stageFx.goingTwice') : t('stageFx.goingOnce')}
          </div>
        </div>
      )}

      {gavelFx && gavelFx.slot === 'SOLD' && (
        <div
          key={gavelFx.key}
          className={`stage-gavel-stage ${gavelFx.isNoSale ? 'stage-gavel-stage--nosale' : 'stage-gavel-stage--sold'} ${gavelFx.isViewerWin ? 'stage-gavel-stage--viewer-win' : ''}`}
          style={{ '--stage-accent': gavelFx.accentColor } as React.CSSProperties}
        >
          {gavelFx.isNoSale ? (
            <div className="stage-no-sale-stamp">{t('stageFx.noSaleStamp')}</div>
          ) : (
            <>
              <HeroAnimationSlot
                slotId="GAVEL_SLAM"
                prefer3D={prefer3D}
                accentColor={gavelFx.accentColor}
                width={prefer3D ? 210 : 148}
                height={prefer3D ? 186 : 132}
                fallback={<GavelSvgProp mode="SLAM" accentColor={gavelFx.accentColor} size={184} />}
              />
              <div className="stage-sold-stamp">
                <span className="stage-sold-stamp-title">{t('stageFx.soldStamp')}</span>
                <span className="stage-sold-stamp-price">${gavelFx.price}</span>
              </div>
              <div className="stage-coin-lottie-wrap">
                <HeroAnimationSlot
                  slotId="COIN_FOUNTAIN"
                  prefer3D={prefer3D}
                  accentColor={gavelFx.accentColor}
                  width={prefer3D ? 250 : 200}
                  height={prefer3D ? 175 : 140}
                  fallback={
                    <CoinBurstSvg
                      amount={gavelFx.price}
                      label={gavelFx.transferLabel}
                      accentColor={gavelFx.accentColor}
                      variant="SALE"
                    />
                  }
                />
                {hasCoinLottie && (
                  <div className="stage-coin-lottie-caption">
                    <div className="coin-burst-badges">
                      <span className="coin-burst-delta coin-burst-delta--minus">
                        -${Math.max(0, Math.round(gavelFx.price))}
                      </span>
                      <span className="coin-burst-delta coin-burst-delta--plus">
                        +${Math.max(0, Math.round(gavelFx.price))}
                      </span>
                    </div>
                    <div className="coin-burst-caption">
                      <span className="coin-burst-label">{gavelFx.transferLabel}</span>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Season payout coin shower celebration */}
      {payoutFx && (
        <div key={payoutFx.key} className="stage-payout-stage">
          <div className="stage-coin-lottie-wrap">
            <HeroAnimationSlot
              slotId="COIN_FOUNTAIN"
              prefer3D={prefer3D}
              width={prefer3D ? 260 : 220}
              height={prefer3D ? 180 : 150}
              fallback={
                <CoinBurstSvg
                  amount={payoutFx.totalEarned}
                  label={t('stageFx.seasonPayout', { round: payoutFx.round })}
                  variant="PAYOUT"
                />
              }
            />
            {hasCoinLottie && (
              <div className="coin-burst-payout-wrap stage-coin-lottie-caption">
                <span className="coin-burst-label coin-burst-label--payout">
                  {t('stageFx.seasonPayout', { round: payoutFx.round })}
                </span>
                <span className="coin-burst-delta coin-burst-delta--payout">
                  +${Math.max(0, Math.round(payoutFx.totalEarned))}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
