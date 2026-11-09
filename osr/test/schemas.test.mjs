// Run: node osr/test/schemas.test.mjs
// Fails when ui/schemas.mjs (generated) no longer matches tavern.json: run `python tools/gen-schemas.py`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SCHEMAS } from '../ui/schemas.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, '..', 'tavern.json'), 'utf8'));
const problems = [];
for (const t of manifest.documentTypes) {
  const s = SCHEMAS[`osr.${t.name}`];
  if (!s) { problems.push(`osr.${t.name}: missing from schemas.mjs`); continue; }
  if (JSON.stringify(s.fields) !== JSON.stringify(t.fields)) problems.push(`osr.${t.name}: fields differ`);
  if (JSON.stringify(s.layout) !== JSON.stringify(t.layout)) problems.push(`osr.${t.name}: layout differs`);
}
// Every type has a sheet page that can draw it.
const covered = new Set(manifest.ui.filter((u) => u.kind === 'sheet').flatMap((u) => u.types));
for (const t of manifest.documentTypes) if (!covered.has(`osr.${t.name}`)) problems.push(`osr.${t.name}: no sheet page`);
if (problems.length) { console.log(problems.join('\n')); process.exit(1); }
console.log(`OK: ${manifest.documentTypes.length} types match, all have sheets`);
