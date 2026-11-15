# Tools

## port-sheet-css.py

`python tools/port-sheet-css.py` regenerates `osr/ui/osr-sheet.css` from the original Foundry system's
stylesheet (`Reference/Foundry/whiterook-system/styles/whiterook.css`): Foundry scopes become page classes,
its own classes become `.osr-*`, and every colour becomes a theme-driven `--wr-*` variable. Don't edit
`osr-sheet.css` by hand; page additions go in `osr/ui/sheet-base.css` (Foundry's defaults) and
`osr/ui/sheet-extra.css` (new pieces).

## Tests

- `node osr/test/shared.test.mjs`: the rules engine (weights with nesting, access, availability, slots, pool cost).
- `tavern check osr` (via the Tavern Moot CLI) runs `test/fixtures/*.json` through `prepare`.
