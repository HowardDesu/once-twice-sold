import { GameAnnouncement } from '../shared/types';
import { LocaleId } from './types';

function translateNotePhrase(note: string, locale: LocaleId): string {
  const exactZh: Record<string, string> = {
    'Unpaired Double Auction': '未配对的联合拍卖',
    'Gavel called': '拍卖师落槌成交',
    'Gavel called — no bids': '拍卖师落槌 — 无人出价',
    'All passed': '全部跳过',
    'Won tie rebid': '平局重拍胜出',
    'All tied players passed — next clockwise from seller': '平局玩家全跳过 — 卖家左手顺时针最近者胜',
    'All tied players passed — seller or closest clockwise': '平局玩家全跳过 — 卖家优先，否则左手顺时针最近者胜',
    'All passed — Auctioneer must buy': '全部跳过 — 拍卖师须向银行买下',
    'Time up — won tie rebid': '时间到 — 平局重拍胜出',
    'Time up — next clockwise from seller': '时间到 — 卖家左手顺时针最近者胜',
    'Time up — seller or closest clockwise': '时间到 — 卖家优先，否则左手顺时针最近者胜',
    'Time up': '时间到',
    'Time up — No bids': '时间到 — 无人出价',
    'No bids placed': '无人出价',
  };

  const exactJa: Record<string, string> = {
    'Unpaired Double Auction': 'ペアなしのダブルオークション',
    'Gavel called': 'ハンマーで落札決定',
    'Gavel called — no bids': 'ハンマー終了 — 入札なし',
    'All passed': '全員パス',
    'Won tie rebid': '同額再入札で落札',
    'All tied players passed — next clockwise from seller': '同額者全員パス — 競売人の左隣優先で落札',
    'All tied players passed — seller or closest clockwise': '同額者全員パス — 競売人優先、それ以外は左隣から近い人が落札',
    'All passed — Auctioneer must buy': '全員パス — 競売人が銀行から購入',
    'Time up — won tie rebid': '時間切れ — 同額再入札で落札',
    'Time up — next clockwise from seller': '時間切れ — 競売人の左隣優先で落札',
    'Time up — seller or closest clockwise': '時間切れ — 競売人優先、それ以外は左隣から近い人が落札',
    'Time up': '時間切れ',
    'Time up — No bids': '時間切れ — 入札なし',
    'No bids placed': '入札なし',
  };

  const map = locale === 'zh-CN' ? exactZh : exactJa;
  if (map[note]) return map[note];

  // Compound notes separated by " · "
  if (note.includes(' · ')) {
    return note
      .split(' · ')
      .map((part) => translateNotePhrase(part.trim(), locale))
      .join(' · ');
  }

  return note;
}

export function localizeSaleNote(note: string, locale: LocaleId): string {
  if (!note || locale === 'en') return note;
  return translateNotePhrase(note, locale);
}

const AUCTION_TYPE_ZH: Record<string, string> = {
  OPEN: '公开竞拍',
  ONCE_AROUND: '一轮叫价',
  HIDDEN: '暗拍竞价',
  FIXED_PRICE: '一口价',
  DOUBLE: '联合拍卖',
};

const AUCTION_TYPE_JA: Record<string, string> = {
  OPEN: '公開セリ',
  ONCE_AROUND: '一巡セリ',
  HIDDEN: '一斉入札',
  FIXED_PRICE: '指値',
  DOUBLE: 'ダブルオークション',
};

