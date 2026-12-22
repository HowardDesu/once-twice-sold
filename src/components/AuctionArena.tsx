import React, { useEffect, useState } from 'react';
import { ARTIST_MAP, AUCTION_LABELS } from '../shared/constants';
import { ActionPrompt, formatPlayerTag, sortPlayersAlphabetically } from '../shared/prompts';
import { GameAction, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PaintingCard } from './PaintingCard';

const PendingRosterBox: React.FC<{ prompt: ActionPrompt }> = ({ prompt }) => (
  <div className="pending-box">
    <div className="pending-label">WAITING ON ({prompt.pendingActors.length}) — A→Z</div>
    <div className="pending-chips">
      {prompt.pendingActors.length > 0 ? (
        prompt.pendingActors.map((a) => (
          <span key={a.id} className={`pending-chip ${a.isViewer ? 'is-you' : ''}`}>
            <span className="pending-dot" />
            <span className="pending-chip-num">[{a.joinOrder}]</span> {a.name}
            {a.isViewer ? ' · YOU' : ''}
          </span>
        ))
      ) : prompt.hostOnly ? (
        <span className="pending-chip">
          <span className="pending-dot" />
          [HOST]
        </span>
      ) : (
        <span className="muted" style={{ fontSize: 11 }}>
          —
        </span>
      )}
    </div>
    {prompt.nextUp && <div className="next-up-strip">{prompt.nextUp}</div>}
  </div>
);

interface AuctionArenaProps {
  state: SanitizedGameState;
  activePlayer: SanitizedPlayerState | undefined;
  prompt: ActionPrompt;
  onAction: (action: GameAction) => void;
}

