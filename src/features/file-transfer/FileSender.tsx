import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../../ui';
import QRCode from 'qrcode';
import QrScanner from 'qr-scanner';
import {
  cameraErrorMessage,
  highResolutionScanRegion,
  openPreferredCamera,
} from '../../shared/camera';
import {
  DEFAULT_TRANSFER_SETTINGS,
  FILE_SIZE_WARNING_THRESHOLD,
} from './settings';
import {
  parseMissingChunkRequest,
  prepareFileTransfer,
  withPlaybackFps,
  type PreparedTransfer,
} from './protocol';
import {
  clampPlaybackFps,
  MAX_PLAYBACK_FPS,
  MIN_PLAYBACK_FPS,
  PLAYBACK_FPS_STEP,
} from './speed';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function FileSender() {
  const inputRef = useRef<HTMLInputElement>(null);
  const feedbackVideoRef = useRef<HTMLVideoElement>(null);
  const feedbackScannerRef = useRef<QrScanner | null>(null);
  const feedbackImageInputRef = useRef<HTMLInputElement>(null);
  const fullscreenRef = useRef<HTMLDivElement>(null);
  const [transfer, setTransfer] = useState<PreparedTransfer | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [renderedIndex, setRenderedIndex] = useState(0);
  const [jumpValue, setJumpValue] = useState('1');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [error, setError] = useState('');
  const [isFeedbackScanning, setIsFeedbackScanning] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState('');
  const [resendQueue, setResendQueue] = useState<number[] | null>(null);
  const [resendPosition, setResendPosition] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playbackFps, setPlaybackFps] = useState(
    DEFAULT_TRANSFER_SETTINGS.framesPerSecond,
  );

  const stopFeedbackScanner = () => {
    const scanner = feedbackScannerRef.current;
    if (scanner) {
      scanner.stop();
      scanner.destroy();
      feedbackScannerRef.current = null;
    }
    setIsFeedbackScanning(false);
  };

  useEffect(() => {
    let active = true;
    let nextFrameTimer: number | undefined;
    if (!transfer) return;
    const packet = transfer.packets[currentIndex];
    if (!packet) return;
    QRCode.toDataURL(withPlaybackFps(packet, playbackFps), {
      errorCorrectionLevel: DEFAULT_TRANSFER_SETTINGS.errorCorrectionLevel,
      margin: 4,
      width: 720,
      color: { dark: '#17231e', light: '#ffffff' },
    })
      .then((url) => {
        if (active) {
          setQrDataUrl(url);
          setRenderedIndex(currentIndex);
          if (!isPlaying) setJumpValue(String(currentIndex + 1));
          setError('');
          if (isPlaying) {
            nextFrameTimer = window.setTimeout(() => {
              if (resendQueue) {
                const nextPosition = resendPosition + 1;
                if (nextPosition >= resendQueue.length) {
                  setIsPlaying(false);
                  setJumpValue(String(currentIndex + 1));
                  setFeedbackStatus(
                    `不足分${resendQueue.length}枚の再送が完了しました。`,
                  );
                } else {
                  const nextIndex = resendQueue[nextPosition];
                  if (nextIndex === undefined) {
                    setIsPlaying(false);
                    return;
                  }
                  setResendPosition(nextPosition);
                  setCurrentIndex(nextIndex);
                }
              } else {
                setCurrentIndex((index) => (index + 1) % transfer.totalChunks);
              }
            }, 1000 / playbackFps);
          }
        }
      })
      .catch(() => {
        if (active) {
          setQrDataUrl('');
          setIsPlaying(false);
          setError(
            'QRコードを作成できませんでした。より小さいファイルを選んでください。',
          );
        }
      });
    return () => {
      active = false;
      if (nextFrameTimer !== undefined) window.clearTimeout(nextFrameTimer);
    };
  }, [
    transfer,
    currentIndex,
    isPlaying,
    resendQueue,
    resendPosition,
    playbackFps,
  ]);

  useEffect(
    () => () => {
      const scanner = feedbackScannerRef.current;
      if (scanner) {
        scanner.stop();
        scanner.destroy();
      }
    },
    [],
  );

  useEffect(() => {
    if (!isFullscreen) return;
    document.body.classList.add('qr-fullscreen-open');
    const fullscreenElement = fullscreenRef.current;
    if (fullscreenElement?.requestFullscreen && !document.fullscreenElement) {
      void fullscreenElement.requestFullscreen().catch(() => undefined);
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && fullscreenRef.current)
        setIsFullscreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.body.classList.remove('qr-fullscreen-open');
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (document.fullscreenElement === fullscreenElement)
        void document.exitFullscreen().catch(() => undefined);
    };
  }, [isFullscreen]);

  const selectFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setTransfer(null);
    setQrDataUrl('');
    setIsPlaying(false);
    setIsPreparing(true);
    try {
      const prepared = await prepareFileTransfer(
        file,
        DEFAULT_TRANSFER_SETTINGS,
      );
      setTransfer(prepared);
      setCurrentIndex(0);
      setRenderedIndex(0);
      setJumpValue('1');
      setResendQueue(null);
      setResendPosition(0);
      setFeedbackStatus('');
    } catch (preparationError) {
      const code =
        preparationError instanceof Error ? preparationError.message : '';
      setError(
        code === 'FILE_TOO_LARGE'
          ? `ファイルは${formatBytes(DEFAULT_TRANSFER_SETTINGS.maxFileSize)}以下にしてください。`
          : code === 'FILE_EMPTY'
            ? '空のファイルは転送できません。'
            : code === 'UNSUPPORTED_TEXT_ENCODING'
              ? 'このテキストファイルの文字コードを判定できませんでした。UTF-8で保存し直してから選択してください。'
              : 'ファイルを準備できませんでした。',
      );
    } finally {
      setIsPreparing(false);
    }
  };

  const discard = () => {
    stopFeedbackScanner();
    setTransfer(null);
    setQrDataUrl('');
    setIsPlaying(false);
    setCurrentIndex(0);
    setRenderedIndex(0);
    setJumpValue('1');
    setResendQueue(null);
    setResendPosition(0);
    setFeedbackStatus('');
    setIsFullscreen(false);
    setError('');
  };

  const acceptMissingRequest = (raw: string) => {
    if (!transfer) return;
    try {
      const request = parseMissingChunkRequest(raw);
      if (
        request.transferId !== transfer.transferId ||
        request.totalChunks !== transfer.totalChunks
      ) {
        setFeedbackStatus('別のファイルに対する再送要求です。');
        return;
      }
      const firstMissingIndex = request.indices[0];
      if (firstMissingIndex === undefined) {
        setFeedbackStatus('再送するチャンクがありません。');
        return;
      }
      setIsPlaying(false);
      setResendQueue(request.indices);
      setResendPosition(0);
      setCurrentIndex(firstMissingIndex);
      setFeedbackStatus(
        `不足チャンク${request.indices.length}枚を受け付けました。`,
      );
      stopFeedbackScanner();
    } catch {
      setFeedbackStatus('不足チャンク要求QRではありません。');
    }
  };

  const startFeedbackScanner = async () => {
    if (!transfer) return;
    setFeedbackStatus('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedbackStatus(
        window.isSecureContext
          ? 'このブラウザではカメラを利用できません。QR画像を選んでください。'
          : cameraErrorMessage(new Error()),
      );
      return;
    }
    const video = feedbackVideoRef.current;
    if (!video) return;
    stopFeedbackScanner();
    try {
      await openPreferredCamera(video);
    } catch (cameraError) {
      setFeedbackStatus(cameraErrorMessage(cameraError));
      return;
    }
    const scanner = new QrScanner(
      video,
      (result) => acceptMissingRequest(result.data),
      {
        preferredCamera: 'environment',
        returnDetailedScanResult: true,
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 15,
        calculateScanRegion: highResolutionScanRegion,
      },
    );
    feedbackScannerRef.current = scanner;
    try {
      await scanner.start();
      setIsFeedbackScanning(true);
      setFeedbackStatus('受信側の再送要求QRを読み取り中…');
    } catch (scanError) {
      scanner.destroy();
      feedbackScannerRef.current = null;
      setFeedbackStatus(cameraErrorMessage(scanError));
    }
  };

  const readFeedbackImage = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const result = await QrScanner.scanImage(file, {
        returnDetailedScanResult: true,
        alsoTryWithoutScanRegion: true,
      });
      acceptMissingRequest(result.data);
    } catch {
      setFeedbackStatus('画像から再送要求QRを読み取れませんでした。');
    }
  };

  const togglePlayback = () => {
    if (isPlaying) {
      setIsPlaying(false);
      setJumpValue(String(renderedIndex + 1));
      return;
    }
    if (resendQueue) {
      const firstMissingIndex = resendQueue[0];
      if (firstMissingIndex === undefined) return;
      setResendPosition(0);
      setCurrentIndex(firstMissingIndex);
    }
    setIsPlaying(true);
  };

  const jumpToChunk = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!transfer) return;
    const chunkNumber = Number(jumpValue);
    if (
      !Number.isInteger(chunkNumber) ||
      chunkNumber < 1 ||
      chunkNumber > transfer.totalChunks
    ) {
      setError(
        `1から${transfer.totalChunks}までのチャンク番号を入力してください。`,
      );
      return;
    }
    setError('');
    setIsPlaying(false);
    setCurrentIndex(chunkNumber - 1);
  };

  const estimatedSeconds = transfer
    ? Math.ceil(transfer.totalChunks / playbackFps)
    : 0;

  const updatePlaybackFps = (value: number) => {
    if (!Number.isFinite(value)) return;
    setPlaybackFps(clampPlaybackFps(value));
  };

  return (
    <section
      className="qr-workspace file-panel"
      aria-labelledby="file-send-title"
    >
      <Card className="qr-card qr-card--content panel-copy">
        <header className="qr-section-heading">
          <p>FILE · SEND</p>
          <h2 id="file-send-title">ファイルをQRに分割</h2>
          <span>
            端末内で小さなQRへ分割し、順番に表示します。ファイル名や内容は外部へ送信しません。
          </span>
        </header>

        {!transfer ? (
          <div className="file-drop">
            <span className="file-drop-mark" aria-hidden="true" />
            <strong>
              {isPreparing ? 'ファイルを準備中…' : '転送するファイルを選択'}
            </strong>
            <p>推奨250KB以下 · 最大1MB</p>
            <Button
              disabled={isPreparing}
              onClick={() => inputRef.current?.click()}
            >
              ファイルを選ぶ
            </Button>
          </div>
        ) : (
          <div className="file-summary">
            <div className="file-overview">
              <strong>{transfer.fileName}</strong>
              <span>
                {formatBytes(transfer.fileSize)} · QR {transfer.totalChunks}枚 ·
                約{estimatedSeconds}秒/周
              </span>
            </div>
            {transfer.mimeType.includes('charset=utf-8') && (
              <p className="message encoding-note">
                テキストの文字コードをUTF-8
                {/\.(txt|csv|tsv|log)$/i.test(transfer.fileName)
                  ? '（BOM付き）'
                  : ''}
                に統一して転送します。
              </p>
            )}
            {transfer.fileSize > FILE_SIZE_WARNING_THRESHOLD && (
              <p className="message warning">
                大きなファイルです。受信完了まで画面を維持し、端末を動かさないでください。
              </p>
            )}
            <div className="button-row">
              <Button onClick={togglePlayback}>
                {isPlaying
                  ? '一時停止'
                  : resendQueue
                    ? `不足${resendQueue.length}枚を再送`
                    : '連続表示を開始'}
              </Button>
              <Button variant="danger" onClick={discard}>
                データを破棄
              </Button>
            </div>
            <div className="speed-control">
              <label htmlFor="playback-speed">QR表示速度</label>
              <div>
                <button
                  type="button"
                  onClick={() =>
                    updatePlaybackFps(playbackFps - PLAYBACK_FPS_STEP)
                  }
                  aria-label="表示速度を下げる"
                >
                  −
                </button>
                <input
                  id="playback-speed"
                  type="number"
                  min={MIN_PLAYBACK_FPS}
                  max={MAX_PLAYBACK_FPS}
                  step={PLAYBACK_FPS_STEP}
                  value={playbackFps}
                  onChange={(event) =>
                    updatePlaybackFps(Number(event.target.value))
                  }
                />
                <span>FPS</span>
                <button
                  type="button"
                  onClick={() =>
                    updatePlaybackFps(playbackFps + PLAYBACK_FPS_STEP)
                  }
                  aria-label="表示速度を上げる"
                >
                  ＋
                </button>
              </div>
              <small>受信側に表示された推奨速度へ合わせてください</small>
            </div>
            <details className="compact-details">
              <summary>ファイルの詳細情報</summary>
              <div className="summary-row">
                <span>元のサイズ</span>
                <strong>{formatBytes(transfer.fileSize)}</strong>
              </div>
              {transfer.compression === 'gzip' && (
                <div className="summary-row">
                  <span>圧縮後</span>
                  <strong>
                    {formatBytes(transfer.transferSize)}（
                    {Math.round(
                      (1 - transfer.transferSize / transfer.fileSize) * 100,
                    )}
                    %削減）
                  </strong>
                </div>
              )}
              <div className="summary-row">
                <span>QR枚数</span>
                <strong>{transfer.totalChunks}枚</strong>
              </div>
            </details>
          </div>
        )}
        <input
          ref={inputRef}
          className="amane-visually-hidden"
          type="file"
          onChange={(event) => void selectFile(event)}
        />
        {error && (
          <p className="qr-message qr-message--error" role="alert">
            {error}
          </p>
        )}

        {transfer && (
          <details className="feedback-reader compact-details">
            <summary>不足チャンクだけを再送する</summary>
            <div className="details-body">
              <p>
                受信側に表示された要求QRを読み取ると、不足チャンクだけを選択できます。
              </p>
              <div
                className={`feedback-camera ${isFeedbackScanning ? 'is-active' : ''}`}
              >
                <video
                  ref={feedbackVideoRef}
                  muted
                  autoPlay
                  playsInline
                  aria-label="再送要求QR読み取り用カメラ映像"
                />
                {!isFeedbackScanning && (
                  <span>要求QRを読み取る準備ができています</span>
                )}
              </div>
              <div className="button-row">
                <Button
                  variant="secondary"
                  onClick={
                    isFeedbackScanning
                      ? stopFeedbackScanner
                      : () => void startFeedbackScanner()
                  }
                >
                  {isFeedbackScanning ? 'カメラを停止' : '要求QRをカメラで読む'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => feedbackImageInputRef.current?.click()}
                >
                  要求QR画像を選ぶ
                </Button>
                <input
                  ref={feedbackImageInputRef}
                  className="amane-visually-hidden"
                  type="file"
                  accept="image/*"
                  onChange={(event) => void readFeedbackImage(event)}
                />
              </div>
              {feedbackStatus && (
                <p className="feedback-status">{feedbackStatus}</p>
              )}
              {resendQueue && (
                <Button
                  variant="tertiary"
                  onClick={() => {
                    setResendQueue(null);
                    setResendPosition(0);
                    setFeedbackStatus('通常の連続表示へ戻しました。');
                  }}
                >
                  通常送信に戻る
                </Button>
              )}
            </div>
          </details>
        )}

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

      <Card className="qr-card qr-preview-card qr-stage" aria-live="polite">
        <header className="qr-section-heading qr-section-heading--compact">
          <p>PLAYBACK</p>
          <h2>分割QRプレビュー</h2>
        </header>
        <div className={`qr-frame ${qrDataUrl ? 'is-ready' : ''}`}>
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`ファイルチャンク ${renderedIndex + 1} / ${transfer?.totalChunks ?? 0}`}
            />
          ) : (
            <div className="qr-empty-preview">
              <span className="qr-empty-preview__mark" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <strong>分割QRはここに表示されます</strong>
              <p>転送するファイルを選択してください。</p>
            </div>
          )}
        </div>
        {transfer && (
          <div className="frame-status">
            <div className="progress-track">
              <span
                style={{
                  width: `${((renderedIndex + 1) / transfer.totalChunks) * 100}%`,
                }}
              />
            </div>
            <p>
              <strong>{renderedIndex + 1}</strong> / {transfer.totalChunks} ·{' '}
              {isPlaying ? `${playbackFps.toFixed(2)} FPS` : '停止中'}
            </p>
            {!isPlaying && (
              <div className="manual-frame-controls">
                <div className="frame-nav">
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex(
                        (currentIndex - 1 + transfer.totalChunks) %
                          transfer.totalChunks,
                      )
                    }
                  >
                    前へ
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((currentIndex + 1) % transfer.totalChunks)
                    }
                  >
                    次へ
                  </button>
                </div>
                <form className="chunk-jump" onSubmit={jumpToChunk}>
                  <label htmlFor="chunk-number">チャンク番号</label>
                  <div>
                    <input
                      id="chunk-number"
                      type="number"
                      min="1"
                      max={transfer.totalChunks}
                      step="1"
                      value={jumpValue}
                      onChange={(event) => setJumpValue(event.target.value)}
                    />
                    <button type="submit">表示</button>
                  </div>
                </form>
              </div>
            )}
            <Button
              className="fullscreen-button"
              variant="secondary"
              onClick={() => setIsFullscreen(true)}
            >
              QRを全画面で表示
            </Button>
          </div>
        )}
      </Card>
      {isFullscreen && transfer && qrDataUrl && (
        <div
          ref={fullscreenRef}
          className="qr-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label="QRコード全画面表示"
        >
          <header className="qr-fullscreen-header">
            <div>
              <span>QR RELAY</span>
              <strong>
                {resendQueue ? '不足チャンク再送' : 'ファイル送信'}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              aria-label="全画面表示を閉じる"
            >
              閉じる
            </button>
          </header>
          <div className="qr-fullscreen-main">
            <img
              src={qrDataUrl}
              alt={`ファイルチャンク ${renderedIndex + 1} / ${transfer.totalChunks}`}
            />
          </div>
          <div className="qr-fullscreen-controls">
            <div className="fullscreen-counter">
              <strong>{renderedIndex + 1}</strong>
              <span>/ {transfer.totalChunks}</span>
              <small>
                {isPlaying ? `${playbackFps.toFixed(2)} FPS` : '停止中'}
              </small>
            </div>
            <button
              className="fullscreen-play-button"
              type="button"
              onClick={togglePlayback}
            >
              {isPlaying ? '停止' : resendQueue ? '不足分を再開' : '再生'}
            </button>
            <div className="fullscreen-speed">
              <button
                type="button"
                onClick={() =>
                  updatePlaybackFps(playbackFps - PLAYBACK_FPS_STEP)
                }
                aria-label="表示速度を下げる"
              >
                −
              </button>
              <strong>{playbackFps.toFixed(2)} FPS</strong>
              <button
                type="button"
                onClick={() =>
                  updatePlaybackFps(playbackFps + PLAYBACK_FPS_STEP)
                }
                aria-label="表示速度を上げる"
              >
                ＋
              </button>
            </div>
            <form className="fullscreen-jump" onSubmit={jumpToChunk}>
              <label htmlFor="fullscreen-chunk-number">表示する番号</label>
              <div>
                <input
                  id="fullscreen-chunk-number"
                  type="number"
                  min="1"
                  max={transfer.totalChunks}
                  step="1"
                  value={jumpValue}
                  onChange={(event) => setJumpValue(event.target.value)}
                />
                <button type="submit">移動</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
