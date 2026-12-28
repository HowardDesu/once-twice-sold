import { useEffect, useRef } from 'react';
import { ActionPrompt } from '../shared/prompts';
import {
  BLIND_REVEAL_DELAY_MS,
  buildAuctionResultKey,
  getAuctionStyleCueIdForPhase,
  isTimeoutLogText,
  SfxMode,
  shouldFireRoomEnter,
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
  roomCode?: string | null;
  transport?: 'ONLINE' | 'OFFLINE';
  lobbyPlayerCount?: number;
  easterEggActive?: boolean;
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
  roomCode,
  transport,
  lobbyPlayerCount,
  easterEggActive,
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
  const prevActiveTimerKindRef = useRef<ActiveTimer['kind'] | null>(
    activeTimer?.kind ?? state.activeTimer?.kind ?? null
  );
  const prevRoomCodeRef = useRef<string | null | undefined>(roomCode);
  const prevTransportRef = useRef<'ONLINE' | 'OFFLINE' | undefined>(transport);
  const prevLobbyPlayerCountRef = useRef<number | null>(
    typeof lobbyPlayerCount === 'number' ? lobbyPlayerCount : null
  );
  const prevEasterEggActiveRef = useRef<boolean | null>(
    typeof easterEggActive === 'boolean' ? easterEggActive : null
  );
  const seasonEndFiredForRoundRef = useRef<number | null>(null);
  const gameOverFiredRef = useRef(false);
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
    const nextActiveTimerKind = activeTimer?.kind ?? state.activeTimer?.kind ?? null;
    const nextLobbyCount = typeof lobbyPlayerCount === 'number' ? lobbyPlayerCount : null;
    const nextEasterEgg = typeof easterEggActive === 'boolean' ? easterEggActive : null;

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
      prevActiveTimerKindRef.current = nextActiveTimerKind;
      prevRoomCodeRef.current = roomCode;
      prevTransportRef.current = transport;
      prevLobbyPlayerCountRef.current = nextLobbyCount;
      prevEasterEggActiveRef.current = nextEasterEgg;
      seasonEndFiredForRoundRef.current = state.phase === 'ROUND_SUMMARY' ? state.round : null;
      gameOverFiredRef.current = state.phase === 'GAME_OVER';
      return;
    }

    // 1b. Multi-room Gateway → Room, Lobby seat joins, and Easter Egg unlock
    const prevRoom = prevRoomCodeRef.current;
    const prevTrans = prevTransportRef.current;
    const roomEntered = shouldFireRoomEnter(prevRoom, prevTrans, roomCode, transport);
    const roomIdentityChanged =
      (roomCode !== undefined && prevRoom !== roomCode) ||
      (transport !== undefined && prevTrans !== transport);

    if (roomEntered) {
      playSfxCue('ROOM_ENTER', mode, { isPersonal: true });
    }

    if (roomIdentityChanged) {
      prevRoomCodeRef.current = roomCode;
      prevTransportRef.current = transport;
      prevLobbyPlayerCountRef.current = nextLobbyCount;
      prevEasterEggActiveRef.current = nextEasterEgg;
      prevPhaseRef.current = state.phase;
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      lastResultKeyRef.current = nextResultKey;
      lastLogIdRef.current = nextLatestLogId;
      prevAuctionRef.current = nextAuction;
      prevActiveTimerKindRef.current = nextActiveTimerKind;
      seasonEndFiredForRoundRef.current = state.phase === 'ROUND_SUMMARY' ? state.round : null;
      gameOverFiredRef.current = state.phase === 'GAME_OVER';
      firedTicksRef.current.clear();
      clearPendingAudioTimers();
      return;
    }

    if (prevEasterEggActiveRef.current === false && nextEasterEgg === true) {
      playSfxCue('EASTER_EGG_UNLOCK', mode);
    }

    if (
      state.phase === 'LOBBY' &&
      prevLobbyPlayerCountRef.current !== null &&
      nextLobbyCount !== null &&
      nextLobbyCount > prevLobbyPlayerCountRef.current
    ) {
      playSfxCue('PLAYER_JOIN', mode);
    }

    prevRoomCodeRef.current = roomCode;
    prevTransportRef.current = transport;
    prevLobbyPlayerCountRef.current = nextLobbyCount;
    prevEasterEggActiveRef.current = nextEasterEgg;

    // 2. Returning to LOBBY resets sequence-based dedupe cleanly (new game starts seq=1)
    if (state.phase === 'LOBBY') {
      if (prevPhaseRef.current !== 'LOBBY') {
        lastAnnouncementSeqRef.current = null;
        lastResultKeyRef.current = null;
        lastLogIdRef.current = nextLatestLogId;
        seasonEndFiredForRoundRef.current = null;
        gameOverFiredRef.current = false;
        firedTicksRef.current.clear();
        clearPendingAudioTimers();
      }
      prevPhaseRef.current = state.phase;
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      prevAuctionRef.current = nextAuction;
      prevActiveTimerKindRef.current = nextActiveTimerKind;
      return;
    }

    // 3. Hot-seat seat switch: re-baseline personal flags without firing phantom cues
    if (prevViewerIdRef.current !== viewerPlayerId) {
      prevViewerIdRef.current = viewerPlayerId;
      prevCanActRef.current = nextCanAct;
      prevAuctionRef.current = nextAuction;
      prevPhaseRef.current = state.phase;
      prevActiveTimerKindRef.current = nextActiveTimerKind;
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      lastResultKeyRef.current = nextResultKey;
      lastLogIdRef.current = nextLatestLogId;
      return;
    }

    const prevAuction = prevAuctionRef.current;
    const prevCanAct = prevCanActRef.current;
    const prevPhase = prevPhaseRef.current;
    const prevActiveTimerKind = prevActiveTimerKindRef.current;

    if (
      state.phase !== 'ROUND_SUMMARY' &&
      seasonEndFiredForRoundRef.current !== null &&
      seasonEndFiredForRoundRef.current !== state.round
    ) {
      seasonEndFiredForRoundRef.current = null;
    }
    if (state.phase !== 'GAME_OVER') {
      gameOverFiredRef.current = false;
    }

    // 3b. Card snap foley when a painting hits the easel (or Double 2nd card pairs)
    const isAuctionPhase = state.phase.startsWith('AUCTION_');
    const resultChanged = Boolean(
      state.lastAuctionResult &&
        nextResultKey !== null &&
        nextResultKey !== lastResultKeyRef.current
    );
    const enteredHiddenRebid = Boolean(
      prevAuction?.kind === 'HIDDEN' &&
        !prevAuction.hasRebid &&
        nextAuction?.kind === 'HIDDEN' &&
        nextAuction.hasRebid
    );
    const cardJustPlayed =
      (prevPhase === 'AWAITING_CARD_PLAY' && (isAuctionPhase || state.phase === 'ROUND_SUMMARY')) ||
      (prevAuction?.kind === 'DOUBLE_OFFER' && isAuctionPhase && nextAuction?.kind !== 'DOUBLE_OFFER') ||
      (prevAuction?.kind === 'DOUBLE_OFFER' && state.phase === 'ROUND_SUMMARY' && !resultChanged);
    const doubleReselected = Boolean(
      prevAuction?.kind === 'DOUBLE_OFFER' &&
        state.phase === 'AWAITING_CARD_PLAY' &&
        !resultChanged
    );

    if (cardJustPlayed) {
      playSfxCue('CARD_PLAYED', mode);
    } else if (doubleReselected) {
      const isInitiator = Boolean(viewerPlayerId && prevAuction?.auctioneerId === viewerPlayerId);
      playSfxCue('PASS', mode, { isPersonal: isInitiator });
    }

    // 4. Announcement beats (suppress BID_WINNER here; suppress overlapping AUCTION_STYLE on tie rebid)
    let seasonStartAnnouncedThisCycle = false;
    let auctionStyleAnnouncedThisCycle = false;
    let seasonEndAnnouncedThisCycle = false;
    let gameOverAnnouncedThisCycle = false;
    if (
      state.announcement &&
      nextAnnouncementSeq !== null &&
      nextAnnouncementSeq !== lastAnnouncementSeqRef.current
    ) {
      lastAnnouncementSeqRef.current = nextAnnouncementSeq;
      const annKind = state.announcement.kind;
      const annAuctionType = state.announcement.auctionType;
      if (annKind === 'SEASON_START') seasonStartAnnouncedThisCycle = true;
      if (annKind === 'AUCTION_STYLE') auctionStyleAnnouncedThisCycle = true;
      if (annKind === 'SEASON_END') {
        seasonEndAnnouncedThisCycle = true;
        seasonEndFiredForRoundRef.current = state.round;
      }
      if (annKind === 'GAME_OVER') {
        gameOverAnnouncedThisCycle = true;
        gameOverFiredRef.current = true;
      }

      if (annKind !== 'BID_WINNER' && !(annKind === 'AUCTION_STYLE' && enteredHiddenRebid)) {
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

    // 4b. Untimed fallback beats (only fire when matching announcement beat did NOT fire this cycle)
    if (
      (prevPhase === 'LOBBY' || prevPhase === 'ROUND_SUMMARY') &&
      state.phase === 'AWAITING_CARD_PLAY' &&
      !seasonStartAnnouncedThisCycle
    ) {
      playSfxCue('SEASON_START', mode);
    }

    if (cardJustPlayed && isAuctionPhase && !auctionStyleAnnouncedThisCycle) {
      const styleCueId = getAuctionStyleCueIdForPhase(state.phase);
      if (styleCueId) {
        const tid = window.setTimeout(() => {
          playSfxCue(styleCueId, sfxModeRef.current);
        }, 90);
        pendingTimersRef.current.push(tid);
      }
    }

    const enteredSummaryDirectly =
      prevPhase !== 'ROUND_SUMMARY' &&
      state.phase === 'ROUND_SUMMARY' &&
      nextActiveTimerKind !== 'BEAT';
    const dismissedFinalSaleBeatIntoSummary =
      prevPhase === 'ROUND_SUMMARY' &&
      state.phase === 'ROUND_SUMMARY' &&
      prevActiveTimerKind === 'BEAT' &&
      nextActiveTimerKind !== 'BEAT';
    if (
      (enteredSummaryDirectly || dismissedFinalSaleBeatIntoSummary) &&
      !seasonEndAnnouncedThisCycle &&
      seasonEndFiredForRoundRef.current !== state.round
    ) {
      seasonEndFiredForRoundRef.current = state.round;
      if (enteredSummaryDirectly && resultChanged) {
        const delayMs =
          state.lastAuctionResult?.auctionType === 'HIDDEN'
            ? BLIND_REVEAL_DELAY_MS + 350
            : 450;
        const tid = window.setTimeout(() => {
          playSfxCue('SEASON_END', sfxModeRef.current);
        }, delayMs);
        pendingTimersRef.current.push(tid);
      } else {
        playSfxCue('SEASON_END', mode);
      }
    }

    if (
      prevPhase !== 'GAME_OVER' &&
      state.phase === 'GAME_OVER' &&
      !gameOverAnnouncedThisCycle &&
      !gameOverFiredRef.current
    ) {
      gameOverFiredRef.current = true;
      playSfxCue('GAME_OVER', mode);
    }

    // 5. Auction settlement (works identically for timersEnabled true AND false)
    let resultFiredThisCycle = false;
    let viewerWonThisCycle = false;
    if (resultChanged && state.lastAuctionResult && nextResultKey !== null) {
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
          playSfxCue('FIXED_PRICE_SET', mode, { isPersonal: isMine });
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

    // 8. Unmistakable personal "YOUR TURN" cue (suppress when OUTBID or YOU_WON just fired;
    //    delay slightly when entering a Blind Bid tie rebid so it follows the reveal countdown)
    if (!prevCanAct && nextCanAct && !outbidFired && !viewerWonThisCycle) {
      if (enteredHiddenRebid) {
        const tid = window.setTimeout(() => {
          if (!canActRef.current) return;
          const activeMode = sfxModeRef.current;
          playSfxCue('YOUR_TURN', activeMode, { isPersonal: true });
          triggerHaptic('YOUR_TURN', activeMode !== 'OFF');
        }, BLIND_REVEAL_DELAY_MS);
        pendingTimersRef.current.push(tid);
      } else {
        playSfxCue('YOUR_TURN', mode, { isPersonal: true });
        triggerHaptic('YOUR_TURN', mode !== 'OFF');
      }
    }

    prevPhaseRef.current = state.phase;
    prevCanActRef.current = nextCanAct;
    prevAuctionRef.current = nextAuction;
    prevActiveTimerKindRef.current = nextActiveTimerKind;
  }, [
    state,
    prompt,
    viewerPlayerId,
    activeTimer?.kind,
    roomCode,
    transport,
    lobbyPlayerCount,
    easterEggActive,
  ]);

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
