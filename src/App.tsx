import { useState } from 'react';
import { Card, ThemeControl } from './ui';
import packageInfo from '../package.json';
import { FileReceiver } from './features/file-transfer/FileReceiver';
import { FileSender } from './features/file-transfer/FileSender';
import { TextReceiver } from './features/text-transfer/TextReceiver';
import { TextSender } from './features/text-transfer/TextSender';

type TransferMode = 'text-send' | 'text-receive' | 'file-send' | 'file-receive';

interface TransferModeOption {
  description: string;
  label: string;
  value: TransferMode;
}

const modeOptions = [
  {
    description: '文字からQRを作る',
    label: 'テキストを送る',
    value: 'text-send',
  },
  {
    description: 'カメラ・画像で読む',
    label: 'テキストを受け取る',
    value: 'text-receive',
  },
  {
    description: '分割QRを表示する',
    label: 'ファイルを送る',
    value: 'file-send',
  },
  {
    description: '分割QRを連続で読む',
    label: 'ファイルを受け取る',
    value: 'file-receive',
  },
] as const satisfies readonly TransferModeOption[];

function QrTransferIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM15 14h2v2h-2zM19 14h1v3h-3v3h-3v-2M20 20h.01" />
    </svg>
  );
}

export default function App() {
  const [mode, setMode] = useState<TransferMode>('text-send');
  const selectedMode =
    modeOptions.find((option) => option.value === mode) ?? modeOptions[0];

  return (
    <div className="qr-layout">
      <a className="amane-skip-link" href="#qr-main">
        メインコンテンツへ移動
      </a>

      <header className="qr-topbar">
        <a className="qr-brand" href="./" aria-label="QR Relay ホーム">
          <QrTransferIcon />
          <span>QR Relay</span>
        </a>
        <ThemeControl />
      </header>

      <main className="amane-portal-main qr-main" id="qr-main" tabIndex={-1}>
        <header className="qr-page-header">
          <div className="qr-page-header__icon">
            <QrTransferIcon />
          </div>
          <div className="qr-page-header__copy">
            <p className="amane-page-header__eyebrow">LOCAL · QR TRANSFER</p>
            <h1>QR Relay</h1>
            <p>テキストやファイルを、サーバーを介さず端末間で受け渡します。</p>
          </div>
          <span className="qr-network-badge">LOCAL</span>
        </header>

        <Card className="qr-mode-card">
          <div className="qr-mode-card__intro">
            <label htmlFor="qr-transfer-mode">やりたいこと</label>
            <p id="qr-mode-description" aria-live="polite">
              {selectedMode.description}
            </p>
          </div>
          <div className="qr-mode-select-shell">
            <select
              id="qr-transfer-mode"
              value={mode}
              aria-describedby="qr-mode-description"
              onChange={(event) =>
                setMode(event.currentTarget.value as TransferMode)
              }
            >
              {modeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </Card>

        <div
          className="qr-mode-view"
          key={mode}
          aria-label={selectedMode.label}
        >
          {mode === 'text-send' && <TextSender />}
          {mode === 'text-receive' && <TextReceiver />}
          {mode === 'file-send' && <FileSender />}
          {mode === 'file-receive' && <FileReceiver />}
        </div>

        <footer className="amane-portal-footer qr-footer">
          <div className="amane-portal-footer__meta">
            <span>QR Relay v{packageInfo.version}</span>
            <span aria-hidden="true">·</span>
            <span>PWA</span>
          </div>
          <p className="amane-portal-footer__privacy">
            <strong>ローカル処理</strong>
            <span>入力内容やファイルはサーバーへ送信されません。</span>
          </p>
        </footer>
      </main>
    </div>
  );
}
