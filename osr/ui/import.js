// The Foundry import widget: read exported compendium JSON, convert it (convert.mjs), show what will
// come in, then create the documents. Ability children are created held by their class/ancestry.
import { convertPack } from './convert.mjs';

const $ = (id) => document.getElementById(id);
let plan = []; // [{ file, docs, skipped, notes }]

const say = (t) => { $('status').textContent = t; };
const readFile = (f) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result));
  r.onerror = () => rej(r.error);
  r.readAsText(f);
});

async function gather() {
  const sources = [];
  for (const f of $('files').files) sources.push({ name: f.name, text: await readFile(f) });
  if ($('paste').value.trim()) sources.push({ name: 'pasted export', text: $('paste').value });
  let lang;
  const lf = $('lang').files[0];
  if (lf) lang = JSON.parse(await readFile(lf));
  const out = [];
  for (const s of sources) {
    try { out.push({ file: s.name, ...convertPack(JSON.parse(s.text), { lang }) }); }
    catch (e) { out.push({ file: s.name, docs: [], skipped: [`Could not read: ${e.message}`], notes: [] }); }
  }
  return out;
}

function count(docs) {
  const by = {};
  for (const d of docs) {
    by[d.type] = (by[d.type] || 0) + 1;
    for (const c of d.children || []) by[c.type] = (by[c.type] || 0) + 1;
  }
  return by;
}

function show(extra = []) {
  const items = [];
  const problems = [];
  for (const p of plan) {
    const c = count(p.docs);
    const summary = Object.entries(c).map(([t, n]) => `${n} ${t.replace('osr.', '')}`).join(', ') || 'nothing';
    items.push(`${p.file}: ${summary}`);
    for (const n of p.notes) problems.push(n);
    for (const s of p.skipped) problems.push(`${p.file}: ${s}`);
  }
  $('summary').replaceChildren(...items.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  const all = [...problems, ...extra];
  $('problems-box').hidden = all.length === 0;
  $('problems-title').textContent = `${all.length} notes and problems`;
  $('problems').replaceChildren(...all.slice(0, 200).map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  $('run').disabled = !plan.some((p) => p.docs.length);
}

$('preview').addEventListener('click', async () => {
  say('Reading…');
  try { plan = await gather(); show(); say(plan.length ? '' : 'Choose a file or paste an export first.'); }
  catch (e) { say(String(e.message || e)); }
});

$('run').addEventListener('click', async () => {
  const total = plan.reduce((n, p) => n + p.docs.reduce((m, d) => m + 1 + (d.children?.length || 0), 0), 0);
  if (!(await tavern.ui.confirm(`Import **${total}** documents?`, { ok: 'Import' }))) return;
  $('run').disabled = true; $('preview').disabled = true;
  $('progress').hidden = false; $('progress').max = total; $('progress').value = 0;
  const failures = [];
  let done = 0;
  for (const p of plan) {
    for (const d of p.docs) {
      try {
        const id = await tavern.documents.create({ type: d.type, name: d.name.slice(0, 100), data: d.data });
        for (const c of d.children || []) {
          try { await tavern.documents.create({ type: c.type, name: c.name.slice(0, 100), data: c.data, parentId: id }); }
          catch (e) { failures.push(`${d.name} / ${c.name}: ${e.message || e}`); }
          $('progress').value = ++done;
        }
      } catch (e) { failures.push(`${d.name}: ${e.message || e}`); }
      $('progress').value = ++done;
    }
  }
  $('progress').hidden = true; $('preview').disabled = false;
  show(failures);
  say(failures.length ? `Imported with ${failures.length} problems.` : `Imported ${total} documents.`);
});
