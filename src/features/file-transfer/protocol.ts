import type { TransferSettings } from './settings';

const PROTOCOL = 'QRF1';
const MAX_PACKET_COUNT = 10000;
const TEXT_FILE_EXTENSION =
  /\.(txt|csv|tsv|md|markdown|json|jsonl|xml|html?|css|jsx?|tsx?|ya?ml|log|ini|conf)$/i;
const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/javascript',
]);
const UTF8_BOM_FILE_EXTENSION = /\.(txt|csv|tsv|log)$/i;
const UTF8_BOM = Uint8Array.from([0xef, 0xbb, 0xbf]);

interface WirePacket {
  p: typeof PROTOCOL;
  id: string;
  i: number;
  n: number;
  z: number;
  o?: number;
  c?: 'g';
  f: string;
  m: string;
  h: string;
  d: string;
  s?: number;
}

export interface FileTransferMeta {
  transferId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  transferSize: number;
  compression: 'none' | 'gzip';
  totalChunks: number;
  fileHash: string;
}

export interface PreparedTransfer extends FileTransferMeta {
  packets: string[];
}

export interface ParsedChunk extends FileTransferMeta {
  index: number;
  bytes: Uint8Array;
  senderFps: number | null;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function textToBase64(value: string): string {
  return bytesToBase64(new TextEncoder().encode(value));
}

function base64ToText(value: string): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(base64ToBytes(value));
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const source = new Uint8Array(bytes);
  const digest = await crypto.subtle.digest('SHA-256', source.buffer);
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function createTransferId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function isTextFile(file: File): boolean {
  const [mimeType = ''] = file.type.split(';', 1);
  const normalizedMimeType = mimeType.toLowerCase();
  return (
    normalizedMimeType.startsWith('text/') ||
    TEXT_MIME_TYPES.has(normalizedMimeType) ||
    TEXT_FILE_EXTENSION.test(file.name)
  );
}

function decodeUtf16BigEndian(bytes: Uint8Array): string {
  if (bytes.length % 2 !== 0) throw new Error('UNSUPPORTED_TEXT_ENCODING');
  const littleEndian = new Uint8Array(bytes.length - 2);
  for (let index = 2; index < bytes.length; index += 2) {
    const highByte = bytes[index];
    const lowByte = bytes[index + 1];
    if (highByte === undefined || lowByte === undefined)
      throw new Error('UNSUPPORTED_TEXT_ENCODING');
    littleEndian[index - 2] = lowByte;
    littleEndian[index - 1] = highByte;
  }
  return new TextDecoder('utf-16le', { fatal: true }).decode(littleEndian);
}

function normalizeTextBytes(bytes: Uint8Array): Uint8Array {
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le', { fatal: true }).decode(
      bytes.subarray(2),
    );
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = decodeUtf16BigEndian(bytes);
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      try {
        text = new TextDecoder('shift_jis', { fatal: true }).decode(bytes);
      } catch {
        throw new Error('UNSUPPORTED_TEXT_ENCODING');
      }
    }
  }
  return new TextEncoder().encode(text);
}

function addUtf8Bom(bytes: Uint8Array): Uint8Array {
  const result = new Uint8Array(UTF8_BOM.length + bytes.length);
  result.set(UTF8_BOM);
  result.set(bytes, UTF8_BOM.length);
  return result;
}

function utf8MimeType(file: File): string {
  const baseType = file.type.split(';', 1)[0] || 'text/plain';
  return `${baseType};charset=utf-8`;
}

