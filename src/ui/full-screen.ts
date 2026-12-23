interface KeyboardLock {
  lock?: (keys: string[]) => Promise<void>;
}

export function isFullScreen(): boolean {
  return document.fullscreenElement !== null;
}

/** Chrome lets the game keep Esc for its menu; other browsers leave full screen with it. */
export async function toggleFullScreen(): Promise<void> {
  if (isFullScreen()) {
    await document.exitFullscreen();
    return;
  }
  await document.documentElement.requestFullscreen();
  await (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(['Escape']);
}
