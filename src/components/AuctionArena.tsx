import React, { useEffect, useState } from 'react';
import { ARTIST_MAP, AUCTION_LABELS } from '../shared/constants';
import { canContinueAuctionResult } from '../shared/engine';
import { ActionPrompt, sortPlayersAlphabetically } from '../shared/prompts';
import { GameAction, SanitizedGameState, SanitizedPlayerState } from '../shared/types';
import { PaintingCard } from './PaintingCard';
import { PlayerCard, PlayerSup, RichPlayerText } from './PlayerChip';

const PendingRosterBox: React.FC<{
  prompt: ActionPrompt;
  players: Array<{ joinOrder: number; name: string }>;
}> = ({ prompt, players }) => (
  <div className="pending-box">
    <div className="pending-label">WAITING ON ({prompt.pendingActors.length}) — A→Z</div>
    <div className="pending-chips">
      {prompt.pendingActors.length > 0 ? (
        prompt.pendingActors.map((a) => (
          <span key={a.id} className={`pending-chip ${a.isViewer ? 'is-you' : ''}`}>
            <span className="pending-dot" />
            <span className="pending-chip-num">P{a.joinOrder}</span> {a.name}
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
    {prompt.nextUp && (
      <div className="next-up-strip">
        <RichPlayerText text={prompt.nextUp} players={players} />
      </div>
    )}
  </div>
);

interface AuctionArenaProps {
  state: SanitizedGameState;
  activePlayer: SanitizedPlayerState | undefined;
  prompt: ActionPrompt;
  cashHidden?: boolean;
  isHost?: boolean;
  viewerPlayerId?: string | null;
  onAction: (action: GameAction) => void;
}

export const AuctionArena: React.FC<AuctionArenaProps> = ({
  state,
  activePlayer,
  prompt,
  cashHidden = false,
  isHost = false,
  viewerPlayerId = null,
  onAction,
}) => {
  const [bidInput, setBidInput] = useState<string>('1');
  const [fixedInput, setFixedInput] = useState<string>('');
  const [hiddenInput, setHiddenInput] = useState<string>('');
  const [peekBlindBid, setPeekBlindBid] = useState(false);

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
    setPeekBlindBid(false);
    if (auction?.kind === 'HIDDEN') {
      setHiddenInput('');
    }
    if (auction?.kind === 'FIXED_PRICE' && auction.substep === 'SET_PRICE') {
      setFixedInput('');
    }
  }, [auction?.kind, state.phase, activePlayer?.id]);

  const renderSup = (id: string | null | undefined): React.ReactNode => {
    const p = state.players.find((pl) => pl.id === id);
    return p ? <PlayerSup joinOrder={p.joinOrder} name={p.name} /> : '—';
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

  const isShowingSaleResult = Boolean(
    state.activeTimer?.kind === 'BEAT' &&
      state.announcement?.kind === 'BID_WINNER' &&
      state.lastAuctionResult &&
      state.lastAuctionResult.lotCards.length > 0
  );

  if (isShowingSaleResult) {
    const result = state.lastAuctionResult!;
    const artist = ARTIST_MAP[result.lotCards[0].artist];
    const auctionInfo = AUCTION_LABELS[result.auctionType];
    const winner = state.players.find((p) => p.id === result.winnerId);
    const seller = state.players.find((p) => p.id === result.auctioneerId);
    const effectiveViewerId = viewerPlayerId ?? activePlayer?.id ?? null;
    const isViewerWinner = Boolean(
      effectiveViewerId && result.winnerId === effectiveViewerId && result.price > 0
    );
    const isNoSale = result.price === 0;
    const lotLabel =
      result.lotCards.length > 1 ? `${result.lotCards.length}× ${artist.name}` : artist.name;
    const nextPlayer = state.players.find((p) => p.id === state.currentTurnPlayerId);
    const canContinue = canContinueAuctionResult(state, effectiveViewerId, Boolean(isHost));

    const badgeText = isNoSale ? 'NO SALE' : isViewerWinner ? '🎉 YOU WON!' : '🔨 SOLD!';
    const badgeClass = isNoSale
      ? 'badge'
      : isViewerWinner
        ? 'badge badge-ink'
        : 'badge badge-accent';

    const continueLabel =
      state.phase === 'ROUND_SUMMARY'
        ? 'View Season Payouts →'
        : nextPlayer && effectiveViewerId === nextPlayer.id
          ? 'Ready — Choose Next Card →'
          : 'Next Turn →';

    return (
      <section
        className={`panel auction-floor-panel sale-result-stage ${isViewerWinner ? 'is-you-won' : ''} ${isNoSale ? 'is-no-sale' : ''}`}
        aria-label="Auction sale result"
      >
        <div className="auction-floor-bar">
          <span>AUCTION RESULT // SEASON {state.round}</span>
          <span className={badgeClass}>{badgeText}</span>
        </div>

        <div
          className="sale-result-layout"
          style={{ borderLeftColor: artist.accentColor }}
        >
          <div className="sale-result-cards">
            {result.lotCards.map((c) => (
              <PaintingCard key={c.id} card={c} size="normal" highlighted />
            ))}
          </div>

          <div className="sale-result-info">
            <div className="flex-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="badge">
                {auctionInfo.symbol} {auctionInfo.name}
              </span>
              <span className="sale-result-lot-pill">
                <span className="color-pip" style={{ background: artist.accentColor }} />
                <strong>{lotLabel}</strong>
              </span>
            </div>

            <div className="sale-result-headline">
              {isNoSale
                ? 'NO SALE — FREE ($0)'
                : isViewerWinner
                  ? `🎉 YOU WON FOR $${result.price}!`
                  : `🔨 SOLD FOR $${result.price}!`}
            </div>

            <div className="sale-result-rows">
              <div className="sale-result-row">
                <span className="sale-result-label">WINNER</span>
                {winner ? (
                  <PlayerCard joinOrder={winner.joinOrder} name={winner.name} active />
                ) : (
                  <span>—</span>
                )}
              </div>
              <div className="sale-result-row">
                <span className="sale-result-label">PAID TO</span>
                {isNoSale ? (
                  <span className="muted">No payment (Auctioneer keeps painting)</span>
                ) : result.paidToBank ? (
                  <span>Bank (bought own painting)</span>
                ) : seller ? (
                  <PlayerCard joinOrder={seller.joinOrder} name={seller.name} />
                ) : (
                  <span>—</span>
                )}
              </div>
            </div>

            {result.note && (
              <div className="muted" style={{ fontSize: 12 }}>
                {result.note}
              </div>
            )}

            {result.hiddenBidsRevealed && (
              <div className="last-sale-bids" aria-label="Revealed blind bids">
                <span className="last-sale-bids-label">BIDS:</span>
                {state.players.map((p) => {
                  const bid = result.hiddenBidsRevealed?.[p.id] ?? 0;
                  const won = p.id === result.winnerId;
                  return (
                    <PlayerCard
                      key={p.id}
                      joinOrder={p.joinOrder}
                      name={p.name}
                      active={won}
                      suffix={`: $${bid}`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="sale-result-footer">
          <div className="sale-result-next">
            {state.phase === 'ROUND_SUMMARY' ? (
              <span>Season {state.round} ended — payouts ready</span>
            ) : nextPlayer ? (
              <>
                <span className="muted">Next to choose:</span>
                <PlayerCard joinOrder={nextPlayer.joinOrder} name={nextPlayer.name} />
              </>
            ) : null}
          </div>

          <div className="sale-result-cta">
            {canContinue ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  onAction({
                    type: 'CONTINUE_AFTER_AUCTION',
                    playerId: effectiveViewerId ?? '',
                  })
                }
              >
                {continueLabel}
              </button>
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>
                {state.activeTimer?.manualOnly && nextPlayer
                  ? `Waiting for P${nextPlayer.joinOrder} ${nextPlayer.name} (or Host) to continue…`
                  : state.activeTimer?.manualOnly
                    ? 'Waiting for Host to continue…'
                    : 'Next turn starting shortly…'}
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (state.phase === 'AWAITING_CARD_PLAY') {
    const seatedPlayers = [...state.players].sort((a, b) => a.seatIndex - b.seatIndex);
    const startIdx = Math.max(
      0,
      seatedPlayers.findIndex((p) => p.id === state.currentTurnPlayerId)
    );
    const turnOrder = [
      ...seatedPlayers.slice(startIdx),
      ...seatedPlayers.slice(0, startIdx),
    ];

    return (
      <section className={floorClass}>
        {floorBar}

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
                  <PlayerCard
                    joinOrder={p.joinOrder}
                    name={p.name}
                    bare
                    suffix={isNow ? '(NOW)' : isNext ? '(NEXT)' : undefined}
                  />
                </span>
              </React.Fragment>
            );
          })}
        </div>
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
            {isMyTurn ? 'YOUR RESPONSE' : <>ASKING: {renderSup(auction.offerTurnPlayerId)}</>}
          </span>
        </div>
        <div className="arena-grid">
          <div className="easel-cards">
            <PaintingCard card={auction.firstCard} size="large" badgeText="1st Card" />
          </div>
          <div className="bid-controls">
            <p style={{ margin: 0 }}>
              <strong>{renderSup(auction.initiatorId)}</strong> played a Double Auction of{' '}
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
              <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
            )}
          </div>
        </div>
        <PendingRosterBox prompt={prompt} players={state.players} />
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
          {info.name} // Auctioneer: {renderSup(auction.auctioneerId)}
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

          {auction.kind === 'OPEN' &&
            (() => {
              const isAuctionBusy =
                prompt.stage === 'ANNOUNCING' || Boolean(state.activeTimer?.paused);
              const isLeader = Boolean(
                activePlayer && auction.highestBidderId === activePlayer.id
              );
              const isAuctioneer = Boolean(
                activePlayer && auction.auctioneerId === activePlayer.id
              );
              const hasPassed = Boolean(
                activePlayer && auction.passedPlayerIds.includes(activePlayer.id)
              );
              const canBidOpen = Boolean(activePlayer && !isAuctionBusy && !isLeader);
              const gavelStage = auction.gavelStage ?? 0;

              return (
                <>
                  {gavelStage > 0 && (
                    <div
                      className={`gavel-callout ${gavelStage >= 2 ? 'is-twice' : ''}`}
                      role="status"
                      aria-live="assertive"
                    >
                      🔨 {gavelStage >= 2 ? 'GOING TWICE!!' : 'GOING ONCE!'}
                      {auction.currentBid > 0
                        ? ` · $${auction.currentBid}`
                        : ' · No bids yet'}
                    </div>
                  )}

                  <div className="status-pills">
                    <span className="badge badge-ink">HIGH BID: ${auction.currentBid}</span>
                    <span className="badge">
                      LEADER:{' '}
                      {auction.highestBidderId ? renderSup(auction.highestBidderId) : 'NONE'}
                    </span>
                    <span className="badge">
                      PASSED: {auction.passedPlayerIds.length}/
                      {auction.highestBidderId ? state.players.length - 1 : state.players.length}
                    </span>
                  </div>

                  {hasPassed && (
                    <div
                      className="badge badge-alert"
                      style={{ alignSelf: 'flex-start', padding: '4px 8px' }}
                    >
                      YOU PASSED AT ${auction.currentBid} — CAN STILL OUTBID
                    </div>
                  )}

                  {activePlayer && (
                    <>
                      <div className="quick-bids">
                        {[1, 2, 5, 10, 20, 30].map((inc) => {
                          const next = auction.currentBid + inc;
                          return (
                            <button
                              key={inc}
                              type="button"
                              className="btn-sm"
                              disabled={!canBidOpen || next > myCash}
                              onClick={() =>
                                onAction({
                                  type: 'OPEN_BID',
                                  playerId: activePlayer.id,
                                  amount: next,
                                })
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
                          disabled={!canBidOpen}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={
                            !canBidOpen ||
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
                          {isAuctioneer ? 'Bid (Pay Bank)' : 'Bid'}
                        </button>
                        <button
                          type="button"
                          disabled={isAuctionBusy || isLeader || hasPassed}
                          onClick={() =>
                            onAction({ type: 'OPEN_PASS', playerId: activePlayer.id })
                          }
                        >
                          {hasPassed ? 'Passed' : 'Pass'}
                        </button>
                      </div>

                      {isAuctioneer && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Self-bidding wins your own painting and pays the Bank.
                        </div>
                      )}

                      {isAuctioneer && !isAuctionBusy && (
                        <div className="flex-row" style={{ marginTop: 2 }}>
                          <button
                            type="button"
                            className={`btn-sm ${gavelStage >= 2 ? 'btn-danger' : ''}`}
                            onClick={() =>
                              onAction({
                                type: 'OPEN_CALL_GAVEL',
                                playerId: activePlayer.id,
                              })
                            }
                          >
                            {gavelStage === 0
                              ? '🔨 Call Going Once'
                              : gavelStage === 1
                                ? '🔨 Call Going Twice'
                                : '🔨 SOLD!'}
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {auction.passedPlayerIds.length > 0 && (
                    <div className="muted" style={{ fontSize: 11 }}>
                      Passed:{' '}
                      {auction.passedPlayerIds.map((pid, idx) => (
                        <React.Fragment key={pid}>
                          {idx > 0 && ', '}
                          {renderSup(pid)}
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {!canBidOpen && prompt.lockReason && (
                    <div className="lock-box">
                      [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
                    </div>
                  )}
                </>
              );
            })()}

          {auction.kind === 'ONCE_AROUND' && (
            <>
              <div className="status-pills">
                <span className="badge badge-ink">HIGH BID: ${auction.currentBid}</span>
                <span className="badge">
                  LEADER: {auction.highestBidderId ? renderSup(auction.highestBidderId) : 'NONE'}
                </span>
                <span className="badge badge-accent">
                  TURN: {renderSup(auction.turnQueue[auction.queueIndex])}
                </span>
              </div>
              <div className="status-pills">
                {auction.turnQueue.map((pid, idx) => {
                  const act = auction.actions[pid];
                  const isCurr = idx === auction.queueIndex;
                  return (
                    <span key={pid} className={`badge ${isCurr ? 'badge-ink' : ''}`}>
                      {idx + 1}. {renderSup(pid)}
                      {act ? (act.type === 'BID' ? ` ($${act.amount})` : ' (PASS)') : ''}
                    </span>
                  );
                })}
              </div>
              {activePlayer && (
                <>
                  <div className="quick-bids">
                    {[1, 5, 10, 20, 30].map((inc) => {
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
                      {auction.auctioneerId === activePlayer.id ? 'Bid (Pay Bank)' : 'Bid'}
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
                  {auction.auctioneerId === activePlayer.id && (
                    <div className="muted" style={{ fontSize: 11 }}>
                      Self-bidding pays the Bank.
                    </div>
                  )}
                </>
              )}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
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
                    LEADER: {rebid.highestBidderId ? renderSup(rebid.highestBidderId) : 'NONE'}
                  </span>
                </div>
                {auction.revealedBids && (
                  <div className="status-pills">
                    {sortPlayersAlphabetically(state.players).map((p) => {
                      const inTie = rebid.tiedPlayerIds.includes(p.id);
                      return (
                        <span key={p.id} className={`badge ${inTie ? 'badge-ink' : ''}`}>
                          <PlayerSup joinOrder={p.joinOrder} name={p.name} />: ${auction.revealedBids?.[p.id] ?? 0}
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
                  <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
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
                      <PlayerSup joinOrder={p.joinOrder} name={p.name} />: {locked ? 'LOCKED' : '...'}
                    </span>
                  );
                })}
              </div>
              {activePlayer && auction.submittedPlayerIds.includes(activePlayer.id) ? (
                <div className="flex-row" style={{ gap: 8, alignItems: 'center' }}>
                  <span>
                    Your blind bid is locked
                    {auction.mySubmittedBid !== null && peekBlindBid ? (
                      <>
                        {' '}
                        at <strong>${auction.mySubmittedBid}</strong>
                      </>
                    ) : null}
                    . Waiting for remaining collectors.
                  </span>
                  {auction.mySubmittedBid !== null && (
                    <button
                      type="button"
                      className="btn-sm"
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setPeekBlindBid((v) => !v)}
                    >
                      {peekBlindBid ? 'Hide' : 'Peek'}
                    </button>
                  )}
                </div>
              ) : activePlayer ? (
                (() => {
                  const trimmed = hiddenInput.trim();
                  const parsed = Number(trimmed);
                  const canLock =
                    prompt.canViewerAct &&
                    trimmed !== '' &&
                    !Number.isNaN(parsed) &&
                    parsed >= 0 &&
                    parsed <= myCash;
                  const nudgeHidden = (delta: number) => {
                    const base = trimmed === '' || Number.isNaN(parsed) ? 0 : parsed;
                    const next = Math.max(0, Math.min(myCash, base + delta));
                    setHiddenInput(String(next));
                  };
                  return (
                    <>
                      <div className="quick-bids">
                        {[5, 10, 20, 30, 50].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className="btn-sm"
                            disabled={!prompt.canViewerAct || amt > myCash}
                            onClick={() => setHiddenInput(String(amt))}
                          >
                            ${amt}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={!prompt.canViewerAct}
                          onClick={() => nudgeHidden(-5)}
                        >
                          -$5
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          disabled={!prompt.canViewerAct}
                          onClick={() => nudgeHidden(5)}
                        >
                          +$5
                        </button>
                      </div>
                      <div className="bid-row">
                        <input
                          type="number"
                          placeholder="$ amount"
                          min={0}
                          max={myCash}
                          value={hiddenInput}
                          disabled={!prompt.canViewerAct}
                          onChange={(e) => setHiddenInput(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!canLock}
                          onClick={() =>
                            onAction({
                              type: 'HIDDEN_SUBMIT_BID',
                              playerId: activePlayer.id,
                              amount: Math.floor(parsed),
                            })
                          }
                        >
                          Lock Blind Bid
                        </button>
                        <button
                          type="button"
                          disabled={!prompt.canViewerAct}
                          onClick={() =>
                            onAction({
                              type: 'HIDDEN_SUBMIT_BID',
                              playerId: activePlayer.id,
                              amount: 0,
                            })
                          }
                        >
                          Pass ($0)
                        </button>
                      </div>
                    </>
                  );
                })()
              ) : null}
              {!prompt.canViewerAct && prompt.lockReason && (
                <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
              )}
            </>
          )}

          {auction.kind === 'FIXED_PRICE' && (
            <>
              {auction.substep === 'SET_PRICE' ? (
                <>
                  {activePlayer && auction.auctioneerId === activePlayer.id ? (
                    (() => {
                      const minFixed = myCash > 0 ? 1 : 0;
                      const lotScale = auction.lotCards.length > 1 ? 2 : 1;
                      const trimmed = fixedInput.trim();
                      const parsed = Number(trimmed);
                      const canSet =
                        prompt.canViewerAct &&
                        trimmed !== '' &&
                        !Number.isNaN(parsed) &&
                        parsed >= minFixed &&
                        parsed <= myCash;
                      const nudgeFixed = (delta: number) => {
                        const base = trimmed === '' || Number.isNaN(parsed) ? 0 : parsed;
                        const next = Math.max(minFixed, Math.min(myCash, base + delta));
                        setFixedInput(String(next));
                      };
                      return (
                        <>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {cashHidden
                              ? 'Set a Fixed Price within your cash limit. If all pass, you must buy from the Bank.'
                              : `Set a Fixed Price between $${minFixed} and $${myCash}. If all pass, you must buy from the Bank.`}
                          </div>
                          <div className="quick-bids">
                            {[10, 20, 30, 40, 50].map((v) => {
                              const amt = v * lotScale;
                              return (
                                <button
                                  key={amt}
                                  type="button"
                                  className="btn-sm"
                                  disabled={!prompt.canViewerAct || amt > myCash}
                                  onClick={() => setFixedInput(String(amt))}
                                >
                                  ${amt}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              className="btn-sm"
                              disabled={!prompt.canViewerAct}
                              onClick={() => nudgeFixed(-5)}
                            >
                              -$5
                            </button>
                            <button
                              type="button"
                              className="btn-sm"
                              disabled={!prompt.canViewerAct}
                              onClick={() => nudgeFixed(5)}
                            >
                              +$5
                            </button>
                          </div>
                          <div className="bid-row">
                            <input
                              type="number"
                              placeholder="$ price"
                              min={minFixed}
                              max={myCash}
                              value={fixedInput}
                              disabled={!prompt.canViewerAct}
                              onChange={(e) => setFixedInput(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={!canSet}
                              onClick={() =>
                                onAction({
                                  type: 'FIXED_SET_PRICE',
                                  playerId: activePlayer.id,
                                  price: Math.floor(parsed),
                                })
                              }
                            >
                              Set Price
                            </button>
                          </div>
                        </>
                      );
                    })()
                  ) : (
                    <p style={{ margin: 0 }}>
                      Waiting for Auctioneer <strong>{renderSup(auction.auctioneerId)}</strong> to
                      set the price.
                    </p>
                  )}
                  {!prompt.canViewerAct && prompt.lockReason && (
                    <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
                  )}
                </>
              ) : (
                <>
                  <div className="status-pills">
                    <span className="badge badge-ink">FIXED PRICE: ${auction.price}</span>
                    <span className="badge badge-accent">
                      OFFERED TO: {renderSup(auction.turnQueue[auction.queueIndex])}
                    </span>
                  </div>
                  <div className="status-pills">
                    {auction.turnQueue.map((pid, idx) => (
                      <span
                        key={pid}
                        className={`badge ${idx === auction.queueIndex ? 'badge-ink' : ''}`}
                      >
                        {renderSup(pid)}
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
                    <div className="lock-box">
                [LOCKED] <RichPlayerText text={prompt.lockReason} players={state.players} />
              </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      <PendingRosterBox prompt={prompt} players={state.players} />
    </section>
  );
};
