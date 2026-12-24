import React, { useEffect, useState } from 'react';
import {
  ARTISTS,
  AUCTION_LABELS,
  DEAL_SCHEDULE,
  PLACE_VALUES,
} from '../shared/constants';
import { AuctionType, GameConfig } from '../shared/types';

/**
 * Optional walkthrough video embed URL (YouTube embed or direct .mp4).
 * Set to a URL string later to show a video inside the "Live Demo & Tips" tab.
 */
const GUIDE_VIDEO_URL: string | null = null;

type RulesTab = 'TOUR' | 'AUCTIONS' | 'SCORING' | 'TIPS';

interface RulesGuideModalProps {
  open: boolean;
  onClose: () => void;
  config: GameConfig;
  videoUrl?: string | null;
}

const AUCTION_RULES: ReadonlyArray<{
  type: AuctionType;
  badge: string;
  summary: string;
  edgeCase: string;
}> = [
  {
    type: 'OPEN',
    badge: 'FREE-FOR-ALL',
    summary:
      'Anyone may outbid in any order. Auctioneer or table calls GOING ONCE → GOING TWICE → SOLD! Passing does not lock you out if someone raises higher.',
    edgeCase: 'If nobody bids ($0), the Auctioneer keeps the painting for free.',
  },
  {
    type: 'ONCE_AROUND',
    badge: 'ONE CHANCE EACH',
    summary:
      'Clockwise starting left of the Auctioneer. Each collector gets exactly one chance to outbid the current high bid or pass. The Auctioneer acts last.',
    edgeCase: 'If the Auctioneer wins their own painting, they pay the Bank.',
  },
  {
    type: 'HIDDEN',
    badge: 'SECRET REVEAL',
    summary:
      'Everyone secretly locks a bid ($0 to pass), then all hands flip open together (✊ → ✋). Highest bid wins.',
    edgeCase:
      'Ties trigger an open +$1 rebid between tied leaders. If all pass, closest clockwise from the seller wins at the tied bid (all-$0 goes to seller free).',
  },
  {
    type: 'FIXED_PRICE',
    badge: 'TAKE IT OR LEAVE IT',
    summary:
      'The Auctioneer sets one asking price. Clockwise from their left, the first collector who buys takes it immediately and ends the auction.',
    edgeCase:
      'Asking price is capped at your own cash — if everyone passes, you MUST buy it from the Bank yourself!',
  },
  {
    type: 'DOUBLE',
    badge: '2-CARD COMBO',
    summary:
      'Pair with a non-Double painting of the same artist to sell BOTH paintings together under the 2nd card’s auction type.',
    edgeCase:
      'If you decline to pair, the offer passes clockwise so another player can pair and take over as Auctioneer. Nobody pairs = initiator takes it free. If the 2nd card hits the season limit, NEITHER card is auctioned!',
  },
];

const DEMO_BEATS: ReadonlyArray<{
  step: number;
  tag: string;
  title: string;
  caption: string;
  chipA: string;
  chipB: string;
  arrow: string;
}> = [
  {
    step: 1,
    tag: 'PLAY CARD',
    title: '1. Pick 1 Painting from Hand',
    caption: 'Player 1 puts a Crimson Vale [OPEN BID] card on the easel.',
    chipA: 'P1 Hand',
    arrow: '→',
    chipB: 'Easel (1/5)',
  },
  {
    step: 2,
    tag: 'BIDDING',
    title: '2. Table Bids ($10 → $25)',
    caption: 'Collectors compete using the card’s auction style.',
    chipA: 'P2: $10',
    arrow: '→',
    chipB: 'P3: $25 🔥',
  },
  {
    step: 3,
    tag: 'SOLD!',
    title: '3. 🔨 SOLD! Winner Pays Seller',
    caption: 'P3 gets the painting. P3 pays $25 to P1 (or Bank if P1 bought own).',
    chipA: 'P3 (-$25)',
    arrow: '→',
    chipB: 'P1 (+$25)',
  },
  {
    step: 4,
    tag: 'PAYOUT',
    title: '4. Season Ends → Cash Out!',
    caption: 'Crimson Vale finishes 1st (+$30). Bank buys P3’s painting for $30.',
    chipA: 'Bank ($30)',
    arrow: '→',
    chipB: 'P3 (+$30)',
  },
];

