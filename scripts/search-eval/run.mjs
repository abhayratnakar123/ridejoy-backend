// Runs every case in cases.json against the smart search and prints a score.
//   node scripts/search-eval/run.mjs [apiBase]   (default: production)
import { readFileSync } from 'node:fs';

const base = process.argv[2] ?? 'https://api.ridejoy.com/api/v1';
const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url)));
const today = new Date().toISOString().slice(0, 10);

const checks = {
  openEnded: (r, v) => r.openEnded === v,
  kind: (r, v) => r.intent.kind === v,
  people: (r, v) => r.intent.people === v,
  horses: (r, v) => r.intent.horses === v,
  category: (r, v) => r.intent.category === v,
  horsesProvided: (r, v) => r.intent.horsesProvided === v,
  bigRig: (r, v) => r.intent.bigRig === v,
  highway: (r, v) => (r.highway ?? null) === v,
  near: (r, v) => (r.intent.near ?? null) === v,
  nearIncludes: (r, v) => (r.places?.near?.label ?? r.intent.near ?? '').includes(v),
  fromIncludes: (r, v) => (r.places?.from?.label ?? '').includes(v),
  toIncludes: (r, v) => (r.places?.to?.label ?? '').includes(v),
  states: (r, v) => v.every((s) => (r.states ?? []).includes(s)),
  themes: (r, v) => v.every((s) => (r.brief?.themes ?? []).includes(s)),
};

let pass = 0;
const fails = [];
for (const c of cases) {
  const res = await fetch(`${base}/traveler/smart-search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: c.text, today, ...(c.near ?? {}) }),
  });
  const body = await res.json();
  const r = body.data;
  if (!r?.intent) { fails.push({ id: c.id, bad: [`HTTP ${res.status}`], got: body }); await new Promise((ok) => setTimeout(ok, 3500)); continue; }
  const bad = Object.entries(c.expect)
    .filter(([k, v]) => !checks[k]?.(r, v))
    .map(([k, v]) => `${k}: wanted ${JSON.stringify(v)}`);
  if (bad.length === 0) pass++;
  else fails.push({ id: c.id, readBy: r.readBy, bad, got: { kind: r.intent.kind, near: r.places?.near?.label ?? r.intent.near, openEnded: r.openEnded, people: r.intent.people, horses: r.intent.horses, states: r.states, themes: r.brief?.themes, highway: r.highway } });
  await new Promise((ok) => setTimeout(ok, 3300)); // the search allows 20 a minute
}
console.log(`\nSmart search: ${pass}/${cases.length} passed (${Math.round((100 * pass) / cases.length)}%)\n`);
for (const f of fails) console.log(`✗ ${f.id} [${f.readBy}]\n   ${f.bad.join('; ')}\n   got ${JSON.stringify(f.got)}`);