export const AuctionArena: React.FC<AuctionArenaProps> = ({
  state,
  activePlayer,
  prompt,
  onAction,
}) => {
  const [bidInput, setBidInput] = useState<string>('1');
  const [fixedInput, setFixedInput] = useState<string>('10');
  const [hiddenInput, setHiddenInput] = useState<string>('0');

  const auction = state.auction;
  const currentBid =
    auction && (auction.kind === 'OPEN' || auction.kind === 'ONCE_AROUND')
      ? auction.currentBid
      : auction && auction.kind === 'HIDDEN' && auction.rebid
        ? auction.rebid.currentBid
        : 0;

  useEffect(() => {
    setBidInput(String(currentBid + 1));
  }, [currentBid, state.phase, activePlayer?.id]);

  useEffect(() => {
    if (auction?.kind === 'HIDDEN') {
      setHiddenInput('0');
    }
    if (auction?.kind === 'FIXED_PRICE' && auction.substep === 'SET_PRICE') {
      const cap = activePlayer?.cash ?? 0;
      setFixedInput(String(Math.min(cap, Math.max(cap > 0 ? 1 : 0, 10))));
    }
  }, [auction?.kind, activePlayer?.id]);

  const playerTag = (id: string | null | undefined): string => {
    const p = state.players.find((pl) => pl.id === id);
    return p ? formatPlayerTag(p) : '—';
  };

  const floorClass = `panel auction-floor-panel ${prompt.canViewerAct ? 'is-your-action' : ''}`;
  const floorBar = (
    <div className="auction-floor-bar">
      <span>AUCTION FLOOR // SEASON {state.round}</span>
      <span className={`badge ${prompt.canViewerAct ? 'badge-accent' : ''}`}>
        {prompt.viewerBadge}
      </span>
    </div>
  );

  const lastResult = state.lastAuctionResult;
  const lastResultBanner = lastResult ? (
    <div className="last-result-bar">
      <span>
        <strong>LAST:</strong> {playerTag(lastResult.winnerId)} won{' '}
        {lastResult.lotCards.length > 1 ? `${lastResult.lotCards.length}× ` : ''}
        {ARTIST_MAP[lastResult.lotCards[0].artist].name} for <strong>${lastResult.price}</strong>{' '}
        ({lastResult.paidToBank ? 'Bank' : `to ${playerTag(lastResult.auctioneerId)}`})
        {lastResult.note ? ` · ${lastResult.note}` : ''}
      </span>
      {lastResult.hiddenBidsRevealed && (
        <span className="muted">
          [{Object.entries(lastResult.hiddenBidsRevealed)
            .map(([pid, amt]) => `${playerTag(pid)}: $${amt}`)
            .join(', ')}]
        </span>
      )}
    </div>
  ) : null;

  if (state.phase === 'AWAITING_CARD_PLAY') {
    const isMyTurn = Boolean(
      prompt.canViewerAct && activePlayer && state.currentTurnPlayerId === activePlayer.id
    );
    const seatedPlayers = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
    const startIdx = Math.max(
      0,
      seatedPlayers.findIndex((p) => p.id === state.currentTurnPlayerId)
    );
    const turnOrder = [
      ...seatedPlayers.slice(startIdx),
      ...seatedPlayers.slice(0, startIdx),
    ];
    const currentPickerTag = playerTag(state.currentTurnPlayerId);

    return (
      <section className={floorClass}>
        {floorBar}
        {lastResultBanner}

        <div className="picking-spotlight">
          <div className="pending-label">NOW PICKING PAINTING</div>
          <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: '0.03em' }}>
            {isMyTurn ? `YOU — ${currentPickerTag}` : currentPickerTag}
          </div>
          <div style={{ fontSize: 12 }}>
            {isMyTurn
              ? 'Select any painting from your HAND below to put it on the easel.'
              : `Waiting for ${currentPickerTag} to choose a painting to auction.`}
          </div>
        </div>

        <div className="turn-rail" aria-label="Clockwise turn order">
          {turnOrder.map((p, idx) => {
            const isNow = idx === 0;
            const isNext = idx === 1 && turnOrder.length > 1;
            const isEmpty = p.handCount === 0;
            return (
              <React.Fragment key={p.id}>
                {idx > 0 && (
                  <span className="turn-rail-arrow" aria-hidden="true">
                    →
                  </span>
                )}
                <span
                  className={`turn-rail-node ${isNow ? 'is-now' : ''} ${isEmpty ? 'is-empty' : ''}`}
                >
                  [{p.joinOrder}] {p.name}
                  {isNow ? ' (NOW)' : isNext ? ' (NEXT)' : ''}
                </span>
              </React.Fragment>
            );
          })}
        </div>

        {!prompt.canViewerAct && prompt.lockReason && (
          <div className="lock-box" style={{ marginTop: 10 }}>
            [LOCKED] {prompt.lockReason}
          </div>
        )}

        <PendingRosterBox prompt={prompt} />
      </section>
    );
  }

  if (!auction) return null;

  if (auction.kind === 'DOUBLE_OFFER') {
    const isMyTurn = Boolean(
      prompt.canViewerAct && activePlayer && auction.offerTurnPlayerId === activePlayer.id
    );
    const artist = ARTIST_MAP[auction.firstCard.artist];
    const doubleInfo = AUCTION_LABELS.DOUBLE;
    const hasMatch = activePlayer
      ? activePlayer.hand.some(
          (c) => c.artist === auction.firstCard.artist && c.auctionType !== 'DOUBLE'
        )
      : false;
    return (
      <section className={floorClass}>
        {floorBar}
        <div className="loud-style-banner" style={{ borderLeftColor: artist.accentColor }}>
          <div className="loud-style-title">
            {doubleInfo.symbol} {doubleInfo.loudTitle}
          </div>
          <span className="badge badge-ink">DOUBLE LOT</span>
        </div>
        <div className="panel-header">
          <span>Double Auction // Pairing Offer</span>
          <span className={`badge ${isMyTurn ? 'badge-ink' : ''}`}>
            {isMyTurn ? 'YOUR RESPONSE' : `ASKING: ${playerTag(auction.offerTurnPlayerId)}`}
          </span>
        </div>
        <div className="arena-grid">
          <div className="easel-cards">
            <PaintingCard card={auction.firstCard} size="large" badgeText="1st Card" />
          </div>
          <div className="bid-controls">
            <p style={{ margin: 0 }}>
              <strong>{playerTag(auction.initiatorId)}</strong> played a Double Auction of{' '}
              <strong>{artist.name}</strong>. Play a non-Double <strong>{artist.name}</strong> card
              from your hand to take over as Auctioneer (keep all proceeds!), or pass.
            </p>
            <div className="status-pills">
              <span className="badge">PASSED: {auction.askedPlayerIds.length}/{state.players.length}</span>
              <span className="badge badge-alert">
                {state.roundArtistCounts[artist.id]}/{state.config.fifthCardLimit} ON TABLE
              </span>
            </div>
            {activePlayer && (
              <div className="flex-row">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!prompt.canViewerAct || !isMyTurn}
                  onClick={() =>
                    onAction({ type: 'DECLINE_DOUBLE_SECOND', playerId: activePlayer.id })
                  }
                >
                  Pass / Decline Pairing
                </button>
                {isMyTurn &&
                  activePlayer.id === auction.initiatorId &&
                  auction.askedPlayerIds.length === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onAction({ type: 'RESELECT_DOUBLE_CARD', playerId: activePlayer.id })
                      }
                    >
                      Reselect Card
                    </button>
                  )}
                <span className="muted" style={{ fontSize: 11 }}>
                  {hasMatch
                    ? 'Highlighted cards in your hand can pair this lot.'
                    : isMyTurn &&
                        activePlayer.id === auction.initiatorId &&
                        auction.askedPlayerIds.length === 0
                      ? 'No matching card? Tap Reselect Card to pick another painting, or Pass.'
                      : 'No eligible non-Double matching card in your hand.'}
                </span>
              </div>
            )}
            {!prompt.canViewerAct && prompt.lockReason && (
              <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
            )}
          </div>
        </div>
        <PendingRosterBox prompt={prompt} />
      </section>
    );
  }

  const auctionType = auction.kind;
  const info = AUCTION_LABELS[auctionType];
  const lotArtist = ARTIST_MAP[auction.lotCards[0].artist];
  const lotLabel = auction.lotCards.length > 1 ? 'DOUBLE LOT' : 'SINGLE LOT';
  const myCash = activePlayer?.cash ?? 0;

  return (
    <section className={floorClass}>
      {floorBar}
      <div className="loud-style-banner" style={{ borderLeftColor: lotArtist.accentColor }}>
        <div className="loud-style-title">
          {info.symbol} {info.loudTitle}
        </div>
        <span className="badge badge-ink">
          {auction.lotCards.length > 1 ? `${lotLabel} (${auction.lotCards.length})` : lotLabel}
        </span>
      </div>

      <div className="panel-header">
        <span>
          {info.name} // Auctioneer: {playerTag(auction.auctioneerId)}
        </span>
        <span className={`badge ${prompt.canViewerAct ? 'badge-ink' : ''}`}>
          {prompt.viewerBadge}
        </span>
      </div>

      <div className="arena-grid">
        <div className="easel-cards">
          {auction.lotCards.map((c, idx) => (
            <PaintingCard
              key={c.id}
              card={c}
              size={auction.lotCards.length > 1 ? 'normal' : 'large'}
              badgeText={auction.lotCards.length > 1 ? `Lot #${idx + 1}` : undefined}
            />
          ))}
        </div>

        <div className="bid-controls">
          <div className="muted" style={{ fontSize: 11 }}>
            {info.hint}
          </div>

          {auction.kind === 'OPEN' && (
            <>
              <div className="status-pills">
                <span className="badge badge-ink">HIGH BID: ${auction.currentBid}</span>
                <span className="badge">
                  LEADER: {auction.highestBidderId ? playerTag(auction.highestBidderId) : 'NONE'}
                </span>
                <span className="badge">
                  PASSED: {auction.passedPlayerIds.length}/
                  {auction.highestBidderId ? state.players.length - 1 : state.players.length}
                </span>
              </div>

              {activePlayer && auction.passedPlayerIds.includes(activePlayer.id) && (
                <div className="badge badge-alert" style={{ alignSelf: 'flex-start', padding: '4px 8px' }}>
                  YOU PASSED AT ${auction.currentBid}
                </div>
              )}

              {activePlayer && (
                <>
                  <div className="quick-bids">
                    {[1, 2, 5, 10, 20].map((inc) => {
                      const next = auction.currentBid + inc;
                      return (
                        <button
                          key={inc}
                          type="button"
                          className="btn-sm"
                          disabled={
                            !prompt.canViewerAct ||
                            next > myCash ||
                            auction.highestBidderId === activePlayer.id
                          }
                          onClick={() =>
                            onAction({ type: 'OPEN_BID', playerId: activePlayer.id, amount: next })
                          }
                        >
                          +${inc} (${next})
                        </button>
                      );
                    })}
                  </div>

                  <div className="bid-row">
                    <input
                      type="number"
                      min={auction.currentBid + 1}
                      max={myCash}
                      value={bidInput}
                      onChange={(e) => setBidInput(e.target.value)}
                      disabled={
                        !prompt.canViewerAct || auction.highestBidderId === activePlayer.id
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={
                        !prompt.canViewerAct ||
                        auction.highestBidderId === activePlayer.id ||
                        Number(bidInput) <= auction.currentBid ||
                        Number(bidInput) > myCash
                      }
                      onClick={() =>
                        onAction({
                          type: 'OPEN_BID',
                          playerId: activePlayer.id,
                          amount: Math.floor(Number(bidInput)),
                        })
                      }
                    >
                      Bid
                    </button>
                    <button
                      type="button"
                      disabled={
                        !prompt.canViewerAct ||
                        auction.highestBidderId === activePlayer.id ||
                        auction.passedPlayerIds.includes(activePlayer.id)
                      }
                      onClick={() => onAction({ type: 'OPEN_PASS', playerId: activePlayer.id })}
                    >
                      {auction.passedPlayerIds.includes(activePlayer.id) ? 'Passed' : 'Pass'}
                    </button>
                  </div>
                </>
              )}

              {auction.passedPlayerIds.length > 0 && (
                <div className="muted" style={{ fontSize: 11 }}>
                  Passed: {auction.passedPlayerIds.map((pid) => playerTag(pid)).join(', ')}
                </div>
              )}

              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
              )}
            </>
          )}

          {auction.kind === 'ONCE_AROUND' && (
            <>
              <div className="status-pills">
                <span className="badge badge-ink">HIGH BID: ${auction.currentBid}</span>
                <span className="badge">
                  LEADER: {auction.highestBidderId ? playerTag(auction.highestBidderId) : 'NONE'}
                </span>
                <span className="badge badge-accent">
                  TURN: {playerTag(auction.turnQueue[auction.queueIndex])}
                </span>
              </div>
              <div className="status-pills">
                {auction.turnQueue.map((pid, idx) => {
                  const act = auction.actions[pid];
                  const isCurr = idx === auction.queueIndex;
                  return (
                    <span key={pid} className={`badge ${isCurr ? 'badge-ink' : ''}`}>
                      {idx + 1}. {playerTag(pid)}
                      {act ? (act.type === 'BID' ? ` ($${act.amount})` : ' (PASS)') : ''}
                    </span>
                  );
                })}
              </div>
              {activePlayer && (
                <>
                  <div className="quick-bids">
                    {[1, 5, 10].map((inc) => {
                      const next = auction.currentBid + inc;
                      return (
                        <button
                          key={inc}
                          type="button"
                          className="btn-sm"
                          disabled={
                            !prompt.canViewerAct ||
                            auction.turnQueue[auction.queueIndex] !== activePlayer.id ||
                            next > myCash
                          }
                          onClick={() =>
                            onAction({ type: 'ONCE_BID', playerId: activePlayer.id, amount: next })
                          }
                        >
                          Bid ${next}
                        </button>
                      );
                    })}
                  </div>
                  <div className="bid-row">
                    <input
                      type="number"
                      min={auction.currentBid + 1}
                      max={myCash}
                      value={bidInput}
                      disabled={
                        !prompt.canViewerAct ||
                        auction.turnQueue[auction.queueIndex] !== activePlayer.id
                      }
                      onChange={(e) => setBidInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={
                        !prompt.canViewerAct ||
                        auction.turnQueue[auction.queueIndex] !== activePlayer.id ||
                        Number(bidInput) <= auction.currentBid ||
                        Number(bidInput) > myCash
                      }
                      onClick={() =>
                        onAction({
                          type: 'ONCE_BID',
                          playerId: activePlayer.id,
                          amount: Math.floor(Number(bidInput)),
                        })
                      }
                    >
                      Bid
                    </button>
                    <button
                      type="button"
                      disabled={
                        !prompt.canViewerAct ||
                        auction.turnQueue[auction.queueIndex] !== activePlayer.id
                      }
                      onClick={() => onAction({ type: 'ONCE_PASS', playerId: activePlayer.id })}
                    >
                      Pass
                    </button>
                  </div>
                </>
              )}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
              )}
            </>
          )}

          {auction.kind === 'HIDDEN' && auction.rebid && (() => {
            const rebid = auction.rebid;
            const isTied = Boolean(activePlayer && rebid.tiedPlayerIds.includes(activePlayer.id));
            const isLeader = Boolean(activePlayer && rebid.highestBidderId === activePlayer.id);
            const hasPassed = Boolean(activePlayer && rebid.passedPlayerIds.includes(activePlayer.id));
            return (
              <>
                <div className="status-pills">
                  <span className="badge badge-alert">TIE REBID (MIN ${rebid.minBid})</span>
                  <span className="badge badge-ink">
                    {rebid.highestBidderId ? `HIGH: $${rebid.currentBid}` : `TIED AT $${rebid.baseBid}`}
                  </span>
                  <span className="badge">
                    LEADER: {rebid.highestBidderId ? playerTag(rebid.highestBidderId) : 'NONE'}
                  </span>
                </div>
                {auction.revealedBids && (
                  <div className="status-pills">
                    {sortPlayersAlphabetically(state.players).map((p) => {
                      const inTie = rebid.tiedPlayerIds.includes(p.id);
                      return (
                        <span key={p.id} className={`badge ${inTie ? 'badge-ink' : ''}`}>
                          {formatPlayerTag(p)}: ${auction.revealedBids?.[p.id] ?? 0}
                          {rebid.passedPlayerIds.includes(p.id) ? ' (PASS)' : ''}
                        </span>
                      );
                    })}
                  </div>
                )}
                {activePlayer && isTied && (
                  <>
                    <div className="quick-bids">
                      {[1, 5, 10].map((inc) => {
                        const next = rebid.currentBid + inc;
                        return (
                          <button
                            key={inc}
                            type="button"
                            className="btn-sm"
                            disabled={!prompt.canViewerAct || isLeader || next > myCash}
                            onClick={() =>
                              onAction({ type: 'HIDDEN_REBID', playerId: activePlayer.id, amount: next })
                            }
                          >
                            +${inc} (${next})
                          </button>
                        );
                      })}
                    </div>
                    <div className="bid-row">
                      <input
                        type="number"
                        min={rebid.currentBid + 1}
                        max={myCash}
                        value={bidInput}
                        disabled={!prompt.canViewerAct || isLeader}
                        onChange={(e) => setBidInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={
                          !prompt.canViewerAct ||
                          isLeader ||
                          Number(bidInput) <= rebid.currentBid ||
                          Number(bidInput) > myCash
                        }
                        onClick={() =>
                          onAction({
                            type: 'HIDDEN_REBID',
                            playerId: activePlayer.id,
                            amount: Math.floor(Number(bidInput)),
                          })
                        }
                      >
                        Rebid
                      </button>
                      <button
                        type="button"
                        disabled={!prompt.canViewerAct || isLeader || hasPassed}
                        onClick={() =>
                          onAction({ type: 'HIDDEN_REBID_PASS', playerId: activePlayer.id })
                        }
                      >
                        {hasPassed ? 'Passed' : 'Pass'}
                      </button>
                    </div>
                  </>
                )}
                {!prompt.canViewerAct && prompt.lockReason && (
                  <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
                )}
              </>
            );
          })()}

          {auction.kind === 'HIDDEN' && !auction.rebid && (
            <>
              <div className="status-pills">
                {sortPlayersAlphabetically(state.players).map((p) => {
                  const locked = auction.submittedPlayerIds.includes(p.id);
                  return (
                    <span key={p.id} className={`badge ${locked ? 'badge-ink' : ''}`}>
                      {formatPlayerTag(p)}: {locked ? 'LOCKED' : '...'}
                    </span>
                  );
                })}
              </div>
              {activePlayer && auction.submittedPlayerIds.includes(activePlayer.id) ? (
                <p style={{ margin: 0 }}>
                  Your blind bid is locked
                  {auction.mySubmittedBid !== null ? (
                    <>
                      {' '}
                      at <strong>${auction.mySubmittedBid}</strong>
                    </>
                  ) : null}
                  . Waiting for remaining collectors.
                </p>
              ) : activePlayer ? (
                <div className="bid-row">
                  <input
                    type="number"
                    min={0}
                    max={myCash}
                    value={hiddenInput}
                    disabled={!prompt.canViewerAct}
                    onChange={(e) => setHiddenInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={
                      !prompt.canViewerAct ||
                      Number(hiddenInput) < 0 ||
                      Number(hiddenInput) > myCash
                    }
                    onClick={() =>
                      onAction({
                        type: 'HIDDEN_SUBMIT_BID',
                        playerId: activePlayer.id,
                        amount: Math.floor(Number(hiddenInput)),
                      })
                    }
                  >
                    Lock Blind Bid
                  </button>
                </div>
              ) : null}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
              )}
            </>
          )}

          {auction.kind === 'FIXED_PRICE' && (
            <>
              {auction.substep === 'SET_PRICE' ? (
                <>
                  {activePlayer && auction.auctioneerId === activePlayer.id ? (
                    <>
                      <div className="muted" style={{ fontSize: 11 }}>
                        Set a Fixed Price between ${myCash > 0 ? 1 : 0} and ${myCash}. If all pass,
                        you must buy from the Bank.
                      </div>
                      <div className="bid-row">
                        <input
                          type="number"
                          min={myCash > 0 ? 1 : 0}
                          max={myCash}
                          value={fixedInput}
                          disabled={!prompt.canViewerAct}
                          onChange={(e) => setFixedInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={
                            !prompt.canViewerAct ||
                            Number(fixedInput) < (myCash > 0 ? 1 : 0) ||
                            Number(fixedInput) > myCash
                          }
                          onClick={() =>
                            onAction({
                              type: 'FIXED_SET_PRICE',
                              playerId: activePlayer.id,
                              price: Math.floor(Number(fixedInput)),
                            })
                          }
                        >
                          Set Price
                        </button>
                      </div>
                    </>
                  ) : (
                    <p style={{ margin: 0 }}>
                      Waiting for Auctioneer <strong>{playerTag(auction.auctioneerId)}</strong> to
                      set the price.
                    </p>
                  )}
                  {!prompt.canViewerAct && prompt.lockReason && (
                    <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
                  )}
                </>
              ) : (
                <>
                  <div className="status-pills">
                    <span className="badge badge-ink">FIXED PRICE: ${auction.price}</span>
                    <span className="badge badge-accent">
                      OFFERED TO: {playerTag(auction.turnQueue[auction.queueIndex])}
                    </span>
                  </div>
                  <div className="status-pills">
                    {auction.turnQueue.map((pid, idx) => (
                      <span
                        key={pid}
                        className={`badge ${idx === auction.queueIndex ? 'badge-ink' : ''}`}
                      >
                        {playerTag(pid)}
                        {auction.passedPlayerIds.includes(pid) ? ' (PASS)' : ''}
                      </span>
                    ))}
                  </div>
                  {activePlayer && (
                    <div className="flex-row">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={
                          !prompt.canViewerAct ||
                          auction.turnQueue[auction.queueIndex] !== activePlayer.id ||
                          auction.price === null ||
                          myCash < auction.price
                        }
                        onClick={() =>
                          onAction({ type: 'FIXED_BUY', playerId: activePlayer.id })
                        }
                      >
                        Buy for ${auction.price}
                      </button>
                      <button
                        type="button"
                        disabled={
                          !prompt.canViewerAct ||
                          auction.turnQueue[auction.queueIndex] !== activePlayer.id
                        }
                        onClick={() =>
                          onAction({ type: 'FIXED_PASS', playerId: activePlayer.id })
                        }
                      >
                        Pass
                      </button>
                    </div>
                  )}
                  {!prompt.canViewerAct && prompt.lockReason && (
                    <div className="lock-box">[LOCKED] {prompt.lockReason}</div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      <PendingRosterBox prompt={prompt} />
    </section>
  );
};
