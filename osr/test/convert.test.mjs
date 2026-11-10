// Run: node osr/test/convert.test.mjs
// Converts every sample export in Reference/Foundry/dw-item-format and checks each produced
// document against tavern.json: known type, only declared fields, values of the right kind.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { convertPack, fixDoubled, foundryEmbeds, htmlToMarkdown } from '../ui/convert.mjs';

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
// Foundry inline text as embeds.
const fe = [
  ['[[/r 1d6+1]]', '@roll[1d6+1]'],
  ['[[/roll 2d6 # flavour]]{Reaction}', '@roll[2d6]{Reaction}'],
  ['deals [[1d4]] damage', 'deals @roll[1d4] damage'],
  ['see @UUID[Compendium.x.Item.abc]{Fireball} and @UUID[Actor.y]', 'see Fireball and '],
  ['@attack[melee]', '@attack[melee]'],
  ['@attack[mode:ranged;label:Longbow Shot]', '@attack[ranged]{Longbow Shot}'],
  ['@attack[]', '@attack'],
  ['@damage[formula:2d6+@level;type:fire]', '@damage[2d6+@level](type: "fire")'],
  ['@heal[formula:1d8+@casterlevel]', '@heal[1d8+@casterlevel]'],
  ['@save[spell]', '@save[spell]'],
  ['@save[hold;formula:2]', '@save[hold](bonus: "2")'],
  ['@damage[type:fire]', '@damage[type:fire]'],
  ['mail me a@b.com', 'mail me a@b.com'],
];
for (const [from, want] of fe) if (foundryEmbeds(from) !== want) problems.push(`foundryEmbeds(${from}): ${foundryEmbeds(from)}, want ${want}`);
if (htmlToMarkdown('<p>Roll [[/r 1d6]] or <strong>save</strong> @save[breath]</p>') !== 'Roll @roll[1d6] or **save** @save[breath]') problems.push('htmlToMarkdown embeds');

if (problems.length) { console.log(`${problems.length} problems:`); for (const p of problems.slice(0, 40)) console.log(' ', p); process.exit(1); }
console.log('OK');
