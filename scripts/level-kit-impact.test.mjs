// node_modules/.bin/esbuild scripts/level-kit-impact.test.mjs --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat | node --input-type=module
import assert from "node:assert/strict";
import { Group, Vector3 } from "three";
import { Encounter, RESPAWN_DELAY, useHitMarker, useVitals } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/level-combat.ts";
import { EnemyLife } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/enemy-actor.ts";
import { readFileSync } from "node:fs";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { fallClips, FALL_URLS, playerFall } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/enemies/player-fall.ts";
import { equipWeapon, pressTrigger, rifleRuntime, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";

function bytes(url) {
  const b = readFileSync("public"+decodeURI(url));
  return b.buffer.slice(b.byteOffset,b.byteOffset+b.length);
}

const sources = FALL_URLS.map(url=>new FBXLoader().parse(bytes(url),""));
const loader = new GLTFLoader().setDRACOLoader({preload(){}});
loader.register(()=>({name:"SkeletonOnly",loadMesh:async()=>new Group()}));
for (const [name,scale] of [["characters/sample-hub-character",1.5],["obrii/pilot",.92],["arah/pilot",.92]]) {
  const {scene} = await loader.parseAsync(bytes("/3d-models/"+name+".glb"),"");
  const clips = fallClips(scene,sources);
  const fall = playerFall(clips);
  const root = new Group();
  root.scale.setScalar(scale);
  root.rotation.y = .83;
  root.add(scene);
  const pos = part => scene.getObjectByName("mixamorig"+part).getWorldPosition(new Vector3());
  const rest = pos("Head");
  for (const [x,z] of [[0,-1],[0,1],[1,0],[-1,0]]) {
    const dir = new Vector3(x,0,z).applyQuaternion(root.quaternion);
    for (const rate of [30,60,120]) {
      let previous = rest;
      for (let i=0; i<RESPAWN_DELAY*rate; i++) {
        const time=i/rate;
        fall.apply(root,dir,time);
        const head = pos("Head");
        assert.ok(head.distanceTo(previous)<.67, "continuous head motion "+name+" "+time);
        if (time===0) assert.ok(head.distanceTo(rest)<1e-5);
        if (time===1) {
          fall.apply(root,dir,time);
          assert.ok(pos("Head").distanceTo(head)<1e-5,"pause keeps the same pose");
        }
        if (time>2.16) {
          assert.ok(head.y<.44 && pos("Hips").y<.37 && head.dot(dir)>.65, "grounded in the hit direction");
          assert.ok(head.distanceTo(previous)<1e-5,"hold the last frame instead of looping");
        }
        previous=head;
        fall.restore();
      }
      fall.reset();
      assert.ok(pos("Head").distanceTo(rest)<1e-5,"restore the pre-hit pose on respawn");
    }
  }
  const intoWall = root.getWorldDirection(new Vector3());
  let probes = 0;
  const nearWall = playerFall(clips, (feet,end) => {
    probes++;
    return end.clone().sub(feet).dot(intoWall)<.46;
  });
  nearWall.apply(root,intoWall,.05);
  nearWall.apply(root,intoWall,2.29);
  assert.equal(probes,2,"choose the open side only once");
  assert.ok(pos("Head").dot(intoWall)<.46,"stay on the near side of the wall");
  nearWall.reset();
}
console.log("PASS four player falls on the mannequin and both pilots, pause, hold and recovery at 30/60/120 Hz");

const enc = new Encounter([0, 0, 0]);
const body = { linvel: () => new Vector3() };
const dir = new Vector3(-1, 0, 0);
assert.equal(enc.hit(body, 0, undefined, dir), false);
assert.equal(useVitals.getState().hit, 0);
for (const side of [1, -1]) {
  enc.view.set(0, -0.8, -side * 0.6);
  assert.ok(enc.hit(body, 10, undefined, dir));
  assert.equal(useVitals.getState().bearing, side * Math.PI / 2);
  enc.recoil.update(0.03);
  const { pitch, roll } = enc.recoil.offsets();
  assert.ok(pitch < -0.006 && pitch >= -0.037);
  assert.ok(roll * side > 0.01 && Math.abs(roll) <= 0.055);
  for (let i = 0; i < 45; i++) enc.recoil.update(1 / 60);
  assert.equal(enc.recoil.active, false);
}
enc.reset();
enc.reduceMotion = true;
enc.hit(body, 20, undefined, dir);
enc.recoil.update(0.03);
assert.equal(enc.recoil.active, false);
assert.equal(useVitals.getState().hp, 80);
console.log("PASS incoming hit bearing, camera kick, recovery and reduced motion");

const life = new EnemyLife(enc);
const voices = [];
const audio = { sfx: { pain(_actor, _kind, cue) { voices.push(cue); } } };
const hit = (damage, name) => life.hit({ alert() {} }, "robot", { missing: new Set(), nudge() {} }, new Vector3(),
  audio, { damage, point: new Vector3(), dir, contact: { bone: { name } } });
hit(0, "Spine");
assert.equal(useHitMarker.getState().count, 0);
hit(10, "Spine");
assert.deepEqual(useHitMarker.getState(), { count: 1, kind: "body" });
hit(10, "mixamorigHead");
assert.deepEqual(useHitMarker.getState(), { count: 2, kind: "head" });
assert.equal(life.hp, 80);
hit(80, "Head");
hit(10, "Spine");
assert.deepEqual(useHitMarker.getState(), { count: 3, kind: "kill" });
assert.deepEqual(voices, ["hit", "heavy", "death"]);
enc.reset();
assert.equal(useHitMarker.getState().count, 0);
console.log("PASS hit markers and voice cues, kill precedence and session reset");

equipWeapon({weapon:"machineGun",ammo:13});
pressTrigger();
let respawns=0;
assert.ok(enc.hit({setTranslation(){respawns++;},setLinvel(){},linvel:()=>new Vector3()},100,undefined,dir));
assert.equal(rifleRuntime.trigger,false);
assert.ok(enc.down && enc.fatalDirection.equals(dir));
enc.update(.66);
assert.equal(enc.hit(body,5,undefined,new Vector3(1,0,0)),false);
enc.update(0);
assert.equal(enc.deathTime,.66);
enc.update(RESPAWN_DELAY-.66);
assert.equal(respawns,1);
assert.equal(useRifle.getState().weapon,"machineGun");
assert.equal(useRifle.getState().ammo,13);
assert.ok(enc.untouchable && !enc.down);
console.log("PASS lethal hit interrupts firing, protects the fall and preserves ammo on respawn");
