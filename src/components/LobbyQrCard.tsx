import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n } from '../i18n/I18nContext';

export interface LobbyQrCardProps {
  joinUrl: string;
  compact?: boolean;
  darkColor?: string;
  lightColor?: string;
}

export const LobbyQrCard: React.FC<LobbyQrCardProps> = ({
  joinUrl,
  compact = false,
  darkColor = '#3d2b1f',
  lightColor = '#fffdf7',
}) => {
  const { t } = useI18n();
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setQrError(false);

    if (!joinUrl) {
      return () => {
        cancelled = true;
      };
    }

    QRCode.toDataURL(joinUrl, {
      width: 180,
      margin: 1,
      color: { dark: darkColor, light: lightColor },
    })
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [joinUrl, darkColor, lightColor]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!joinUrl || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      return;
    }
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopied(false);
    }
  };

  const imgSize = compact ? 132 : 180;

  return (
    <div
      className={compact ? 'lobby-qr-box lobby-qr-box--compact' : 'lobby-qr-box'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: compact ? 6 : 8,
        padding: compact ? 10 : 12,
        background: 'var(--surface, #fffdf7)',
        border: '2.5px solid var(--ink, #3d2b1f)',
        borderRadius: 18,
        boxShadow: '0 4px 0 #d5c2a3',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontFamily: "var(--font-display, 'Fredoka', sans-serif)",
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--ink, #3d2b1f)',
        }}
      >
        {t('lobby.scanToJoin')}
      </div>

      {dataUrl ? (
        <img
          src={dataUrl}
          alt={t('lobby.scanToJoin')}
          className="lobby-qr-img"
          width={imgSize}
          height={imgSize}
          style={{
            display: 'block',
            width: imgSize,
            height: imgSize,
            border: '2px solid var(--ink, #3d2b1f)',
            borderRadius: 12,
            background: '#fffdf7',
            imageRendering: 'pixelated',
          }}
        />
      ) : (
        <div
          className="lobby-qr-img"
          aria-live="polite"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: imgSize,
            height: imgSize,
            border: '2px dashed var(--ink, #3d2b1f)',
            borderRadius: 12,
            background: 'var(--bg, #fbf3e4)',
            fontSize: 11,
            color: 'var(--muted, #7c6652)',
            padding: 8,
          }}
        >
          {qrError ? t('lobby.qrUnavailable') : t('lobby.qrGenerating')}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: 6,
          width: '100%',
        }}
      >
        <code
          style={{
            fontFamily: "var(--font-display, 'Fredoka', sans-serif)",
            fontSize: compact ? 11 : 12,
            fontWeight: 600,
            wordBreak: 'break-all',
            color: 'var(--ink, #3d2b1f)',
          }}
        >
          {joinUrl}
        </code>
        <button
          type="button"
          className="btn-sm"
          onClick={handleCopy}
          disabled={!joinUrl}
          style={{
            minHeight: 28,
            padding: '3px 8px',
            fontSize: 10,
          }}
        >
          {copied ? t('app.copied') : t('app.copy')}
        </button>
      </div>
    </div>
  );
};
