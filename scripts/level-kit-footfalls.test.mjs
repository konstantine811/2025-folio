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
import { obriiPilotRig, pilotClips } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";
import { RIFLE, RIFLE_CLIPS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { adaptRifleClips } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-animation.ts";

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
  // A respawn can still report the floor at the previous location for one tick.
  root.position.z -= 21;
  solver.update(root, dt, true, () => ({ y: -.5, nx: 0, ny: 1, nz: 0 }));
  assert.equal(solver.pelvis, 0, "a stale ground hit cannot fold the knees at respawn");
  tick(true);
  assert.ok(solver.rig.legs.every(leg => leg.ground === 0), "sample the new ground immediately");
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

// Measure the actual foot crossings and contact speed. A global slowdown
// could meet the cadence limits but would slide the planted boot forward.
const pilot = await loader.parseAsync(bytes("/3d-models/arah/pilot.glb"), "");
const settings = obriiPilotRig;
const fbx = url => new FBXLoader().parse(bytes(decodeURI(url)), "");
const clips = pilotClips(pilot.scene, pilot.animations, fbx(settings.runClip));
const model = new Group();
model.add(pilot.scene);
model.scale.setScalar(settings.scale);
const bone = name => model.getObjectByName("mixamorig" + name);
const gait = new AnimationMixer(pilot.scene);
const rifle = adaptRifleClips(model, bone("Hips"), Object.values(RIFLE_CLIPS).map(fbx), false);
const pilotClip = name => clips.find(c => c.name === name) ?? rifle.find(c => c.name === "RIFLE_" + name);
for (const name of ["Walk", "Run", "walk", "sprint", "run"]) {
  const walking = name.toLowerCase() === "walk";
  const speed = settings.runSpeed * (walking ? settings.walkMultiplier : 1);
  const travel = settings.travel[name] ?? settings.rifleTravel[name];
  const clip = pilotClip(name);
  for (const fps of [30, 60, 120]) {
    const cycle = travel / speed;
    const action = gait.clipAction(clip).reset().play();
    action.setEffectiveTimeScale(clip.duration / cycle);
    const left = bone("LeftToeBase"), right = bone("RightToeBase");
    const a = new Vector3(), b = new Vector3();
    const drift = [];
    let crossings = 0, last;
    for (let i = 0; i <= Math.round(4 * cycle * fps); i++) {
      model.position.z = speed * i / fps;
      gait.update(i ? 1 / fps : 0);
      left.getWorldPosition(a);
      right.getWorldPosition(b);
      if (last && (a.z - b.z) * last.span < 0) crossings++;
      if (last && a.y < .018 && last.y < .018) drift.push(Math.abs(a.z - last.z) * fps);
      last = { span: a.z - b.z, y: a.y, z: a.z };
    }
    gait.stopAllAction();
    const pace = crossings * 60 / (4 * cycle);
    const context = name + " at " + fps + " Hz";
    assert.ok(walking ? pace > 95 && pace < 132 : pace > 145 && pace < 210, context + " pace " + pace);
    drift.sort((a, b) => a - b);
    assert.ok(drift[Math.floor(drift.length / 2)] < speed * .16, context + " planted foot drift");
  }
}
console.log("PASS: pilot cadence and boot contact at 30, 60 and 120 Hz");

// A knee can pop at toe-off or full extension even when the footprints are
// perfect. Measure the change in displacement across three consecutive frames
// after IK, including the loop seam. For smooth motion this scales with dt².
for (const name of ["Walk", "Run", "walk", "aimWalk", "sprint", "run"]) {
  const walking = name.toLowerCase().includes("walk");
  const speed = name === "aimWalk" ? RIFLE.aimMoveSpeed * settings.aimWalkMultiplier
    : settings.runSpeed * (walking ? settings.walkMultiplier : 1);
  const clip = pilotClip(name);
  const cycle = (settings.travel[name] ?? settings.rifleTravel[name]) / speed;
  // Include a straight run across the slanted sand near the ARAH spawn.
  for (const fps of [30, 60, 120]) for (const [slope, cross] of [[0, 0], [-.25, 0], [.25, 0], [-.025, -.12]]) {
    const solver = new FootIKSolver(settings.footRest);
    const ground = (x, z) => ({ y: slope*z + cross*x, nx: -cross, ny: 1, nz: -slope });
    const torso = ["Spine2", "Head", "LeftArm", "RightArm"].map(joint => ({
      bone: bone(joint), last: new Vector3(), step: new Vector3(), peak: 0,
    }));
    let high = -Infinity, low = Infinity;
    const legs = [0, 1].map(() => ({
      knee: new Vector3(), step: new Vector3(), peak: 0, front: -Infinity, back: Infinity,
      contact: Infinity,
    }));
    const p = new Vector3(), step = new Vector3();
    gait.clipAction(clip).reset().play().setEffectiveTimeScale(clip.duration / cycle);
    for (let frame = 0; frame < 3 * cycle * fps; frame++) {
      const z = frame * speed / fps;
      model.position.set(0, z * slope + .005, z);
      gait.update(1 / fps);
      solver.update(model, 1 / fps, true, ground);
      // A smooth knee relative to the hips can still hide a jolt of the
      // whole torso. Measure relative to the controller, after foot placement.
      for (const t of torso) {
        t.bone.getWorldPosition(p).sub(model.position);
        step.subVectors(p, t.last);
        if (frame > fps * .5) {
          t.peak = Math.max(t.peak, step.distanceTo(t.step));
          if (t === torso[0]) {
            high = Math.max(high, p.y);
            low = Math.min(low, p.y);
          }
        }
        t.last.copy(p);
        t.step.copy(step);
      }
      solver.rig.legs.forEach(({ knee, foot, toe }, i) => {
        const leg = legs[i];
        knee.getWorldPosition(p).sub(model.position);
        step.subVectors(p, leg.knee);
        if (frame > fps * .5) {
          leg.peak = Math.max(leg.peak, step.distanceTo(leg.step));
          leg.front = Math.max(leg.front, p.z);
          leg.back = Math.min(leg.back, p.z);
          for (const joint of [foot, toe]) {
            const world = joint.getWorldPosition(new Vector3());
            const rest = joint === foot ? settings.footRest.ankle : settings.footRest.toe;
            leg.contact = Math.min(leg.contact, world.y - ground(world.x, world.z).y - rest);
          }
        }
        leg.knee.copy(p);
        leg.step.copy(step);
      });
    }
    gait.stopAllAction();
    const gaitName = JSON.stringify({ name, fps, slope, cross });
    const shoulderLimit = (walking ? .005 : .008) * (60 / fps) ** 2 + .001;
    for (const t of torso) {
      assert.ok(t.peak < shoulderLimit, gaitName + " jolt at " + t.bone.name + " " + t.peak);
    }
    const maxBounce = Math.abs(slope) > .1 ? .08 : .05;
    assert.ok(high - low > .01 && high - low < maxBounce, gaitName + " chest travel " + (high - low));
    const limit = ((walking ? .012 : .021) + (slope ? .006 : 0)) * (60 / fps) ** 2 + .003;
    legs.forEach((leg, i) => {
      const context = gaitName + (i ? " right" : " left");
      assert.ok(leg.peak < limit, context + " knee pop " + leg.peak);
      assert.ok(leg.front - leg.back > (walking ? .18 : .38), context + " knee still swings");
      assert.ok(Math.abs(leg.contact) < (slope ? .02 : .008), context + " boot contact " + leg.contact);
    });
  }
}
console.log("PASS: pilot torso, shoulders, head, knees and boot contact at 30, 60 and 120 Hz");

// Sample the same post-IK bones as Play. A low swing can have a high plant
// weight for several frames before the boot actually takes the load.
for (const name of ["walk", "aimWalk", "Walk"]) {
  const clip = pilotClip(name);
  const travel = settings.travel[name] ?? settings.rifleTravel[name];
  const speed = name === "aimWalk" ? RIFLE.aimMoveSpeed * settings.aimWalkMultiplier : settings.runSpeed * settings.walkMultiplier;
  const cycle = travel / speed;
  for (const slope of [0, -.25, .25]) for (const fps of [15, 30, 60, 120]) {
    const context = JSON.stringify({ name, slope, fps });
    const solver = new FootIKSolver(settings.footRest);
    const ground = (_x, z) => ({ y: slope*z, nx: 0, ny: 1, nz: -slope });
    const steps = [];
    const pose = trackFootfalls([{ stamp(heel, toe, side) {
      const leg = solver.rig.legs[side === 1 ? 0 : 1];
      const ankle = leg.foot.getWorldPosition(new Vector3());
      assert.ok(Math.hypot(ankle.x-heel.x, ankle.z-heel.z) < .04, context + " stamp under shoe");
      assert.ok(toe.z-heel.z > .08, context + " no toe-off stamp");
      if (side === 1) {
        const yaw = Math.atan2(toe.x-heel.x, toe.z-heel.z);
        assert.ok(yaw > -.06 && yaw < .36, context + " left toe pointing forward");
      }
      steps.push({ side, z: heel.z });
      return true;
    } }]);
    gait.clipAction(clip).reset().play().setEffectiveTimeScale(clip.duration / cycle);
    for (let frame=0; frame<4*cycle*fps; frame++) {
      const z = frame*speed/fps;
      model.position.set(0, z*slope+.005, z);
      gait.update(frame ? 1/fps : 0);
      solver.update(model, 1/fps, true, ground);
      if (name === "walk") {
        const knee = bone("LeftLeg").getWorldPosition(new Vector3());
        const ankle = bone("LeftFoot").getWorldPosition(new Vector3());
        assert.ok(knee.x > .07 && Math.abs(ankle.x-knee.x) < .045, context + " left shin alignment");
      }
      pose(solver, true, ground, model.position, true, 1/fps, 0, false, true);
    }
    gait.stopAllAction();
    const expected = (name === "Walk" ? 4 : 2)*4;
    assert.ok(Math.abs(steps.length-expected) <= 1, context + " step count " + steps.length);
    for (let i=1; i<steps.length; i++) {
      assert.equal(steps[i].side, -steps[i-1].side, context + " alternate feet");
      assert.ok(steps[i].z-steps[i-1].z > .4, context + " one print per step");
    }
  }
}
console.log("PASS: pilot left knee, boot heading and single planted walking prints on flat sand and slopes");
