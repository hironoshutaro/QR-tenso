import QrScanner from 'qr-scanner';

function getErrorDetails(error: unknown) {
  if (error instanceof Error)
    return { name: error.name, message: error.message };
  if (typeof error === 'string') return { name: '', message: error };
  return { name: '', message: '' };
}

export function cameraErrorMessage(error: unknown) {
  const { name, message } = getErrorDetails(error);
  const normalizedMessage = message.toLowerCase();
  const errorCode =
    name ||
    (normalizedMessage.includes('camera not found')
      ? 'CameraNotFound'
      : 'UnknownError');

  if (!window.isSecureContext) {
    return `カメラはHTTPS接続またはlocalhostでのみ利用できます。画像ファイルからの読み取りをお試しください。（エラーコード: InsecureContext）`;
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `カメラの使用が許可されませんでした。iPadでは「設定」→「Chrome」→「カメラ」をオンにしてから再試行してください。（エラーコード: ${errorCode}）`;
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    errorCode === 'CameraNotFound'
  ) {
    return `利用できるカメラが見つかりません。画像ファイルからの読み取りをお試しください。（エラーコード: ${errorCode}）`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `カメラ映像を開始できませんでした。iPadのChromeを完全に終了して開き直し、他のカメラ利用アプリを閉じてから再試行してください。（エラーコード: ${errorCode}）`;
  }
  if (name === 'AbortError') {
    return `カメラの開始処理が中断されました。ページを再読み込みしてから再試行してください。（エラーコード: ${errorCode}）`;
  }
  if (
    name === 'OverconstrainedError' ||
    name === 'ConstraintNotSatisfiedError'
  ) {
    return `指定したカメラを利用できませんでした。端末を回転させずにページを再読み込みして再試行してください。（エラーコード: ${errorCode}）`;
  }
  return `カメラを開始できませんでした。Chromeを完全に終了して開き直すか、QR画像を選んでください。（エラーコード: ${errorCode}）`;
}

export async function openPreferredCamera(
  video: HTMLVideoElement,
): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Camera API is unavailable', 'NotSupportedError');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  video.srcObject = stream;
}

export function highResolutionScanRegion(
  video: HTMLVideoElement,
): QrScanner.ScanRegion {
  const videoWidth = video.videoWidth || video.clientWidth;
  const videoHeight = video.videoHeight || video.clientHeight;
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { downScaledWidth: 800, downScaledHeight: 800 };
  }
  const smallestDimension = Math.min(videoWidth, videoHeight);
  const scanSize = Math.round(smallestDimension * 0.9);
  return {
    x: Math.round((videoWidth - scanSize) / 2),
    y: Math.round((videoHeight - scanSize) / 2),
    width: scanSize,
    height: scanSize,
    downScaledWidth: 800,
    downScaledHeight: 800,
  };
}
