import React, { useEffect, useState } from 'react';
import { useArtists } from '../context/ArtistContext';
import { getLocalizedAuctionInfo, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import {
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

const AUCTION_TYPES_ORDER: readonly AuctionType[] = [
  'OPEN',
  'ONCE_AROUND',
  'HIDDEN',
  'FIXED_PRICE',
  'DOUBLE',
];

const DEMO_INDICES = [1, 2, 3, 4] as const;

export const RulesGuideModal: React.FC<RulesGuideModalProps> = ({
  open,
  onClose,
  config,
  videoUrl = GUIDE_VIDEO_URL,
}) => {
  const { locale, t } = useI18n();
  const { artists } = useArtists();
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
      setDemoStep((curr) => (curr + 1) % DEMO_INDICES.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [open, tab, demoPlaying]);

  if (!open) return null;

  const limit = config.fifthCardLimit;
  const modeLabel = config.mode === 'STANDARD' ? t('app.modeStandard') : t('app.modeExpansion');
  const tourSteps = [
    {
      icon: '💰',
      title: t('rules.tour1Title'),
      visual: t('rules.tour1Visual', { cash: config.startingCash }),
      body: t('rules.tour1Body', { mode: modeLabel, cash: config.startingCash }),
    },
    {
      icon: '🔨',
      title: t('rules.tour2Title'),
      visual: t('rules.tour2Visual'),
      body: t('rules.tour2Body'),
    },
    {
      icon: '⚠',
      title: t('rules.tour3Title'),
      visual: t('rules.tour3Visual', { prev: limit - 1, limit }),
      body: t('rules.tour3Body', { limit }),
    },
    {
      icon: '📈',
      title: t('rules.tour4Title'),
      visual: t('rules.tour4Visual', { v1: PLACE_VALUES[0], v2: PLACE_VALUES[1], v3: PLACE_VALUES[2] }),
      body: t('rules.tour4Body'),
    },
    {
      icon: '🔄',
      title: t('rules.tour5Title'),
      visual: t('rules.tour5Visual'),
      body: t('rules.tour5Body'),
    },
  ];

  const demoBeats = DEMO_INDICES.map((step) => ({
    step,
    tag: t(`rules.demo${step}Tag` as TranslationKey),
    title: t(`rules.demo${step}Title` as TranslationKey),
    caption: t(`rules.demo${step}Caption` as TranslationKey),
    chipA: t(`rules.demo${step}A` as TranslationKey),
    chipB: t(`rules.demo${step}B` as TranslationKey),
    arrow: '→',
  }));

  const exampleRows = [
    { season: 'S1', rank: t('rules.ex1Rank'), tile: '+$20', payout: t('rules.ex1Payout'), note: t('rules.ex1Note') },
    { season: 'S2', rank: t('rules.ex2Rank'), tile: '+$30', payout: t('rules.ex2Payout'), note: t('rules.ex2Note') },
    { season: 'S3', rank: t('rules.ex3Rank'), tile: '—', payout: t('rules.ex3Payout'), note: t('rules.ex3Note') },
    { season: 'S4', rank: t('rules.ex4Rank'), tile: '+$10', payout: t('rules.ex4Payout'), note: t('rules.ex4Note') },
  ];

  const currentTour = tourSteps[tourStep];
  const currentDemo = demoBeats[demoStep];
  const dealCounts = [3, 4, 5, 6, 7, 8, 9, 10];

  const isEmbedVideo =
    typeof videoUrl === 'string' &&
    (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be'));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('rules.aria')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card rules-modal">
        <div className="soundboard-header">
          <h2 style={{ margin: 0, fontSize: 18 }}>{t('rules.title')}</h2>
          <button type="button" className="btn-sm" onClick={onClose}>
            {t('app.close')}
          </button>
        </div>

        <nav className="rules-tabs" aria-label={t('rules.tabsAria')}>
          {(
            [
              { id: 'TOUR', label: t('rules.tabTour') },
              { id: 'AUCTIONS', label: t('rules.tabAuctions') },
              { id: 'SCORING', label: t('rules.tabScoring') },
              { id: 'TIPS', label: t('rules.tabTips') },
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
            <div className="rules-step-dots" role="tablist" aria-label={t('rules.tabsAria')}>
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
                {t('rules.back')}
              </button>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>
                {t('rules.stepOf', { current: tourStep + 1, total: tourSteps.length })}
              </span>
              {tourStep < tourSteps.length - 1 ? (
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() => setTourStep((s) => Math.min(tourSteps.length - 1, s + 1))}
                >
                  {t('rules.next')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-sm btn-primary"
                  onClick={() => setTab('AUCTIONS')}
                >
                  {t('rules.seeAuctions')}
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'AUCTIONS' && (
          <div className="rules-section">
            <p className="soundboard-note" style={{ marginBottom: 10 }}>
              {t('rules.auctionsIntro')}
            </p>
            <div className="rules-auction-grid">
              {AUCTION_TYPES_ORDER.map((type) => {
                const info = getLocalizedAuctionInfo(type, locale);
                return (
                  <article key={type} className="rules-auction-card">
                    <div className="rules-auction-head">
                      <strong>
                        {info.symbol} {info.name}
                      </strong>
                      <span className="badge">{t(`rules.${type}.badge` as TranslationKey)}</span>
                    </div>
                    <p className="rules-auction-summary">{t(`rules.${type}.summary` as TranslationKey)}</p>
                    <div className="rules-auction-edge">
                      <strong>{t('rules.edgeCase')}</strong> {t(`rules.${type}.edge` as TranslationKey)}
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
              {t('rules.scoringArtistsTitle')}
            </h3>
            <p className="soundboard-note" style={{ marginBottom: 8 }}>
              {t('rules.scoringArtistsIntro')}
            </p>
            <div className="rules-artist-rail">
              {artists.map((a, idx) => (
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
                    {t('rules.cardsCount', { count: a.baseCount })}
                  </span>
                </div>
              ))}
            </div>

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              {t('rules.exampleTitle')}
            </h3>
            <div className="rules-table-wrap">
              <table className="rules-table">
                <thead>
                  <tr>
                    <th>{t('rules.colSeason')}</th>
                    <th>{t('rules.colRank')}</th>
                    <th>{t('rules.colTileAdded')}</th>
                    <th>{t('rules.colBankPays')}</th>
                    <th>{t('rules.colWhy')}</th>
                  </tr>
                </thead>
                <tbody>
                  {exampleRows.map((row) => (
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
              {t('rules.dealTitle')}
            </h3>
            <div className="rules-table-wrap">
              <table className="rules-table">
                <thead>
                  <tr>
                    <th>{t('rules.colPlayers')}</th>
                    <th>{t('rules.colMode')}</th>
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
                        <td>{count <= 5 ? t('rules.modeStdLabel') : t('rules.modeExpLabel')}</td>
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
                {t('rules.demoTitle')}
              </h3>
              <div className="flex-row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn-sm"
                  style={{ minHeight: 28, padding: '2px 10px', fontSize: 11 }}
                  onClick={() => setDemoPlaying((v) => !v)}
                >
                  {demoPlaying ? t('rules.demoPause') : t('rules.demoPlay')}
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
              {demoBeats.map((beat, idx) => (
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
              {t('rules.videoTitle')}
            </h3>
            {videoUrl ? (
              <div className="rules-video-wrap">
                {isEmbedVideo ? (
                  <iframe
                    src={videoUrl}
                    title={t('rules.videoTitle')}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video src={videoUrl} controls playsInline />
                )}
              </div>
            ) : (
              <div className="rules-video-placeholder">
                {t('rules.videoPlaceholder')}
              </div>
            )}

            <h3 className="soundboard-section-title" style={{ marginTop: 14 }}>
              {t('rules.tipsTitle')}
            </h3>
            <ul className="rules-tips-list">
              <li>{t('rules.tip1')}</li>
              <li>{t('rules.tip2')}</li>
              <li>{t('rules.tip3')}</li>
              <li>{t('rules.tip4')}</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
