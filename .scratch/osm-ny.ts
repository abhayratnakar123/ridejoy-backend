import { OverpassClient } from '../src/sync/osm/overpass.client';
import { pickFairgrounds } from '../src/sync/osm/fairground-helpers';
(async () => {
  const t = Date.now();
  try {
    const els = await new OverpassClient().fetchFairgroundsInState('NY');
    const picked = pickFairgrounds(els);
    console.log('elements', els.length, 'picked', picked.length, 'in', Math.round((Date.now() - t) / 1000), 's');
    console.log(picked.slice(0, 8).map((p) => `${p.osmId} ${p.name} (${p.lat.toFixed(3)},${p.lng.toFixed(3)}) ${p.city ?? ''}`).join('\n'));
  } catch (e) { console.log('FAILED after', Math.round((Date.now() - t) / 1000), 's:', (e as Error).message); }
})();

