import { UI_HEIGHT, UI_WIDTH, VIEW_GROWTH, VIEW_HEIGHT, VIEW_WIDTH } from '../config.ts';

/** How the low-resolution picture sits in the window. Sizes on screen are in real device pixels. */
export interface View {
  /** Whole number of device pixels per art pixel. */
  scale: number;
  /** Visible area in art pixels. */
  width: number;
  height: number;
  /** Top left corner of the picture; anything around it stays black. */
  left: number;
  top: number;
}

/**
 * Picks the largest whole-number scale, then shows slightly more world instead of black bars. `filled` never leaves a bar
 * and rather shows less of the world, for small screens.
 */
export function fitView(windowWidth: number, windowHeight: number, filled = false): View {
  if (filled) {
    const scale = Math.max(1, Math.ceil(Math.max(windowWidth / (VIEW_WIDTH * VIEW_GROWTH), windowHeight / (VIEW_HEIGHT * VIEW_GROWTH))));
    const [width, height] = [Math.ceil(windowWidth / scale), Math.ceil(windowHeight / scale)];
    return { scale, width, height, left: Math.floor((windowWidth - width * scale) / 2), top: Math.floor((windowHeight - height * scale) / 2) };
  }
  const scale = Math.max(1, Math.min(Math.floor(windowWidth / VIEW_WIDTH), Math.floor(windowHeight / VIEW_HEIGHT)));
  const width = Math.min(Math.floor(windowWidth / scale), Math.round(VIEW_WIDTH * VIEW_GROWTH));
  const height = Math.min(Math.floor(windowHeight / scale), Math.round(VIEW_HEIGHT * VIEW_GROWTH));
  return {
    scale,
    width,
    height,
    left: Math.floor((windowWidth - width * scale) / 2),
    top: Math.floor((windowHeight - height * scale) / 2),
  };
}

/** What the page itself lays over the picture, see tools/page: its controls for fingers, which keep clear of the edges of a phone. */
export function touchPad(): HTMLElement | null {
  return document.getElementById('pad');
}

/** Parts of the picture that the HUD leaves free, in its own pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Height of the steering pad in the lower left corner. */
  wheel: number;
  /** Height of the row of buttons along the upper edge. */
  row: number;
}

export function insetsOf({ scale }: View): Insets {
  const pad = touchPad();
  const style = pad && getComputedStyle(pad);
  const size = (css: string | undefined): number => Math.ceil(((parseFloat(css ?? '') || 0) * window.devicePixelRatio) / scale);
  return {
    top: size(style?.paddingTop),
    right: size(style?.paddingRight),
    bottom: size(style?.paddingBottom),
    left: size(style?.paddingLeft),
    wheel: pad?.classList.contains('on') ? size('116') : 0,
    row: pad?.classList.contains('on') ? size('56') : 0,
  };
}

/** Lays the coarser grid of HUD and menus over the same picture. */
export function fitUi(view: View): View {
  const width = view.width * view.scale;
  const height = view.height * view.scale;
  const scale = Math.max(1, Math.min(Math.floor(width / UI_WIDTH), Math.floor(height / UI_HEIGHT)));
  return { scale, width: Math.floor(width / scale), height: Math.floor(height / scale), left: view.left, top: view.top };
}
