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

## Existing assets

Footsteps reuse `/sound/obrii/steps.flac`. The following files came from the Sonniss GDC Game Audio Bundle. Its license permits use in projects and prohibits redistribution of the raw sounds as a sound library.

| File | Source | Use |
|---|---|---|
| `equip.flac` | InMotionAudio – Foley T-Shirt – FOLYClth_ClothMovement29 | Drawing, stowing, reaching into a pocket |
| `grains.flac` | Epic Stock Media – HD Game Materials – WOODFric_Wood Shaker Microphone Head Roll … Grainy 05 | Sand and footsteps |
| `latch.flac` | Epic Stock Media – HD Lock And Mechanism – MECHLtch_Click Deep Mechanism Latch … Thunk 02 | Previous mix only |

The previous mix also used `mag-out.flac`, `mag-in.flac`, `bolt.flac`, `hit-concrete.flac` and `hit-sand.flac` from ElevenLabs Sound Effects v3. The current mix skips these files.
