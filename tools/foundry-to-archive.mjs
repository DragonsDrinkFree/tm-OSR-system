// Builds a local content module (archives, with the export's folders) from exported Foundry
// compendium files. The module is yours: it holds content you own, so it stays out of this repo.
//
//   node tools/foundry-to-archive.mjs --out osr-content [--lang en.json] [--id osr-content]
//        [--name "My content"] pack1.json pack2.json ...
//
// Then in Tavern Moot: Library > Load package folder > pick the output folder, and enable it in the
// campaign. Each pack becomes an archive (Archives tool), with folders as in the export.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { convertPack, buildArchiveFile } from '../osr/ui/convert.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); if (i < 0) return fallback; const v = args[i + 1]; args.splice(i, 2); return v; };
const out = opt('out', 'osr-content');
const langPath = opt('lang');
const id = opt('id', 'osr-content');
const name = opt('name', 'OSR content');
const files = args;
if (!files.length) { console.error('Give at least one exported pack file.'); process.exit(2); }
if (!/^[a-z][a-z0-9-]{1,63}$/.test(id)) { console.error('--id must be lowercase letters, digits and dashes.'); process.exit(2); }
const lang = langPath ? JSON.parse(readFileSync(langPath, 'utf8')) : undefined;

mkdirSync(join(out, 'archives'), { recursive: true });
const archives = [];
const seen = new Set();
for (const file of files) {
  const json = JSON.parse(readFileSync(file, 'utf8'));
  const pack = convertPack(json, { lang });
  if (!pack.docs.length) { console.log(`${basename(file)}: nothing to import (${pack.skipped[0] ?? 'empty'})`); continue; }
  const label = pack.label || basename(file, '.json');
  let aid = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28) || 'pack';
  while (seen.has(aid)) aid += '-2';
  seen.add(aid);
  const archive = buildArchiveFile(pack, { prefix: aid.slice(0, 20), name: label });
  const text = JSON.stringify(archive);
  writeFileSync(join(out, 'archives', `${aid}.json`), text);
  archives.push({ id: aid, name: label.slice(0, 100), entries: `archives/${aid}.json`, access: 'everyone' });
  console.log(`${basename(file)} -> archives/${aid}.json: ${pack.docs.length} documents, ${pack.folders.length} folders, ${(text.length / 1024).toFixed(0)} KB${pack.notes.length ? ` (${pack.notes.join(' ')})` : ''}`);
}
const manifest = {
  format: 1, id, kind: 'module', name, version: '0.1.0', systems: ['osr'],
  description: 'Archives converted from Foundry compendium exports by tools/foundry-to-archive.mjs.',
  authors: ['You'], archives,
};
writeFileSync(join(out, 'tavern.json'), JSON.stringify(manifest, null, 2));
console.log(`Wrote ${join(out, 'tavern.json')} with ${archives.length} archives.`);
