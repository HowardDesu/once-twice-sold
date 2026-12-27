import React, { useState } from 'react';
import { getLocalizedSfxModeLabel, getLocalizedSfxModeTitle, TranslationKey } from '../i18n';
import { useI18n } from '../i18n/I18nContext';
import { ARTISTS } from '../shared/constants';
import { normalizeRoomCode, ROOM_CODE_LENGTH } from '../shared/roomCode';
import { SfxMode } from '../shared/sfxCues';
import { ViewMode } from '../shared/viewMode';
import { unlockAudio } from '../hooks/useChime';
import { TransportMode } from '../hooks/useGameRoom';
import { getUiThemeMeta, UiThemeId } from '../hooks/useUiTheme';
import { LanguagePicker } from './LanguagePicker';
import { ThemePicker } from './ThemePicker';
import { ViewModeSwitcher } from './ViewModeSwitcher';

interface RoomGatewayViewProps {
  recentRoomCode: string | null;
  sfxMode: SfxMode;
  onCycleSfxMode: () => void;
  onOpenSoundboard: () => void;
  onOpenRules: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  theme: UiThemeId;
  onSelectTheme: (theme: UiThemeId) => void;
  onCreateRoom: (options?: { customPin?: string }) => string;
  onEnterRoom: (rawCode: string) => boolean;
  onChangeTransport: (mode: TransportMode) => void;
}

export const RoomGatewayView: React.FC<RoomGatewayViewProps> = ({
  recentRoomCode,
  sfxMode,
  onCycleSfxMode,
  onOpenSoundboard,
  onOpenRules,
  viewMode,
  onChangeViewMode,
  theme,
  onSelectTheme,
  onCreateRoom,
  onEnterRoom,
  onChangeTransport,
}) => {
  const { locale, t } = useI18n();
  const themeMeta = getUiThemeMeta(theme);
  const [codeInput, setCodeInput] = useState('');
  const [customPin, setCustomPin] = useState('');

  const normalizedInput = normalizeRoomCode(codeInput);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!normalizedInput) return;
    onEnterRoom(normalizedInput);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    onCreateRoom({ customPin: customPin.trim() || undefined });
  };

  return (
    <div className="lobby-page">
      <div className="lobby-card room-gateway-card">
        <div className="lobby-head">
          <div className="lobby-head-title">
            <h1 className="lobby-title">
              <span aria-hidden="true">{themeMeta.icon} </span>{t('app.title')}
            </h1>
            <p className="lobby-subtitle">
              {t('gateway.subtitle')} · {t(`theme.${theme}.label` as TranslationKey)}
            </p>
          </div>
          <div className="lobby-head-theme">
            <LanguagePicker compact />
            <ThemePicker theme={theme} onSelectTheme={onSelectTheme} />
          </div>
        </div>

        <div className="flex-row lobby-meta-row">
          <button
            type="button"
            className="btn-sm"
            onClick={onCycleSfxMode}
            aria-pressed={sfxMode !== 'OFF'}
            title={getLocalizedSfxModeTitle(sfxMode, locale)}
          >
            {getLocalizedSfxModeLabel(sfxMode, locale)}
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => {
              unlockAudio();
              onOpenSoundboard();
            }}
            title={t('app.auditionSfxTitle')}
          >
            {t('app.testSfxFull')}
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={onOpenRules}
            title={t('app.openRulesLobbyTitle')}
          >
            {t('app.rulesIcon')}
          </button>
          <span className="badge badge-ink">{t('gateway.multiRoomBadge')}</span>
        </div>

        <div className="flex-row" style={{ justifyContent: 'center', marginTop: 12, marginBottom: 14 }}>
          <ViewModeSwitcher viewMode={viewMode} onChange={onChangeViewMode} />
        </div>

        <div className="lobby-strip" aria-hidden="true">
          {ARTISTS.map((a) => (
            <div key={a.id} className="lobby-strip-swatch" style={{ background: a.accentColor }} title={a.name} />
          ))}
        </div>

        <div className="room-gateway-grid">
          <form onSubmit={handleCreateSubmit} className="room-gateway-box">
            <div className="room-gateway-box-title">{t('gateway.createTitle')}</div>
            <p className="muted room-gateway-box-desc">{t('gateway.createDesc')}</p>
            <div>
              <label className="field-label" htmlFor="gateway-room-pin">
                {t('gateway.optionalPinLabel')}
              </label>
              <input
                id="gateway-room-pin"
                type="password"
                maxLength={24}
                placeholder={t('gateway.optionalPinPlaceholder')}
                value={customPin}
                onChange={(e) => setCustomPin(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: 'auto' }}>
              {t('gateway.createBtn')}
            </button>
          </form>

          <form onSubmit={handleJoinSubmit} className="room-gateway-box">
            <div className="room-gateway-box-title">{t('gateway.joinTitle')}</div>
            <p className="muted room-gateway-box-desc">{t('gateway.joinDesc')}</p>
            <div>
              <label className="field-label" htmlFor="gateway-room-code">
                {t('gateway.codeLabel')}
              </label>
              <input
                id="gateway-room-code"
                type="text"
                className="room-code-input"
                maxLength={ROOM_CODE_LENGTH}
                autoCapitalize="characters"
                autoComplete="off"
                placeholder={t('gateway.codePlaceholder')}
                value={codeInput}
                onChange={(e) =>
                  setCodeInput(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9]/g, '')
                      .slice(0, ROOM_CODE_LENGTH)
                  )
                }
              />
            </div>
            <button
              type="submit"
              className="btn-primary"
              style={{ width: '100%', marginTop: 'auto' }}
              disabled={!normalizedInput}
            >
              {t('gateway.joinBtn')}
            </button>
          </form>
        </div>

        {recentRoomCode && (
          <div className="room-gateway-recent">
            <button
              type="button"
              className="btn-sm"
              onClick={() => {
                unlockAudio();
                onEnterRoom(recentRoomCode);
              }}
            >
              {t('gateway.rejoinRecent', { code: recentRoomCode })}
            </button>
          </div>
        )}

        <div className="flex-row" style={{ marginTop: 14, justifyContent: 'center' }}>
          <button
            type="button"
            className="btn-sm btn-ghost"
            onClick={() => {
              unlockAudio();
              onChangeTransport('OFFLINE');
            }}
          >
            {t('lobby.switchOffline')}
          </button>
        </div>
      </div>
    </div>
  );
};
