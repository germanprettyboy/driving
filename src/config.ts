/** Working title. Shown on the title screen and in the browser tab; change it only here. */
export const TITLE = 'Fahrerflucht';

/** Folder in maps/, or one of `CITIES`, that opens when neither the address nor the player names another. */
export const START_MAP = 'munich';

/**
 * Real cities, made by tools/munich into public/<id>. `start` is where the player begins, in px from the corner of the area and radians:
 * a broad street heading for the old town. `survey` is the office that measured houses, heights, trees and ground there, in the words of its licence, `more` whoever else gave data for that city alone.
 */
export const CITIES: Readonly<Record<string, { name: string; survey: string; more?: string; start: { vehicle: string; x: number; y: number; angle: number } }>> = {
  munich: { name: 'Munich', survey: 'Bayerische Vermessungsverwaltung - www.geodaten.bayern.de (CC BY 4.0)', more: 'streets, parking, cycle tracks: Landeshauptstadt München (dl-de/by-2-0)', start: { vehicle: 'aal', x: 366306, y: 297587, angle: 1.874 } },
  heidelberg: { name: 'Heidelberg', survey: 'LGL-BW (2026), dl-de/by-2-0, www.lgl-bw.de', start: { vehicle: 'aal', x: 219468, y: 200511, angle: -0.217 } },
};
/** This file holds the pictures of the things in all cities. */
export const CITY_ART = 'munich/art.bin';

/** Whose data the cities are made of, besides the survey of each one. The licences ask for these names wherever the map is shown. */
export const CITY_CREDIT = '(c) OpenStreetMap contributors (ODbL), Overture Maps';
const TIMETABLE_CREDIT = 'timetables: DELFI e.V., GTFS.de; weather: Deutscher Wetterdienst (CC BY 4.0)';

/** Everybody who has to be named for a city, line by line. */
export function creditsOf(id: string): string[] {
  const { survey, more } = CITIES[id] ?? {};
  return [CITY_CREDIT, ...(survey ? [`${survey}, changed`] : []), ...(more ? [`${more}, changed`] : []), TIMETABLE_CREDIT];
}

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
