import { useEffect, useRef } from 'react';
import { ActionPrompt } from '../shared/prompts';
import {
  BLIND_REVEAL_DELAY_MS,
  buildAuctionResultKey,
  isTimeoutLogText,
  SfxMode,
} from '../shared/sfxCues';
import { ActiveTimer, SanitizedGameState } from '../shared/types';
import {
  isAudioLocked,
  playAnnouncementChime,
  playSfxCue,
  playUrgentTick,
  unlockAudio,
} from './useChime';
import { triggerHaptic } from './useHaptics';

interface AuctionSnapshot {
  kind: string;
  phase: string;
  currentBid: number;
  highestBidderId: string | null;
  passedPlayerIds: string[];
  oncePassedPlayerIds: string[];
  askedPlayerIds: string[];
  offerTurnPlayerId: string | null;
  submittedPlayerIds: string[];
  fixedSubstep: string | null;
  auctioneerId: string | null;
  hasRebid: boolean;
  rebidCurrentBid: number;
  rebidHighestBidderId: string | null;
  rebidPassedPlayerIds: string[];
  gavelStage: number;
}

function snapshotAuction(state: SanitizedGameState): AuctionSnapshot | null {
  const auction = state.auction;
  if (!auction) return null;

  switch (auction.kind) {
    case 'OPEN':
      return {
        kind: 'OPEN',
        phase: state.phase,
        currentBid: auction.currentBid,
        highestBidderId: auction.highestBidderId,
        passedPlayerIds: [...auction.passedPlayerIds],
        oncePassedPlayerIds: [],
        askedPlayerIds: [],
        offerTurnPlayerId: null,
        submittedPlayerIds: [],
        fixedSubstep: null,
        auctioneerId: auction.auctioneerId,
        hasRebid: false,
        rebidCurrentBid: 0,
        rebidHighestBidderId: null,
        rebidPassedPlayerIds: [],
        gavelStage: auction.gavelStage ?? 0,
      };
    case 'ONCE_AROUND': {
      const oncePassedPlayerIds = Object.entries(auction.actions)
        .filter(([, act]) => act.type === 'PASS')
        .map(([id]) => id);
      return {
        kind: 'ONCE_AROUND',
        phase: state.phase,
        currentBid: auction.currentBid,
        highestBidderId: auction.highestBidderId,
        passedPlayerIds: [],
        oncePassedPlayerIds,
        askedPlayerIds: [],
        offerTurnPlayerId: null,
        submittedPlayerIds: [],
        fixedSubstep: null,
        auctioneerId: auction.auctioneerId,
        hasRebid: false,
        rebidCurrentBid: 0,
        rebidHighestBidderId: null,
        rebidPassedPlayerIds: [],
        gavelStage: 0,
      };
    }
    case 'DOUBLE_OFFER':
      return {
        kind: 'DOUBLE_OFFER',
        phase: state.phase,
        currentBid: 0,
        highestBidderId: null,
        passedPlayerIds: [],
        oncePassedPlayerIds: [],
        askedPlayerIds: [...auction.askedPlayerIds],
        offerTurnPlayerId: auction.offerTurnPlayerId,
        submittedPlayerIds: [],
        fixedSubstep: null,
        auctioneerId: auction.initiatorId,
        hasRebid: false,
        rebidCurrentBid: 0,
        rebidHighestBidderId: null,
        rebidPassedPlayerIds: [],
        gavelStage: 0,
      };
    case 'HIDDEN':
      return {
        kind: 'HIDDEN',
        phase: state.phase,
        currentBid: 0,
        highestBidderId: null,
        passedPlayerIds: [],
        oncePassedPlayerIds: [],
        askedPlayerIds: [],
        offerTurnPlayerId: null,
        submittedPlayerIds: [...auction.submittedPlayerIds],
        fixedSubstep: null,
        auctioneerId: auction.auctioneerId,
        hasRebid: Boolean(auction.rebid),
        rebidCurrentBid: auction.rebid?.currentBid ?? 0,
        rebidHighestBidderId: auction.rebid?.highestBidderId ?? null,
        rebidPassedPlayerIds: auction.rebid ? [...auction.rebid.passedPlayerIds] : [],
        gavelStage: 0,
      };
    case 'FIXED_PRICE':
      return {
        kind: 'FIXED_PRICE',
        phase: state.phase,
        currentBid: auction.price ?? 0,
        highestBidderId: null,
        passedPlayerIds: [...auction.passedPlayerIds],
        oncePassedPlayerIds: [],
        askedPlayerIds: [],
        offerTurnPlayerId: null,
        submittedPlayerIds: [],
        fixedSubstep: auction.substep,
        auctioneerId: auction.auctioneerId,
        hasRebid: false,
        rebidCurrentBid: 0,
        rebidHighestBidderId: null,
        rebidPassedPlayerIds: [],
        gavelStage: 0,
      };
  }
}