export function localizeAnnouncement(
  ann: GameAnnouncement,
  locale: LocaleId
): { title: string; subtitle: string; isNoSale: boolean } {
  const isNoSale = Boolean(ann.isNoSale ?? ann.title.startsWith('NO SALE'));
  if (locale === 'en') {
    return { title: ann.title, subtitle: ann.subtitle, isNoSale };
  }

  const isZh = locale === 'zh-CN';
  const auctionNames = isZh ? AUCTION_TYPE_ZH : AUCTION_TYPE_JA;

  let title = ann.title;
  let subtitle = ann.subtitle;

  switch (ann.kind) {
    case 'SEASON_START': {
      title = isZh ? `第 ${ann.season} 季开始！` : `シーズン ${ann.season} 開始！`;
      const mFirst = ann.subtitle.match(/^(\[\d+\]\s+.+?)\s+chooses the first painting\.$/i);
      if (mFirst) {
        subtitle = isZh
          ? `${mFirst[1]} 率先选择画作。`
          : `${mFirst[1]} が最初の作品を選びます。`;
      } else if (/timed/i.test(ann.subtitle)) {
        subtitle = isZh ? '计时派对模式进行中！' : 'タイマー付きパーティー進行中！';
      } else {
        subtitle = isZh ? '准备开启本季拍卖。' : '今シーズンのオークションを開始します。';
      }
      break;
    }

    case 'PLAYER_SEQUENCE': {
      title = isZh ? '出牌顺序' : '手番順';
      break;
    }

    case 'CURRENT_PLAYER': {
      const mTurn = ann.title.match(/^(\[\d+\]\s+.+?)'S TURN$/i);
      if (mTurn) {
        title = isZh ? `轮到 ${mTurn[1]}` : `${mTurn[1]} の番`;
      }
      if (/first painting/i.test(ann.subtitle)) {
        subtitle = isZh
          ? `正在选择第 ${ann.season} 季的第一幅画作…`
          : `シーズン ${ann.season} の最初の作品を選んでいます…`;
      }
      break;
    }

    case 'AUCTION_STYLE': {
      if (ann.auctionType && auctionNames[ann.auctionType]) {
        title = isZh
          ? `${auctionNames[ann.auctionType]}！`
          : `${auctionNames[ann.auctionType]}！`;
      } else if (ann.title === 'DOUBLE AUCTION!') {
        title = isZh ? '联合拍卖！' : 'ダブルオークション！';
      } else if (ann.title === 'TIE! REBID!') {
        title = isZh ? '平局！重拍！' : '同額！再入札！';
      }
      break;
    }

    case 'BID_WINNER': {
      const mNoSale = ann.title.match(/^NO SALE\s+[—-]\s+(\[\d+\]\s+.+?)\s+\(\$0\)$/i);
      const mSold = ann.title.match(/^SOLD!\s+(\[\d+\]\s+.+?)\s+[—-]\s+\$(\d+)$/i);
      if (mNoSale) {
        title = isZh ? `流拍 — ${mNoSale[1]}（$0）` : `流札 — ${mNoSale[1]}（$0）`;
      } else if (mSold) {
        title = isZh
          ? `成交！${mSold[1]} — $${mSold[2]}`
          : `落札！${mSold[1]} — $${mSold[2]}`;
      }

      const mSubFree = ann.subtitle.match(/^(\[\d+\]\s+.+?)\s+takes\s+(.+?)\s+for free(?:\s+·\s+(.+))?$/i);
      const mSubBank = ann.subtitle.match(/^(\[\d+\]\s+.+?)\s+buys own\s+(.+?)\s+\(paid to Bank\)(.*)$/i);
      const mSubWin = ann.subtitle.match(/^(\[\d+\]\s+.+?)\s+wins\s+(.+?)\s+\(paid to\s+(\[\d+\]\s+.+?)\)(.*)$/i);
      if (mSubFree) {
        const noteText = mSubFree[3] ? ` · ${localizeSaleNote(mSubFree[3], locale)}` : '';
        subtitle = isZh
          ? `${mSubFree[1]} 免费获得 ${mSubFree[2]}${noteText}`
          : `${mSubFree[1]} が ${mSubFree[2]} を無料獲得${noteText}`;
      } else if (mSubBank) {
        subtitle = isZh
          ? `${mSubBank[1]} 买回自己的 ${mSubBank[2]}（付给银行）${mSubBank[3]}`
          : `${mSubBank[1]} が自作の ${mSubBank[2]} を購入（銀行へ支払）${mSubBank[3]}`;
      } else if (mSubWin) {
        subtitle = isZh
          ? `${mSubWin[1]} 拍得 ${mSubWin[2]}（付给 ${mSubWin[3]}）${mSubWin[4]}`
          : `${mSubWin[1]} が ${mSubWin[2]} を落札（${mSubWin[3]} へ支払）${mSubWin[4]}`;
      }
      break;
    }

    case 'NEXT_PLAYER': {
      const mNext = ann.title.match(/^NEXT:\s+(\[\d+\]\s+.+)$/i);
      if (mNext) {
        title = isZh ? `下一位：${mNext[1]}` : `次：${mNext[1]}`;
        subtitle = isZh
          ? `${mNext[1]} 选择下一幅上拍画作。`
          : `${mNext[1]} が次の作品を選びます。`;
      }
      break;
    }

    case 'SEASON_END_TRIGGER': {
      if (/ALL HANDS EMPTY/i.test(ann.title)) {
        title = isZh ? '全体手牌打空！' : '全員の手札が空になりました！';
        subtitle = isZh ? '正在统计本季收益…' : '今シーズンの精算を集計中…';
      } else {
        title = isZh ? `第 ${ann.season} 季即将结算！` : `シーズン ${ann.season} 終了トリガー！`;
        subtitle = isZh
          ? '最后触发的那张画作不进行拍卖。'
          : '終了トリガーとなった最後の作品は競売されません。';
      }
      break;
    }

    case 'SEASON_END': {
      title = isZh ? `第 ${ann.season} 季结束！` : `シーズン ${ann.season} 終了！`;
      break;
    }

    case 'GAME_OVER': {
      const mWin = ann.title.match(/^(.+?)\s+WINS?!$/i);
      if (mWin) {
        title = isZh ? `${mWin[1]} 获胜！` : `${mWin[1]} の勝利！`;
      }
      const mWealth = ann.subtitle.match(/^Winning wealth:\s+\$(\d+)\.?$/i);
      if (mWealth) {
        subtitle = isZh ? `获胜财富：$${mWealth[1]}。` : `優勝所持金：$${mWealth[1]}。`;
      }
      break;
    }
  }

  return { title, subtitle, isNoSale };
}

export function localizeLogText(text: string, locale: LocaleId): string {
  if (!text || locale === 'en') return text;
  const isZh = locale === 'zh-CN';

  // Exact system messages
  if (text === 'Timer resumed by Host.') {
    return isZh ? '房主已恢复计时。' : 'ホストがタイマーを再開しました。';
  }
  if (text === 'Timer paused by Host.') {
    return isZh ? '房主已暂停计时。' : 'ホストがタイマーを一時停止しました。';
  }
  if (text === 'Host undid the last action.') {
    return isZh ? '房主撤销了上一步操作。' : 'ホストが直前の操作を取り消しました。';
  }
  if (text === 'Open Bid clock expired — sold to highest bidder!') {
    return isZh ? '公开竞拍计时结束 — 最高出价者得拍！' : '公開セリ時間切れ — 最高入札者が落札！';
  }
  if (text === 'Open Bid clock expired with no bids — Auctioneer takes free.') {
    return isZh ? '公开竞拍无人出价超时 — 拍卖师免费保留。' : '公開セリ入札なしで時間切れ — 競売人が無料保持。';
  }
  if (text === 'Tie rebid clock expired — sold to highest bidder!') {
    return isZh ? '平局重拍超时 — 最高出价者得拍！' : '同額再入札時間切れ — 最高入札者が落札！';
  }
  if (text === 'Tie rebid clock expired with no raise — next clockwise from seller wins.') {
    return isZh ? '平局重拍无人加价超时 — 卖家左手顺时针最近者胜。' : '同額再入札で上乗せなし時間切れ — 競売人の左隣優先で落札。';
  }
  if (text === 'Tie rebid clock expired with no raise — seller or closest clockwise wins.') {
    return isZh
      ? '平局重拍无人加价超时 — 卖家优先，否则左手顺时针最近者胜。'
      : '同額再入札で上乗せなし時間切れ — 競売人優先、それ以外は左隣から近い人が落札。';
  }

  let m: RegExpMatchArray | null;

  m = text.match(/^Season (\d+) begins\. (\[\d+\] .+?) plays first\.$/);
  if (m) {
    return isZh
      ? `第 ${m[1]} 季开始，${m[2]} 率先出牌。`
      : `シーズン ${m[1]} 開始。${m[2]} が先手です。`;
  }

  m = text.match(/^Season (\d+) begins with no cards left in hands — scoring immediately\.$/);
  if (m) {
    return isZh
      ? `第 ${m[1]} 季开始但已无手牌 — 立即结算。`
      : `シーズン ${m[1]} 開始時に手札なし — 即座に精算します。`;
  }

  m = text.match(/^Season (\d+) ended!\s*(.*)$/);
  if (m) {
    return isZh
      ? `第 ${m[1]} 季结束！${m[2]}`
      : `シーズン ${m[1]} 終了！${m[2]}`;
  }

  m = text.match(/^Game Over! Winners?: (.+?) \(\$(\d+)\)\.$/);
  if (m) {
    return isZh
      ? `游戏结束！冠军：${m[1]}（$${m[2]}）。`
      : `ゲーム終了！優勝：${m[1]}（$${m[2]}）。`;
  }

  m = text.match(/^Open Auction opened by (\[\d+\] .+?): (.+)\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 开启公开竞拍：${m[2]}。`
      : `${m[1]} が公開セリを開始：${m[2]}。`;
  }
  m = text.match(/^Once Around opened by (\[\d+\] .+?): (.+)\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 开启一轮叫价：${m[2]}。`
      : `${m[1]} が一巡セリを開始：${m[2]}。`;
  }
  m = text.match(/^Sealed Bid opened by (\[\d+\] .+?): (.+)\. Submit secret bids\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 开启暗拍竞价：${m[2]}，请提交秘密出价。`
      : `${m[1]} が一斉入札を開始：${m[2]}。秘密の入札額を提出してください。`;
  }
  m = text.match(/^Fixed Price opened by (\[\d+\] .+?): (.+)\. Waiting for price\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 开启一口价：${m[2]}，等待定价。`
      : `${m[1]} が指値を開始：${m[2]}。価格設定待ちです。`;
  }

  m = text.match(/^(\[\d+\] .+?) takes (.+?) for free \(\$0\)\.(?: \((.+)\))?$/);
  if (m) {
    const note = m[3] ? `（${localizeSaleNote(m[3], locale)}）` : '';
    return isZh
      ? `${m[1]} 免费获得 ${m[2]}（$0）。${note}`
      : `${m[1]} が ${m[2]} を無料で獲得（$0）。${note}`;
  }
  m = text.match(/^(\[\d+\] .+?) buys own (.+?) for \$(\d+) \(paid to Bank\)\.(?: \((.+)\))?$/);
  if (m) {
    const note = m[4] ? `（${localizeSaleNote(m[4], locale)}）` : '';
    return isZh
      ? `${m[1]} 以 $${m[3]} 买回自己的 ${m[2]}（付给银行）。${note}`
      : `${m[1]} が自作の ${m[2]} を $${m[3]} で購入（銀行へ支払）。${note}`;
  }
  m = text.match(/^(\[\d+\] .+?) wins (.+?) for \$(\d+) \(paid to (\[\d+\] .+?)\)\.(?: \((.+)\))?$/);
  if (m) {
    const note = m[5] ? `（${localizeSaleNote(m[5], locale)}）` : '';
    return isZh
      ? `${m[1]} 以 $${m[3]} 拍得 ${m[2]}（付给 ${m[4]}）。${note}`
      : `${m[1]} が ${m[2]} を $${m[3]} で落札（${m[4]} へ支払）。${note}`;
  }

  m = text.match(/^(\[\d+\] .+?) bids \$(\d+)\.$/);
  if (m) {
    return isZh ? `${m[1]} 出价 $${m[2]}。` : `${m[1]} が $${m[2]} 入札。`;
  }
  m = text.match(/^(\[\d+\] .+?) rebids \$(\d+)!$/);
  if (m) {
    return isZh ? `${m[1]} 重拍加价至 $${m[2]}！` : `${m[1]} が $${m[2]} で再入札！`;
  }
  m = text.match(/^(\[\d+\] .+?) locked a secret bid\.$/);
  if (m) {
    return isZh ? `${m[1]} 锁定了暗拍出价。` : `${m[1]} が秘密の入札を確定しました。`;
  }
  m = text.match(/^(\[\d+\] .+?) sets Fixed Price at \$(\d+)\.$/);
  if (m) {
    return isZh ? `${m[1]} 将一口价设为 $${m[2]}。` : `${m[1]} が指値を $${m[2]} に設定しました。`;
  }
  m = text.match(/^(\[\d+\] .+?) passes on \$(\d+)\.$/);
  if (m) {
    return isZh ? `${m[1]} 放弃了 $${m[2]}。` : `${m[1]} が $${m[2]} をパス。`;
  }
  m = text.match(/^(\[\d+\] .+?) passes on pairing the Double Auction\.$/);
  if (m) {
    return isZh ? `${m[1]} 放弃配对联合拍卖。` : `${m[1]} がダブルオークションのペアをパス。`;
  }
  m = text.match(/^(\[\d+\] .+?) passes on tie rebid\.$/);
  if (m) {
    return isZh ? `${m[1]} 在平局重拍中跳过。` : `${m[1]} が同額再入札をパス。`;
  }
  m = text.match(/^(\[\d+\] .+?) passes\.$/);
  if (m) {
    return isZh ? `${m[1]} 跳过。` : `${m[1]} がパス。`;
  }

  m = text.match(/^(\[\d+\] .+?) timed out — randomly picked a painting\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 超时 — 已随机打出一幅画作。`
      : `${m[1]} が時間切れ — ランダムに作品を出しました。`;
  }
  m = text.match(/^(\[\d+\] .+?) timed out — auto-passed Double pairing\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 超时 — 自动放弃联合配对。`
      : `${m[1]} が時間切れ — ダブルのペアを自動パス。`;
  }
  m = text.match(/^(\[\d+\] .+?) timed out — auto-passed Once Around\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 超时 — 自动跳过一轮叫价。`
      : `${m[1]} が時間切れ — 一巡セリを自動パス。`;
  }
  m = text.match(/^(\[\d+\] .+?) timed out — auto-passed Fixed Price\.$/);
  if (m) {
    return isZh
      ? `${m[1]} 超时 — 自动跳过一口价。`
      : `${m[1]} が時間切れ — 指値を自動パス。`;
  }

  m = text.match(/^Blind bids revealed — (.+)\.$/);
  if (m) {
    return isZh ? `暗拍揭晓 — ${m[1]}。` : `一斉入札公開 — ${m[1]}。`;
  }
  m = text.match(/^Blind Bid time up — auto-\$0 for (.+)\.$/);
  if (m) {
    return isZh
      ? `暗拍时间到 — ${m[1]} 自动按 $0 提交。`
      : `一斉入札時間切れ — ${m[1]} は自動で $0 扱い。`;
  }

  return text;
}

const NOTICE_EXACT_ZH: Record<string, string> = {
  'Offline sandbox ready (3-seat hot-seat).': '离线沙盒已就绪（3 人热座模式）。',
  'Offline host unlocked.': '已解锁离线房主权限。',
  'Host controls unlocked.': '已解锁房主控制权限。',
  'Incorrect Host PIN.': '房主 PIN 不正确。',
  'Host PIN required.': '需要输入房主 PIN。',
  'Not connected to room server.': '尚未连接到房间服务器。',
  'Rematch started — rotated 1st seat!': '已开始再战 — 已轮换首家座位！',
  'Undid last action.': '已撤销上一步操作。',
  'Nothing to undo.': '没有可撤销的操作。',
  'Cleared custom artwork.': '已清空自定义画作。',
  'Cleared custom artwork. Reverted to colored placeholders.': '已清空自定义画作，已恢复默认几何画。',
  'Can only reorder seats in the lobby.': '仅可在大厅调整座位顺序。',
  'Can only reindex player tags in the lobby.': '仅可在大厅重新整理玩家编号。',
  'Can only add test players in the lobby.': '仅可在大厅添加测试玩家。',
  'Return to lobby before removing players.': '请先返回大厅再移除玩家。',
  'Invalid player order.': '无效的玩家顺序。',
  'Invalid JSON payload.': '无效的 JSON 数据。',
  'Please enter a name.': '请输入昵称。',
  'Enter a name.': '请输入昵称。',
  'Join the room with your name first.': '请先输入昵称加入房间。',
  'Not authorized to act for another player.': '无权代替其他玩家操作。',
  'Rematch is only available after Game Over.': '仅可在游戏结束后发起再战。',
  'No active players in room.': '房间内暂无在线玩家。',
  'Invalid seat for auto-pilot.': '无法对该座位开启托管。',
  'Player is currently connected.': '该玩家当前处于在线状态。',
  'Game already in progress. Ask Host to return to lobby.': '游戏已在进行中，请房主返回大厅后再加入。',
  'You are now the Host of this room.': '你已成为此房间的房主。',
  'Room PIN updated.': '房间 PIN 已更新。',
  'Room PIN cleared.': '房间 PIN 已清除。',
  'Select a connected human player to transfer Host.': '请选择一位在线真人玩家移交房主。',
  'Invalid room code.': '房间码无效（请输入 4 位字母或数字）。',
  'Party Easter Egg unlocked!': '派对彩蛋已解锁！',
  'Party photos loaded.': '派对照片已加载。',
  'Failed to load party photos.': '派对照片加载失败。',
};

const NOTICE_EXACT_JA: Record<string, string> = {
  'Offline sandbox ready (3-seat hot-seat).': 'オフラインサンドボックス準備完了（3席ホットシート）。',
  'Offline host unlocked.': 'オフラインホストを解除しました。',
  'Host controls unlocked.': 'ホスト操作を解除しました。',
  'Incorrect Host PIN.': 'ホストPINが違います。',
  'Host PIN required.': 'ホストPINが必要です。',
  'Not connected to room server.': 'ルームサーバーに未接続です。',
  'Rematch started — rotated 1st seat!': '再戦を開始しました — 先手をローテーション！',
  'Undid last action.': '直前の操作を取り消しました。',
  'Nothing to undo.': '取り消せる操作がありません。',
  'Cleared custom artwork.': 'カスタムアートをクリアしました。',
  'Cleared custom artwork. Reverted to colored placeholders.': 'カスタムアートをクリアし、デフォルトに戻しました。',
  'Can only reorder seats in the lobby.': '席順の変更はロビー内でのみ可能です。',
  'Can only reindex player tags in the lobby.': '番号の振り直しはロビー内でのみ可能です。',
  'Can only add test players in the lobby.': 'テストプレイヤーの追加はロビー内でのみ可能です。',
  'Return to lobby before removing players.': 'プレイヤー削除はロビーに戻ってから行ってください。',
  'Invalid player order.': '無効なプレイヤー順です。',
  'Invalid JSON payload.': '無効なJSONデータです。',
  'Please enter a name.': '名前を入力してください。',
  'Enter a name.': '名前を入力してください。',
  'Join the room with your name first.': '先に名前を入力して参加してください。',
  'Not authorized to act for another player.': '他プレイヤーの代わりに操作できません。',
  'Rematch is only available after Game Over.': '再戦はゲーム終了後のみ利用できます。',
  'No active players in room.': 'ルーム内にアクティブなプレイヤーがいません。',
  'Invalid seat for auto-pilot.': '代打を有効にできない席です。',
  'Player is currently connected.': 'このプレイヤーは現在接続中です。',
  'Game already in progress. Ask Host to return to lobby.': 'ゲーム進行中です。ホストにロビーへ戻してもらってください。',
  'You are now the Host of this room.': 'このルームのホストになりました。',
  'Room PIN updated.': 'ルームPINを更新しました。',
  'Room PIN cleared.': 'ルームPINをクリアしました。',
  'Select a connected human player to transfer Host.': 'ホスト譲渡先の接続中プレイヤーを選択してください。',
  'Invalid room code.': '無効なルームコードです（英数字4文字）。',
  'Party Easter Egg unlocked!': 'パーティーイースターエッグが解放されました！',
  'Party photos loaded.': 'パーティー写真を読み込みました。',
  'Failed to load party photos.': 'パーティー写真の読み込みに失敗しました。',
};

export function localizeNotice(message: string, locale: LocaleId): string {
  if (!message || locale === 'en') return message;
  const isZh = locale === 'zh-CN';
  const map = isZh ? NOTICE_EXACT_ZH : NOTICE_EXACT_JA;
  if (map[message]) return map[message];

  let m = message.match(/^(Added|Uploaded) (\d+) artworks?\.$/);
  if (m) {
    return isZh ? `已添加 ${m[2]} 幅画作。` : `${m[2]} 枚のアートを追加しました。`;
  }

  m = message.match(/^(?:Loaded (\d+) party photos?|Party photos loaded \((\d+)\))\.$/);
  if (m) {
    const count = m[1] || m[2];
    return isZh ? `已加载 ${count} 张派对照片。` : `パーティー写真を ${count} 枚読み込みました。`;
  }

  m = message.match(/^Reindexed seats to P1\.\.P(\d+)\.$/);
  if (m) {
    return isZh
      ? `已将座位编号重排为 P1..P${m[1]}。`
      : `席番号を P1..P${m[1]} に振り直しました。`;
  }

  m = message.match(/^Host transferred to \[(\d+)\]\s+(.+)\.$/);
  if (m) {
    return isZh
      ? `房主已移交给 [${m[1]}] ${m[2]}。`
      : `[${m[1]}] ${m[2]} にホスト権限を譲渡しました。`;
  }

  m = message.match(/^Max (\d+) players (?:in|for) (\w+)/);
  if (m) {
    const modeLabel =
      m[2] === 'STANDARD'
        ? isZh ? '标准模式' : 'スタンダード'
        : isZh ? '扩展模式' : '拡張モード';
    return isZh
      ? `${modeLabel}最多支持 ${m[1]} 位玩家。`
      : `${modeLabel}の最大人数は ${m[1]} 人です。`;
  }

  return message;
}
