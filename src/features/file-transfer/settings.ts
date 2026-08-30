export type ErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';

export interface TransferSettings {
  chunkSize: number;
  framesPerSecond: number;
  errorCorrectionLevel: ErrorCorrectionLevel;
  encoding: 'base64';
  maxFileSize: number;
}

export const DEFAULT_TRANSFER_SETTINGS: Readonly<TransferSettings> = {
  chunkSize: 500,
  framesPerSecond: 2.5,
  errorCorrectionLevel: 'M',
  encoding: 'base64',
  maxFileSize: 1024 * 1024,
};

export const FILE_SIZE_WARNING_THRESHOLD = 250 * 1024;
