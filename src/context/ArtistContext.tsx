import React, { createContext, useContext, useMemo } from 'react';
import { resolveArtistMap, resolveArtists } from '../shared/artists';
import { ARTIST_MAP, ARTISTS } from '../shared/constants';
import { ArtistDefinition, ArtistId, ArtistOverrides } from '../shared/types';

export interface ArtistContextValue {
  artists: ArtistDefinition[];
  artistMap: Record<ArtistId, ArtistDefinition>;
  getArtist: (id: ArtistId) => ArtistDefinition;
  getCustomArtUrl: (artId: string) => string | undefined;
}

const DEFAULT_ARTIST_CONTEXT: ArtistContextValue = {
  artists: ARTISTS,
  artistMap: ARTIST_MAP,
  getArtist: (id: ArtistId) => ARTIST_MAP[id],
  getCustomArtUrl: () => undefined,
};

const ArtistContext = createContext<ArtistContextValue>(DEFAULT_ARTIST_CONTEXT);

interface ArtistProviderProps {
  overrides?: ArtistOverrides;
  customArt?: ReadonlyArray<{ id: string; dataUrl: string }>;
  children: React.ReactNode;
}

export const ArtistProvider: React.FC<ArtistProviderProps> = ({
  overrides,
  customArt,
  children,
}) => {
  const customArtMap = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (customArt) {
      for (const item of customArt) {
        if (item.id && item.dataUrl) {
          map[item.id] = item.dataUrl;
        }
      }
    }
    return map;
  }, [customArt]);

  const value = useMemo<ArtistContextValue>(() => {
    const artists = resolveArtists(overrides);
    const artistMap = resolveArtistMap(overrides);
    return {
      artists,
      artistMap,
      getArtist: (id: ArtistId) => artistMap[id] ?? ARTIST_MAP[id],
      getCustomArtUrl: (artId: string) => customArtMap[artId],
    };
  }, [overrides, customArtMap]);

  return <ArtistContext.Provider value={value}>{children}</ArtistContext.Provider>;
};

export function useArtists(): ArtistContextValue {
  return useContext(ArtistContext);
}
