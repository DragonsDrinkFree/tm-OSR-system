// Run: node osr/test/convert.test.mjs
// Converts every sample export in Reference/Foundry/dw-item-format and checks each produced
// document against tavern.json: known type, only declared fields, values of the right kind.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { convertPack, fixDoubled } from '../ui/convert.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, '..', 'tavern.json'), 'utf8'));
const samples = join(here, '..', '..', 'Reference', 'Foundry', 'dw-item-format');
const types = Object.fromEntries(manifest.documentTypes.map((t) => [`osr.${t.name}`, t]));
const problems = [];

function check(fields, data, path) {
  const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
  for (const [k, v] of Object.entries(data)) {
    const f = byKey[k];
    if (!f) { problems.push(`${path}.${k}: not a declared field`); continue; }
    const bad = (why) => problems.push(`${path}.${k}: ${why}`);
    switch (f.type) {
      case 'number': if (typeof v !== 'number' || (f.integer && !Number.isInteger(v)) || (f.min != null && v < f.min) || (f.max != null && v > f.max)) bad(`bad number ${v}`); break;
      case 'text': if (typeof v !== 'string' || (f.max && v.length > f.max)) bad(`bad text (${String(v).length} > ${f.max})`); break;
      case 'markdown': if (typeof v !== 'string') bad('not a string'); break;
      case 'boolean': if (typeof v !== 'boolean') bad('not a boolean'); break;
      case 'select': if (!f.options.some((o) => o.value === v)) bad(`not an option: ${v}`); break;
      case 'tags': if (!Array.isArray(v) || (f.options && v.some((x) => !f.options.some((o) => o.value === x)))) bad(`bad tags ${JSON.stringify(v)}`); break;
      case 'numbers': if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || (f.min != null && x < f.min) || (f.max != null && x > f.max))) bad('bad numbers'); break;
      case 'resource': if (typeof v !== 'object' || typeof v.value !== 'number') bad('bad resource'); break;
      case 'group': check(f.fields, v, `${path}.${k}`); break;
      case 'list': if (!Array.isArray(v)) bad('not a list'); else v.forEach((row, i) => check(f.fields, row, `${path}.${k}[${i}]`)); break;
      default: break;
    }
  }
}

let docs = 0;
for (const file of readdirSync(samples).filter((f) => f.endsWith('.json'))) {
  const json = JSON.parse(readFileSync(join(samples, file), 'utf8'));
  const { docs: out, skipped, notes } = convertPack(json);
  console.log(`${file}: ${out.length} documents, ${skipped.length} skipped${notes.length ? `, notes: ${notes.length}` : ''}`);
  for (const s of skipped.slice(0, 3)) console.log(`   skipped: ${s}`);
  for (const d of out) {
    docs++;
    const t = types[d.type];
    if (!t) { problems.push(`${d.name}: unknown type ${d.type}`); continue; }
    check(t.fields, d.data, `${d.type} "${d.name}"`);
    for (const c of d.children ?? []) {
      const ct = types[c.type];
      if (!ct) problems.push(`${c.name}: unknown child type ${c.type}`);
      else check(ct.fields, c.data, `${c.type} "${c.name}"`);
    }
  }
}

// The doubled-character repair.
const r = fixDoubled('55′′ ttaallll tthhiicckkeettss');
if (!r.fixed || !r.text.startsWith('5′ tall thickets')) problems.push(`fixDoubled gave "${r.text}"`);
if (fixDoubled('A perfectly normal sentence here.').fixed) problems.push('fixDoubled changed normal text');

console.log(`${docs} documents checked.`);
if (problems.length) { console.log(`${problems.length} problems:`); for (const p of problems.slice(0, 40)) console.log(' ', p); process.exit(1); }
console.log('OK');
