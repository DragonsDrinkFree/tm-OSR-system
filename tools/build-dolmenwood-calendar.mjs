// Build the Dolmenwood calendar preset and its weather tables (roadmap G4, G7).
//
// Run: node tools/build-dolmenwood-calendar.mjs
//
// Reads the calendar as the calendar editor exported it
// (Reference/DevelPlan/Dolmenwood Conversion/dolmenwood.calendar.json). The seasons' and unseasons'
// weather tables are written in their descriptions ("Weather (2d6, once a day):" and a line per
// result, flags in brackets). It writes:
//   osr/archives/dolmenwood.json   the "Dolmenwood" archive: a Weather folder with a 2d6 table per
//                                  season and unseason, each line tagged from its flags
//   osr/calendars/dolmenwood.json  the calendar, each season and unseason naming its table, the
//                                  tables taken out of the descriptions (they're on the tables now)
// Colliggwyld and Chame use the season's table, so they name none.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(root, 'Reference/DevelPlan/Dolmenwood Conversion/dolmenwood.calendar.json');
const ARCHIVE_OUT = join(root, 'osr/archives/dolmenwood.json');
const CALENDAR_OUT = join(root, 'osr/calendars/dolmenwood.json');

// The manifest's archive id: core names it pkg.osr.<id>, and links into it are archive:<that>/<entry>.
const ARCHIVE_ID = 'pkg.osr.dolmenwood';

// The book's flags, as tags (what OSR's rules read) and as words on the line.
const FLAGS = {
  I: { tag: 'impeded', text: 'Travel impeded: −2 Travel Points.' },
  V: { tag: 'poor-visibility', text: 'Poor visibility: encounter distance halved, +1-in-6 to get lost.' },
  W: { tag: 'wet', text: 'Wet conditions: campfires are difficult to light.' },
};

const WEATHER_BLOCK = /\n*Weather \(2d6, once a day\):\n([\s\S]*?)\nEffects \(optional\):[^\n]*/;

/** The table written in a description, or null: `[{ roll, text, flags }]`. */
function tableIn(description) {
  const m = WEATHER_BLOCK.exec(description ?? '');
  if (!m) return null;
  const rows = m[1].split('\n').map((line) => {
    const r = /^(\d+):\s*(.+?)(?:\s*\(([IVW]+)\))?\s*$/.exec(line.trim());
    if (!r) throw new Error(`Can't read the weather line "${line}"`);
    return { roll: Number(r[1]), text: r[2], flags: [...(r[3] ?? '')] };
  });
  const rolls = rows.map((r) => r.roll).join(',');
  if (rolls !== '2,3,4,5,6,7,8,9,10,11,12') throw new Error(`A 2d6 table runs 2 to 12, not ${rolls}`);
  return rows;
}

/** The description without its table. */
const withoutTable = (description) => description.replace(WEATHER_BLOCK, '').trim();

const cal = JSON.parse(readFileSync(SOURCE, 'utf8'));

const FOLDER_ID = 'dw-folder-weather';
const entries = [{ id: FOLDER_ID, type: 'core.folder', name: 'Weather', parentId: null, sort: 0, data: {}, flags: {} }];

function addTable(owner, kind) {
  const rows = tableIn(owner.description);
  if (!rows) return;
  const id = `dw-weather-${owner.id}`;
  entries.push({
    id,
    type: 'core.table',
    name: `Weather — ${owner.name}`,
    parentId: FOLDER_ID,
    sort: entries.length,
    data: {
      kind: 'basic',
      formula: '2d6',
      visibility: 'roller',
      viewersSee: true,
      viewersRoll: true,
      rows: rows.map((r) => ({
        id: `r${r.roll}`,
        min: r.roll,
        max: r.roll,
        type: 'text',
        text: r.text,
        details: r.flags.map((f) => FLAGS[f].text).join('\n\n'),
        ...(r.flags.length ? { tags: r.flags.map((f) => FLAGS[f].tag) } : {}),
      })),
    },
    flags: {},
  });
  owner.weather = `archive:${ARCHIVE_ID}/${id}`;
  owner.description = withoutTable(owner.description);
  console.log(`${kind} ${owner.name}: ${rows.length} lines, ${rows.filter((r) => r.flags.length).length} flagged`);
}

for (const s of cal.seasons) addTable(s, 'Season');
for (const p of cal.periods) addTable(p, 'Unseason');

const missing = cal.seasons.filter((s) => !s.weather).map((s) => s.name);
if (missing.length) throw new Error(`No weather table in ${missing.join(', ')}`);

cal.description = `${cal.description} Each day's weather is rolled on its season's table, or an unseason's (Hitching, Vague), from the OSR system's Dolmenwood archive.`;

mkdirSync(dirname(ARCHIVE_OUT), { recursive: true });
mkdirSync(dirname(CALENDAR_OUT), { recursive: true });
writeFileSync(ARCHIVE_OUT, JSON.stringify({ format: 1, name: 'Dolmenwood', entries }, null, 2) + '\n');
writeFileSync(CALENDAR_OUT, JSON.stringify(cal, null, 2) + '\n');
console.log(`Wrote ${entries.length - 1} tables and the calendar.`);