async function compressGzip(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function decompressGzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('DECOMPRESSION_UNSUPPORTED');
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function isWirePacket(value: unknown): value is WirePacket {
  if (!value || typeof value !== 'object') return false;
  const packet = value as Record<string, unknown>;
  return (
    packet.p === PROTOCOL &&
    typeof packet.id === 'string' &&
    packet.id.length >= 8 &&
    packet.id.length <= 64 &&
    Number.isInteger(packet.i) &&
    Number.isInteger(packet.n) &&
    typeof packet.i === 'number' &&
    typeof packet.n === 'number' &&
    packet.i >= 0 &&
    packet.n > 0 &&
    packet.n <= MAX_PACKET_COUNT &&
    packet.i < packet.n &&
    Number.isInteger(packet.z) &&
    typeof packet.z === 'number' &&
    packet.z >= 0 &&
    (packet.o === undefined ||
      (Number.isInteger(packet.o) &&
        typeof packet.o === 'number' &&
        packet.o >= 0)) &&
    (packet.c === undefined || packet.c === 'g') &&
    (packet.c !== 'g' || packet.o !== undefined) &&
    typeof packet.f === 'string' &&
    typeof packet.m === 'string' &&
    typeof packet.h === 'string' &&
    /^[a-f0-9]{64}$/.test(packet.h) &&
    typeof packet.d === 'string' &&
    (packet.s === undefined ||
      (typeof packet.s === 'number' &&
        Number.isFinite(packet.s) &&
        packet.s >= 0.25 &&
        packet.s <= 15))
  );
}

export async function prepareFileTransfer(
  file: File,
  settings: TransferSettings,
): Promise<PreparedTransfer> {
  if (file.size > settings.maxFileSize) throw new Error('FILE_TOO_LARGE');
  if (file.size === 0) throw new Error('FILE_EMPTY');
  if (!Number.isInteger(settings.chunkSize) || settings.chunkSize < 128)
    throw new Error('INVALID_CHUNK_SIZE');

  const originalBytes = new Uint8Array(await file.arrayBuffer());
  const textFile = isTextFile(file);
  const normalizedBytes = textFile
    ? normalizeTextBytes(originalBytes)
    : originalBytes;
  const bytes =
    textFile && UTF8_BOM_FILE_EXTENSION.test(file.name)
      ? addUtf8Bom(normalizedBytes)
      : normalizedBytes;
  if (bytes.length > settings.maxFileSize) throw new Error('FILE_TOO_LARGE');
  const compressed = await compressGzip(bytes);
  const useCompression =
    compressed !== null && compressed.length < bytes.length * 0.95;
  const transferBytes = useCompression ? compressed : bytes;
  const totalChunks = Math.ceil(transferBytes.length / settings.chunkSize);
  const transferId = createTransferId();
  const fileHash = await sha256(bytes);
  const encodedName = textToBase64(file.name);
  const mimeType = textFile
    ? utf8MimeType(file)
    : file.type || 'application/octet-stream';
  const encodedType = textToBase64(mimeType);

  const packets = Array.from({ length: totalChunks }, (_, index) => {
    const start = index * settings.chunkSize;
    const packet: WirePacket = {
      p: PROTOCOL,
      id: transferId,
      i: index,
      n: totalChunks,
      z: transferBytes.length,
      ...(useCompression ? { o: bytes.length, c: 'g' as const } : {}),
      f: encodedName,
      m: encodedType,
      h: fileHash,
      d: bytesToBase64(
        transferBytes.subarray(start, start + settings.chunkSize),
      ),
    };
    return JSON.stringify(packet);
  });

  return {
    transferId,
    fileName: file.name,
    mimeType,
    fileSize: bytes.length,
    transferSize: transferBytes.length,
    compression: useCompression ? 'gzip' : 'none',
    totalChunks,
    fileHash,
    packets,
  };
}

export function parseFileChunk(raw: string, maxFileSize: number): ParsedChunk {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('NOT_FILE_PACKET');
  }
  if (!isWirePacket(value)) throw new Error('NOT_FILE_PACKET');
  if (value.z > maxFileSize || (value.o !== undefined && value.o > maxFileSize))
    throw new Error('FILE_TOO_LARGE');

  let fileName: string;
  let mimeType: string;
  let bytes: Uint8Array;
  try {
    fileName = base64ToText(value.f);
    mimeType = base64ToText(value.m);
    bytes = base64ToBytes(value.d);
  } catch {
    throw new Error('INVALID_ENCODING');
  }
  if (!fileName || fileName.length > 255 || mimeType.length > 255)
    throw new Error('INVALID_METADATA');

  return {
    transferId: value.id,
    index: value.i,
    totalChunks: value.n,
    fileName,
    mimeType,
    fileSize: value.c === 'g' ? value.o! : value.z,
    transferSize: value.z,
    compression: value.c === 'g' ? 'gzip' : 'none',
    fileHash: value.h,
    bytes,
    senderFps: value.s ?? null,
  };
}

