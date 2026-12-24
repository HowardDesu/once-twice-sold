import { describe, expect, it } from 'vitest';
import {
  getDict,
  getLocalizedAuctionInfo,
  getLocalizedSfxModeLabel,
  getLocalizedSfxModeTitle,
  LOCALES,
  localizeAnnouncement,
  localizeLogText,
  localizeNotice,
  localizeSaleNote,
  normalizeLocale,
  t,
} from '../../i18n';
import { DEFAULT_CONFIG_FOR_MODE } from '../constants';
import { createLobbyState } from '../engine';
import { computeGameAwards, formatShareableRecap } from '../gameAwards';
import { deriveActionPrompt } from '../prompts';
import { AuctionType, RoomMeta, SanitizedGameState } from '../types';

function makeRoom(): RoomMeta {
  return {
    roomName: 'Test Gallery',
    minPlayers: 3,
    maxPlayers: 5,
    config: DEFAULT_CONFIG_FOR_MODE.STANDARD,
    players: [
      { id: 'p1', name: 'Alice', joinOrder: 1, seatIndex: 0, isHost: true, isTestPlayer: false, connected: true, autoPilot: false },
      { id: 'p2', name: 'Bob', joinOrder: 2, seatIndex: 1, isHost: false, isTestPlayer: false, connected: true, autoPilot: false },
      { id: 'p3', name: 'Carol', joinOrder: 3, seatIndex: 2, isHost: false, isTestPlayer: false, connected: true, autoPilot: false },
    ],
    hostPlayerId: 'p1',
    hostClaimed: true,
    hotSeatEnabled: false,
    canUndo: false,
    customArtCount: 0,
    customArt: [],
  };
}

function makeSanitizedLobbyState(room: RoomMeta): SanitizedGameState {
  const base = createLobbyState(room.config);
  return {
    ...base,
    deckCount: base.deck.length,
    beatQueueLength: base.beatQueue.length,
    players: room.players.map((p, idx) => ({
      id: p.id,
      name: p.name,
      joinOrder: p.joinOrder,
      seatIndex: idx,
      isHost: p.isHost,
      isTestPlayer: p.isTestPlayer,
      connected: p.connected,
      autoPilot: p.autoPilot,
      cash: 100,
      hand: [],
      handCount: 0,
      roundPaintings: [],
      totalPaintingsSold: 0,
    })),
    auction: null,
  };
}

