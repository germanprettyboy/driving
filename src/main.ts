import { START_MAP, TITLE } from './config.ts';
import { CATALOG, GARAGE } from './data.ts';
import { Game } from './game.ts';
import { openMap } from './map/catalogue.ts';
import { GameRenderer } from './render/game-renderer.ts';
import { SpriteLibrary } from './render/sprites.ts';

declare global {
  interface Window {
    /** For the frame rate test and for poking around in the console. */
    game?: Game;
  }
}

async function start(): Promise<void> {
  document.title = TITLE;
  const host = document.querySelector<HTMLElement>('#game');
  if (!host) throw new Error('index.html has no #game element');
  const wanted = new URLSearchParams(location.search).get('map') ?? START_MAP;
  const renderer = new GameRenderer();
  const opening = openMap(wanted, CATALOG);
  const props = opening.then(({ map }) => new Set(map?.props.flatMap(({ kind }) => {
    const { sprite, canopy } = CATALOG.props[kind];
    return canopy ? [sprite, canopy] : [sprite];
  })));
  const [{ map, problems }, sprites] = await Promise.all([
    opening,
    SpriteLibrary.load(GARAGE, props),
    renderer.start(host),
  ]);
  if (problems.length > 0) console.warn(`Map "${wanted}" has problems:\n- ${problems.join('\n- ')}`);
  if (!map) throw new Error(`Map "${wanted}" cannot be used:\n${problems.join('\n')}`);
  const game = new Game(renderer, map, sprites);
  window.game = game;
  document.querySelector('.loading')?.remove();
  game.run();
}

start().catch((error: unknown) => {
  console.error(error);
  const note = document.createElement('pre');
  note.className = 'failure';
  note.textContent = `The game could not start.\n\n${error instanceof Error ? error.message : String(error)}`;
  document.body.replaceChildren(note);
});