const WORKED_EXAMPLE_ROWS: ReadonlyArray<{
  season: string;
  rank: string;
  tile: string;
  payout: string;
  note: string;
}> = [
  { season: 'S1', rank: '2nd', tile: '+$20', payout: '$20 / card', note: 'First tile placed' },
  { season: 'S2', rank: '1st', tile: '+$30', payout: '$50 / card', note: 'Stacks with S1 ($20 + $30)' },
  { season: 'S3', rank: '4th', tile: '—', payout: '$0 / card', note: 'Unranked = zero this season!' },
  { season: 'S4', rank: '3rd', tile: '+$10', payout: '$60 / card', note: 'Previous tiles come back ($20 + $30 + $10)' },
];

export const RulesGuideModal: React.FC<RulesGuideModalProps> = ({
  open,
  onClose,
  config,
  videoUrl = GUIDE_VIDEO_URL,
}) => {
  const [tab, setTab] = useState<RulesTab>('TOUR');
  const [tourStep, setTourStep] = useState(0);
  const [demoStep, setDemoStep] = useState(0);
  const [demoPlaying, setDemoPlaying] = useState(true);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || tab !== 'TIPS' || !demoPlaying) return;
    const id = window.setInterval(() => {
      setDemoStep((curr) => (curr + 1) % DEMO_BEATS.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [open, tab, demoPlaying]);

  if (!open) return null;

  const limit = config.fifthCardLimit;
  const tourSteps = [
    {
      icon: '💰',
      title: '1. Goal & Starting Cash',
      visual: `$${config.startingCash} Start · 4 Seasons · 5 Artists`,
      body: `You start in ${config.mode} mode with $${config.startingCash} hidden cash and a hand of paintings across 5 artists. Buy low, sell high — the collector with the most cash after Season 4 wins!`,
    },
    {
      icon: '🔨',
      title: '2. Auction & Payment Flow',
      visual: 'Winner pays Auctioneer  ·  Self-win pays Bank',
      body: 'On your turn, play 1 painting from your hand to open an auction using its symbol. Whoever wins pays the Auctioneer — unless the Auctioneer wins their own painting, in which case they pay the Bank.',
    },
    {
      icon: '⚠',
      title: '3. The Season-Ending Cliffhanger',
      visual: `${limit - 1}/${limit} on table → ${limit}th card ENDS SEASON`,
      body: `When the ${limit}th painting of ANY artist is played on the easel, the Season ends immediately. That ${limit}th card is counted for popularity but is NOT auctioned!`,
    },
    {
      icon: '📈',
      title: '4. Top-3 Stacked Payouts',
      visual: `1st: +$${PLACE_VALUES[0]} · 2nd: +$${PLACE_VALUES[1]} · 3rd: +$${PLACE_VALUES[2]}`,
      body: 'Only the top 3 artists played this Season receive value tiles (0-painting artists never rank). New tiles STACK on top of earlier seasons — unranked artists pay $0 for that Season only.',
    },
    {
      icon: '🔄',
      title: '5. Cash Out & Rotate',
      visual: 'Sell bought art → Keep hand → Deal new cards',
      body: 'The Bank buys every painting you bought this Season at its stacked value. You keep unplayed cards in hand, receive fresh cards for the next Season, and play resumes clockwise from the player who ended the last Season.',
    },
  ];

  const currentTour = tourSteps[tourStep];
  const currentDemo = DEMO_BEATS[demoStep];
  const dealCounts = [3, 4, 5, 6, 7, 8, 9, 10];

  const isEmbedVideo =
    typeof videoUrl === 'string' &&
    (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be'));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Game Rules & Guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card rules-modal">
        <div className="soundboard-header">
          <h2 style={{ margin: 0, fontSize: 18 }}>📖 RULES &amp; HOW TO PLAY</h2>
          <button type="button" className="btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <nav className="rules-tabs" aria-label="Rules sections">
          {(
            [
              { id: 'TOUR', label: '⚡ Quick Tour' },
              { id: 'AUCTIONS', label: '🔨 5 Auctions' },
              { id: 'SCORING', label: '📈 Scoring & Artists' },
              { id: 'TIPS', label: '🎬 Demo & Tips' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`btn-sm rules-tab-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {tab === 'TOUR' && (
          <div className="rules-section">
            <div className="rules-step-dots" role="tablist" aria-label="Tour steps">
              {tourSteps.map((s, idx) => (
                <button
                  key={s.title}
                  type="button"
                  role="tab"
                  aria-selected={tourStep === idx}
                  className={`btn-sm rules-step-dot ${tourStep === idx ? 'active' : ''}`}
                  onClick={() => setTourStep(idx)}
                >
                  {idx + 1}
                </button>
              ))}
            </div>

            <article className="rules-tour-card">
              <div className="rules-tour-icon" aria-hidden="true">
                {currentTour.icon}
              </div>
              <h3 className="rules-tour-title">{currentTour.title}</h3>
              <div className="rules-tour-visual">{currentTour.visual}</div>
              <p className="rules-tour-body">{currentTour.body}</p>
            </article>

            <div className="rules-tour-nav">
              <button
                type="button"
                className="btn-sm"
                disabled={tourStep === 0}
                onClick={() => setTourStep((s) => Math.max(0, s - 1))}
              >
                ← Back
              </button>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>
                Step {tourStep + 1} of {tourSteps.length}
              </span>
              {tourStep < tourSteps.length - 1 ? (
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() => setTourStep((s) => Math.min(tourSteps.length - 1, s + 1))}
                >
                  Next →
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() => setTab('AUCTIONS')}
                >
                  See 5 Auctions →
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'AUCTIONS' && (
          <div className="rules-section">
            <p className="soundboard-note" style={{ marginBottom: 10 }}>
              Every painting carries one of 5 auction symbols. When played, the whole table uses that style.
            </p>
            <div className="rules-auction-grid">
              {AUCTION_RULES.map((rule) => {
                const info = AUCTION_LABELS[rule.type];
                return (
                  <article key={rule.type} className="rules-auction-card">
                    <div className="rules-auction-head">
                      <strong>
                        {info.symbol} {info.name}
                      </strong>
                      <span className="badge">{rule.badge}</span>
                    </div>
                    <p className="rules-auction-summary">{rule.summary}</p>
                    <div className="rules-auction-edge">
                      <strong>Edge case:</strong> {rule.edgeCase}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'SCORING' && (
          <div className="rules-section">
            <h3 className="soundboard-section-title">
              5 Gallery Artists &amp; Tiebreaker (Left → Right)
            </h3>
            <p className="soundboard-note" style={{ marginBottom: 8 }}>
              If two artists tie on paintings played in a Season, the <strong>rarer artist on the left</strong> always wins the higher tile!
            </p>
            <div className="rules-artist-rail">
              {ARTISTS.map((a, idx) => (
                <div
                  key={a.id}
                  className="rules-artist-chip"
                  style={{ borderTop: `5px solid ${a.accentColor}` }}
                >
                  <span className="muted" style={{ fontSize: 10, fontWeight: 800 }}>
                    #{idx + 1}
                  </span>
                  <strong>{a.name}</strong>
                  <span className="muted" style={{ fontSize: 11 }}>
                    {a.baseCount} cards
                  </span>
                </div>
              ))}
            </div>

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              Cumulative Value Example (1 Artist Across 4 Seasons)
            </h3>
            <div className="rules-table-wrap">
              <table className="rules-table">
                <thead>
                  <tr>
                    <th>Season</th>
                    <th>Rank</th>
                    <th>Tile Added</th>
                    <th>Bank Pays</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {WORKED_EXAMPLE_ROWS.map((row) => (
                    <tr key={row.season}>
                      <td><strong>{row.season}</strong></td>
                      <td>{row.rank}</td>
                      <td>{row.tile}</td>
                      <td><strong>{row.payout}</strong></td>
                      <td className="muted">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              Cards Dealt Per Season (3–5P Standard · 6–10P Expansion)
            </h3>
            <div className="rules-table-wrap">
              <table className="rules-table">
                <thead>
                  <tr>
                    <th>Players</th>
                    <th>Mode</th>
                    <th>S1</th>
                    <th>S2</th>
                    <th>S3</th>
                    <th>S4</th>
                  </tr>
                </thead>
                <tbody>
                  {dealCounts.map((count) => {
                    const [s1, s2, s3, s4] = DEAL_SCHEDULE[count];
                    return (
                      <tr key={count}>
                        <td><strong>{count}P</strong></td>
                        <td>{count <= 5 ? 'Standard' : 'Expansion'}</td>
                        <td>{s1}</td>
                        <td>{s2}</td>
                        <td>{s3}</td>
                        <td>{s4}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'TIPS' && (
          <div className="rules-section">
            <div className="rules-demo-header">
              <h3 className="soundboard-section-title" style={{ margin: 0 }}>
                Animated 1-Turn Loop
              </h3>
              <div className="flex-row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn-sm"
                  style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
                  onClick={() => setDemoPlaying((v) => !v)}
                >
                  {demoPlaying ? '⏸ Pause' : '▶ Play'}
                </button>
              </div>
            </div>

            <div className="rules-demo-stage" key={currentDemo.step}>
              <span className="badge badge-ink">{currentDemo.tag}</span>
              <div className="rules-demo-title">{currentDemo.title}</div>
              <div className="rules-demo-flow">
                <span className="rules-demo-node">{currentDemo.chipA}</span>
                <span className="rules-demo-arrow" aria-hidden="true">
                  {currentDemo.arrow}
                </span>
                <span className="rules-demo-node is-accent">{currentDemo.chipB}</span>
              </div>
              <div className="rules-demo-caption">{currentDemo.caption}</div>
            </div>

            <div className="rules-step-dots" style={{ justifyContent: 'center', marginTop: 8 }}>
              {DEMO_BEATS.map((beat, idx) => (
                <button
                  key={beat.step}
                  type="button"
                  className={`btn-sm rules-step-dot ${demoStep === idx ? 'active' : ''}`}
                  onClick={() => {
                    setDemoStep(idx);
                    setDemoPlaying(false);
                  }}
                >
                  {beat.step}
                </button>
              ))}
            </div>

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              Walkthrough Video
            </h3>
            {videoUrl ? (
              <div className="rules-video-wrap">
                {isEmbedVideo ? (
                  <iframe
                    src={videoUrl}
                    title="Once, Twice, Sold! Walkthrough Video"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video src={videoUrl} controls playsInline />
                )}
              </div>
            ) : (
              <div className="rules-video-placeholder">
                🎥 Optional video slot ready — drop a YouTube embed or MP4 link into{' '}
                <code>GUIDE_VIDEO_URL</code> when you record a quick table walkthrough!
              </div>
            )}

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              Table-Night Quick Tips
            </h3>
            <ul className="rules-tips-list">
              <li>
                <strong>No phone echo:</strong> Keep the Host phone/laptop on{' '}
                <strong>SFX: ALL</strong> and guest phones on <strong>SFX: MINE</strong> so everyone hears room gavels once and their own turn buzz privately.
              </li>
              <li>
                <strong>Couch privacy:</strong> Tap your <strong>cash pill</strong> in the top bar anytime to hide it as <code>$•••</code>.
              </li>
              <li>
                <strong>Pacing presets:</strong> <strong>Relaxed Table (Untimed)</strong> holds every <strong>SOLD!</strong> screen so you can talk and laugh — or turn on <strong>Timed Party</strong> for fast automatic countdowns.
              </li>
              <li>
                <strong>Mistake-proof Host tools:</strong> Use <strong>Undo</strong> (up to 5 steps), <strong>Pause</strong>, or disconnected <strong>Auto-Pilot</strong> if someone’s phone dies mid-Season.
              </li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
