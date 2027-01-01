# Cross-repo audit (2027-01-01)

Scope: verify this repo's tests and live demo for real, as part of a cross-audit of
avioweave/cockpit, avioweave/cockpit-designer, avioweave/power-levers, avioweave/instrument-panel
and avioweave/materials. No bugs found in this repo during this pass.

## Verified (fresh clone, head fe192df)
- `node --test test/panel.test.mjs`: 26 tests, all pass.
- Live Pages (`https://avioweave.github.io/instrument-panel/`) `test/browser-demo.mjs`: PASS, 0
  console/page errors — connect flow (both choosers, Step 2 fallback), mock flight demo, two-panel
  knob pairing (including 8-panel pairing), LEDs, forget/forgetAll/pairAgain.

## Cross-repo consumption: avioweave/materials
Not adopted. avioweave/materials' `docs/ADOPTION.md` names `demo/world.js`'s runway + dashes as a
candidate swap for `asphalt`/`marking-white` ("Textured runway instead of flat" — a real visible
diff, not a no-op). `package.json` has no `@avioweave/materials` dependency. Not fixed here: a
textured-runway swap is a visible change to the live demo that should go through Lewis before
landing, and materials' own docs treat per-repo adoption as separate future work, not part of the
library's own release. Flagging so it isn't mistaken for forgotten work.

This repo's own layout/config is unrelated to cockpit-designer's format (confirmed: no shared
`avioweave-cockpit-layout` or `avioweave-vehicle-cockpit` code in this repo) — no other cross-repo
gap found.
