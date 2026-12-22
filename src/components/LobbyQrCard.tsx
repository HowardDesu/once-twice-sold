import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

export interface LobbyQrCardProps {
  joinUrl: string;
  compact?: boolean;
}

export const LobbyQrCard: React.FC<LobbyQrCardProps> = ({ joinUrl, compact = false }) => {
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
      color: { dark: '#111111', light: '#FFFFFF' },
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
  }, [joinUrl]);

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
        background: 'var(--surface, #FFFFFF)',
        border: '1.5px solid var(--ink, #111111)',
        boxShadow: '2px 2px 0px #111111',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: 'var(--ink, #111111)',
        }}
      >
        SCAN TO JOIN
      </div>

      {dataUrl ? (
        <img
          src={dataUrl}
          alt="QR code to join room"
          className="lobby-qr-img"
          width={imgSize}
          height={imgSize}
          style={{
            display: 'block',
            width: imgSize,
            height: imgSize,
            border: '1px solid #111111',
            background: '#FFFFFF',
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
            border: '1px dashed #111111',
            background: 'var(--bg, #f6f5f0)',
            fontSize: 10,
            color: 'var(--muted, #555550)',
            padding: 8,
          }}
        >
          {qrError ? 'QR unavailable' : 'Generating QR…'}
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
            fontFamily: 'var(--font-mono, monospace)',
            fontSize: compact ? 10 : 11,
            fontWeight: 700,
            wordBreak: 'break-all',
            color: 'var(--ink, #111111)',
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
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
    </div>
  );
};
