import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../../ui';
import QrScanner from 'qr-scanner';
import {
  cameraErrorMessage,
  highResolutionScanRegion,
  openPreferredCamera,
} from '../../shared/camera';

export function TextReceiver() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [copied, setCopied] = useState(false);

  const stopScanner = () => {
    const scanner = scannerRef.current;
    if (scanner) {
      scanner.stop();
      scanner.destroy();
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  useEffect(() => stopScanner, []);

  const startScanner = async () => {
    setError('');
    setResult('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        window.isSecureContext
          ? 'この端末またはブラウザではカメラを利用できません。画像ファイルから読み取ってください。'
          : cameraErrorMessage(new Error()),
      );
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    stopScanner();
    try {
      await openPreferredCamera(video);
    } catch (cameraError) {
      setError(cameraErrorMessage(cameraError));
      return;
    }
    const scanner = new QrScanner(
      video,
      (scanResult) => {
        setResult(scanResult.data);
        setError('');
        stopScanner();
      },
      {
        preferredCamera: 'environment',
        returnDetailedScanResult: true,
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 15,
        calculateScanRegion: highResolutionScanRegion,
      },
    );
    scannerRef.current = scanner;
    try {
      await scanner.start();
      setIsScanning(true);
    } catch (scanError) {
      scanner.destroy();
      scannerRef.current = null;
      setIsScanning(false);
      setError(cameraErrorMessage(scanError));
    }
  };

  const readFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    stopScanner();
    setError('');
    try {
      const scanResult = await QrScanner.scanImage(file, {
        returnDetailedScanResult: true,
      });
      setResult(scanResult.data);
    } catch {
      setResult('');
      setError(
        '画像からQRコードを読み取れませんでした。コード全体が鮮明に写った画像を選んでください。',
      );
    }
  };

  const copyResult = async () => {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError(
        'コピーできませんでした。テキストを選択して手動でコピーしてください。',
      );
    }
  };

  return (
    <section className="qr-workspace" aria-labelledby="receive-title">
      <Card className="qr-card qr-card--content">
        <header className="qr-section-heading">
          <p>TEXT · RECEIVE</p>
          <h2 id="receive-title">QRコードを読み取る</h2>
          <span>カメラ映像と読み取り結果は、この端末内だけで処理します。</span>
        </header>

        <div className={`qr-camera ${isScanning ? 'is-scanning' : ''}`}>
          <video
            ref={videoRef}
            muted
            autoPlay
            playsInline
            aria-label="QRコード読み取り用カメラ映像"
          />
          {!isScanning ? (
            <div className="qr-camera__idle">
              <span className="qr-camera__target" aria-hidden="true" />
              <strong>カメラは停止しています</strong>
              <p>ボタンを押したときだけ起動します。</p>
            </div>
          ) : null}
        </div>

        <div className="qr-actions">
          <Button
            onClick={isScanning ? stopScanner : () => void startScanner()}
          >
            {isScanning ? 'カメラを停止' : 'カメラで読み取る'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            画像を選ぶ
          </Button>
          <input
            ref={fileInputRef}
            className="amane-visually-hidden"
            type="file"
            accept="image/*"
            onChange={(event) => void readFile(event)}
          />
        </div>

        {error ? (
          <p className="qr-message qr-message--error" role="alert">
            {error}
          </p>
        ) : null}
      </Card>

      <Card className="qr-card qr-result-card" aria-live="polite">
        <header className="qr-section-heading qr-section-heading--compact">
          <p>RESULT</p>
          <div className="qr-heading-row">
            <h2>読み取り結果</h2>
            {result ? <span className="qr-status-badge">READ</span> : null}
          </div>
        </header>

        {result ? (
          <div className="qr-result-card__content">
            <textarea
              className="qr-textarea qr-textarea--result"
              value={result}
              readOnly
              aria-label="読み取ったテキスト"
              rows={10}
            />
            <Button onClick={() => void copyResult()}>
              {copied ? 'コピーしました' : 'テキストをコピー'}
            </Button>
          </div>
        ) : (
          <div className="qr-empty-state">
            <span aria-hidden="true">—</span>
            <strong>まだ読み取っていません</strong>
            <p>読み取ったテキストがここに表示されます。</p>
          </div>
        )}
      </Card>
    </section>
  );
}
