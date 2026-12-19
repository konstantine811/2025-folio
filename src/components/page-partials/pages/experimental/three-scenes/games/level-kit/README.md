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

## Enemies in Play

Place **Items → Enemy** on a walkable surface. Rotate its arrow to set the initial view and patrol direction. Each guard patrols 3–5 m from its marker, sees up to 32 m and hears player shots within 55 m. Walls need physics enabled to block sight and rounds. Routes use local obstacle avoidance with a bounded search, so large mazes may require different marker placement.

Place **Items → Піщаний Сталкер** to add a melee hunter, or select a guard and change **Details → Тип ворога**. Open [the dunes encounter](/three-level-kit?demo=stalker) to try it in Play. **Esc** returns to your draft. The preview is separate from editor history, autosave and JSON export.

The Stalker detects an exposed player within 36 m and hears gunfire within 55 m. It accelerates to 10 m/s and can reach 12.85 m/s when chasing a fleeing player. The sprint covers 6.4 m in two steps. The feet follow the distance travelled, including during acceleration and braking. After losing contact the hunter follows the last known position, searches and walks home.

In Play, Stalkers leave mirrored claw prints on Desert and Sand field surfaces. The pack shares 96 contacts within 15 m of the player. A single mesh draws the textured prints and a second batch draws up to 128 airborne grains and dust puffs. On Desert, up to four landing prints at a time also depress the terrain, reaching about 28 mm at the default depth. Extra landings use the textured prints. The flat Sand field uses the textured version for every contact.

Prints stay clear for up to two seconds, then wind fills them over one second. **Сліди на піску → До заметання** can shorten the clear time or disable all Desert tracks at zero. The landscape's wind and size apply to the claws. Player footprints keep their own timers and history.

The hunter can cover up to 8.6 m in a running attack. It estimates where the player will be at impact and checks the flight path and landing before committing. Step sideways after take-off to evade it. The jump uses the player's gravity scale, with separate timing for the push, flight and recovery. A pounce costs 30 HP and a claw strike costs 20 HP.

During a swipe or landing, the arms bend to stop the leading claw or knuckle at the player's posed torso. A hit requires both this contact and a clear physics query to the player capsule. It briefly checks the swing, plays a thud and pushes the player away. The player leans with the impact and recovers over the current animation. A damaging strike sprays blood from the contact point and briefly spatters the screen towards the attacker. The centre stays clear. Respawn clears the overlay. No extra animation files are required.

