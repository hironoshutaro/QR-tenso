// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { clampPlaybackFps, recommendPlaybackFps } from './speed';
import {
  assembleFile,
  createMissingChunkRequest,
  matchesTransfer,
  parseFileChunk,
  parseMissingChunkRequest,
  prepareFileTransfer,
  withPlaybackFps,
} from './protocol';
import { DEFAULT_TRANSFER_SETTINGS } from './settings';

function createTestFile(size = 2400): File {
  const bytes = Uint8Array.from(
    { length: size },
    (_, index) => (index * 31 + 17) % 256,
  );
  return new File([bytes], 'sample-data.bin', {
    type: 'application/octet-stream',
  });
}

describe('file transfer protocol', () => {
  it('splits, parses, reorders and restores a file', async () => {
    const original = createTestFile();
    const transfer = await prepareFileTransfer(
      original,
      DEFAULT_TRANSFER_SETTINGS,
    );
    expect(transfer.totalChunks).toBe(
      Math.ceil(transfer.transferSize / DEFAULT_TRANSFER_SETTINGS.chunkSize),
    );

    const parsed = transfer.packets.map((packet) =>
      parseFileChunk(packet, DEFAULT_TRANSFER_SETTINGS.maxFileSize),
    );
    const chunks = new Map(
      parsed.reverse().map((chunk) => [chunk.index, chunk.bytes]),
    );
    const restored = await assembleFile(transfer, chunks);

    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(
      new Uint8Array(await original.arrayBuffer()),
    );
    expect(restored.type).toBe(original.type);
  });

  it('rejects a text QR and oversized metadata', () => {
    expect(() =>
      parseFileChunk(
        'これはテスト用の文章です。',
        DEFAULT_TRANSFER_SETTINGS.maxFileSize,
      ),
    ).toThrow('NOT_FILE_PACKET');

    const oversized = JSON.stringify({
      p: 'QRF1',
      id: '12345678',
      i: 0,
      n: 1,
      z: DEFAULT_TRANSFER_SETTINGS.maxFileSize + 1,
      f: 'YQ==',
      m: 'Yg==',
      h: '0'.repeat(64),
      d: 'Yw==',
    });
    expect(() =>
      parseFileChunk(oversized, DEFAULT_TRANSFER_SETTINGS.maxFileSize),
    ).toThrow('FILE_TOO_LARGE');
  });

  it('detects metadata from another transfer', async () => {
    const first = await prepareFileTransfer(
      createTestFile(1000),
      DEFAULT_TRANSFER_SETTINGS,
    );
    const second = await prepareFileTransfer(
      createTestFile(1000),
      DEFAULT_TRANSFER_SETTINGS,
    );
    const firstPacket = second.packets[0];
    expect(firstPacket).toBeDefined();
    const secondChunk = parseFileChunk(
      firstPacket ?? '',
      DEFAULT_TRANSFER_SETTINGS.maxFileSize,
    );

    expect(matchesTransfer(first, secondChunk)).toBe(false);
  });

  it('detects changed chunk data through the file hash', async () => {
    const transfer = await prepareFileTransfer(
      createTestFile(900),
      DEFAULT_TRANSFER_SETTINGS,
    );
    const parsed = transfer.packets.map((packet) =>
      parseFileChunk(packet, DEFAULT_TRANSFER_SETTINGS.maxFileSize),
    );
    const firstChunk = parsed[0];
    const firstByte = firstChunk?.bytes[0];
    expect(firstChunk).toBeDefined();
    expect(firstByte).toBeDefined();
    if (!firstChunk || firstByte === undefined) return;
    firstChunk.bytes[0] = firstByte ^ 0xff;
    const chunks = new Map(parsed.map((chunk) => [chunk.index, chunk.bytes]));

    await expect(assembleFile(transfer, chunks)).rejects.toThrow();
  });

  it('preserves Japanese UTF-8 text and declares its charset', async () => {
    const content = 'これはテスト用の文章です。\nQRで転送します。';
    const original = new File([content], 'japanese.txt', {
      type: 'text/plain',
    });
    const transfer = await prepareFileTransfer(
      original,
      DEFAULT_TRANSFER_SETTINGS,
    );
    const chunks = new Map(
      transfer.packets.map((packet) => {
        const chunk = parseFileChunk(
          packet,
          DEFAULT_TRANSFER_SETTINGS.maxFileSize,
        );
        return [chunk.index, chunk.bytes];
      }),
    );
    const restored = await assembleFile(transfer, chunks);
    const restoredBytes = new Uint8Array(await restored.arrayBuffer());

    expect(restored.type).toBe('text/plain;charset=utf-8');
    expect([...restoredBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await restored.text()).toBe(content);
  });

  it('converts common Japanese Shift_JIS text to UTF-8', async () => {
    const shiftJisKonnichiwa = Uint8Array.from([
      0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd,
    ]);
    const original = new File([shiftJisKonnichiwa], 'shift-jis.txt', {
      type: 'text/plain',
    });
    const transfer = await prepareFileTransfer(
      original,
      DEFAULT_TRANSFER_SETTINGS,
    );
    const chunks = new Map(
      transfer.packets.map((packet) => {
        const chunk = parseFileChunk(
          packet,
          DEFAULT_TRANSFER_SETTINGS.maxFileSize,
        );
        return [chunk.index, chunk.bytes];
      }),
    );
    const restored = await assembleFile(transfer, chunks);
    const restoredBytes = new Uint8Array(await restored.arrayBuffer());

    expect([...restoredBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(await restored.text()).toBe('こんにちは');
  });

  it('compresses repetitive data and restores the original bytes', async () => {
    const content = 'これは圧縮テストです。'.repeat(200);
    const original = new File([content], 'compressible.txt', {
      type: 'text/plain',
    });
    const transfer = await prepareFileTransfer(
      original,
      DEFAULT_TRANSFER_SETTINGS,
    );
    const chunks = new Map(
      transfer.packets.map((packet) => {
        const chunk = parseFileChunk(
          packet,
          DEFAULT_TRANSFER_SETTINGS.maxFileSize,
        );
        return [chunk.index, chunk.bytes];
      }),
    );
    const restored = await assembleFile(transfer, chunks);

    expect(transfer.compression).toBe('gzip');
    expect(transfer.transferSize).toBeLessThan(transfer.fileSize);
    expect(await restored.text()).toBe(content);
  });

  it('round-trips a compact missing chunk request', async () => {
    const transfer = await prepareFileTransfer(
      createTestFile(1600),
      DEFAULT_TRANSFER_SETTINGS,
    );
    const raw = createMissingChunkRequest(transfer, [0, 0]);
    const request = parseMissingChunkRequest(raw);

    expect(request.transferId).toBe(transfer.transferId);
    expect(request.totalChunks).toBe(transfer.totalChunks);
    expect(request.indices).toEqual([0]);
  });
});

describe('playback speed guidance', () => {
  it('recommends the observed stable unique-chunk rate', () => {
    expect(recommendPlaybackFps([0, 400, 800, 1200, 1600], 2.5)).toBe(2.75);
    expect(recommendPlaybackFps([0, 1000, 2000, 3000], 2.5)).toBe(1);
  });

  it('waits for enough samples and clamps manual values', () => {
    expect(recommendPlaybackFps([0, 500, 1000], 2.5)).toBeNull();
    expect(clampPlaybackFps(0.1)).toBe(0.75);
    expect(clampPlaybackFps(9)).toBe(4);
    expect(clampPlaybackFps(1.88)).toBe(2);
  });

  it('carries the current sender speed in a file packet', async () => {
    const transfer = await prepareFileTransfer(
      createTestFile(500),
      DEFAULT_TRANSFER_SETTINGS,
    );
    const firstPacket = transfer.packets[0];
    expect(firstPacket).toBeDefined();
    const chunk = parseFileChunk(
      withPlaybackFps(firstPacket ?? '', 3.25),
      DEFAULT_TRANSFER_SETTINGS.maxFileSize,
    );
    expect(chunk.senderFps).toBe(3.25);
  });
});
