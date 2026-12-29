// node_modules/.bin/esbuild scripts/level-kit-wheel.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
// The weapon wheel: which sector the pointer means, and that every weapon goes back on the pack
// before the next one is drawn, with its rounds.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { HandChange } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/back-carry.ts";
import { EQUIP } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { equipWeapon, finishSwitch, rifleRuntime, toggleRifle, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { chooseWeapon, holdTorch, packed, resetLoadout, selectBlade, torchKey, useLoadout } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/player-loadout.ts";
import { useTorch } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/carry/torch.ts";
import { usePlaySession } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/play-session.ts";
import { ICONS, sectorAngle, sectorAt, WHEEL, wheelItems } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/weapon-wheel.ts";

// Every sector is where it is drawn, and the middle means nothing.
WHEEL.forEach((_, i) => {
  for (const off of [-28, 0, 28]) {
    const a = (sectorAngle(i) + off) * Math.PI / 180;
    assert.equal(sectorAt(Math.sin(a) * 90, -Math.cos(a) * 90), i, `${WHEEL[i]} at ${off}`);
  }
});
assert.equal(WHEEL[sectorAt(0, 90)], "none");
assert.equal(sectorAt(8, -8), undefined);
for (const icon of ICONS) assert.ok(existsSync("public" + icon), icon);

usePlaySession.setState({ playStatus: "ready", playMenu: false });
const DURATION = 1.66, dt = 1 / 60;
let hand;
const begin = (weapon = "ak", ammo = 21, mounted = true) => {
  hand = new HandChange();
  useTorch.setState({ has: true, wanted: false, out: false });
  usePlaySession.setState({ flashlightOn: false });
  resetLoadout();
  rifleRuntime.handsFull = false;
  rifleRuntime.mounted = mounted;
  equipWeapon({ weapon, ammo });
  hand.advance(true, useTorch.getState(), mounted, dt, DURATION);
};
/** What the pose does each frame. Returns what was seen in the hand, in order. */
const play = (seconds = 2.2) => {
  const seen = [];
  for (let t = 0; t < seconds; t += dt) {
    const { armed } = useRifle.getState(), torch = useTorch.getState();
    if (armed && torch.wanted) holdTorch(false);
    const before = hand.moving.progress;
    const { torchOut, busy } = hand.advance(armed, { ...torch, wanted: useTorch.getState().wanted && !rifleRuntime.change }, rifleRuntime.mounted, dt, DURATION, rifleRuntime.handsFull);
    assert.ok(!rifleRuntime.mounted || hand.moving.progress % 1 === 0 || Math.abs(hand.moving.progress - before) < .05, "the arm never jumps to another part of the reach");
    useTorch.setState({ out: torchOut });
    const switched = !armed && hand.free && finishSwitch();
    if (!switched && busy !== useRifle.getState().equipping) useRifle.setState({ equipping: busy });
    const { weapon } = useRifle.getState(), gun = hand.weapon.progress > EQUIP.swap;
    assert.ok(!(gun && torchOut), "one thing in the hand");
    const now = gun ? weapon : torchOut ? "torch" : "back";
    if (seen[seen.length - 1] !== now) seen.push(now);
  }
  return seen;
};
const state = () => { const { weapon, armed, ammo, equipping } = useRifle.getState(); return [weapon, armed, ammo, equipping]; };

begin();
assert.ok(chooseWeapon("sword"));
assert.deepEqual(state(), ["ak", false, 21, true], "the rifle goes back first");
assert.deepEqual(play(), ["ak", "back", "sword"]);
assert.deepEqual(state(), ["sword", true, 0, false]);
assert.deepEqual(packed("sword", useLoadout.getState()), ["ak", "dual"]);
chooseWeapon("dual");
assert.deepEqual(play(), ["sword", "back", "dual"]);
assert.deepEqual(packed("dual", useLoadout.getState()), ["ak", "sword"]);
chooseWeapon("gun");
assert.deepEqual(play(), ["dual", "back", "ak"]);
assert.deepEqual(state(), ["ak", true, 21, false], "with the rounds it had");

// Nothing: only the way back. The same weapon again: only the way out.
chooseWeapon("none");
assert.deepEqual(play(), ["ak", "back"]);
assert.deepEqual(state().slice(1), [false, 21, false], "the hands are free again: people can be pushed");
assert.equal(chooseWeapon("none"), true);
assert.deepEqual(play(.3), ["back"]);
chooseWeapon("gun");
assert.deepEqual(play(), ["back", "ak"]);
chooseWeapon("gun");
assert.deepEqual(play(), ["ak"]);

// A pistol keeps its place on the wheel whichever of the two is in use.
assert.equal(chooseWeapon("side"), false, "nothing there yet");
useLoadout.setState({ spare: { weapon: "pistol", ammo: 7 } });
const place = slot => wheelItems(useRifle.getState(), useLoadout.getState(), useTorch.getState()).find(i => i.slot === slot);
chooseWeapon("side");
assert.deepEqual(play(), ["ak", "back", "pistol"]);
assert.deepEqual([place("gun").weapon, place("gun").ammo, place("side").weapon, place("side").ammo, place("side").inHands], ["ak", 21, "pistol", 7, true]);
chooseWeapon("sword"); play();
assert.deepEqual([place("gun").weapon, place("side").weapon], ["ak", "pistol"]);
chooseWeapon("gun");
assert.deepEqual(play(), ["sword", "back", "ak"]);
assert.deepEqual([state()[2], useLoadout.getState().spare], [21, { weapon: "pistol", ammo: 7 }]);

// A change of mind on the way: the last choice counts, and none of them loses a gun.
chooseWeapon("sword"); play(.2); chooseWeapon("dual"); play(.1); chooseWeapon("side");
assert.deepEqual(play(), ["ak", "back", "pistol"]);
chooseWeapon("sword"); play(.1); chooseWeapon("none");
play();
assert.deepEqual(state().slice(0, 2), ["pistol", false]);
chooseWeapon("sword"); play(.05); toggleRifle(); play();
assert.equal(rifleRuntime.change, undefined);

// The torch takes the same way: over the shoulder, and never together with a weapon.
begin();
assert.deepEqual(packed("ak", useLoadout.getState()), ["sword", "dual"], "both swords hang there from the start");
const torch = () => { const { wanted, out } = useTorch.getState(); return [wanted, out, usePlaySession.getState().flashlightOn, useRifle.getState().equipping]; };
chooseWeapon("torch");
assert.deepEqual(play(), ["ak", "back", "torch"]);
assert.deepEqual([...torch(), place("torch").inHands, place("none").inHands], [true, true, true, false, true, false]);
torchKey();
assert.deepEqual(torch(), [true, true, false, false], "F only switches it off");
for (const [slot, seen] of [["sword", "sword"], ["torch", "torch"], ["gun", "ak"], ["torch", "torch"]]) {
  const from = hand.torch.progress ? "torch" : useRifle.getState().weapon;
  chooseWeapon(slot);
  assert.deepEqual(play(), [from, "back", seen]);
}
chooseWeapon("none");
assert.deepEqual(play(), ["torch", "back"]);
assert.deepEqual([...torch(), place("none").inHands], [false, false, false, false, true]);
torchKey();
assert.deepEqual(play(), ["back", "torch"], "F takes it out");
toggleRifle();
assert.deepEqual(play(), ["torch", "back", "ak"], "key 1 as well");
chooseWeapon("torch"); play();
useTorch.setState({ has: false, wanted: false, out: false });
assert.deepEqual(play(.3), ["back"], "thrown away");
assert.equal(chooseWeapon("torch"), false);
useTorch.setState({ has: true, wanted: true, out: true });
assert.deepEqual(play(.3), ["torch"], "picked up: no reach to the pack");

// Keys 6 and 7 take the same way.
begin();
selectBlade("Digit6");
assert.deepEqual(play(), ["ak", "back", "sword"]);
selectBlade("Digit6");
assert.deepEqual(play(), ["sword", "back", "ak"]);
// Hands on an edge: the choice waits for them.
chooseWeapon("sword");
rifleRuntime.handsFull = true;
assert.deepEqual(play(), ["ak", "back"]);
rifleRuntime.handsFull = false;
assert.deepEqual(play(), ["back", "sword"]);
// Without a pack there is nowhere to put it: at once.
begin("ak", 9, false);
chooseWeapon("dual");
assert.deepEqual(state(), ["dual", true, 0, false]);
chooseWeapon("gun");
assert.deepEqual(state(), ["ak", true, 9, false]);
// Not over a menu.
usePlaySession.setState({ playMenu: true });
assert.equal(chooseWeapon("sword"), false);
console.log("PASS weapon wheel");
