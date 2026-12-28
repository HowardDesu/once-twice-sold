export type ArtistId =
  | 'lite_metal'
  | 'yoko'
  | 'christin_p'
  | 'karl_gitter'
  | 'krypto';

export type AuctionType =
  | 'OPEN'
  | 'ONCE_AROUND'
  | 'HIDDEN'
  | 'FIXED_PRICE'
  | 'DOUBLE';

export type GameMode = 'STANDARD' | 'EXPANSION';

export type GamePhase =
  | 'LOBBY'
  | 'AWAITING_CARD_PLAY'
  | 'AUCTION_DOUBLE_OFFER'
  | 'AUCTION_OPEN'
  | 'AUCTION_ONCE_AROUND'
  | 'AUCTION_HIDDEN'
  | 'AUCTION_FIXED_PRICE'
  | 'ROUND_SUMMARY'
  | 'GAME_OVER';

export interface ArtistDefinition {
  id: ArtistId;
  name: string;
  shortName: string;
  boardOrder: number; // 0..4, lower wins ties
  baseCount: number; // 12..16
  accentColor: string;
  secondaryColor: string;
  auctionBreakdown: Record<AuctionType, number>;
}

export type ArtPackId = 'classic_geo' | 'museum_motifs' | 'arcade_sprites';

export interface Card {
  id: string;
  artist: ArtistId;
  auctionType: AuctionType;
  title: string;
  artSeed: number;
  artPack?: ArtPackId;
  customArtId?: string;
  customImageUrl?: string;
}

export interface CustomArtItem {
  id: string;
  title: string;
  dataUrl: string;
  artistId?: ArtistId;
}

export type TimerSpeed = 'NORMAL' | 'FAST';

export interface GameConfig {
  mode: GameMode;
  startingCash: number;
  fifthCardLimit: number;
  deckMultiplier: number;
  publicCash: boolean;
  timersEnabled: boolean;
  timerSpeed: TimerSpeed;
  autoAdvanceSeasonSummary?: boolean;
  pauseOnAuctionResult?: boolean;
  botAutoPlay?: boolean;
  artPackId?: ArtPackId;
}

export interface PlayerState {
  id: string;
  name: string;
  joinOrder: number;
  seatIndex: number;
  cash: number;
  hand: Card[];
  roundPaintings: Card[];
  totalPaintingsSold: number;
  isTestPlayer?: boolean;
  autoPilot?: boolean;
  connected: boolean;
}

export interface SanitizedPlayerState {
  id: string;
  name: string;
  joinOrder: number;
  seatIndex: number;
  cash: number | null; // null when hidden from viewer
  hand: Card[]; // empty when hidden from viewer
  handCount: number;
  roundPaintings: Card[];
  totalPaintingsSold: number;
  isTestPlayer?: boolean;
  autoPilot?: boolean;
  connected: boolean;
}

export interface DoubleOfferState {
  kind: 'DOUBLE_OFFER';
  initiatorId: string;
  offerTurnPlayerId: string;
  firstCard: Card;
  askedPlayerIds: string[];
}

export interface OpenAuctionState {
  kind: 'OPEN';
  auctioneerId: string;
  lotCards: Card[];
  currentBid: number;
  highestBidderId: string | null;
  passedPlayerIds: string[];
  gavelStage?: 0 | 1 | 2;
  gavelLockedUntil?: number;
}

export interface OnceAroundAuctionState {
  kind: 'ONCE_AROUND';
  auctioneerId: string;
  lotCards: Card[];
  turnQueue: string[]; // starts left of auctioneer, ends with auctioneer
  queueIndex: number;
  currentBid: number;
  highestBidderId: string | null;
  actions: Record<string, { type: 'BID'; amount: number } | { type: 'PASS' }>;
}

export interface HiddenRebidState {
  tiedPlayerIds: string[]; // seller first if tied, then clockwise left of auctioneer
  baseBid: number;
  minBid: number;
  currentBid: number;
  highestBidderId: string | null;
  passedPlayerIds: string[];
  rebidBids?: Record<string, number>; // latest bid per tied player (initialized to baseBid)
}

export interface HiddenAuctionState {
  kind: 'HIDDEN';
  auctioneerId: string;
  lotCards: Card[];
  submittedBids: Record<string, number>;
  rebid?: HiddenRebidState;
}

export interface SanitizedHiddenAuctionState {
  kind: 'HIDDEN';
  auctioneerId: string;
  lotCards: Card[];
  submittedPlayerIds: string[];
  mySubmittedBid: number | null;
  revealedBids?: Record<string, number>;
  rebid?: HiddenRebidState;
}

export interface FixedPriceAuctionState {
  kind: 'FIXED_PRICE';
  auctioneerId: string;
  lotCards: Card[];
  substep: 'SET_PRICE' | 'OFFER_AROUND';
  price: number | null;
  turnQueue: string[]; // N-1 other players clockwise from auctioneer
  queueIndex: number;
  passedPlayerIds: string[];
}

