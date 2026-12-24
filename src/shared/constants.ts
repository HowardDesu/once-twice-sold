import { ArtistDefinition, ArtistId, ArtPackId, AuctionType, GameConfig, GameMode } from './types';

export const ART_PACKS: ReadonlyArray<{ id: ArtPackId; label: string; description: string }> = [
  {
    id: 'classic_geo',
    label: 'Classic Bauhaus',
    description: 'Geometric color-field blocks',
  },
  {
    id: 'museum_motifs',
    label: 'Cozy Gallery Motifs',
    description: '5 distinct art subjects: Pop, Ukiyo-e, Botanical, Skyline, Surreal',
  },
  {
    id: 'arcade_sprites',
    label: '8-Bit Pixel Gallery',
    description: '5 retro pixel icons: Crown, Torii, Sprout, Rocket, Gem',
  },
];

/**
 * Five original fictional gallery artists in strict left-to-right board order.
 * Lower boardOrder (0 -> 4) wins all end-of-round popularity ties.
 * Total cards = 12 + 13 + 14 + 15 + 16 = 70.
 */
export const ARTISTS: ArtistDefinition[] = [
  {
    id: 'lite_metal',
    name: 'Crimson Vale',
    shortName: 'VALE',
    boardOrder: 0,
    baseCount: 12,
    accentColor: '#DC2626',
    secondaryColor: '#FCA5A5',
    auctionBreakdown: {
      DOUBLE: 2,
      FIXED_PRICE: 2,
      HIDDEN: 2,
      ONCE_AROUND: 3,
      OPEN: 3,
    },
  },
  {
    id: 'yoko',
    name: 'Sora Ren',
    shortName: 'SORA',
    boardOrder: 1,
    baseCount: 13,
    accentColor: '#D97706',
    secondaryColor: '#FDE68A',
    auctionBreakdown: {
      DOUBLE: 2,
      FIXED_PRICE: 2,
      HIDDEN: 3,
      ONCE_AROUND: 3,
      OPEN: 3,
    },
  },
  {
    id: 'christin_p',
    name: 'Mina Verde',
    shortName: 'MINA',
    boardOrder: 2,
    baseCount: 14,
    accentColor: '#059669',
    secondaryColor: '#6EE7B7',
    auctionBreakdown: {
      DOUBLE: 2,
      FIXED_PRICE: 3,
      HIDDEN: 3,
      ONCE_AROUND: 3,
      OPEN: 3,
    },
  },
  {
    id: 'karl_gitter',
    name: 'Otis Vance',
    shortName: 'OTIS',
    boardOrder: 3,
    baseCount: 15,
    accentColor: '#2563EB',
    secondaryColor: '#93C5FD',
    auctionBreakdown: {
      DOUBLE: 3,
      FIXED_PRICE: 3,
      HIDDEN: 3,
      ONCE_AROUND: 3,
      OPEN: 3,
    },
  },
  {
    id: 'krypto',
    name: 'Nyx Moreau',
    shortName: 'NYX',
    boardOrder: 4,
    baseCount: 16,
    accentColor: '#7C3AED',
    secondaryColor: '#C4B5FD',
    auctionBreakdown: {
      DOUBLE: 3,
      FIXED_PRICE: 3,
      HIDDEN: 3,
      ONCE_AROUND: 3,
      OPEN: 4,
    },
  },
];

export const ARTIST_MAP: Record<ArtistId, ArtistDefinition> = ARTISTS.reduce(
  (acc, artist) => {
    acc[artist.id] = artist;
    return acc;
  },
  {} as Record<ArtistId, ArtistDefinition>
);

export const ARTIST_IDS: ArtistId[] = ARTISTS.map((a) => a.id);

export const AUCTION_LABELS: Record<
  AuctionType,
  { name: string; loudTitle: string; short: string; symbol: string; hint: string }
