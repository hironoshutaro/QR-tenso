import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../../ui';
import QRCode from 'qrcode';
import QrScanner from 'qr-scanner';
import {
  cameraErrorMessage,
  highResolutionScanRegion,
  openPreferredCamera,
} from '../../shared/camera';
import { DEFAULT_TRANSFER_SETTINGS } from './settings';
import {
  assembleFile,
  createMissingChunkRequest,
  matchesTransfer,
  parseFileChunk,
  safeDownloadName,
  type FileTransferMeta,
} from './protocol';
import { recommendPlaybackFps } from './speed';

const MISSING_LIST_THRESHOLD = 20;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function FileReceiver() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const metaRef = useRef<FileTransferMeta | null>(null);
  const chunksRef = useRef(new Map<number, Uint8Array>());
  const assemblingRef = useRef(false);
  const downloadUrlRef = useRef('');
  const uniqueChunkTimesRef = useRef<number[]>([]);
  const measuredSenderFpsRef = useRef<number | null>(null);
  const [meta, setMeta] = useState<FileTransferMeta | null>(null);
  const [receivedCount, setReceivedCount] = useState(0);
  const [receivedIndices, setReceivedIndices] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('読み取りを開始してください');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [completedBlob, setCompletedBlob] = useState<Blob | null>(null);
  const [missingRequestQr, setMissingRequestQr] = useState('');
  const [recommendedFps, setRecommendedFps] = useState<number | null>(null);

  const revokeDownloadUrl = () => {
    if (downloadUrlRef.current) {
      URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = '';
    }
    setDownloadUrl('');
  };

  const stopScanner = () => {
    const scanner = scannerRef.current;
    if (scanner) {
      scanner.stop();
      scanner.destroy();
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  const discard = () => {
    stopScanner();
    revokeDownloadUrl();
    metaRef.current = null;
    chunksRef.current.clear();
    assemblingRef.current = false;
    uniqueChunkTimesRef.current = [];
    measuredSenderFpsRef.current = null;
    setMeta(null);
    setReceivedCount(0);
    setReceivedIndices(new Set());
    setCompletedBlob(null);
    setMissingRequestQr('');
    setRecommendedFps(null);
    setError('');
    setStatus('受信データを破棄しました');
  };

  useEffect(
    () => () => {
      const scanner = scannerRef.current;
      if (scanner) {
        scanner.stop();
        scanner.destroy();
      }
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
      chunksRef.current.clear();
    },
    [],
  );

  const completeTransfer = async (currentMeta: FileTransferMeta) => {
    if (assemblingRef.current) return;
    assemblingRef.current = true;
    setStatus('ファイルを検証しています…');
    try {
      const blob = await assembleFile(currentMeta, chunksRef.current);
      stopScanner();
      revokeDownloadUrl();
      const url = URL.createObjectURL(blob);
      downloadUrlRef.current = url;
      setDownloadUrl(url);
      setCompletedBlob(blob);
      setStatus('受信と整合性確認が完了しました');
      chunksRef.current.clear();
    } catch {
      setError(
        'ファイルの整合性を確認できませんでした。受信データを破棄して、最初からやり直してください。',
      );
      setStatus('検証に失敗しました');
      assemblingRef.current = false;
    }
  };

  const acceptScan = (raw: string) => {
    let chunk;
    try {
      chunk = parseFileChunk(raw, DEFAULT_TRANSFER_SETTINGS.maxFileSize);
    } catch (scanError) {
      const code = scanError instanceof Error ? scanError.message : '';
      setError(
        code === 'FILE_TOO_LARGE'
          ? 'このファイルは受信可能な最大サイズを超えています。'
          : 'ファイル転送用のQRコードではありません。',
      );
      return;
    }

    const currentMeta = metaRef.current;
    if (currentMeta && !matchesTransfer(currentMeta, chunk)) {
      setError(
        '別のファイルのQRコードを検出しました。現在の転送を完了するか、受信データを破棄してください。',
      );
      return;
    }

    const activeMeta: FileTransferMeta = currentMeta ?? {
      transferId: chunk.transferId,
      fileName: chunk.fileName,
      mimeType: chunk.mimeType,
      fileSize: chunk.fileSize,
      transferSize: chunk.transferSize,
      compression: chunk.compression,
      totalChunks: chunk.totalChunks,
      fileHash: chunk.fileHash,
    };
    if (!currentMeta) {
      metaRef.current = activeMeta;
      setMeta(activeMeta);
      setStatus('チャンクを受信中…');
    }

    if (chunksRef.current.has(chunk.index)) {
      setError('');
      setStatus(`重複チャンク ${chunk.index + 1} をスキップしました`);
      return;
    }

    chunksRef.current.set(chunk.index, chunk.bytes);
    setReceivedIndices(new Set(chunksRef.current.keys()));
    setMissingRequestQr('');
    if (chunk.senderFps !== measuredSenderFpsRef.current) {
      uniqueChunkTimesRef.current = [];
      measuredSenderFpsRef.current = chunk.senderFps;
      setRecommendedFps(null);
    }
    const recentTimes = [
      ...uniqueChunkTimesRef.current,
      performance.now(),
    ].slice(-12);
    uniqueChunkTimesRef.current = recentTimes;
    setRecommendedFps(recommendPlaybackFps(recentTimes, chunk.senderFps));
    const count = chunksRef.current.size;
    setReceivedCount(count);
    setError('');
    setStatus(`チャンク ${chunk.index + 1} / ${chunk.totalChunks} を受信`);
    if (count === activeMeta.totalChunks) void completeTransfer(activeMeta);
  };

  const startScanner = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        window.isSecureContext
          ? 'この端末またはブラウザではカメラを利用できません。QR画像から読み取ってください。'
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
    const scanner = new QrScanner(video, (result) => acceptScan(result.data), {
      preferredCamera: 'environment',
      returnDetailedScanResult: true,
      highlightScanRegion: true,
      highlightCodeOutline: true,
      maxScansPerSecond: 15,
      calculateScanRegion: highResolutionScanRegion,
    });
    scannerRef.current = scanner;
    try {
      await scanner.start();
      setIsScanning(true);
      setStatus('連続読み取り中…');
    } catch (scanError) {
      scanner.destroy();
      scannerRef.current = null;
      setIsScanning(false);
      setError(cameraErrorMessage(scanError));
    }
  };

  const readImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const result = await QrScanner.scanImage(file, {
        returnDetailedScanResult: true,
      });
      acceptScan(result.data);
    } catch {
      setError(
        '画像からQRコードを読み取れませんでした。鮮明な画像を選んでください。',
      );
    }
  };

  const shareFile = async () => {
    if (!completedBlob || !meta) return;
    const file = new File([completedBlob], safeDownloadName(meta.fileName), {
      type: meta.mimeType,
    });
    try {
      if (!navigator.canShare?.({ files: [file] }))
        throw new Error('UNSUPPORTED');
      await navigator.share({
        files: [file],
        title: 'QR Relayで受信したファイル',
      });
    } catch (shareError) {
      if (
        shareError instanceof DOMException &&
        shareError.name === 'AbortError'
      )
        return;
      setError(
        'このブラウザではファイル共有を利用できません。ダウンロードを使用してください。',
      );
    }
  };

  const progress = meta ? (receivedCount / meta.totalChunks) * 100 : 0;
  const missing = meta ? meta.totalChunks - receivedCount : 0;
  const missingIndices =
    meta && !completedBlob && missing > 0 && missing <= MISSING_LIST_THRESHOLD
      ? Array.from({ length: meta.totalChunks }, (_, index) => index)
          .filter((index) => !receivedIndices.has(index))
          .map((index) => index + 1)
      : [];
  const missingIndicesKey = missingIndices.join(',');

  useEffect(() => {
    let active = true;
    if (!meta || !missingIndicesKey) return;
    const zeroBasedIndices = missingIndicesKey
      .split(',')
      .map((index) => Number(index) - 1);
    QRCode.toDataURL(createMissingChunkRequest(meta, zeroBasedIndices), {
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 480,
      color: { dark: '#17231e', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setMissingRequestQr(url);
      })
      .catch(() => {
        if (active) setMissingRequestQr('');
      });
    return () => {
      active = false;
    };
  }, [meta, missingIndicesKey]);

  return (
    <section
      className="qr-workspace file-panel"
      aria-labelledby="file-receive-title"
    >
      <Card className="qr-card qr-card--content panel-copy">
        <header className="qr-section-heading">
          <p>FILE · RECEIVE</p>
          <h2 id="file-receive-title">分割QRを連続受信</h2>
          <span>順不同で収集し、重複したQRは自動的に無視します。</span>
        </header>
        <div className={`qr-camera ${isScanning ? 'is-scanning' : ''}`}>
          <video
            ref={videoRef}
            muted
            autoPlay
            playsInline
            aria-label="ファイルQR連続読み取り用カメラ映像"
          />
          {!isScanning && (
            <div className="qr-camera__idle">
              <span className="qr-camera__target" aria-hidden="true" />
              <strong>カメラは停止しています</strong>
              <p>操作するまでカメラは起動しません。</p>
            </div>
          )}
        </div>
        <div className="button-row">
          <Button
            onClick={isScanning ? stopScanner : () => void startScanner()}
          >
            {isScanning ? 'カメラを停止' : '連続読み取りを開始'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => imageInputRef.current?.click()}
          >
            QR画像を選ぶ
          </Button>
          <input
            ref={imageInputRef}
            className="amane-visually-hidden"
            type="file"
            accept="image/*"
            onChange={(event) => void readImage(event)}
          />
        </div>
        {meta && (
          <Button variant="danger" onClick={discard}>
            受信データを破棄
          </Button>
        )}
        {error && (
          <p className="qr-message qr-message--error" role="alert">
            {error}
          </p>
        )}
      </Card>

      <Card className="qr-card qr-result-card file-result" aria-live="polite">
        <header className="qr-section-heading qr-section-heading--compact">
          <p>RECEIVE PROGRESS</p>
          <div className="qr-heading-row">
            <h2>{completedBlob ? 'ファイル受信完了' : '受信状況'}</h2>
            {completedBlob && <span className="success-badge">VERIFIED</span>}
          </div>
        </header>
        <div className="receive-progress">
          <div
            className="progress-ring"
            style={
              { '--progress': `${progress * 3.6}deg` } as React.CSSProperties
            }
          >
            <div>
              <strong>{receivedCount}</strong>
              <span>/ {meta?.totalChunks ?? 0}</span>
            </div>
          </div>
          <p>{status}</p>
          <div className="speed-recommendation" role="status">
            <span>送信側の推奨速度</span>
            <strong>
              {recommendedFps === null
                ? '測定中'
                : `${recommendedFps.toFixed(2)} FPS`}
            </strong>
            <small>
              {recommendedFps === null
                ? '同じ速度で新しいチャンクを4枚以上読み取ると表示します'
                : '安定している場合は、現在より0.25 FPS速い値も提案します'}
            </small>
          </div>
        </div>
        {meta && (
          <div className="file-summary compact">
            <div className="file-overview">
              <strong>{meta.fileName}</strong>
              <span>
                {formatBytes(meta.fileSize)} · 未受信 {missing}チャンク
              </span>
            </div>
          </div>
        )}
        {missingIndices.length > 0 && (
          <aside className="missing-chunks">
            <strong>不足しているチャンク番号</strong>
            <p>{missingIndices.join(', ')}</p>
            <details className="compact-details missing-helper">
              <summary>不足分の再送を補助するQRを表示</summary>
              <small>
                任意機能です。送信側で読み取ると、不足分だけを再送できます。
              </small>
              {missingRequestQr && (
                <img
                  className="missing-request-qr"
                  src={missingRequestQr}
                  alt="不足チャンクの再送要求QRコード"
                />
              )}
            </details>
          </aside>
        )}
        {downloadUrl && meta && (
          <div className="download-actions">
            <a
              className="amane-button amane-button--primary download-link"
              href={downloadUrl}
              download={safeDownloadName(meta.fileName)}
            >
              ファイルを保存
            </a>
            <Button
              className="share-button"
              variant="secondary"
              onClick={() => void shareFile()}
            >
              共有する
            </Button>
            <Button variant="danger" onClick={discard}>
              完了データを削除
            </Button>
          </div>
        )}
      </Card>
    </section>
  );
}