export type AuctionState =
  | DoubleOfferState
  | OpenAuctionState
  | OnceAroundAuctionState
  | HiddenAuctionState
  | FixedPriceAuctionState;

export type SanitizedAuctionState =
  | DoubleOfferState
  | OpenAuctionState
  | OnceAroundAuctionState
  | SanitizedHiddenAuctionState
  | FixedPriceAuctionState;

export interface AuctionResult {
  round: number;
  auctionType: AuctionType;
  auctioneerId: string;
  winnerId: string;
  price: number;
  paidToBank: boolean;
  lotCards: Card[];
  hiddenBidsRevealed?: Record<string, number>;
  wasTieRebid?: boolean;
  note?: string;
}

export interface PlayerRoundPayout {
  playerId: string;
  playerName: string;
  paintingsByArtist: Record<ArtistId, number>;
  earned: number;
  endingCash: number | null;
}

export interface RoundSummary {
  round: number;
  endedByPlayerId: string | null;
  endedReason: 'LIMIT_REACHED' | 'ALL_HANDS_EMPTY';
  artistCounts: Record<ArtistId, number>;
  rankings: ArtistId[]; // ordered ranked artists that got tiles (max 3)
  roundTileValues: Record<ArtistId, number>; // 30, 20, 10, or 0
  payoutPerCard: Record<ArtistId, number>; // cumulative if ranked this round, else 0
  playerPayouts: PlayerRoundPayout[];
}

export type AnnouncementKind =
  | 'SEASON_START'
  | 'PLAYER_SEQUENCE'
  | 'CURRENT_PLAYER'
  | 'AUCTION_STYLE'
  | 'BID_WINNER'
  | 'NEXT_PLAYER'
  | 'SEASON_END_TRIGGER'
  | 'SEASON_END'
  | 'GAME_OVER';

export interface GameAnnouncement {
  seq: number;
  kind: AnnouncementKind;
  season: number; // 1..4
  kicker: string;
  title: string;
  subtitle: string;
  durationMs?: number;
  auctionType?: AuctionType;
  artistId?: ArtistId;
  accentColor?: string;
  isNoSale?: boolean;
}

export type TimerKind =
  | 'BEAT'
  | 'CARD_SELECT'
  | 'DOUBLE_OFFER'
  | 'OPEN_BID'
  | 'ONCE_AROUND'
  | 'BLIND_BID'
  | 'FIXED_SET_PRICE'
  | 'FIXED_OFFER'
  | 'SEASON_SUMMARY';

export interface ActiveTimer {
  id: number;
  kind: TimerKind;
  label: string;
  durationMs: number;
  startedAt: number;
  endsAt: number;
  paused?: boolean;
  pausedRemainingMs?: number;
  manualOnly?: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  round: number;
  text: string;
  kind: 'INFO' | 'PLAY' | 'BID' | 'WIN' | 'ROUND' | 'SYSTEM';
}

export interface GameState {
  config: GameConfig;
  artistOverrides?: ArtistOverrides;
  phase: GamePhase;
  round: number; // 1..4
  players: PlayerState[];
  deck: Card[];
  currentTurnPlayerId: string | null;
  lastRoundEndedByPlayerId: string | null;
  roundArtistCounts: Record<ArtistId, number>;
  unauctionedRoundEndCards: Card[];
  marketValues: Record<ArtistId, [number, number, number, number]>;
  auction: AuctionState | null;
  lastAuctionResult: AuctionResult | null;
  auctionHistory?: AuctionResult[];
  roundSummaries: RoundSummary[];
  announcement: GameAnnouncement | null;
  beatQueue: GameAnnouncement[];
  nextAnnouncementSeq: number;
  activeTimer: ActiveTimer | null;
  nextTimerId: number;
  log: LogEntry[];
  nextLogSeq: number;
}

export interface SanitizedGameState {
  config: GameConfig;
  artistOverrides?: ArtistOverrides;
  phase: GamePhase;
  round: number;
  players: SanitizedPlayerState[];
  deckCount: number;
  currentTurnPlayerId: string | null;
  lastRoundEndedByPlayerId: string | null;
  roundArtistCounts: Record<ArtistId, number>;
  unauctionedRoundEndCards: Card[];
  marketValues: Record<ArtistId, [number, number, number, number]>;
  auction: SanitizedAuctionState | null;
  lastAuctionResult: AuctionResult | null;
  auctionHistory?: AuctionResult[];
  roundSummaries: RoundSummary[];
  announcement: GameAnnouncement | null;
  beatQueueLength: number;
  activeTimer: ActiveTimer | null;
  log: LogEntry[];
}

