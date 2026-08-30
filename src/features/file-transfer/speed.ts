export const MIN_PLAYBACK_FPS = 0.75;
export const MAX_PLAYBACK_FPS = 4;
export const PLAYBACK_FPS_STEP = 0.25;

export function recommendPlaybackFps(
  uniqueChunkTimes: readonly number[],
  senderFps: number | null,
): number | null {
  if (uniqueChunkTimes.length < 4) return null;
  const firstTime = uniqueChunkTimes[0];
  const lastTime = uniqueChunkTimes.at(-1);
  if (firstTime === undefined || lastTime === undefined) return null;
  const elapsedSeconds = (lastTime - firstTime) / 1000;
  if (elapsedSeconds < 1) return null;
  const observedFps = (uniqueChunkTimes.length - 1) / elapsedSeconds;
  if (senderFps !== null) {
    if (observedFps >= senderFps * 0.9)
      return clampPlaybackFps(senderFps + PLAYBACK_FPS_STEP);
    if (observedFps >= senderFps * 0.7) return clampPlaybackFps(senderFps);
  }
  const conservativeFps =
    Math.floor(observedFps / PLAYBACK_FPS_STEP) * PLAYBACK_FPS_STEP;
  return clampPlaybackFps(conservativeFps);
}

export function clampPlaybackFps(value: number): number {
  const stepped = Math.round(value / PLAYBACK_FPS_STEP) * PLAYBACK_FPS_STEP;
  return Math.min(MAX_PLAYBACK_FPS, Math.max(MIN_PLAYBACK_FPS, stepped));
}
