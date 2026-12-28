import React, { createContext, useContext, useMemo } from 'react';
import { resolveArtistMap, resolveArtists } from '../shared/artists';
import { ARTIST_MAP, ARTISTS } from '../shared/constants';
import { ArtistDefinition, ArtistId, ArtistOverrides } from '../shared/types';

export interface ArtistContextValue {
  artists: ArtistDefinition[];
  artistMap: Record<ArtistId, ArtistDefinition>;
  getArtist: (id: ArtistId) => ArtistDefinition;
}

const DEFAULT_ARTIST_CONTEXT: ArtistContextValue = {
  artists: ARTISTS,
  artistMap: ARTIST_MAP,
  getArtist: (id: ArtistId) => ARTIST_MAP[id],
};

const ArtistContext = createContext<ArtistContextValue>(DEFAULT_ARTIST_CONTEXT);

interface ArtistProviderProps {
  overrides?: ArtistOverrides;
  children: React.ReactNode;
}

export const ArtistProvider: React.FC<ArtistProviderProps> = ({ overrides, children }) => {
  const value = useMemo<ArtistContextValue>(() => {
    const artists = resolveArtists(overrides);
    const artistMap = resolveArtistMap(overrides);
    return {
      artists,
      artistMap,
      getArtist: (id: ArtistId) => artistMap[id] ?? ARTIST_MAP[id],
    };
  }, [overrides]);

  return <ArtistContext.Provider value={value}>{children}</ArtistContext.Provider>;
};

export function useArtists(): ArtistContextValue {
  return useContext(ArtistContext);
}
