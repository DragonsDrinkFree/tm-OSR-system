# Tools

## foundry-to-archive.mjs: Foundry exports to read-only archives

Builds a local content module from exported Foundry compendium files (such as Dolmenwood's
`fvtt-Item-pack-*.json` and `fvtt-Actor-pack-*.json`). Each pack becomes an archive in the
Archives tool, with the export's folders kept, so nothing is loaded into the campaign until you
import an entry.

```
node tools/foundry-to-archive.mjs --out osr-content --id osr-content --name "My content" ^
     [--lang path/to/en.json] pack1.json pack2.json ...
```

- `--lang` is Dolmenwood's `lang/en.json`; it turns trait keys such as `DOLMEN.Traits.TurnUndead`
  into names and descriptions. Without it, names are made readable from the ids.
- Then in Tavern Moot: **Library > Load package folder** and pick the output folder, and enable the
  module in the campaign (it works with the `osr` system).
- The output is yours: it holds content you own, so `osr-content/` is git-ignored here. Don't
  publish it.
- Package limits: 5 MB and 5,000 entries per archive file. The Dolmenwood packs are well under.

## gen-schemas.py

`python tools/gen-schemas.py` rewrites `osr/ui/schemas.mjs` from `osr/tavern.json`. Run it after
changing document types. `node osr/test/schemas.test.mjs` checks they match.

## Why not archive from the import widget?

A package page can't create archives, add to them or make archive folders: those are core messages
(`archive.create`, `archive.add`, `archive.folder`), and the page API only lists, searches, reads and
imports from archives. The widget instead recreates the folders in the campaign, in one folder per
pack, which you can archive in one step (right-click the folder, Archive..., Move).
