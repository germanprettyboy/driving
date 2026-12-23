/** Working title. Shown on the title screen and in the browser tab; change it only here. */
export const TITLE = 'Fahrerflucht';

/** Folder in maps/, or `munich` for the city, that opens when the address names no other. */
export const START_MAP = 'munich';

/** Where the player begins in the city, in px from its corner and radians: a broad street north of the old town, heading for it. */
export const CITY_START = { vehicle: 'aal', x: 366306, y: 297587, angle: 1.874 };

/** Whose data the city is made of. The licence (ODbL) asks for these names wherever the map is shown. */
export const CITY_CREDIT = 'map data (c) OpenStreetMap contributors, Overture Maps Foundation';

/** Length of one simulation step in seconds. */
export const STEP = 1 / 60;

/** Smallest picture of the world the game is designed for, in art pixels. */
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;

/** HUD and menus use a coarser grid of their own, so that letters stay readable. */
export const UI_WIDTH = 480;
export const UI_HEIGHT = 270;

/** The view may grow by this much to fill the window before black bars appear. */
export const VIEW_GROWTH = 1.15;
