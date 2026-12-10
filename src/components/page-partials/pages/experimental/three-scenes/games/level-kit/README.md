# Level Kit — Unreal-style blockout editor

Route: `/three-level-kit`. Draft autosaves to `localStorage["level-kit:draft"]`,
camera pose to `level-kit:camera`.

## Viewport (like the Unreal perspective viewport)

| Input | Action |
|---|---|
| RMB + mouse | look around |
| W/A/S/D, Q/E (or arrows, PgUp/PgDn) | fly, with or without RMB; Shift — faster; wheel while RMB — fly speed |
| LMB drag on empty space | move forward/back + turn |
| LMB click | select; Shift/Ctrl — add/remove |
| MMB drag, or LMB+RMB | pan |
| Alt + LMB | orbit around selection |
| Alt + RMB | dolly |
| Wheel | move forward/back |
| F | focus selection (or the whole level) |

## Editing

| Key | Action |
|---|---|
| 1 / 2 / 3 (R), Space | move / rotate / scale gizmo, cycle |
| Ctrl+` | world / local space |
| Alt + drag gizmo | duplicate and move the copy |
| Ctrl+D | duplicate |
| End | drop selection onto the surface below |
| Delete | delete (PlayerStart cannot be deleted) |
| Ctrl+Z / Ctrl+Y | undo / redo |
| Ctrl+C / Ctrl+V, Ctrl+A | copy / paste, select all |
| H / Ctrl+H | hide selected / unhide all (editor only) |
| G | game view (hide grid, gizmo, markers) |
| F2 | rename |
| Alt+P or F5 / Esc | play / stop |
| Ctrl+S | download level JSON |

Snapping (grid, rotation, scale) is in the toolbar. Details fields: drag the
coloured X/Y/Z label to scrub, ↑/↓ to step (Shift ×10).

Content Browser: drag a tile into the viewport (lands on the surface under the
cursor) or click it (lands where the camera looks).

## Files

- `level.types.ts`, `level-objects.ts` — data model, catalog, migration
- `use-level-editor-store.ts` — state, selection, snapping, undo/redo history
- `editor-runtime.ts` — camera pose, raycast picking, placement, focus, drop-to-floor
- `components/editor-viewport-controls.tsx` — Unreal camera navigation + click select
- `components/level-editor-scene.tsx` — objects + pivot gizmo (multi-select, Alt-duplicate)
- `components/level-play-scene.tsx` — rapier physics + CharacterController
- `components/level-editor-hud.tsx`, `level-editor-hotkeys.ts`, `level-scene-outliner.tsx`,
  `level-details-panel.tsx`, `level-content-browser.tsx` — editor UI

Hotkeys use `KeyboardEvent.code`, so they work on a Ukrainian layout too.