> = {
  OPEN: {
    name: 'Open Bid',
    loudTitle: 'OPEN BID',
    short: 'OPEN',
    symbol: '▲',
    hint: 'Anyone may outbid freely in any order. Highest bidder pays auctioneer (or bank if self).',
  },
  ONCE_AROUND: {
    name: 'Once Around',
    loudTitle: 'ONCE AROUND',
    short: 'ONCE',
    symbol: '↻',
    hint: 'One bid or pass clockwise starting left of auctioneer. Auctioneer acts last.',
  },
  HIDDEN: {
    name: 'Blind Bid',
    loudTitle: 'BLIND BID',
    short: 'BLIND',
    symbol: '■',
    hint: 'All collectors secretly lock a bid. Ties trigger a rebid starting at +$1 (all pass → seller wins, else closest clockwise).',
  },
  FIXED_PRICE: {
    name: 'Fixed Price',
    loudTitle: 'FIXED PRICE',
    short: 'FIX$',
    symbol: '$',
    hint: 'Auctioneer sets one price. First collector clockwise to buy wins; else auctioneer buys from bank.',
  },
  DOUBLE: {
    name: 'Double Auction',
    loudTitle: 'DOUBLE AUCTION',
    short: '2×',
    symbol: '⇄',
    hint: 'Pair with a non-Double painting of the same artist to sell both under the 2nd card style.',
  },
};

export const DEAL_SCHEDULE: Record<number, [number, number, number, number]> = {
  3: [10, 6, 6, 0],
  4: [9, 4, 4, 0],
  5: [8, 3, 3, 0],
  // Experimental Expansion defaults (for 140-card 2x deck)
  6: [10, 5, 5, 0],
  7: [9, 5, 4, 0],
  8: [8, 4, 4, 0],
  9: [7, 4, 4, 0],
  10: [7, 3, 3, 0],
};

export const DEFAULT_CONFIG_FOR_MODE: Record<GameMode, GameConfig> = {
  STANDARD: {
    mode: 'STANDARD',
    startingCash: 100,
    fifthCardLimit: 5,
    deckMultiplier: 1,
    publicCash: false,
    timersEnabled: false,
    timerSpeed: 'NORMAL',
    autoAdvanceSeasonSummary: false,
    pauseOnAuctionResult: true,
    botAutoPlay: false,
    artPackId: 'classic_geo',
  },
  EXPANSION: {
    mode: 'EXPANSION',
    startingCash: 100,
    fifthCardLimit: 7,
    deckMultiplier: 2,
    publicCash: false,
    timersEnabled: false,
    timerSpeed: 'NORMAL',
    autoAdvanceSeasonSummary: false,
    pauseOnAuctionResult: true,
    botAutoPlay: false,
    artPackId: 'classic_geo',
  },
};

export function getPlayerBounds(mode: GameMode): { minPlayers: number; maxPlayers: number } {
  return mode === 'STANDARD'
    ? { minPlayers: 3, maxPlayers: 5 }
    : { minPlayers: 3, maxPlayers: 10 };
}

export function createZeroArtistCounts(): Record<ArtistId, number> {
  return {
    lite_metal: 0,
    yoko: 0,
    christin_p: 0,
    karl_gitter: 0,
    krypto: 0,
  };
}

export function createEmptyMarketValues(): Record<ArtistId, [number, number, number, number]> {
  return {
    lite_metal: [0, 0, 0, 0],
    yoko: [0, 0, 0, 0],
    christin_p: [0, 0, 0, 0],
    karl_gitter: [0, 0, 0, 0],
    krypto: [0, 0, 0, 0],
  };
}

export const PLACE_VALUES = [30, 20, 10] as const;

export const PAINTING_TITLE_WORDS = [
  'Study',
  'Nocturne',
  'Composition',
  'Fragments',
  'Horizon',
  'Echo',
  'Signal',
  'Untitled',
  'Monolith',
  'Prism',
  'Passage',
  'Figure',
  'Chroma',
  'Vector',
  'Interval',
  'Silence',
  'Threshold',
  'Meridian',
  'Solstice',
  'Axis',
];
