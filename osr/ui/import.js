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
    const summary = (Object.entries(c).map(([t, n]) => `${n} ${t.replace('osr.', '')}`).join(', ') || 'nothing') + (p.folders?.length ? `, ${p.folders.length} folders` : '');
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

// TavernMoot lets a page make about 20 calls a second, and there is no batched create, so documents
// are made one at a time at a steady pace, retrying with a wait when the limit is hit anyway.
const GAP_MS = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function paced(fn) {
  for (let attempt = 0; ; attempt++) {
    try { const out = await fn(); await sleep(GAP_MS); return out; }
    catch (e) {
      const msg = String(e?.message || e);
      if (attempt < 8 && /too many|rate|limit/i.test(msg)) { await sleep(500 * 2 ** Math.min(attempt, 4)); continue; }
      throw e;
    }
  }
}

$('run').addEventListener('click', async () => {
  const count = (p) => p.docs.reduce((m, d) => m + 1 + (d.children?.length || 0), 0);
  const total = plan.reduce((n, p) => n + count(p), 0);
  const skipExisting = $('skip').checked;
  const mins = Math.max(1, Math.round((total * GAP_MS) / 60000));
  if (!(await tavern.ui.confirm(`Import **${total}** documents? This takes about ${mins} minute${mins === 1 ? '' : 's'}.`, { ok: 'Import' }))) return;
  $('run').disabled = true; $('preview').disabled = true;
  $('progress').hidden = false; $('progress').max = total; $('progress').value = 0;
  const failures = [];
  const skippedExisting = [];
  const have = new Set();
  const folderIndex = new Map(); // `${parentId}|${name}` -> id, for folders that already exist
  if (skipExisting) {
    for (const type of new Set(plan.flatMap((p) => p.docs.map((d) => d.type)))) {
      try { for (const d of await tavern.documents.list({ type })) have.add(`${type}|${d.name}`); } catch (e) { /* nothing to compare with */ }
    }
  }
  const useFolders = $('folders').checked;
  const wrap = $('wrap').checked;
  const notes = [];
  if (useFolders) {
    try { for (const f of await tavern.documents.list({ type: 'core.folder' })) folderIndex.set(`${f.parentId}|${f.name}`, f.id); } catch (e) { /* none to reuse */ }
  }
  /** A folder named `name` inside `parentId` (reused when it already exists), or null if folders can't be made. */
  const ensureFolder = async (name, parentId, category) => {
    const key = `${parentId}|${name}`;
    if (folderIndex.has(key)) return folderIndex.get(key);
    const id = await paced(() => tavern.documents.create({ type: 'core.folder', name: name.slice(0, 100), parentId: parentId || undefined, data: { category } }));
    folderIndex.set(key, id);
    return id;
  };
  let done = 0;
  for (const p of plan) {
    // Folders first: a folder named for the pack, then the export's folders inside it, in order.
    let root = null;
    const mapped = new Map();
    let foldersWork = useFolders;
    const category = p.docs.some((d) => /^osr\.(creature|vehicle|character)$/.test(d.type)) ? 'actor' : 'item';
    if (foldersWork) {
      try {
        if (wrap && p.label) root = await ensureFolder(p.label, null, category);
        for (const f of p.folders || []) mapped.set(f.id, await ensureFolder(f.name, f.parent ? mapped.get(f.parent) : root, category));
      } catch (e) {
        foldersWork = false;
        notes.push(`${p.file}: folders could not be made (${e.message || e}); its documents were created at the top.`);
      }
    }
    for (const d of p.docs) {
      const name = d.name.slice(0, 100);
      if (skipExisting && have.has(`${d.type}|${name}`)) { skippedExisting.push(name); done += 1 + (d.children?.length || 0); $('progress').value = done; continue; }
      const parentId = foldersWork ? (d.folder ? mapped.get(d.folder) : root) : null;
      try {
        const id = await paced(() => tavern.documents.create({ type: d.type, name, data: d.data, ...(parentId ? { parentId } : {}) }));
        have.add(`${d.type}|${name}`);
        for (const c of d.children || []) {
          try { await paced(() => tavern.documents.create({ type: c.type, name: c.name.slice(0, 100), data: c.data, parentId: id })); }
          catch (e) { failures.push(`${d.name} / ${c.name}: ${e.message || e}`); }
          $('progress').value = ++done;
          say(`Imported ${done} of ${total}…`);
        }
      } catch (e) { failures.push(`${d.name}: ${e.message || e}`); }
      $('progress').value = ++done;
      say(`Imported ${done} of ${total}…`);
    }
  }
  $('progress').hidden = true; $('preview').disabled = false;
  show([...notes, ...(skippedExisting.length ? [`${skippedExisting.length} skipped because a document with the same type and name already exists.`] : []), ...failures]);
  say(failures.length ? `Finished with ${failures.length} problems.` : `Finished: ${total - skippedExisting.length - failures.length} created, ${skippedExisting.length} skipped.`);
});
