// Checks every map in maps/ and lists all problems. Usage: npm run check:maps
import { readdirSync } from 'node:fs';
import { loadProjectMap, ROOT } from './project.ts';

let broken = 0;
for (const entry of readdirSync(`${ROOT}maps`, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const id = entry.name;
  const { map, problems } = loadProjectMap(id);
  if (problems.length > 0) broken++;
  console.log(`${id}: ${problems.length === 0 ? 'ok' : `${problems.length} problem(s)`}`);
  if (map) {
    console.log(`  ${map.width}x${map.height} px, ${map.roads.length} roads, ${map.junctions.length} junctions, ` +
      `${map.buildings.length} buildings, ${map.props.length} props`);
  }
  for (const problem of problems) console.log(`  - ${problem}`);
}
process.exitCode = broken > 0 ? 1 : 0;