const NON_TURN_STAGES = new Set<ActionPrompt['stage']>([
  'ANNOUNCING',
  'HOST_SETUP',
  'SEASON_END',
  'GAME_OVER',
]);

function isActionableTurnPrompt(prompt: ActionPrompt): boolean {
  return prompt.canViewerAct && !NON_TURN_STAGES.has(prompt.stage);
}

function getLatestLogId(state: SanitizedGameState): string | null {
  return state.log.length > 0 ? state.log[state.log.length - 1].id : null;
}

export interface UseGameAudioArgs {
  state: SanitizedGameState;
  prompt: ActionPrompt;
  activeTimer: ActiveTimer | null;
  viewerPlayerId: string | null;
  sfxMode: SfxMode;
}

/**
 * Watches game transitions and fires each Web Audio SFX cue exactly once per event.
 * Safe under React StrictMode, WebSocket re-renders, reconnect hydration, and hot-seat switching.
 */
export function useGameAudio({
  state,
  prompt,
  activeTimer,
  viewerPlayerId,
  sfxMode,
}: UseGameAudioArgs): void {
  const sfxModeRef = useRef<SfxMode>(sfxMode);
  sfxModeRef.current = sfxMode;

  const canActRef = useRef<boolean>(isActionableTurnPrompt(prompt));
  canActRef.current = isActionableTurnPrompt(prompt);

  const initializedRef = useRef(false);
  const prevPhaseRef = useRef(state.phase);
  const prevViewerIdRef = useRef<string | null>(viewerPlayerId);
  const prevCanActRef = useRef<boolean>(isActionableTurnPrompt(prompt));
  const lastAnnouncementSeqRef = useRef<number | null>(null);
  const lastResultKeyRef = useRef<string | null>(null);
  const lastLogIdRef = useRef<string | null>(null);
  const prevAuctionRef = useRef<AuctionSnapshot | null>(null);
  const firedTicksRef = useRef<Set<string>>(new Set());
  const pendingTimersRef = useRef<number[]>([]);

  const clearPendingAudioTimers = () => {
    for (const id of pendingTimersRef.current) {
      window.clearTimeout(id);
    }
    pendingTimersRef.current = [];
  };

  useEffect(() => () => clearPendingAudioTimers(), []);

  // Global passive unlock/resume listener so mobile Safari recovers from 'interrupted' state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGesture = () => {
      if (isAudioLocked()) {
        unlockAudio();
      }
    };
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, []);

  // Main transition detector (never resets refs in cleanup — StrictMode safe)
  useEffect(() => {
    const mode = sfxModeRef.current;
    const nextAuction = snapshotAuction(state);
    const nextCanAct = isActionableTurnPrompt(prompt);
    const nextAnnouncementSeq = state.announcement?.seq ?? null;
    const nextResultKey = state.lastAuctionResult
      ? buildAuctionResultKey(state.lastAuctionResult)
      : null;
    const nextLatestLogId = getLatestLogId(state);

    // 1. Initial mount / reconnect hydrate: seed baselines silently
    if (!initializedRef.current) {
      initializedRef.current = true;
      prevPhaseRef.current = state.phase;
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      lastResultKeyRef.current = nextResultKey;
      lastLogIdRef.current = nextLatestLogId;
      prevAuctionRef.current = nextAuction;
      return;
    }

    // 2. Returning to LOBBY resets sequence-based dedupe cleanly (new game starts seq=1)
    if (state.phase === 'LOBBY') {
      if (prevPhaseRef.current !== 'LOBBY') {
        lastAnnouncementSeqRef.current = null;
        lastResultKeyRef.current = null;
        lastLogIdRef.current = nextLatestLogId;
        firedTicksRef.current.clear();
        clearPendingAudioTimers();
      }
      prevPhaseRef.current = state.phase;
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      prevAuctionRef.current = nextAuction;
      return;
    }

    // 3. Hot-seat seat switch: re-baseline personal flags without firing phantom cues
    if (prevViewerIdRef.current !== viewerPlayerId) {
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      prevAuctionRef.current = nextAuction;
      prevPhaseRef.current = state.phase;
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      lastResultKeyRef.current = nextResultKey;
      lastLogIdRef.current = nextLatestLogId;
      return;
    }

    const prevAuction = prevAuctionRef.current;
    const prevCanAct = prevCanActRef.current;
    const prevPhase = prevPhaseRef.current;

    // 3b. Card snap foley when a painting hits the easel (or Double 2nd card pairs)
    const isAuctionPhase = state.phase.startsWith('AUCTION_');
    const cardJustPlayed =
      (prevPhase === 'AWAITING_CARD_PLAY' && (isAuctionPhase || state.phase === 'ROUND_SUMMARY')) ||
      (prevAuction?.kind === 'DOUBLE_OFFER' && isAuctionPhase && nextAuction?.kind !== 'DOUBLE_OFFER');
    if (cardJustPlayed) {
      playSfxCue('CARD_PLAYED', mode);
    }

    // 4. Announcement beats (suppress BID_WINNER here; lastAuctionResult owns win/no-sale cues)
    if (
      state.announcement &&
      nextAnnouncementSeq !== null &&
      nextAnnouncementSeq !== lastAnnouncementSeqRef.current
    ) {
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      if (state.announcement.kind !== 'BID_WINNER') {
        const annKind = state.announcement.kind;
        const annAuctionType = state.announcement.auctionType;
        if (cardJustPlayed && annKind === 'AUCTION_STYLE') {
          const tid = window.setTimeout(() => {
            playAnnouncementChime(annKind, sfxModeRef.current, annAuctionType);
          }, 90);
          pendingTimersRef.current.push(tid);
        } else {
          playAnnouncementChime(annKind, mode, annAuctionType);
        }
      }
    }

    // 5. Auction settlement (works identically for timersEnabled true AND false)
    let resultFiredThisCycle = false;
    let viewerWonThisCycle = false;
    const enteredHiddenRebid = Boolean(
      prevAuction?.kind === 'HIDDEN' &&
        !prevAuction.hasRebid &&
        nextAuction?.kind === 'HIDDEN' &&
        nextAuction.hasRebid
    );
    if (
      state.lastAuctionResult &&
      nextResultKey !== null &&
      nextResultKey !== lastResultKeyRef.current
    ) {
      lastResultKeyRef.current = nextResultKey;
      resultFiredThisCycle = true;
      const isBlindResult = state.lastAuctionResult.auctionType === 'HIDDEN';
      const resultPrice = state.lastAuctionResult.price;
      const resultWinnerId = state.lastAuctionResult.winnerId;
      const isViewerWin = Boolean(
        resultPrice > 0 && viewerPlayerId && resultWinnerId === viewerPlayerId
      );
      if (isViewerWin) {
        viewerWonThisCycle = true;
      }

      const fireSettlementCue = () => {
        const activeMode = sfxModeRef.current;
        if (resultPrice === 0) {
          playSfxCue('NO_SALE', activeMode);
        } else if (isViewerWin) {
          playSfxCue('YOU_WON', activeMode, { isPersonal: true });
          triggerHaptic('YOU_WON', activeMode !== 'OFF');
        } else {
          playSfxCue('OTHER_WON', activeMode);
        }
      };

      if (isBlindResult) {
        playSfxCue('BLIND_REVEAL', mode);
        const tid = window.setTimeout(fireSettlementCue, BLIND_REVEAL_DELAY_MS);
        pendingTimersRef.current.push(tid);
      } else {
        fireSettlementCue();
      }
    } else if (enteredHiddenRebid) {
      playSfxCue('BLIND_REVEAL', mode);
    }

    // 6. Timeout detection via newly added INFO log entries (safe under 120-entry cap)
    let timeoutFiredThisCycle = false;
    if (nextLatestLogId !== lastLogIdRef.current) {
      const prevIdx = lastLogIdRef.current
        ? state.log.findIndex((entry) => entry.id === lastLogIdRef.current)
        : -1;
      const newEntries = prevIdx >= 0 ? state.log.slice(prevIdx + 1) : state.log.slice(-5);
      for (const entry of newEntries) {
        if (entry.kind === 'INFO' && isTimeoutLogText(entry.text)) {
          timeoutFiredThisCycle = true;
          playSfxCue('TIMEOUT', mode, { isPersonal: prevCanAct });
          if (prevCanAct) {
            triggerHaptic('TIMEOUT', mode !== 'OFF');
          }
          break;
        }
      }
      lastLogIdRef.current = nextLatestLogId;
    }

    // 7. In-auction action confirmations & outbid detection
    let outbidFired = false;
    if (prevAuction && nextAuction && prevAuction.kind === nextAuction.kind) {
      if (nextAuction.kind === 'OPEN') {
        if (nextAuction.gavelStage > prevAuction.gavelStage) {
          playSfxCue('GAVEL_CALL', mode, {
            pitchStep: Math.max(0, nextAuction.gavelStage - 1),
          });
        }
        if (
          viewerPlayerId &&
          prevAuction.highestBidderId === viewerPlayerId &&
          nextAuction.highestBidderId !== viewerPlayerId &&
          nextAuction.currentBid > prevAuction.currentBid
        ) {
          outbidFired = true;
          playSfxCue('OUTBID', mode, { isPersonal: true });
          triggerHaptic('OUTBID', mode !== 'OFF');
        } else if (nextAuction.currentBid > prevAuction.currentBid) {
          const isMine = Boolean(viewerPlayerId && nextAuction.highestBidderId === viewerPlayerId);
          playSfxCue('BID_PLACED', mode, { isPersonal: isMine });
        } else if (nextAuction.passedPlayerIds.length > prevAuction.passedPlayerIds.length) {
          const newPassers = nextAuction.passedPlayerIds.filter(
            (id) => !prevAuction.passedPlayerIds.includes(id)
          );
          const isMine = Boolean(viewerPlayerId && newPassers.includes(viewerPlayerId));
          if (!timeoutFiredThisCycle) {
            playSfxCue('PASS', mode, { isPersonal: isMine });
          }
        }
      } else if (nextAuction.kind === 'ONCE_AROUND') {
        if (nextAuction.currentBid > prevAuction.currentBid) {
          const isMine = Boolean(viewerPlayerId && nextAuction.highestBidderId === viewerPlayerId);
          playSfxCue('BID_PLACED', mode, { isPersonal: isMine });
        } else if (
          nextAuction.oncePassedPlayerIds.length > prevAuction.oncePassedPlayerIds.length
        ) {
          const newPassers = nextAuction.oncePassedPlayerIds.filter(
            (id) => !prevAuction.oncePassedPlayerIds.includes(id)
          );
          const isMine = Boolean(viewerPlayerId && newPassers.includes(viewerPlayerId));
          if (!timeoutFiredThisCycle) {
            playSfxCue('PASS', mode, { isPersonal: isMine });
          }
        }
      } else if (nextAuction.kind === 'DOUBLE_OFFER') {
        if (nextAuction.askedPlayerIds.length > prevAuction.askedPlayerIds.length) {
          const isMine = Boolean(
            viewerPlayerId && prevAuction.offerTurnPlayerId === viewerPlayerId
          );
          if (!timeoutFiredThisCycle) {
            playSfxCue('PASS', mode, { isPersonal: isMine });
          }
        }
      } else if (nextAuction.kind === 'HIDDEN') {
        if (prevAuction.hasRebid && nextAuction.hasRebid) {
          if (
            viewerPlayerId &&
            prevAuction.rebidHighestBidderId === viewerPlayerId &&
            nextAuction.rebidHighestBidderId !== viewerPlayerId &&
            nextAuction.rebidCurrentBid > prevAuction.rebidCurrentBid
          ) {
            outbidFired = true;
            playSfxCue('OUTBID', mode, { isPersonal: true });
            triggerHaptic('OUTBID', mode !== 'OFF');
          } else if (nextAuction.rebidCurrentBid > prevAuction.rebidCurrentBid) {
            const isMine = Boolean(
              viewerPlayerId && nextAuction.rebidHighestBidderId === viewerPlayerId
            );
            playSfxCue('BID_PLACED', mode, { isPersonal: isMine });
          } else if (
            nextAuction.rebidPassedPlayerIds.length > prevAuction.rebidPassedPlayerIds.length
          ) {
            const newPassers = nextAuction.rebidPassedPlayerIds.filter(
              (id) => !prevAuction.rebidPassedPlayerIds.includes(id)
            );
            const isMine = Boolean(viewerPlayerId && newPassers.includes(viewerPlayerId));
            if (!timeoutFiredThisCycle) {
              playSfxCue('PASS', mode, { isPersonal: isMine });
            }
          }
        } else if (
          viewerPlayerId &&
          !resultFiredThisCycle &&
          !prevAuction.submittedPlayerIds.includes(viewerPlayerId) &&
          nextAuction.submittedPlayerIds.includes(viewerPlayerId)
        ) {
          playSfxCue('BLIND_LOCKED', mode, { isPersonal: true });
        }
      } else if (nextAuction.kind === 'FIXED_PRICE') {
        if (prevAuction.fixedSubstep === 'SET_PRICE' && nextAuction.fixedSubstep === 'OFFER_AROUND') {
          const isMine = Boolean(viewerPlayerId && nextAuction.auctioneerId === viewerPlayerId);
          playSfxCue('BID_PLACED', mode, { isPersonal: isMine });
        } else if (nextAuction.passedPlayerIds.length > prevAuction.passedPlayerIds.length) {
          const newPassers = nextAuction.passedPlayerIds.filter(
            (id) => !prevAuction.passedPlayerIds.includes(id)
          );
          const isMine = Boolean(viewerPlayerId && newPassers.includes(viewerPlayerId));
          if (!timeoutFiredThisCycle) {
            playSfxCue('PASS', mode, { isPersonal: isMine });
          }
        }
      }
    }

    // 8. Unmistakable personal "YOUR TURN" cue (suppress when OUTBID or YOU_WON just fired)
    if (!prevCanAct && nextCanAct && !outbidFired && !viewerWonThisCycle) {
      playSfxCue('YOUR_TURN', mode, { isPersonal: true });
      triggerHaptic('YOUR_TURN', mode !== 'OFF');
    }

    prevPhaseRef.current = state.phase;
    prevCanActRef.current = nextCanAct;
    prevAuctionRef.current = nextAuction;
  }, [state, prompt, viewerPlayerId]);

  // 9. Urgent 3-2-1 countdown ticks (personal only when viewer must act; never on BEAT/SEASON_SUMMARY/paused)
  useEffect(() => {
    if (!activeTimer || activeTimer.paused) return;
    if (activeTimer.kind === 'BEAT' || activeTimer.kind === 'SEASON_SUMMARY') return;

    const timerId = activeTimer.id;
    const endsAt = activeTimer.endsAt;

    const checkTick = () => {
      if (!canActRef.current) return;
      const mode = sfxModeRef.current;
      if (mode === 'OFF') return;
      const remainingMs = endsAt - Date.now();
      if (remainingMs <= 0 || remainingMs > 3000) return;

      const sec = Math.ceil(remainingMs / 1000);
      if (sec < 1 || sec > 3) return;
      const key = `${timerId}:${sec}`;
      if (firedTicksRef.current.has(key)) return;
      firedTicksRef.current.add(key);

      // Keep set bounded across long sessions
      if (firedTicksRef.current.size > 60) {
        firedTicksRef.current.clear();
        firedTicksRef.current.add(key);
      }

      playUrgentTick(sec, mode);
      triggerHaptic('TICK_URGENT', true);
    };

    checkTick();
    const interval = window.setInterval(checkTick, 120);
    return () => window.clearInterval(interval);
  }, [activeTimer?.id, activeTimer?.endsAt, activeTimer?.kind]);
}
