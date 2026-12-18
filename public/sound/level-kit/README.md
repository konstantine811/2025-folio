# Level-kit play sounds

Mono FLAC, 48 kHz, converted with `afconvert -f flac -d flac@48000 -c 1`
Sources: Sonniss "GDC Game Audio Bundle"
(royalty-free for use in projects; the raw files must not be redistributed
as a sound library).

| file          | original                                                                                     | use                         |
|---------------|----------------------------------------------------------------------------------------------|-----------------------------|
| mag-out.flac  | ElevenLabs Sound Effects v3 (generated): "AK-47 rifle magazine release and pull out…"         | magazine out                |
| mag-in.flac   | ElevenLabs Sound Effects v3 (generated): "AK-47 rifle magazine inserted and locked…"          | magazine in                 |
| hit-concrete.flac | ElevenLabs Sound Effects v3 (generated): "Single rifle bullet impact on a concrete wall…"   | bullet on floor / wall      |
| hit-sand.flac | ElevenLabs Sound Effects v3 (generated): "Single bullet impact into dry desert sand…"          | bullet into sand            |
| latch.flac    | Epic Stock Media – HD Lock And Mechanism – MECHLtch_Click Deep Mechanism Latch … Thunk 02      | bolt click per shot, equip  |
| bolt.flac     | ElevenLabs Sound Effects v3 (generated): "AK-47 charging handle pulled back and released…"     | charging handle             |
| equip.flac    | InMotionAudio – Foley T-Shirt – FOLYClth_ClothMovement29                                      | rifle out / away            |
| grains.flac   | Epic Stock Media – HD Game Materials – WOODFric_Wood Shaker Microphone Head Roll … Grainy 05  | sand footsteps              |

Footsteps reuse `/sound/obrii/steps.flac`. The gunshot and the desert wind are synthesised in `level-kit/audio/level-sfx.ts`.
