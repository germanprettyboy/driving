interface KeyboardLock {
  lock?: (keys: string[]) => Promise<void>;
}

/** Phones by Apple have none, and pages within pages may not be allowed to. */
export function hasFullScreen(): boolean {
  return document.fullscreenEnabled === true;
}

export function isFullScreen(): boolean {
  return Boolean(document.fullscreenElement);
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