Stalkers share direct sightings with packmates within 15 m. A hunter can jump up or down up to 3.2 m if its arc clears the scenery and there is space to land. It checks the sides of a narrow ledge when the player stands near the edge. Press **F8** to distinguish **Бачить ціль** (direct sight), **Сигнал групи** (a packmate's report) and **Чекає місця** (waiting for a landing).

Guards and Stalkers share movement clearance in Play. Stalkers steer around nearby enemies before contact. A hunter reserves its jump path and landing as it winds up. Nearby enemies step around the path or wait for an opening. If two spawns overlap, Play looks for a free spot on walkable ground nearby. The editor keeps the original coordinates.

Set **World Settings → Усі вороги рівня (Enemy) → Здоров’я** to change starting HP for all guards and Stalkers. Selecting an Enemy in **Details** exposes the same level-wide setting. It is saved as `enemyHealth` in the level JSON and defaults to 100 HP. Each enemy starts the next Play session with that amount and takes damage independently.

Press **1** to draw the rifle. Guards approach, move sideways while aiming and fire short bursts. Players and enemies lose 10 HP per rifle hit, including headshots. The player always starts with 100 HP. At zero health the player returns to **PlayerStart** with 100 HP and three seconds of protection. Defeated enemies stay down until the next Play session. Combat state stays out of the saved level.

Press **F8** or toggle **AI · F8** during Play to see the four nearest living enemies, their actions and how they detected the player. To try the tactics, place three guards about 10 m in front of PlayerStart with a wall slightly to one side. Leave space at both ends of the wall.

- A guard who sees the player can share that position with nearby teammates within 14 m. Each guard needs its own clear shot. While one holds position, others can move to either flank.
- If a low wall hides the torso, guards also check the animated upper chest and head. A guard can see over the wall while the rifle is still too low to fire. The guard will try a higher aim or move for a clearer shot.
- A close shot prompts a delayed sidestep or a run for cover. The check uses the actual segment from the muzzle to the first impact. The dodge can avoid subsequent rounds. Hits already registered still deal damage. A wounded or reloading guard prioritizes shelter.
- Individual guards remember recent visible movement. Staying still encourages flanking. Repeated approaches make guards retreat sooner. If you run away, guards can cut across your path and sprint briefly to catch up. After losing sight they check the last sighting and one likely exit, then search and return to patrol. Only a confirmed sighting enables fire.
- Guards learn how often you fire in bursts and whether you step left, step right or hide after they shoot. They can copy your preferred dodge, return to cover after a burst or stay behind cover longer against sustained fire. Recent observations gradually outweigh older ones. **AI · F8** shows learned patterns and current actions.

The decision loop uses the same behavior tree, action scoring and cooldown helpers as Pik in Obrii. Tactical choices are evaluated every 100–140 ms of simulation time and on urgent changes. Sight and firing checks still run each frame. Positions and routes expire with the session. Only aggregate reaction and firing frequencies persist in this browser for the level ID, separately from the level JSON. Clear them with **World Settings → Усі вороги рівня (Enemy) → Пам’ять AI → Скинути**. If local storage is unavailable, learning lasts for one Play session.

To check first-hit performance, start Play in a fresh browser profile with **Debug · FPS** enabled. Keep the first fallen guard in view until the pool appears, then repeat with a second guard. Play prepares impact materials after the character lights are present. The first wound and the first shadowed pool should both reuse those pipelines.

## Animation Studio

Open **Анімації** in the Level Kit toolbar or visit `/animation-studio`. Both use the current local level. Choose the character, then the AK, flashlight or unarmed set. The aimed walk has eight directions. **Предмет у руці** lets you try a different prop for preview only.

- **AK + руки** opens **Предмет → Разом із руками**. Drag the green Y arrow to raise the gun, or enter millimetres under **Зсув, мм**. Rotation pivots at the grip. Both wrists keep their offsets, elbows bend and the shoulders follow as needed. A reach warning indicates that the motion was limited to keep the hands together. **Ліхтарик + рука** affects the carrying arm only.
- Studio and Play store this shared movement in one `$grip` track per clip. **Лише предмет** applies the separate `$item` adjustment afterwards. Existing item and bone tracks remain independent.
- **AK → Перезаряджання** opens the **Хват** view from the left so you can follow the magazine from the hip pocket to the rifle. Scrub the 2.6 s clip to inspect the release, pickup and insertion. Studio previews a flat floor. In Play, fire at least once and press **R**. Dropped magazines collide with the level, and the four most recent ones remain in the scene.
- In **AK → Постріл** or **Перезаряджання**, press **Space** to hear the clip. Scrubbing is silent. The speaker beside the speed control, **M** and the header sound switch control the same mix. The setting follows you between Studio and Play during the session.
- Studio assumes a hard floor and a typical casing flight time. Play uses the first physical contact of each casing and magazine, accounts for sand, and adds early reflections from nearby walls and ceilings. See the [audio credits](/public/sound/level-kit/README.md) for recording sources.
- Focus a hand above the viewport. Drag to orbit, scroll to zoom, and use **F** to refocus the selection. Select a joint in the inspector or click a joint with the skeleton visible. **Move (1)** and **Rotate (2)** activate the 3D gizmo. **3D** toggles it.
- **Пальці** focuses the hand and toggles its joint controls. On either character select one of the five colour-coded fingers and a joint from **1** (base) to **3** (tip). Drag the point horizontally to adjust local X in the current mode. Hold **Shift** for smaller increments. **Чотири разом** adds a shared bend on top of the mannequin's individual joints.
- The mannequin uses rigid hinges in Studio and Play, including the inverted outline. The AK and flashlight have their own grips. **Базова поза пальців** indicates that no finger corrections are active for the selected hand. **Відновити пальці · цей кліп** clears that hand's finger adjustments and keys, including legacy shared bends. Wrist, item, opposite hand and other clips stay unchanged. Undo restores the whole operation.
- Drag an X, Y or Z label to scrub a value, hold **Shift** for finer control, or type a number. The inspector width and timeline height share Level Kit's saved panel sizes.
- **Весь кліп** changes the selected bone or equipped prop throughout that clip. The copy button applies that single adjustment to all clips of the same set and character, keeping their individual keys.
- **Ключі** records additional rotation and translation at the playhead. Press **K** to add a key and drag its diamond to retime it. Use **Space** to play and **← / →** to step. **Оригінал** shows the unedited pose.
- **Save** or **Ctrl/⌘ S** saves to the local level. **Play** saves and starts the game with the selected equipment. Trigger the action with the usual controls and use **До пози** to resume editing. The editor's JSON export includes `poses`. The standalone studio also offers the original Mixamo file workflow.

Offsets are applied after the grip solver and restored before the next animation frame. Positions use local millimetres, rotations use XYZ degrees, and key times are fractions of the clip length. Run `node_modules/.bin/esbuild scripts/level-kit-poses.test.mjs --bundle --platform=node --format=esm | node --input-type=module` to exercise both real rigs.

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

## Desert landscape

1. Choose **Content → Landscape → Desert** and click or drag it onto the level. The hit point sets the terrain base. The initial field is 240 × 240 m with an 8 m dune height control.
2. In Details, use X/Z for width and length and Y for dune height. Wind is measured in degrees from local +X toward +Z. The crest percentage sets the windward fraction of a wavelength. Grid resolution (32–384) is the segment count along the longer side.
3. Use **Новий рельєф** to change the seed. **Скинути дюни** restores the default dimensions, sand color and generator parameters. Both support undo. The draft and JSON store parameters, not mesh data.
4. **Освітлення рівня · Пустеля** switches the entire scene to a warm sky, low sun, distant silhouettes and dust. Adjust the sun in World Settings. Adding terrain alone preserves the current lighting.
5. Select a prop or PlayerStart and press **End** to place it on the sand after an edit. Play also raises a buried spawn automatically. The fixed Rapier heightfield and visual mesh use the same triangles. The landscape is bounded by default.
6. Enable **Нескінченна пустеля** in Details for continuous procedural terrain. A 5 × 5 tile window follows the editor camera or the player during Play. Each tile spans half the X and Z size (minimum 32 m per axis), with half the grid resolution along its longer side. Automatic LOD retains full detail near the player or editor camera, and samples roughly every second or fourth interior vertex farther away. All levels share full-resolution edges. Dense dune settings may retain higher detail. Ground physics and editor picking always use the original heightfield. Only active tiles have ground colliders. Keep dynamic props within this area.
7. **Сліди на піску** controls how long each completed footprint stays clear (**До заметання**, 1–60 seconds, default 8, zero disables), wind erosion time (**Заметання**, 1–60 seconds, default 3), size (50–180%), depth (0–60 mm) and raised rim (0–30 mm). Time runs throughout Play, including while standing still and away from a tile. When walking starts, the existing footprint stays in place while the contact shadow and raised rim soften. Its timer starts when the step is confirmed. One history covers all tiles in a Desert. Dense footprint meshes unload beyond 24 m from the player and return within 20 m at their current age. On re-entry, up to eight old footprints are restored per frame, nearest first. New steps are processed immediately. Settings persist in the level. Prints reset on leaving Play and leave collision heights unchanged. The flat Sand field has its own simulation.

Import the example `outputs/level-kit/arah.json` from the repository root to explore three towers. Export your current level first if you want to keep its draft.
Run `node --experimental-transform-types scripts/level-kit-desert.test.mjs` from the repository root to compare Rapier ray hits to the rendered mesh.

Run `node --experimental-transform-types scripts/level-kit-tracks-benchmark.mjs` to measure CPU updates on a repeated route with 476 footprints at 60 s delay and 60 s erosion. This excludes rendering.

Run `node --experimental-transform-types scripts/level-kit-lod.test.mjs` to check LOD coverage, tile borders, picking and triangle counts.

Desert tiles are generated in a shared module worker. Play waits for the initial collision grids. Streaming prioritizes nearby tiles and cancels obsolete queued work. Run `node --experimental-transform-types scripts/level-kit-worker.test.mjs` to verify transferred geometry and heights.

WebGPU computes pressure, rim, erosion and slope for dirty footprint patches. WebGL2 and patches with more than 512 overlapping contacts use the CPU implementation. To compare GPU and CPU output in a WebGPU browser on the Vite dev server, run `await (await import("/scripts/level-kit-sand-gpu.test.mjs")).checkSand()` in the console.

Sun shadows use two blended cascades at 1536 and 768 pixels per side. Play splits at 14 m and fades out by 56 m. The editor uses 22 m and 88 m. Run `node --experimental-transform-types scripts/level-kit-shadows.test.mjs` to check camera changes and cascade stability.
