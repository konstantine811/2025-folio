# Level Kit — Unreal-style blockout editor

Route: `/three-level-kit`. Draft autosaves to IndexedDB (database `level-kit`, key `level-kit:draft`),
camera pose to `localStorage["level-kit:camera"]`. `level-vault.ts` keeps the entries in memory for
synchronous reads: wait for `openVault()` or `draftReady` before the first one.

## Worlds and heroes

Open **Світи** to switch saved levels or create an independent copy of a template. Pick **Герой → Пілот ARAH** for the field outfit, **Герой → Ронін-07** for the modular Human or **Герой → Вітер** for the desert explorer. The optional `hero` property is saved with the level. Both pilots, Ronin and Viter share animation edits on the Obrii rig. World Settings changes the atmosphere of the active level.

Choose **Світи → Створити зі зразка → Вітер · Два сонця** to edit a copy of the [Viter style study](../../../../../../../../docs/game/README.md#вітер-і-два-сонця) with Viter selected. The level stores `desertStyle` as `twin-suns` so the painted desert survives a new level ID or a hero change. Open `/three-level-kit?demo=viter` for a quick preview without changing the draft. In Play with Viter in this desert, **P** opens the orbit camera. Drag to rotate and scroll to zoom. **P** or **Esc** resumes play. In any world, **Tab** opens Viter’s nine clothing slots. Drag or double-click items to change the outfit. The inventory is saved separately under `level-kit-inventory:viter`.

Open `/three-level-kit?demo=ronin` to try Human on the parkour course. Use **Tab** to try on or remove all five items. Ronin has a separate inventory. The [Blender source and export instructions](../../../../../../../../docs/game/README.md#ронін-07-і-змінний-одяг-human) cover the body panels and the fit of the straps.

Frame the viewport and select **Світи → Підключити до OBRII**. The browser stores separate library and portal snapshots in the same database under `level-kit:world:<id>` and `level-kit:portal:<id>`. The ship only sees explicit connections. **Оновити в OBRII** replaces the connected snapshot. The URL `/game?world=<id>` plays that version without editor state. For a release, export a `*.world.json` file under **Для всіх гравців** and add it to `src/worlds/` before building. The original `/game` and isolated demo links remain available.

Choose **Світи → Створити зі зразка → Вітер · Висотний паркур** to edit the sky course or open `/three-level-kit?demo=flow` for a quick run. With Viter's hands free, hold **Shift + W**. Press **C** to slide, **B** to dive and roll, or **Space** to run along a nearby wall or climb a tall ledge ahead. Press **Space** again to spring away, or add **A/D** toward the wall to mount a reachable lip. On the course **R** retries a section or starts another lap after the finish. Run `scripts/level-kit-flow.test.mjs` with the command in its header.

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
| Lock icon in the Outliner | the object can no longer be moved, edited or deleted. A click goes through it to what is behind, and marks its row and outline in amber (`markedIds`) |
| Hover an Outliner row | outline the object in the viewport, through walls |
| Shift / Ctrl + click in the Outliner | take a range of rows / add or remove one, locked rows included. The bar under the list locks, unlocks, hides or shows them all, and so does the icon on any of these rows |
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

Place **Items → Робот-скелет** or choose it under **Details → Тип ворога**. Try [the robot encounter](/three-level-kit?demo=robot) without altering your draft. The robot hears shots and shares sightings and movement space with Stalkers. Within 5.6 m it can pounce for 30 HP. After knockback it closes to 1.36 m for a left claw swipe worth 20 HP. Sidestep during the windup to dodge. Rifle hits throw sparks.

**Robot foundry**. Place **Building → Фабрика роботів** with the pivot at the doorway on level ground. The round shell is about 45 m wide and extends 45 m behind the gate. Rotate around Y to aim its local +Z exit. Keep the approach clear. [Play the foundry demo](/three-level-kit?demo=foundry) to start with a machine gun. Under Details, adjust the wave interval (1–60 seconds), living population (1–24 per building) or mounted flags. **Building → Прапор** places a separate cloth panel.

Three lanes release robots every four seconds until twelve are alive by default. The ring flashes on release. The six-unit sequence has three claw fighters, two saws and one machine gunner. Vacant slots refill on later waves. A retiring body also releases its generated actor and any unclaimed weapon. The level only stores the building and its controls. The GLB contains static geometry, the mother and separate emissive meshes. The cloth moves in a vertex shader. Rebuild with `node scripts/level-kit-foundry.mjs`. Run the command in `scripts/level-kit-foundry.test.mjs` to check rotated exits, collisions and replacement waves.

**Robot weapons**. In Details choose **Зброя робота** for each robot or **Стартова зброя** on PlayerStart. Try [the weapons encounter](/three-level-kit?demo=weapons) with two robots at 40 HP each. Claws and a holstered AK remain the defaults. The optional `weapon` field stores `saw` or `machineGun` in the level.

- **Ланцюгова пила** is held in both hands by the robot and both player characters. A player swing deals 45 HP to the torso or head and 18 HP when severing a limb. The GLB contains two instanced meshes, `chain` and `chainJoints`, with 46 copies each. `saw-chain.ts` moves them around the blade at idle and speeds them up for the swing. A dropped saw uses the stationary GLB pose. The saw robot closes to melee range and strikes for 35 HP.
  The player and saw robots cycle through a diagonal cut, reverse rising slash, thrust, overhead chop and spinning slash. Great_Sword supplies the two slashes, spin, run and push kick. Great Sword Pack supplies the thrust, overhead chop, guard, walk and idle. The first player cut lands after about 0.53 s and recovers by 1.30 s on a miss. When two standing opponents are within 2.65 m, primary fire can first kick one within 1.65 m in front. The automatic kick has a 3.6 s cooldown, pushes up to 1.85 m without damage, then queues the next normal swing. Guarding cancels that follow-up. Crawlers in reach take priority for a downward cut. Thrusts and overhead cuts have a narrower hit arc. Contact slows the swing for 105 ms and pulls the motor pitch down. The robot follows its own attack clock. A hit sprays blood or metal sparks. Aim the reticle at a hand, arm, leg or foot to sever just that limb. Each cut removes its hit surface, skin and shadow. The enemy drops its weapon once and switches to the Not So Scary Zombie Pack reaction and walk. Losing either leg triggers a collapse, followed by a procedural crawl based on the prone frame of “zombie stand up (3)”. The lowered collider follows the body. The hands plant during each pull, with a slower crawl if only one arm remains. Injured enemies can still attack up close. Face a nearby crawler and hold primary fire to drive the saw down into its torso. No downward camera tilt is required. Each stroke checks reach and cover again at contact. Detached limbs tumble for four seconds and shrink away over the next second. On death the remaining body falls together and counts as one of the 50 most recent bodies. See [the sound sources](../../../../../../../../public/sound/level-kit/README.md) for engine loops and contact effects.
- **Кулемет** fires 12 rounds/s from a 60-round magazine. The gunner stops within 18 m and fires four-round bursts.
- Press **1** to draw or holster, click to capture the pointer, then hold **ЛКМ** to attack. A tap near the end of a swing queues the next attack. Hold **ПКМ** or toggle **Q** with the saw to guard. After finishing the current swing, it takes 0.15 s to raise the blade high enough to stop melee hits in the front 120°. Gunfire and blows from outside the arc still deal damage. **Q** or **ПКМ** aims firearms and **R** reloads them.
- **Стійка зі зброєю** (Content Browser → Items) holds one of every weapon and never runs out. Look at a weapon and press **E**. A new weapon needs a row in `RACK_SLOTS` (`weapon-rack.ts`).
- Approach a fallen robot’s marked weapon and press **E** to swap. The previous weapon stays there with its remaining ammo. Drops last for this Play session.

BlenderKit sources for the game models are Chainsword by Grudgebearer iZerat (`0df5d4af-0100-4d67-ab56-92911511b4cd`) Machine Gun by CG ASTONISHED (`c6cb8c87-8278-44a3-bc7e-342238bbed0f`) Flat Great Sword by Nano Casado (`acb25e1e-1746-4fea-b61e-9f3ad401caea`), Engraved Medieval Sword by Dr toxic (`83023902-ba60-4b79-9d3d-1e30b1f99c59`) and Uruk-hai sword by Eleanie (`307d5f25-e8cb-4f9b-a421-81b3a40d3a85`). The swords are fitted to the hand by `scripts/level-kit-blade.py`. The grip, orientation and textures are adapted for the game. Run the command atop `scripts/level-kit-weapons.test.mjs` for the weapon tests.

The robot uses `enemyKind: "robot"` and the level's shared starting HP. The editor and Play start with LOD1. Play streams LOD0 within 5 m of the camera and LOD2 beyond 24 m. Mesh changes keep the same skeleton, attack phase and damage state. Run the command at the top of `scripts/level-kit-robot.test.mjs` to test the compressed models, both player rigs, dodges and the follow-up after knockback.

The Stalker detects an exposed player within 36 m and hears gunfire within 55 m. It accelerates to 10 m/s and can reach 12.85 m/s when chasing a fleeing player. The sprint covers 6.4 m in two steps. The feet follow the distance travelled, including during acceleration and braking. After losing contact the hunter follows the last known position, searches and walks home.

In Play, Stalkers leave mirrored claw prints on Desert and Sand field surfaces. The pack shares 96 contacts within 15 m of the player. A single mesh draws the textured prints and a second batch draws up to 128 airborne grains and dust puffs. On Desert, up to four landing prints at a time also depress the terrain, reaching about 28 mm at the default depth. Extra landings use the textured prints. The flat Sand field uses the textured version for every contact.

Prints stay clear for up to two seconds, then wind fills them over one second. **Сліди на піску → До заметання** can shorten the clear time or disable all Desert tracks at zero. The landscape's wind and size apply to the claws. Player footprints keep their own timers and history.

The hunter can cover up to 8.6 m in a running attack. It estimates where the player will be at impact and checks the flight path and landing before committing. Step sideways after take-off to evade it. The jump uses the player's gravity scale, with separate timing for the push, flight and recovery. A pounce costs 30 HP and a claw strike costs 20 HP.

During a swipe or landing, the arms bend to stop the leading claw or knuckle at the player's posed torso. A hit requires both this contact and a clear physics query to the player capsule. It briefly checks the swing, plays a thud and pushes the player away. The player leans with the impact and recovers over the current animation. A damaging strike sprays blood from the contact point and briefly spatters the screen towards the attacker. The centre stays clear. Respawn clears the overlay. No extra animation files are required.

Stalkers share direct sightings with packmates within 15 m. A hunter can jump up or down up to 3.2 m if its arc clears the scenery and there is space to land. It checks the sides of a narrow ledge when the player stands near the edge. Press **F8** to distinguish **Бачить ціль** (direct sight), **Сигнал групи** (a packmate's report) and **Чекає місця** (waiting for a landing).

Guards and Stalkers share movement clearance in Play. Stalkers steer around nearby enemies before contact. A hunter reserves its jump path and landing as it winds up. Nearby enemies step around the path or wait for an opening. If two spawns overlap, Play looks for a free spot on walkable ground nearby. The editor keeps the original coordinates.

Set **World Settings → Усі вороги рівня (Enemy) → Здоров’я** to change starting HP for all guards and Stalkers. Selecting an Enemy in **Details** exposes the same level-wide setting. It is saved as `enemyHealth` in the level JSON and defaults to 100 HP. Each enemy starts the next Play session with that amount and takes damage independently.

Press **1** to draw the rifle. Guards approach, move sideways while aiming and fire short bursts. Players and enemies lose 10 HP per rifle hit, including headshots. The player always starts with 100 HP. At zero health the player returns to **PlayerStart** with 100 HP and three seconds of protection. Defeated enemies stay down until the next Play session. Combat state stays out of the saved level.

In Play, a white cross at the reticle confirms damage. Gold marks a head or neck hit, and red takes priority on a kill. Incoming damage briefly shows the direction of the attacker relative to the camera. The same bearing controls camera roll. Reduced motion disables the incoming camera kick. Run the command in `scripts/level-kit-impact.test.mjs` to check damage feedback and voice cues.

The four Mixamo clips in `Hit_Reaction` supply upper-body reactions for the player and enemies. Rebuild the shared angular curves with `node scripts/level-kit-hit-motion.mjs`. Chest and neck recoil follow the incoming direction. A shoulder dip and a delayed bend of the knees make the hit visible from behind. The pelvis shifts up to 12 cm down on a normal standing hit and 5.5 cm while moving. Each leg solves back to its animated ankle position and orientation. Airborne and dismembered actors skip this stance adjustment. The first round plays the full clip. Follow-up hits less than 240 ms apart add short, damped twists to the torso without restarting that clip. The side of the hit controls the twist, alternating for centre hits. Damage and death still resolve on each round. Hunters ease out of recoil near the attack contact frame so the striking hand still reaches the target. Rear hits, moving targets and the Stalker have distinct clips. A block or spawn protection suppresses both the reaction and the voice. A severed limb uses its existing collapse or stagger. See [voice sources and preview](../../../../../../../../public/sound/level-kit/README.md#hit-reactions).

A fatal hit starts a short Rapier ragdoll on the current pose of a guard, Stalker or skeleton robot. Movement, the point of impact and the shot direction affect the fall. The guard drops the rifle. The AK must come to rest on a supporting surface before its physics stops. It stays where it lands and cannot be picked up.

Walking into a falling or settled enemy pushes the body until it breaks apart. A separate low-friction collider reaches the player’s soles and only interacts with ragdolls, so a limb cannot block controls or interfere with ground checks and shots. Once motion subsides, Play saves the pose and removes the physics bodies, colliders and joints. Moving into a saved limb or torso restores the ragdoll at that pose without repeating the fatal impulse.

Play keeps the 50 most recent bodies across all enemy kinds until the session ends. Each additional death dissolves the oldest body. Pushing a body does not change that order. Bodies lost over the edge free a slot. Off-camera removals skip the effect, and simultaneous removals use particles alone after the first detailed breakup. Guards and Stalkers spray blood, while robots shed metal and orange sparks. Fragments shrink into drifting particles over about two seconds. Ground stains and dropped weapons remain. The fragments are visual only and cannot intercept shots or block movement. Run the command at the top of `scripts/level-kit-remains.test.mjs` to check the limit and measure CPU time for 50 Stalkers without rendering.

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

- `level.types.ts`, `level-objects.ts` — data model, Content Browser catalog, migration
- `level-demos.ts` — `?demo=` encounters, kept out of the draft
- `physics-layers.ts` — every Rapier collision group used in Play
- `use-level-editor-store.ts` — state, selection, snapping, undo/redo history
- `editor-runtime.ts` — camera pose, raycast picking, placement, focus, drop-to-floor
- `components/editor-viewport-controls.tsx` — Unreal camera navigation + click select
- `components/level-editor-scene.tsx` — objects + pivot gizmo (multi-select, Alt-duplicate)
- `components/level-play-scene.tsx` — rapier physics + CharacterController
- `components/level-editor-hud.tsx`, `level-editor-hotkeys.ts`, `level-scene-outliner.tsx`,
  `level-details-panel.tsx`, `level-content-browser.tsx` — editor UI
- `components/play-hud.tsx` — Play UI: health, weapon, prompts, game menu, Stop
- `enemies/enemy-kinds.ts` — each enemy kind as data: names, marker, capsule, remains, footprints, weapons
- `enemies/level-enemies.tsx` — mounts one actor per enemy and the systems they share
- `enemies/enemy-actor.ts` — health, death ragdoll and ground snap shared by every actor
- `enemies/guard-enemy.tsx` (`EnemyBrain`), `enemies/hunter-enemy.tsx` (`StalkerBrain`) — the actors
- `enemies/burst-gun.ts` — bursts from a hunter's firearm
- `../../character-controller/rifle/weapons.ts` — weapons the player and robots carry, with their traits

### Adding content

- **Enemy kind.** Add it to `EnemyKind` and `ENEMY_KINDS` in `enemies/enemy-kinds.ts`. TypeScript then requires an entry in `ENEMY_ACTORS` (`level-enemies.tsx`) and `PREVIEWS` (`enemy-marker.tsx`). The Content Browser, Details, Outliner, remains and claw prints follow the registry. A new behaviour reuses `EnemyLife` from `enemy-actor.ts` and joins `encounter.guards` or `encounter.hunters`, depending on its brain.
- **Weapon.** Add it to `WEAPONS` in `weapons.ts`. Its `melee` and `heavy` traits choose the grip, aim, ammo, HUD and sounds. A robot weapon also needs an entry in `ENEMY_WEAPONS`. TypeScript reports a missing one. Only a new model-specific effect needs code, as the AK's magazine drop and the saw's chain do.
- **Demo.** Add a function to `LEVEL_DEMOS` in `level-demos.ts`. Its key is the `?demo=` value.
- **Physics.** Choose a free group in `physics-layers.ts` before a new body or query collides with anything.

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

Sun shadows use two blended cascades. The initial quality sets their sizes to 1536 and 768 pixels per side at Q0 or 1024 and 512 at Q1 and Q2. Keep those sizes fixed for the lifetime of the light. Resizing an active map in Three r177 leaves WebGPU draw commands referencing destroyed shadow textures. Live quality changes adjust the pixel ratio and the far cascade refresh interval. Play splits at 14 m and fades out by 56 m. The editor uses 22 m and 88 m. Run `node --experimental-transform-types scripts/level-kit-shadows.test.mjs` to check camera changes and cascade stability.
