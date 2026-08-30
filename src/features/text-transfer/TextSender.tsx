import { useEffect, useState } from 'react';
import { Card } from '../../ui';
import QRCode from 'qrcode';

const MAX_TEXT_LENGTH = 1200;

export function TextSender() {
  const [text, setText] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!text) return;

    QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 720,
      color: { dark: '#17231e', light: '#ffffff' },
    })
      .then((url) => {
        if (active) {
          setQrDataUrl(url);
          setError('');
        }
      })
      .catch(() => {
        if (active) {
          setQrDataUrl('');
          setError(
            'テキストが長すぎてQRコードを作成できません。内容を短くしてください。',
          );
        }
      });

    return () => {
      active = false;
    };
  }, [text]);

  return (
    <section className="qr-workspace" aria-labelledby="send-title">
      <Card className="qr-card qr-card--content">
        <header className="qr-section-heading">
          <p>TEXT · SEND</p>
          <h2 id="send-title">テキストを入力</h2>
          <span>入力と同時に、この端末内でQRコードへ変換します。</span>
        </header>

        <div className="qr-field">
          <label htmlFor="transfer-text">転送するテキスト</label>
          <textarea
            className="qr-textarea"
            id="transfer-text"
            value={text}
            maxLength={MAX_TEXT_LENGTH}
            onChange={(event) => {
              const nextText = event.target.value;
              setText(nextText);
              if (!nextText) {
                setQrDataUrl('');
                setError('');
              }
            }}
            placeholder="メモ、URL、日本語のメッセージなど"
            rows={10}
          />
          <div className="qr-field__meta">
            <span>改行・日本語対応</span>
            <span>
              {text.length} / {MAX_TEXT_LENGTH}
            </span>
          </div>
        </div>

        <aside className="qr-notice qr-notice--privacy">
          <span className="qr-notice__mark" aria-hidden="true">
            i
          </span>
          <div>
            <strong>表示場所にご注意ください</strong>
            <p>
              QRコードは暗号化されません。機密情報は周囲から見えない場所で扱ってください。
            </p>
          </div>
        </aside>
      </Card>

      <Card className="qr-card qr-preview-card" aria-live="polite">
        <header className="qr-section-heading qr-section-heading--compact">
          <p>PREVIEW</p>
          <h2>生成結果</h2>
        </header>

        <div className={`qr-code-surface ${qrDataUrl ? 'is-ready' : ''}`}>
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="入力したテキストのQRコード" />
          ) : (
            <div className="qr-empty-preview">
              <span className="qr-empty-preview__mark" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <strong>QRコードはここに表示されます</strong>
              <p>左側にテキストを入力してください。</p>
            </div>
          )}
        </div>

        {error ? (
          <p className="qr-message qr-message--error" role="alert">
            {error}
          </p>
        ) : null}
        {qrDataUrl ? (
          <p className="qr-preview-hint">
            受信する端末のカメラを、このコードに向けてください。
          </p>
        ) : null}
      </Card>
    </section>
  );
}
