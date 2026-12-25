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

/** The HUD has at least so many pixels along the shorter side of a screen for fingers. */
const SMALL_UI = 256;

/**
 * Picks the largest whole-number scale, then shows slightly more world instead of black bars. `filled` never leaves a bar
 * and rather shows less of the world, for small screens. Those may stand upright.
 */
export function fitView(windowWidth: number, windowHeight: number, filled = false): View {
  if (filled) {
    const [long, short] = [Math.max(windowWidth, windowHeight), Math.min(windowWidth, windowHeight)];
    const scale = Math.max(1, Math.ceil(Math.max(long / (VIEW_WIDTH * VIEW_GROWTH), short / (VIEW_HEIGHT * VIEW_GROWTH))));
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

/** Whether somebody plays with fingers. */
export function hasTouch(): boolean {
  return touchPad()?.classList.contains('on') === true;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How much of a picture is covered on every side. */
export type Covered = Box;

export const NOTHING_COVERED: Covered = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * What controls that lie over a picture leave of it: the column between those in the lower corners, or, on a phone held upright, the band between them and the row above.
 * The larger one counts. The result says how much is taken away on every side.
 */
export function freeOf(width: number, height: number, controls: readonly Box[]): Covered {
  if (controls.length === 0) return NOTHING_COVERED;
  const isHigh = ({ top, bottom }: Box): boolean => top + bottom < height;
  const [above, below] = [controls.filter(isHigh), controls.filter((box) => !isHigh(box))];
  const row = Math.max(0, ...above.map(({ bottom }) => bottom));
  const left = Math.max(0, ...below.filter((box) => box.left + box.right < width).map((box) => box.right));
  const right = Math.min(width, ...below.filter((box) => box.left + box.right >= width).map((box) => box.left));
  const top = above.some((box) => box.right > left && box.left < right) ? row : 0;
  const low = Math.min(height, ...below.map((box) => box.top));
  if (Math.min(right - left, height - top) >= Math.min(width, low - row)) return { left, top, right: width - right, bottom: 0 };
  return { left: 0, top: row, right: 0, bottom: height - low };
}

/** The controls for driving in pixels of a picture, wherever they are. They have a place even while a menu hides them. */
function controlsOn({ scale, left, top }: View): Box[] {
  if (!hasTouch()) return [];
  const ratio = window.devicePixelRatio;
  return [...(touchPad()?.querySelectorAll('.drive > *') ?? [])].map((element) => {
    const box = element.getBoundingClientRect();
    return { left: (box.left * ratio - left) / scale, top: (box.top * ratio - top) / scale, right: (box.right * ratio - left) / scale, bottom: (box.bottom * ratio - top) / scale };
  });
}

/** How much of the picture the controls for fingers cover on every side. The car stays in what they leave free. */
export function coveredBy(view: View): Covered {
  return freeOf(view.width, view.height, controlsOn(view));
}

/** Parts of the picture that the HUD leaves free, in its own pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Height of the controls in the lower left corner. */
  corner: number;
  /** Height of the row of buttons along the upper edge. */
  row: number;
}

export function insetsOf(view: View): Insets {
  const { scale, width, height } = view;
  const pad = touchPad();
  const style = pad && getComputedStyle(pad);
  const size = (css: string | undefined): number => Math.ceil(((parseFloat(css ?? '') || 0) * window.devicePixelRatio) / scale);
  const [top, right, bottom, left] = [size(style?.paddingTop), size(style?.paddingRight), size(style?.paddingBottom), size(style?.paddingLeft)];
  const controls = controlsOn(view);
  const corner = Math.min(height - bottom, ...controls.filter((box) => box.top + box.bottom > height && box.left + box.right < width).map((box) => box.top));
  const row = Math.max(top, ...controls.filter((box) => box.top + box.bottom < height).map((box) => box.bottom));
  return { top, right, bottom, left, corner: Math.ceil(height - bottom - corner), row: Math.ceil(row - top) };
}

/**
 * Lays the coarser grid of HUD and menus over the same picture. `ratio` is given where somebody plays with fingers: the pixels of the device per CSS pixel.
 * There the entries of a menu must be large enough to be hit, however narrow the screen is.
 */
export function fitUi(view: View, ratio = 0): View {
  const width = view.width * view.scale;
  const height = view.height * view.scale;
  const fits = ratio > 0 ? Math.min(Math.floor(Math.min(width, height) / SMALL_UI), Math.ceil(ratio * 1.5)) : Math.min(Math.floor(width / UI_WIDTH), Math.floor(height / UI_HEIGHT));
  const scale = Math.max(1, fits);
  return { scale, width: Math.floor(width / scale), height: Math.floor(height / scale), left: view.left, top: view.top };
}
