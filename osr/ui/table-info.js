// A table as a page shows it for a roll-or-choose step: its name, formula and document lines (named,
// with their counts). Campaign tables by id; archived ones by link, where a plain id in a line is
// an entry of the same archive (as core finds it, TM F49). Used by the Character Builder and the
// character sheet's level-up panel.
import { archiveLink } from '../shared/builder.js';

/** `{ name, formula, choices: [{ link, name, count }] }`, or `{ error }` when it can't be read. */
export async function readTableInfo(ref) {
  try {
    const a = archiveLink(ref);
    const doc = a ? await tavern.archives.get(a) : await tavern.documents.get(ref);
    if (!doc || doc.type !== 'core.table') return { error: "can't be read" };
    const full = (l) => (a && !archiveLink(l) ? `archive:${a.archive}/${l}` : l);
    const rows = (doc.data?.rows ?? []).filter((r) => r.type === 'document' && r.link);
    const counts = Object.fromEntries(rows.map((r) => [full(r.link), r.count ?? null]));
    const links = [...new Set(rows.map((r) => full(r.link)))];
    const named = {};
    const plain = links.filter((l) => !archiveLink(l));
    for (let i = 0; i < plain.length; i += 100) (await tavern.documents.getMany(plain.slice(i, i + 100))).forEach((d, j) => { named[plain[i + j]] = d?.name ?? ''; });
    const archived = links.filter((l) => archiveLink(l));
    for (let i = 0; i < archived.length; i += 100) {
      const part = archived.slice(i, i + 100);
      (await tavern.archives.getMany(part.map(archiveLink)).catch(() => [])).forEach((d, j) => { named[part[j]] = d?.name ?? ''; });
    }
    return { name: doc.name, formula: doc.data?.formula ?? '', choices: links.map((link) => ({ link, name: named[link] || '(unnamed)', count: counts[link] })) };
  } catch { return { error: "can't be read" }; }
}