export type GameAction =
  | { type: 'PLAY_CARD'; playerId: string; cardId: string }
  | { type: 'OFFER_DOUBLE_SECOND'; playerId: string; cardId: string }
  | { type: 'DECLINE_DOUBLE_SECOND'; playerId: string }
  | { type: 'RESELECT_DOUBLE_CARD'; playerId: string }
  | { type: 'OPEN_BID'; playerId: string; amount: number }
  | { type: 'OPEN_CALL_GAVEL'; playerId: string }
  | { type: 'OPEN_PASS'; playerId: string }
  | { type: 'ONCE_BID'; playerId: string; amount: number }
  | { type: 'ONCE_PASS'; playerId: string }
  | { type: 'HIDDEN_SUBMIT_BID'; playerId: string; amount: number }
  | { type: 'HIDDEN_REBID'; playerId: string; amount: number }
  | { type: 'HIDDEN_REBID_PASS'; playerId: string }
  | { type: 'FIXED_SET_PRICE'; playerId: string; price: number }
  | { type: 'FIXED_BUY'; playerId: string }
  | { type: 'FIXED_PASS'; playerId: string }
  | { type: 'CONTINUE_AFTER_AUCTION'; playerId: string }
  | { type: 'ADVANCE_ROUND'; playerId: string };

export interface RoomPlayerMeta {
  id: string;
  name: string;
  joinOrder: number;
  seatIndex: number;
  connected: boolean;
  isHost: boolean;
  isTestPlayer: boolean;
  autoPilot?: boolean;
}

export interface ArtistOverride {
  name: string;
  shortName?: string;
  accentColor?: string;
  secondaryColor?: string;
}

export type ArtistOverrides = Partial<Record<ArtistId, ArtistOverride>>;

export interface RoomEasterEggMeta {
  active: boolean;
  label: string;
  badge: string;
  artists: ArtistOverrides;
  hasPhotoPackUrl: boolean;
  photoPackStatus?: 'IDLE' | 'LOADING' | 'LOADED' | 'ERROR';
  photoPackCount?: number;
}

export interface RoomMeta {
  roomName: string;
  roomCode?: string | null;
  hasRoomPin?: boolean;
  easterEgg?: RoomEasterEggMeta;
  hostClaimed: boolean;
  hostPlayerId: string | null;
  hotSeatEnabled: boolean;
  config: GameConfig;
  players: RoomPlayerMeta[];
  customArt: Array<{ id: string; title: string; artistId?: ArtistId; dataUrl: string }>;
  customArtCount: number;
  artRevision?: number;
  customArtUnchanged?: boolean;
  maxPlayers: number;
  minPlayers: number;
  canUndo?: boolean;
}

export type ClientMessage =
  | { type: 'HELLO'; sessionToken?: string; claimCreatorHost?: boolean; customHostPin?: string }
  | { type: 'JOIN_ROOM'; name: string; sessionToken?: string }
  | { type: 'CLAIM_HOST'; pin: string }
  | { type: 'HOST_TRANSFER_HOST'; targetPlayerId: string }
  | { type: 'HOST_SET_ROOM_PIN'; pin: string }
  | { type: 'LEAVE_ROOM' }
  | { type: 'HOST_UPDATE_CONFIG'; configPatch?: Partial<GameConfig>; hotSeatEnabled?: boolean }
  | { type: 'HOST_ADD_TEST_PLAYER'; name?: string }
  | { type: 'HOST_REMOVE_PLAYER'; playerId: string }
  | { type: 'HOST_REORDER_PLAYERS'; playerIds: string[] }
  | { type: 'HOST_REINDEX_PLAYERS' }
  | { type: 'HOST_UNDO' }
  | { type: 'HOST_UPLOAD_ART'; artistId?: ArtistId; images: Array<{ id: string; title: string; dataUrl: string }> }
  | { type: 'HOST_CLEAR_ART'; artistId?: ArtistId; artId?: string }
  | { type: 'HOST_ASSIGN_ART'; artId: string; artistId?: ArtistId }
  | { type: 'HOST_RELOAD_EASTER_EGG_ART' }
  | { type: 'HOST_START_GAME' }
  | { type: 'HOST_REMATCH' }
  | { type: 'HOST_RESET_TO_LOBBY' }
  | { type: 'HOST_SKIP_TIMER' }
  | { type: 'HOST_TOGGLE_PAUSE' }
  | { type: 'HOST_SET_AUTOPILOT'; playerId: string; enabled: boolean }
  | { type: 'GAME_ACTION'; action: GameAction; actAsPlayerId?: string }
  | { type: 'PING' };

export type ServerMessage =
  | {
      type: 'WELCOME';
      sessionToken: string;
      playerId: string | null;
      isHost: boolean;
      room: RoomMeta;
      state: SanitizedGameState;
    }
  | {
      type: 'ROOM_UPDATE';
      playerId: string | null;
      isHost: boolean;
      room: RoomMeta;
      state: SanitizedGameState;
    }
  | {
      type: 'ERROR';
      message: string;
    }
  | {
      type: 'INFO';
      message: string;
    }
  | {
      type: 'PONG';
    };
