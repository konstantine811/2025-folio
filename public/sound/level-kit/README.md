# Level Kit audio

## Recordings

The Freesound sources below use [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The game loads local, edited copies. The four mono FLAC files contain consecutive takes with fixed slot lengths in seconds at 48 kHz. Keep their order and lengths in sync with `level-sfx.ts`.

| File | Slots | Sources and edits |
|---|---|---|
| `ak-reports.flac` | 5 × 0.96 | [felix.blume, close AK range recording](https://freesound.org/people/felix.blume/sounds/136399/) layered with transients from ninebilly’s [single shot](https://freesound.org/people/ninebilly/sounds/520934/) and [burst](https://freesound.org/people/ninebilly/sounds/520935/). Each take retains its own decay. |
| `ak-handling.flac` | 7 × 0.40 | [serøutōnin--deprivəd, AK magazine change](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/674742/) and the handling before [ninebilly’s single shot](https://freesound.org/people/ninebilly/sounds/520934/). Release, extraction, insertion, catch, pull, return and rattle. |
| `casings.flac` | 5 × 0.84 | [Nox_Sound, cases dropped on concrete](https://freesound.org/people/Nox_Sound/sounds/490309/). Each drop includes the secondary bounces. |
| `contacts.flac` | 8 × 0.64 | Three [metal drops by serøutōnin--deprivəd](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/677157/) stand in for the magazine striking the ground. Three [sand impacts by Elements-Library](https://freesound.org/people/Elements-Library/sounds/683788/) and two stone impacts by Sheyvan ([1](https://freesound.org/people/Sheyvan/sounds/569497/), [5](https://freesound.org/people/Sheyvan/sounds/569501/)) provide surface foley. |
| `dry-wind.m4a` | 28 s stereo AAC | [fran_marenco, desert wind](https://freesound.org/people/fran_marenco/sounds/796194/). Crossfaded stereo loop at 48 kHz. |

## Monster and infected voices

`monster-voice.flac` and `infected-voice.flac` are layered from CC0 Freesound recordings of animals and actors, 48 kHz mono. Slowed layers follow the loudness of the lead throat so each take reads as one animal. The takes and their offsets are listed in `THROATS` in `level-sfx.ts`: idle growl first, then the attack roar, four short pain reactions, three strong ones and two death cries. Death cries slow down towards the end.

- [craigsmith, Lions Roaring](https://freesound.org/people/craigsmith/sounds/437980/): lead of the monster's roars
- [craigsmith, Panther growl slowed down](https://freesound.org/people/craigsmith/sounds/675503/): chest of the monster
- [FALL-E, tiger, roar, growl, wild](https://freesound.org/people/FALL-E/sounds/696476/)
- [TheAcidRomance, Pig Squealing](https://freesound.org/people/TheAcidRomance/sounds/260640/): the tearing top of every roar
- [Xfrtrex, zombie-growls](https://freesound.org/people/Xfrtrex/sounds/769200/) and [ToxicFilmzSRsounds, Zombie Vocals 2](https://freesound.org/people/ToxicFilmzSRsounds/sounds/732390/): infected

## Grenade, flamethrower and claws

`grenade.flac`, `flamethrower.flac` (seamless loop) and `claw-hit.flac` are placeholder ElevenLabs Sound Effects v3 takes, trimmed and levelled at 48 kHz. The author plans to replace them. Keep the file name, start each one-shot on its first audible sample, and no code change is needed.

## Music

`music-calm.m4a` and `music-fight.m4a` are cut from one ElevenLabs Music v2.5 instrumental, generated for this game: 80 BPM underground hip hop with a 12/8 triplet shuffle. They hold 12 and 16 bars (36 and 48 s) and then repeat the first 0.2 s, so `level-music.ts` can wrap inside the overlap. The calm loop is 12–48 s of the source with a 2.5 s crossfade, the fight loop is 54–102 s. A replacement needs a matching `MUSIC.bar`, a kick on the first sample of the fight loop and the same overlap.

## Pilot lines

`pilot-lines.m4a` holds 24 Ukrainian lines, two takes each, from ElevenLabs v4 with the designed voice “VHS Translator 90s” (the third of three auditions, chosen by the author), read angry and hoarse. Pitch and formants are lowered to 0.78 at nearly the same pace. The narrow band, nasal boost, saturation, wow and hiss imitate a worn VHS dub. Offsets are in `audio/pilot-lines.ts`. The language is strong, so keep it in mind for age ratings and paid ads.

## The hero's cries

`player-voice.flac` holds six short cries, five strong ones and two death screams by one actor, 48 kHz mono, from [kentspublicdomain](https://freesound.org/people/kentspublicdomain/): [344680](https://freesound.org/people/kentspublicdomain/sounds/344680/), [344681](https://freesound.org/people/kentspublicdomain/sounds/344681/) and [344682](https://freesound.org/people/kentspublicdomain/sounds/344682/) (CC0). Each take is high-passed at 75 Hz, levelled and lightly saturated. Offsets are in `PILOT_CRIES` in `level-sfx.ts`.

## Hit reactions

`pain.wav` contains four banks of edited CC0 vocal recordings at 24 kHz mono. Each 10.8 s bank holds four short reactions (0.6 s each), three strong reactions (1.2 s) and two death cries (2.4 s). The first bank, the old player voice, is no longer played: see the cries above. The guard has a short voice of his own. The third bank, a processed human voice for the Stalker, is no longer played: the monster and the infected cry from their own voice files above. Robot voices use ring modulation and short resonant delays. The game varies playback speed slightly, plays enemies in 3D and lets a stronger reaction interrupt a weaker one.

- [MrFossy, Voice – Male Grunts and Screams](https://freesound.org/people/MrFossy/packs/30826/) (547201, 547203, 547206, 547208, 547209)
- [micahlg, Hurt Sounds](https://freesound.org/people/micahlg/packs/23282/) (413180, 413181, 413183, 413185)
- [JD_Brick_Productions, Male Screams Grunts](https://freesound.org/people/JD_Brick_Productions/sounds/745726/)
- [elynch0901, Male Grunting In Pain](https://freesound.org/people/elynch0901/sounds/464486/)
- Blankened, [Male Death Sound](https://freesound.org/people/Blankened/sounds/554443/) and [MaleDeathSound12](https://freesound.org/people/Blankened/sounds/577033/)

To rebuild, decode the high-quality MP3 previews to mono 24 kHz PCM16 named by Freesound ID, then run `node scripts/level-kit-pain.mjs <directory>`. The Web Audio preview in `outputs/level-kit/hit-reactions.wav` plays player, guard, Stalker and robot in order, 4.5 seconds apart.

## Chainsword

The motor comes from the supplied `chainsaw-01.mp3` (48 kHz stereo, 37.67 seconds). The original stays in `src/assets/level-kit-audio/` outside the public web root. The two dry impact layers are edits of the CC0 recordings [nebulasnails, Wet Splat 1](https://freesound.org/people/nebulasnails/sounds/495118/) and [qubodup, Short Rusty Metal Scrape](https://freesound.org/people/qubodup/sounds/743259/).

| Game file | Source times in seconds | Playback |
|---|---|---|
| `saw-idle.wav` | 1.94–3.17 and 13.67–14.78 | Crossfaded idle loop |
| `saw-drive.wav` | 3.69–4.97 and 15.40–17.72 | Crossfaded high-speed loop |
| `saw-revs.wav` | 3.18, 14.88, 30.10, 5.16, 19.18 and 32.44 | Six 0.56 s slots, three accelerations followed by three releases |
| `saw-bite.wav` and `saw-metal.wav` | 21.01–21.40 under the wet or steel impact | Brief resistance at blade contact |

Each equipped saw has an independent motor. Player and enemy swings use the same throttle envelope as the visible chain. A kick leaves the saw idling. Each new swing picks a different acceleration and release from the previous swing. At contact the engine slows briefly and returns to speed.

To rebuild the five 24 kHz mono WAVs from the original on macOS, run the following from the repository root.

```sh
afconvert -f WAVE -d LEI16 src/assets/level-kit-audio/chainsaw-01.mp3 /tmp/chainsaw-01.wav
node scripts/level-kit-chainsaw.mjs /tmp/chainsaw-01.wav
```

The separate `scripts/level-kit-saw-sfx.mjs` script generates alternate ElevenLabs takes and overwrites four of these files. It is optional and uses paid generations for uncached takes.

## Truck

`truck.flac` (48 kHz mono) holds every sound of the 4x4, cut from CC0 recordings on Freesound. The places of the sounds are in `audio/truck-voice.ts`.

| Sound | Source | Seconds of the source |
|---|---|---|
| Diesel at 890, 1140, 1800 and 2190 rpm, four loops | [Evilmikie, vw diesel engine](https://freesound.org/people/Evilmikie/sounds/448217/) | 69.3–74.4, 21.6–24.5, 30.1–34.4, 81.6–86.4 |
| Starter and stop of the same engine | the same recording | 15.06–17.1, 99.55–100.75 |
| Doors, two openings and two closings | [Nox_Sound, Peugeot Bipper doors](https://freesound.org/s/558146/) | 0.08, 1.08, 3.66, 5.66 |
| Tyres on snow, loop | [dunebuggy, tires_snow_ice_slow](https://freesound.org/s/71099/) | 2.5–7.3, without the engine below 380 Hz |
| Rattle of the body, loop | [blaukreuz, Toyota Hilux flatbed ride-along](https://freesound.org/s/520248/) | 64–77, without the engine below 170 Hz |

The engine has four gears that the physics does not know: `vehicle/truck-engine.ts` turns speed and throttle into revs and load. Two neighbouring loops blend, each bent to the right pitch. Off the throttle a low pass leaves only the hum. Snow and rattle grow with speed.

To rebuild, decode the high-quality MP3 previews named by Freesound ID and run the script.

```sh
for id in 448217 558146 71099 520248; do afconvert -f WAVE -d LEI16@48000 -c 1 $id.mp3 $id.wav; done
node scripts/level-kit-truck-sfx.mjs <directory>
```

## Existing assets

Footsteps reuse `/sound/obrii/steps.flac`. The following files came from the Sonniss GDC Game Audio Bundle. Its license permits use in projects and prohibits redistribution of the raw sounds as a sound library.

| File | Source | Use |
|---|---|---|
| `equip.flac` | InMotionAudio – Foley T-Shirt – FOLYClth_ClothMovement29 | Drawing, stowing, reaching into a pocket |
| `grains.flac` | Epic Stock Media – HD Game Materials – WOODFric_Wood Shaker Microphone Head Roll … Grainy 05 | Sand and footsteps |
| `latch.flac` | Epic Stock Media – HD Lock And Mechanism – MECHLtch_Click Deep Mechanism Latch … Thunk 02 | Previous mix only |

The previous mix also used `mag-out.flac`, `mag-in.flac`, `bolt.flac`, `hit-concrete.flac` and `hit-sand.flac` from ElevenLabs Sound Effects v3. The current mix skips these files.
