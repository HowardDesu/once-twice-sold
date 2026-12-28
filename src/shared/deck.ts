import { ARTISTS, PAINTING_TITLE_WORDS } from './constants';
import { ArtistId, ArtPackId, AuctionType, Card, CustomArtItem } from './types';

const AUCTION_ORDER: AuctionType[] = ['OPEN', 'ONCE_AROUND', 'HIDDEN', 'FIXED_PRICE', 'DOUBLE'];

export interface DeckOptions {
  deckMultiplier?: number;
  customArt?: CustomArtItem[];
  artPackId?: ArtPackId;
  rng?: () => number;
  shuffle?: boolean;
}

function makeTitle(artistIndex: number, cardNumber: number, copyIndex: number): string {
  const word = PAINTING_TITLE_WORDS[(artistIndex * 7 + cardNumber * 3 + copyIndex) % PAINTING_TITLE_WORDS.length];
  const roman = cardNumber + 1;
  return copyIndex > 0 ? `${word} No. ${roman} (${copyIndex + 1})` : `${word} No. ${roman}`;
}

export function generateDeck(options: DeckOptions = {}): Card[] {
  const rawMult = Number.isFinite(options.deckMultiplier) ? options.deckMultiplier! : 1;
  const multiplier = Math.max(1, Math.min(3, Math.floor(rawMult)));
  const customArt = options.customArt ?? [];

  // Bucket custom art by explicit artistId or global auto-distribute pool
  const byArtist: Partial<Record<ArtistId, CustomArtItem[]>> = {};
  const globalPool: CustomArtItem[] = [];
  for (const item of customArt) {
    if (item.artistId) {
      byArtist[item.artistId] = byArtist[item.artistId] ?? [];
      byArtist[item.artistId]!.push(item);
    } else {
      globalPool.push(item);
    }
  }
  let globalCursor = 0;

  const deck: Card[] = [];

  for (let copy = 0; copy < multiplier; copy++) {
    for (let aIdx = 0; aIdx < ARTISTS.length; aIdx++) {
      const artist = ARTISTS[aIdx];
      const artistImages = byArtist[artist.id] ?? [];
      let localCardIdx = 0;

      for (const auctionType of AUCTION_ORDER) {
        const count = artist.auctionBreakdown[auctionType];
        for (let i = 0; i < count; i++) {
          const seed = (aIdx + 1) * 1000 + localCardIdx * 37 + copy * 311;
          let customArtId: string | undefined;
          let customImageUrl: string | undefined;
          let title = makeTitle(aIdx, localCardIdx, copy);

          if (artistImages.length > 0) {
            const img = artistImages[localCardIdx % artistImages.length];
            if (img.id) {
              customArtId = img.id;
            } else {
              customImageUrl = img.dataUrl;
            }
            if (img.title) title = img.title;
          } else if (globalPool.length > 0) {
            const img = globalPool[globalCursor % globalPool.length];
            globalCursor++;
            if (img.id) {
              customArtId = img.id;
            } else {
              customImageUrl = img.dataUrl;
            }
            if (img.title) title = img.title;
          }

          deck.push({
            id: `${artist.id}-${auctionType}-${copy}-${localCardIdx}`,
            artist: artist.id,
            auctionType,
            title,
            artSeed: seed,
            artPack: options.artPackId ?? 'classic_geo',
            ...(customArtId ? { customArtId } : {}),
            ...(customImageUrl ? { customImageUrl } : {}),
          });
          localCardIdx++;
        }
      }
    }
  }

  if (options.shuffle !== false) {
    return shuffleCards(deck, options.rng ?? Math.random);
  }
  return deck;
}

export function shuffleCards<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