describe('i18n dictionaries & helpers', () => {
  it('has exact key parity and non-empty strings across en, zh-CN, and ja', () => {
    const enDict = getDict('en');
    const enKeys = Object.keys(enDict).sort();
    expect(enKeys.length).toBeGreaterThan(200);

    for (const meta of LOCALES) {
      const dict = getDict(meta.id);
      const keys = Object.keys(dict).sort();
      expect(keys, `key mismatch for locale ${meta.id}`).toEqual(enKeys);
      for (const k of enKeys) {
        const value = dict[k as keyof typeof dict];
        expect(value, `empty value for ${meta.id}:${k}`).toBeTruthy();
        expect(value.trim().length, `blank value for ${meta.id}:${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('normalizes browser locale tags accurately', () => {
    expect(normalizeLocale('zh')).toBe('zh-CN');
    expect(normalizeLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeLocale('zh-SG')).toBe('zh-CN');
    expect(normalizeLocale('zh-Hans-CN')).toBe('zh-CN');
    expect(normalizeLocale('ja')).toBe('ja');
    expect(normalizeLocale('ja-JP')).toBe('ja');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('fr-FR')).toBe('en');
    expect(normalizeLocale(null)).toBe('en');
    expect(normalizeLocale(undefined)).toBe('en');
  });

  it('interpolates parameters cleanly without double dollar signs', () => {
    expect(t('en', 'prompt.openHeadlineBid', { bid: 45 })).toBe('OPEN BID — HIGH $45');
    expect(t('zh-CN', 'prompt.openHeadlineBid', { bid: 45 })).toBe('公开竞拍 — 当前最高 $45');
    expect(t('ja', 'prompt.openHeadlineBid', { bid: 45 })).toBe('公開セリ — 最高 $45');

    for (const meta of LOCALES) {
      const dict = getDict(meta.id);
      for (const [k, val] of Object.entries(dict)) {
        expect(val, `unexpected $$ in ${meta.id}:${k}`).not.toContain('$${');
      }
    }
  });

  it('keeps placeholder sets aligned between en, zh-CN, and ja', () => {
    const extractPlaceholders = (s: string) =>
      Array.from(new Set(Array.from(s.matchAll(/\{(\w+)\}/g)).map((m) => m[1]))).sort();

    const enDict = getDict('en');
    for (const locale of ['zh-CN', 'ja'] as const) {
      const dict = getDict(locale);
      for (const key of Object.keys(enDict) as Array<keyof typeof enDict>) {
        expect(
          extractPlaceholders(dict[key]),
          `placeholder mismatch for ${locale}:${key}`
        ).toEqual(extractPlaceholders(enDict[key]));
      }
    }
  });

  it('provides localized auction info and SFX mode labels', () => {
    const types: AuctionType[] = ['OPEN', 'ONCE_AROUND', 'HIDDEN', 'FIXED_PRICE', 'DOUBLE'];
    for (const type of types) {
      const en = getLocalizedAuctionInfo(type, 'en');
      const zh = getLocalizedAuctionInfo(type, 'zh-CN');
      const ja = getLocalizedAuctionInfo(type, 'ja');
      expect(zh.symbol).toBe(en.symbol);
      expect(ja.symbol).toBe(en.symbol);
      expect(zh.name).not.toBe(en.name);
      expect(ja.name).not.toBe(en.name);
    }

    expect(getLocalizedSfxModeLabel('ALL', 'zh-CN')).toBe('音效：全部');
    expect(getLocalizedSfxModeLabel('MINE', 'ja')).toBe('SFX: 自分');
    expect(getLocalizedSfxModeTitle('OFF', 'en')).toContain('Muted');
  });

  it('localizes deriveActionPrompt while preserving English default', () => {
    const room = makeRoom();
    const state = makeSanitizedLobbyState(room);

    const en = deriveActionPrompt(state, room, 'p1', true);
    const zh = deriveActionPrompt(state, room, 'p1', true, 'zh-CN');
    const ja = deriveActionPrompt(state, room, 'p1', true, 'ja');

    expect(en.headline).toBe('WAITING FOR HOST TO SETUP');
    expect(zh.headline).toBe('等待房主完成设置');
    expect(ja.headline).toBe('ホストの準備を待っています');
    expect(zh.viewerBadge).toBe('HOST ACTION');
    expect(ja.viewerBadge).toBe('HOST ACTION');
  });

  it('localizes computeGameAwards and formatShareableRecap', () => {
    const room = makeRoom();
    const state = makeSanitizedLobbyState(room);
    state.phase = 'GAME_OVER';
    state.auctionHistory = [
      {
        round: 1,
        auctionType: 'OPEN',
        auctioneerId: 'p1',
        winnerId: 'p2',
        price: 30,
        paidToBank: false,
        lotCards: [
          {
            id: 'c1',
            artist: 'lite_metal',
            auctionType: 'OPEN',
            title: 'Nocturne 1',
            artSeed: 1,
          },
        ],
      },
    ];
    state.roundSummaries = [
      {
        round: 1,
        endedReason: 'LIMIT_REACHED',
        endedByPlayerId: 'p1',
        artistCounts: { lite_metal: 5, yoko: 0, christin_p: 0, karl_gitter: 0, krypto: 0 },
        rankings: ['lite_metal'],
        roundTileValues: { lite_metal: 30, yoko: 0, christin_p: 0, karl_gitter: 0, krypto: 0 },
        payoutPerCard: { lite_metal: 30, yoko: 0, christin_p: 0, karl_gitter: 0, krypto: 0 },
        playerPayouts: [],
      },
    ];

    const zhAwards = computeGameAwards(state, 'zh-CN');
    const jaAwards = computeGameAwards(state, 'ja');
    expect(zhAwards.find((a) => a.id === 'biggest_spender')?.title).toBe('最豪金主');
    expect(jaAwards.find((a) => a.id === 'top_seller')?.title).toBe('敏腕ギャラリーオーナー');

    const zhRecap = formatShareableRecap(state, zhAwards, 'zh-CN');
    const jaRecap = formatShareableRecap(state, jaAwards, 'ja');
    expect(zhRecap).toContain('最终战绩');
    expect(zhRecap).toContain('最豪金主');
    expect(jaRecap).toContain('最終順位');
    expect(jaRecap).toContain('テーブルアワード');
  });

  it('localizes announcements, sale notes, logs, and notices while preserving player tags', () => {
    const soldZh = localizeAnnouncement(
      {
        seq: 1,
        kind: 'BID_WINNER',
        season: 2,
        kicker: 'SEASON 2 // OPEN BID RESULT',
        title: 'SOLD! [1] ALICE — $35',
        subtitle: '[1] Alice wins Crimson Vale (paid to [2] Bob)',
        isNoSale: false,
      },
      'zh-CN'
    );
    expect(soldZh.isNoSale).toBe(false);
    expect(soldZh.title).toBe('成交！[1] ALICE — $35');
    expect(soldZh.subtitle).toContain('[1] Alice');
    expect(soldZh.subtitle).toContain('[2] Bob');

    const noSaleJa = localizeAnnouncement(
      {
        seq: 2,
        kind: 'BID_WINNER',
        season: 2,
        kicker: 'SEASON 2 // OPEN BID RESULT',
        title: 'NO SALE — [1] ALICE ($0)',
        subtitle: '[1] Alice takes Crimson Vale for free · All passed',
        isNoSale: true,
      },
      'ja'
    );
    expect(noSaleJa.isNoSale).toBe(true);
    expect(noSaleJa.title).toBe('流札 — [1] ALICE（$0）');
    expect(noSaleJa.subtitle).toContain('全員パス');

    expect(localizeSaleNote('All passed — Auctioneer must buy', 'zh-CN')).toBe(
      '全部跳过 — 拍卖师须向银行买下'
    );
    expect(localizeSaleNote('Won tie rebid', 'ja')).toBe('同額再入札で落札');

    expect(localizeLogText('[1] Alice bids $20.', 'zh-CN')).toBe('[1] Alice 出价 $20。');
    expect(localizeLogText('Timer paused by Host.', 'ja')).toBe(
      'ホストがタイマーを一時停止しました。'
    );
    expect(localizeLogText('[2] Bob timed out — auto-passed Fixed Price.', 'zh-CN')).toBe(
      '[2] Bob 超时 — 自动跳过一口价。'
    );

    expect(localizeNotice('Uploaded 5 artworks.', 'zh-CN')).toBe('已添加 5 幅画作。');
    expect(localizeNotice('Incorrect Host PIN.', 'ja')).toBe('ホストPINが違います。');
    expect(localizeNotice('Max 5 players for STANDARD mode.', 'zh-CN')).toBe(
      '标准模式最多支持 5 位玩家。'
    );
    expect(localizeNotice('Reindexed seats to P1..P3.', 'zh-CN')).toBe(
      '已将座位编号重排为 P1..P3。'
    );
    expect(localizeNotice('Reindexed seats to P1..P3.', 'ja')).toBe(
      '席番号を P1..P3 に振り直しました。'
    );
    // English passes through unchanged
    expect(localizeLogText('[1] Alice bids $20.', 'en')).toBe('[1] Alice bids $20.');
    expect(localizeNotice('Incorrect Host PIN.', 'en')).toBe('Incorrect Host PIN.');
  });
});