export function withPlaybackFps(raw: string, framesPerSecond: number): string {
  const value: unknown = JSON.parse(raw);
  if (
    !isWirePacket(value) ||
    !Number.isFinite(framesPerSecond) ||
    framesPerSecond < 0.25 ||
    framesPerSecond > 15
  ) {
    throw new Error('INVALID_FILE_PACKET');
  }
  return JSON.stringify({ ...value, s: framesPerSecond });
}

export function matchesTransfer(
  meta: FileTransferMeta,
  chunk: ParsedChunk,
): boolean {
  return (
    meta.transferId === chunk.transferId &&
    meta.totalChunks === chunk.totalChunks &&
    meta.fileSize === chunk.fileSize &&
    meta.transferSize === chunk.transferSize &&
    meta.compression === chunk.compression &&
    meta.fileHash === chunk.fileHash &&
    meta.fileName === chunk.fileName &&
    meta.mimeType === chunk.mimeType
  );
}

export async function assembleFile(
  meta: FileTransferMeta,
  chunks: ReadonlyMap<number, Uint8Array>,
): Promise<Blob> {
  if (chunks.size !== meta.totalChunks) throw new Error('MISSING_CHUNKS');
  const transferBytes = new Uint8Array(meta.transferSize);
  let offset = 0;
  for (let index = 0; index < meta.totalChunks; index += 1) {
    const chunk = chunks.get(index);
    if (!chunk || offset + chunk.length > transferBytes.length)
      throw new Error('INVALID_CHUNKS');
    transferBytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== meta.transferSize) throw new Error('INVALID_FILE_SIZE');
  const bytes =
    meta.compression === 'gzip'
      ? await decompressGzip(transferBytes)
      : transferBytes;
  if (bytes.length !== meta.fileSize) throw new Error('INVALID_FILE_SIZE');
  if ((await sha256(bytes)) !== meta.fileHash)
    throw new Error('CHECKSUM_MISMATCH');
  return new Blob([new Uint8Array(bytes)], { type: meta.mimeType });
}

interface MissingRequestWire {
  p: 'QRM1';
  id: string;
  n: number;
  m: string;
}

export interface MissingChunkRequest {
  transferId: string;
  totalChunks: number;
  indices: number[];
}

export function createMissingChunkRequest(
  meta: FileTransferMeta,
  indices: readonly number[],
): string {
  const unique = [...new Set(indices)].sort((left, right) => left - right);
  if (
    unique.length === 0 ||
    unique.some(
      (index) =>
        !Number.isInteger(index) || index < 0 || index >= meta.totalChunks,
    )
  ) {
    throw new Error('INVALID_MISSING_CHUNKS');
  }
  const request: MissingRequestWire = {
    p: 'QRM1',
    id: meta.transferId,
    n: meta.totalChunks,
    m: unique.map((index) => index.toString(36)).join('.'),
  };
  return JSON.stringify(request);
}

export function parseMissingChunkRequest(raw: string): MissingChunkRequest {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('NOT_MISSING_REQUEST');
  }
  if (!value || typeof value !== 'object')
    throw new Error('NOT_MISSING_REQUEST');
  const request = value as Record<string, unknown>;
  if (
    request.p !== 'QRM1' ||
    typeof request.id !== 'string' ||
    request.id.length < 8 ||
    request.id.length > 64 ||
    typeof request.n !== 'number' ||
    !Number.isInteger(request.n) ||
    request.n <= 0 ||
    request.n > MAX_PACKET_COUNT ||
    typeof request.m !== 'string' ||
    !request.m
  )
    throw new Error('NOT_MISSING_REQUEST');
  const totalChunks = request.n;
  const indices = request.m
    .split('.')
    .map((encoded) => Number.parseInt(encoded, 36));
  if (
    indices.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= totalChunks,
    )
  )
    throw new Error('INVALID_MISSING_CHUNKS');
  return {
    transferId: request.id,
    totalChunks,
    indices: [...new Set(indices)],
  };
}

export function safeDownloadName(fileName: string): string {
  const sanitized = [...fileName]
    .map((character) =>
      character.charCodeAt(0) < 32 || /[\\/:*?"<>|]/.test(character)
        ? '_'
        : character,
    )
    .join('')
    .replace(/^\.+/, '');
  return sanitized || 'received-file';
}
