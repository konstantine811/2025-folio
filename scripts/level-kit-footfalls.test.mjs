// node_modules/.bin/esbuild scripts/level-kit-footfalls.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Group, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { trackFootfalls } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/landscape/desert-tracks.ts";
import { FootIKSolver } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/foot-ik-core.ts";
import { adaptMixamoClip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/adapt-mixamo-clip.ts";
import { sampleHubConfig } from "../src/components/page-partials/pages/experimental/three-scenes/games/starter-hub/sample-hub.config.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { RIFLE_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";

function bytes(path) {
  const data=readFileSync("public"+path);
  return data.buffer.slice(data.byteOffset,data.byteOffset+data.length);
}
// Load the actual bones and clips, skipping compressed meshes and textures.
globalThis.self=globalThis;
const loader=new GLTFLoader();
loader.setDRACOLoader({preload(){}});
loader.register(()=>({name:"skip-mesh",loadMesh:()=>Promise.resolve(new Group())}));
const {scene,animations}=await loader.parseAsync(bytes(sampleHubConfig.modelPath),"");
const pack=sampleHubConfig.locomotionPack;
const source=new FBXLoader().parse(bytes(pack.dir+"/"+pack.files.idle),"");
const idle=adaptMixamoClip({source,target:scene,name:"PACK_IDLE",skipMissingBones:true});
const run=animations.find(a=>a.name===sampleHubConfig.animationNames.run);
const root=new Group();
root.scale.setScalar(sampleHubConfig.modelScale);
root.add(scene);
const mixer=new AnimationMixer(scene);
for(const slope of [0,-.25,.25]) {
  for(const fps of slope ? [15,30,60] : [4,5,8,15,30,60]) {
    const solver=new FootIKSolver(sampleHubConfig.footRest),dt=1/fps;
    const ground=(_x,z)=>({y:slope*z,nx:0,ny:1,nz:-slope});
    const steps=[];
    const pose=trackFootfalls([{stamp(heel,toe,side){
      steps.push({x:heel.x,z:heel.z,side});
      return true;
    }}]);
    function tick(moving) {
      mixer.update(dt);
      solver.update(root,dt,true,ground,!moving);
      pose(solver,true,ground,root.position,moving,dt);
    }
    mixer.stopAllAction();
    root.position.set(0,0,0);
    mixer.clipAction(idle).reset().play();
    for(let n=0;n<40;n++) tick(false);
    mixer.stopAllAction();
    mixer.clipAction(run).reset().play();
    for(let i=0;i<fps*5;i++) {
      root.position.z+=6.8*dt;
      root.position.y=root.position.z*slope;
      tick(true);
    }
    const context=JSON.stringify({fps,slope,sides:steps.map(s=>s.side)});
    assert.ok(steps.length>=12 && steps.length<=14,context);
    for(let i=1;i<steps.length;i++){
      assert.equal(steps[i].side,-steps[i-1].side,context);
      assert.ok(steps[i].z>steps[i-1].z,context);
      assert.ok(steps[i].x*steps[i].side>.075,context);
    }
  }
}
console.log("PASS: hub rig alternates both feet on flat sand and slopes");

// Press W on the first playable frame. Neither a swinging foot nor the
// pelvis height of an incoming weapon clip can define the standing clearance.
const weapon = new FBXLoader().parse(bytes(decodeURI(RIFLE_CLIPS.idle)), "");
const worldY = node => node.getWorldPosition(new Vector3()).y;
for (const [config, scale, offset, runName, idleName] of [
  [sampleHubConfig, sampleHubConfig.modelScale, -0.01, "RUN", "IDLE"],
  [obriiPilotRig, obriiPilotRig.scale, 0.005, "Run", "Idle"],
]) {
  const { scene, animations } = await loader.parseAsync(bytes(config.modelPath), "");
  const root = new Group();
  root.add(scene);
  root.scale.setScalar(scale);
  root.position.y = offset;
  const weaponIdle = adaptMixamoClip({
    source: weapon, target: scene, name: "rifle", skipMissingBones: true,
    translationScale: scene.getObjectByName("mixamorigHips").position.length() /
      weapon.getObjectByName("mixamorigHips").position.length(),
  });
  const mixer = new AnimationMixer(scene);
  const solver = new FootIKSolver(config.footRest);
  const ground = () => ({ y: 0, nx: 0, ny: 1, nz: 0 });
  const dt = 1 / 60;
  const tick = (moving, grounded = true) => {
    mixer.update(dt);
    solver.update(root, dt, grounded, ground, !moving);
  };
  const play = clip => {
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
  };
  play(animations.find(clip => clip.name === runName));
  let swing = 0;
  for (let i = 0; i < 50; i++) {
    tick(true);
    for (const leg of solver.rig.legs) swing = Math.max(swing, worldY(leg.foot) - config.footRest.ankle);
  }
  assert.ok(swing > 0.1, "running still lifts a foot");
  for (const clip of [animations.find(clip => clip.name === idleName), weaponIdle]) {
    play(clip);
    for (let i = 0; i < 90; i++) {
      tick(false);
      if (i < 50) continue;
      for (const leg of solver.rig.legs) {
        const gap = Math.min(worldY(leg.foot) - config.footRest.ankle, worldY(leg.toe) - config.footRest.toe);
        assert.ok(Math.abs(gap) < 0.006, `${config.modelPath} ${clip.name} sole gap ${gap} m`);
      }
    }
  }
  root.position.y += 1;
  for (let i = 0; i < 30; i++) tick(false, false);
  assert.equal(solver.ikWeight, 0);
  assert.ok(solver.rig.legs.every(leg => worldY(leg.foot) > 0.9), "jump clears the ground");
}
console.log("PASS: both rigs plant after a running start, with and without the AK, and release in the air");
