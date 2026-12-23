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

/** Picks the largest whole-number scale, then shows slightly more world instead of black bars. */
export function fitView(windowWidth: number, windowHeight: number): View {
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

/** Lays the coarser grid of HUD and menus over the same picture. */
export function fitUi(view: View): View {
  const width = view.width * view.scale;
  const height = view.height * view.scale;
  const scale = Math.max(1, Math.min(Math.floor(width / UI_WIDTH), Math.floor(height / UI_HEIGHT)));
  return { scale, width: Math.floor(width / scale), height: Math.floor(height / scale), left: view.left, top: view.top };
}
