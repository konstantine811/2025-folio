// node_modules/.bin/esbuild scripts/level-kit-rifle.test.mjs --bundle --platform=node --format=esm | node --input-type=module
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AnimationMixer, Group, Quaternion, Texture, Vector3 } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { adaptMixamoClip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/character-animation/adapt-mixamo-clip.ts";
import { BladeCombat } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/blade-combat.ts";
import { buildSwordMotion } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/sword-motion.ts";
import { SWORD_URLS, swordFrame, swordTravel } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/sword-moves.ts";
import { CUT_TIME, SAW_ATTACKS, SAW_PERIOD, WEAPONS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/weapons.ts";
import { buildRig, NAMES, restoreRifle, sampleRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-animation.ts";
import { BACK_MOUNT, EquipMotion } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/back-carry.ts";
import { desertOutfit, dressPilot, fieldModel } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-armor.ts";
import { FieldPack, packModel } from "../src/components/page-partials/pages/experimental/three-scenes/games/arah/field-pack.ts";
import { buildSawMotion, SAW_URLS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/saw-motion.ts";
import { EQUIP, RIFLE, RIFLE_CLIPS, RIFLE_POINTS } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-config.ts";
import { buildRifleGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-grip.ts";
import { solveRifleGrip, solveSawGrip, solveDualGrip } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-ik.ts";
import { rifleRuntime, startReload, stepRifle, toggleRifle, useRifle } from "../src/components/page-partials/pages/experimental/three-scenes/character-controller/rifle/rifle-store.ts";
import { sampleHubConfig } from "../src/components/page-partials/pages/experimental/three-scenes/games/starter-hub/sample-hub.config.ts";
import { obriiPilotRig } from "../src/components/page-partials/pages/experimental/three-scenes/games/level-kit/components/obrii-pilot-rig.ts";

function bytes(path) {
  const data = readFileSync("public" + decodeURI(path));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
}

// Keep the actual GLB skeletons, including their different units and bind axes.
globalThis.self = globalThis;
const loader = new GLTFLoader();
loader.setDRACOLoader({ preload() {} });
loader.register(() => ({ name: "skip-mesh", loadMesh: () => Promise.resolve(new Group()) }));
const sources = Object.entries(RIFLE_CLIPS).map(([name, url]) => [name, new FBXLoader().parse(bytes(url), "")]);
const greatSword = SAW_URLS.map(url => new FBXLoader().parse(bytes(url), ""));
const swordTakes = SWORD_URLS.map(url => new FBXLoader().parse(bytes(url), ""));
const position = bone => bone.getWorldPosition(new Vector3());

for (const [path, scale, joints] of [
  [sampleHubConfig.modelPath, sampleHubConfig.modelScale, 6],
  ["/3d-models/obrii/pilot.glb", obriiPilotRig.scale, 15],
  ["/3d-models/ronin/human.glb", obriiPilotRig.scale, 15],
  ["/3d-models/viter/viter.glb", obriiPilotRig.scale, 15],
]) {
  const { scene } = await loader.parseAsync(bytes(path), "");
  const root = new Group();
  root.add(scene);
  root.scale.setScalar(scale);
  root.position.set(4, 1, -7);
  root.rotation.y = 1.4;
  const bones = new Map();
  scene.traverse(bone => {
    if (bone.isBone) bones.set(bone.name.replace(/^mixamorig/, "").toLowerCase(), bone);
  });
  const grip = buildRifleGrip(bones);
  const holder = new Group();
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(grip.holder);
  grip.right.hand.add(holder);
  const local = name => holder.worldToLocal(position(bones.get(name)));
  const hips = bones.get("hips");
  const rest = hips.position.clone();
  for (const [name, source] of sources) {
    // The reach for the weapon on the back or the belt plays with the grip released.
    if (["draw", "holster", "beltDraw", "beltStow"].includes(name)) continue;
    hips.position.copy(rest);
    const clip = adaptMixamoClip({
      source, target: scene, name, skipMissingBones: true,
      translationScale: rest.length() / source.getObjectByName("mixamorigHips").position.length(),
    });
    const tracks = clip.tracks.map(t => {
      const [bone, property] = t.name.split(".");
      return [scene.getObjectByName(bone)[property], t.createInterpolant()];
    });
    const reload = name === "reload";
    const aiming = name.startsWith("aim") || name === "fire";
    for (let frame = 0; frame < 24; frame++) {
      for (const [property, sampler] of tracks) property.fromArray(sampler.evaluate(frame * clip.duration / 24));
      root.updateMatrixWorld(true);
      const support = position(grip.left.hand);
      const target = new Vector3(frame % 2 ? -1.2 : 0.7, 3 * Math.sin(frame), frame % 3 ? 4 : 80)
        .applyQuaternion(root.quaternion).add(position(grip.right.arm));
      solveRifleGrip(root, grip, aiming ? target : null, +aiming, 1, +reload);
      const context = path + " " + name + " frame " + frame;
      if (aiming) {
        const muzzle = holder.localToWorld(RIFLE_POINTS.muzzle.clone());
        const forward = holder.getWorldDirection(new Vector3());
        assert.ok(forward.angleTo(target.sub(muzzle)) < 1e-5, "Off crosshair: " + context);
      }
      if (reload) {
        assert.ok(position(grip.left.hand).distanceTo(support) < 1e-6, "Reload hand was pinned: " + context);
      } else {
        // Opposite sides of the handguard, with the palm below it.
        assert.ok(local("lefthandindex3").x < 0 && local("lefthandthumb3").x > 0, context);
        assert.ok(local("lefthand").y < RIFLE_POINTS.handguard.y, context);
      }
      assert.ok(local("righthandindex1").x < 0 && local("righthandthumb3").x > 0, context);
      for (const arm of reload ? [grip.right] : [grip.right, grip.left]) {
        assert.ok(holder.worldToLocal(position(arm.hand)).distanceTo(arm.wrist) < 0.0001, "Wrist drift: " + context);
        const wrist = holder.getWorldQuaternion(new Quaternion()).multiply(arm.rotation);
        assert.ok(wrist.normalize().angleTo(arm.hand.getWorldQuaternion(new Quaternion()).normalize()) < 1e-4, context);
        assert.equal(arm.fingers.length, joints);
        for (const finger of arm.fingers) assert.ok(finger.bone.quaternion.angleTo(finger.rotation) < 1e-5, context);
      }
      if (!reload && name !== "fire") {
        holder.matrix.copy(grip.saw.holder);
        solveSawGrip(root, grip, (frame / 24) * SAW_PERIOD, 1);
        for (const side of ["right", "left"]) {
          const socket = grip.saw[side];
          assert.ok(local(side + "hand").distanceTo(socket.wrist) < 0.001, "Saw drift: " + context);
          const q = holder.getWorldQuaternion(new Quaternion()).multiply(socket.rotation);
          assert.ok(q.normalize().angleTo(grip[side].hand.getWorldQuaternion(new Quaternion()).normalize()) < 1e-4, context);
        }
        holder.matrix.copy(grip.holder);
      }
    }
  }
  const rig = buildRig(root, sources.map(([, source]) => source));
  const motion = buildSawMotion(root, greatSword);
  holder.matrix.copy(rig.grip.saw.holder);
  const idle = { weights: NAMES.map(n => Number(n === "idle")), times: NAMES.map(() => 0),
    armed: 1, fire: 0, reload: 0, reloadTime: 0 };
  sampleRifle(rig, idle, 0);
  const feet = ["leftfoot", "rightfoot"].map(name => bones.get(name));
  const planted = feet.map(position);
  const start = position(hips);
  for (let i = 0; i <= SAW_PERIOD * 100; i++) {
    sampleRifle(rig, idle, 0);
    const swing = i / 100;
    const blend = motion(0.01, swing, 1, 0, 0, true);
    solveSawGrip(root, rig.grip, swing, 1, blend, 1);
    if (swing === CUT_TIME) {
      const tip = holder.localToWorld(new Vector3(0, 0, 1.04)).sub(root.position);
      assert.ok(tip.y > 0 && tip.y < 1, "low cut reaches the leg " + tip.y);
    }
    if (i === 62) assert.ok(start.y - position(hips).y > 0.08, "brace with bent knees");
    feet.forEach((foot, j) => assert.ok(position(foot).distanceTo(planted[j]) < 0.01, "planted foot " + i));
    for (const side of ["left", "right"]) {
      assert.ok(local(side + "hand").distanceTo(rig.grip.saw[side].wrist) < 0.001, "standing wrist drift " + i);
    }
  }
  for (const [attack, { kind }] of SAW_ATTACKS.entries()) {
    const samples = [];
    for (let i = 0; i <= 145; i++) {
      sampleRifle(rig, idle, 0);
      const swing = i > 112 ? Infinity : i / 100;
      const guard = Math.max(0, Math.min(1, (i - 112) / 20));
      const action = { attack, guard, deflect: i > 138 ? 1 : 0 };
      const blend = motion(0.01, swing, 1, 0, 0, true, action);
      solveSawGrip(root, rig.grip, swing, 1, blend, 0, action);
      for (const side of ["left", "right"]) {
        assert.ok(local(side + "hand").distanceTo(rig.grip.saw[side].wrist) < 0.001, kind + " wrist drift " + i);
      }
      const tip = holder.localToWorld(new Vector3(0, 0, 1.04)).sub(root.position).applyQuaternion(root.quaternion.clone().invert());
      assert.ok(tip.y > 0, kind + " below floor " + i);
      samples.push(tip);
    }
    const [wind, cut, through] = [samples[28], samples[46], samples[64]];
    assert.ok(cut.z > 1.4 && Math.abs(cut.x) < 0.45, kind + " centre contact " + cut.toArray());
    if (kind === "diagonal" || kind === "spin") {
      assert.ok(samples[40].x < -0.45 && through.x > 0.6, "crosses the centre from high right");
      assert.ok(samples[40].y > cut.y + 0.4 && samples[56].y < cut.y - 0.35, "descending blade");
    }
    if (kind === "reverse") {
      assert.ok(samples[36].x > 0.8 && samples[56].x < -0.6);
      assert.ok(samples[36].y < cut.y && samples[56].y > cut.y, "rising return cut");
    }
    if (kind === "thrust") assert.ok(cut.z > wind.z + 0.38);
    if (kind === "overhead") assert.ok(wind.y > cut.y + 1 && through.y < cut.y - 0.6);
    assert.ok(samples[135].x > 0.35 && samples[135].z < cut.z, "bar crosses torso during guard");
  }
  const kick = { attack: 0, guard: 0, deflect: 0, kick: "front" };
  let support;
  for (let i = 0; i <= 112; i++) {
    sampleRifle(rig, idle, 0);
    const swing = i / 100;
    const blend = motion(0.01, swing, 1, 0, 0, true, kick);
    solveSawGrip(root, rig.grip, swing, 1, blend, 0, kick);
    for (const side of ["left", "right"]) {
      assert.ok(local(side + "hand").distanceTo(rig.grip.saw[side].wrist) < 0.001, "kick wrist " + i);
    }
    if (i === 30) support = position(feet[1]);
    if (i >= 30 && i < 65) assert.ok(position(feet[1]).distanceTo(support) < 0.01, "support slides during kick " + i);
    if (swing === CUT_TIME) {
      const boot = position(feet[0]).sub(root.position).applyQuaternion(root.quaternion.clone().invert());
      assert.ok(boot.z > 1.05 && boot.y > 0.95, "kick reaches torso " + boot.toArray());
      const tip = holder.localToWorld(new Vector3(0, 0, 1.04)).sub(root.position).applyQuaternion(root.quaternion.clone().invert());
      assert.ok(tip.z < 0 && tip.y > 0, "saw is held behind the kick");
    }
  }
  for (const distance of [0.7, 0.95, 1.2]) {
    const point = new Vector3(0, 0.25, distance).applyQuaternion(root.quaternion).add(root.position);
    const action = { attack: 0, guard: 0, deflect: 0, groundCut: { target: "crawl", point } };
    for (let i = 0; i <= 112; i++) {
      sampleRifle(rig, idle, 0);
      const swing = i / 100;
      const blend = motion(0.01, swing, 1, 0, 0, true, action);
      solveSawGrip(root, rig.grip, swing, 1, blend, 0, action);
      for (const side of ["left", "right"]) {
        assert.ok(local(side + "hand").distanceTo(rig.grip.saw[side].wrist) < 0.001, "ground cut wrist " + i);
      }
      assert.ok(holder.localToWorld(new Vector3(0, 0, 1.04)).y > root.position.y + 0.05, "tip clears floor " + i);
      if (i >= 46 && i <= 66) {
        const gap = holder.localToWorld(new Vector3(0, 0, 0.95)).distanceTo(point);
        assert.ok(gap < 0.1, "ground contact " + distance + " frame " + i + " gap " + gap);
      }
    }
  }
  const tips = [];
  for (let i = -30; i <= SAW_PERIOD * 100; i++) {
    const swing = i < 0 ? Infinity : i / 100;
    const blend = motion(0.01, swing, 1, i < 0 ? 0 : 3, (i + 30) / (31 + SAW_PERIOD * 100));
    solveSawGrip(root, rig.grip, swing, 1, blend);
    for (const side of ["left", "right"]) {
      assert.ok(local(side + "hand").distanceTo(rig.grip.saw[side].wrist) < 0.001, "pack wrist drift " + i);
    }
    if ([0.32, CUT_TIME, 0.63].includes(swing)) {
      const tip = holder.localToWorld(new Vector3(0, 0, 1.06)).sub(root.position).applyQuaternion(root.quaternion.clone().invert());
      tips.push(tip);
    }
  }
  assert.ok(tips[0].x < tips[1].x && tips[1].x < tips[2].x && tips[1].z > 1, "great sword swing crosses the target");
  console.log("PASS: Great Sword Pack and moving two-handed saw grip on " + path);
  holder.matrix.copy(rig.grip.blade.holder);
  const second = new Group();
  second.matrixAutoUpdate = false;
  second.matrix.copy(rig.grip.offhand);
  grip.left.hand.add(second);
  for (const pair of [false,true]) for (const [attack,{kind}] of SAW_ATTACKS.entries()) {
    for (let i=0;i<=132;i++) {
      const t = i>112 ? Infinity : i/100;
      const action = {attack,guard:Math.max(0,(i-112)/20),deflect:0};
      sampleRifle(rig,idle,0);
      const blend=motion(.01,t,1,0,0,true,action,true);
      if (pair) solveDualGrip(root,rig.grip,t,1,action);
      else solveSawGrip(root,rig.grip,t,1,blend,0,action,true);
      const context = [path,pair,kind,i].join(" ");
      for (const side of ["right","left"]) {
        const arm=rig.grip[side], socket=rig.grip.blade[side];
        const mount=pair && side==="left" ? second : holder;
        const wrist=position(arm.hand);
        const axis=new Vector3(0,1,0).applyQuaternion(arm.hand.getWorldQuaternion(new Quaternion()));
        assert.ok(axis.angleTo(wrist.clone().sub(position(arm.fore)))<Math.PI/2, "wrist folded "+side+" "+context);
        // The round grip permits roll but neither radial slip nor sliding along the hilt.
        mount.worldToLocal(wrist);
        assert.ok(Math.abs(Math.hypot(wrist.x,wrist.y)-Math.hypot(socket.wrist.x,socket.wrist.y))<.001,context);
        assert.ok(Math.abs(wrist.z-socket.wrist.z-(mount===second ? .06 : 0))<.001,context);
        if(joints===15 && i===46) {
          const tips=["index","middle","ring","pinky","thumb"].map(name=>{
            const tip=mount.worldToLocal(position(bones.get(side+"hand"+name+"4")));
            const radius=Math.hypot(tip.x,tip.y);
            assert.ok(radius>.026 && radius<.039, "finger "+name+" "+radius+" "+context);
            return tip.z;
          });
          for(let j=1;j<4;j++) assert.ok(tips[j-1]-tips[j]>.013, "finger overlap "+context);
        }
      }
    }
  }
  console.log("PASS: sword and dual wrist angles, closed grip and finger clearance on "+path);
  // The recorded long-sword strikes: both fists stay on the hilt, no wrist
  // folds, linked cuts have no pose jump and the standing foot stays put.
  const strike=buildSwordMotion(root,swordTakes);
  const blades=new BladeCombat();
  const r={blades,cooldown:0,sinceShot:Infinity,trigger:false,kickCooldown:0,guard:0,deflect:0,attack:0};
  const elbows={right:0,left:0};
  const slides=[];
  for(const strikes of ["light","heavy","spin","low light","low heavy"]) {
    const technique=strikes.replace("low ","");
    blades.scan=technique===strikes ? undefined : () => ({distance:1.2});
    let peak=0, floor=9;
    blades.reset();
    Object.assign(r,{cooldown:0,sinceShot:Infinity,trigger:technique==="light"});
    blades.queue(technique,r);
    let previous, tip;
    for(let i=0;i<150;i++) {
      blades.step(r,"sword",false,1/60,1/60);
      if(r.attack===2 || technique!=="light") r.trigger=false;
      sampleRifle(rig,idle,0);
      const blend=motion(1/60,Infinity,1,0,0,true,{...r,attack:0},true);
      strike(1/60,r);
      solveSawGrip(root,rig.grip,Infinity,1,blend,0,{...r,attack:0},true,blades.weight);
      const context=[path,strikes,r.attack,r.sinceShot.toFixed(2)].join(" ");
      for(const side of ["right","left"]) {
        const arm=rig.grip[side], socket=rig.grip.blade[side], wrist=position(arm.hand);
        const axis=new Vector3(0,1,0).applyQuaternion(arm.hand.getWorldQuaternion(new Quaternion()));
        const bend=axis.angleTo(wrist.clone().sub(position(arm.fore)));
        elbows[side]=Math.max(elbows[side],bend);
        assert.ok(bend<(blades.slam ? 1.75 : 1.6),"wrist folded "+side+" "+bend.toFixed(2)+" "+context);
        // The rear palm may tilt, but it has to stay closed around the axis.
        const palm=socket.wrist.clone().multiplyScalar(-rig.grip.blade.scale)
          .applyQuaternion(socket.rotation.clone().invert()).applyQuaternion(arm.hand.getWorldQuaternion(new Quaternion())).add(wrist);
        holder.worldToLocal(palm);
        const along=side==="left" ? palm.z : 0;
        assert.ok(Math.hypot(palm.x,palm.y)<.045 && Math.abs(along)<.05,"hand left the hilt "+palm.toArray().map(v=>v.toFixed(3))+" "+context);
      }
      const move=blades.move, at=swordTravel(move.clip,swordFrame(move,r.sinceShot,blades.flow));
      const point=holder.localToWorld(new Vector3(0,0,1.2));
      if(blades.low && r.cooldown) {
        peak=Math.max(peak,Math.min(position(rig.grip.right.hand).y,position(rig.grip.left.hand).y)-position(bones.get("head")).y);
        if(Math.abs(r.sinceShot-.46)<.09) floor=Math.min(floor,point.y-Math.min(...["left","right"].map(side=>position(bones.get(side+"toebase")).y)));
      }
      if(tip) assert.ok(point.distanceTo(tip)<(Math.abs(r.sinceShot-.46)<.16 ? (blades.slam ? 1.9 : 1.5) : 1.15),"blade jump "+point.distanceTo(tip).toFixed(2)+" "+context);
      tip=point;
      const soles=["Left","Right"].map(side=>position(bones.get(side.toLowerCase()+"toebase")).sub(root.position).applyQuaternion(root.quaternion.clone().invert()));
      const down=soles[0].y<soles[1].y ? 0 : 1;
      if(previous?.down===down && previous.serial===blades.serial && blades.weight>.99 && r.cooldown) {
        slides.push(Math.hypot(soles[down].x-previous.soles[down].x,soles[down].z-previous.soles[down].z+at-previous.at));
      }
      previous={soles,down,at,serial:blades.serial};
    }
    if(technique!==strikes) {
      assert.ok(peak>.2,"hands stay below the head "+strikes+" "+peak.toFixed(2));
      assert.ok(floor<.45,"the edge stops above the body "+strikes+" "+floor.toFixed(2));
    }
  }
  // The pair: each fist carries its own blade, and the one that cuts is out in front at the contact.
  const drift=[];
  for(const technique of ["light","heavy","low","riposte","spin"]) {
    blades.reset();
    blades.scan=technique==="low" ? () => ({distance:1.2}) : undefined;
    if(technique==="riposte") blades.counter=.5;
    Object.assign(r,{cooldown:0,sinceShot:Infinity,trigger:technique==="light"});
    blades.queue(technique==="low" || technique==="riposte" ? "light" : technique,r);
    const met=[];
    let previous;
    for(let i=0;i<170;i++) {
      const before=r.sinceShot, was=blades.serial;
      blades.step(r,"dual",false,1/60,1/60);
      if(r.attack===2 || technique!=="light") r.trigger=false;
      sampleRifle(rig,idle,0);
      motion(1/60,Infinity,1,0,0,true,{...r,attack:0},true);
      strike(1/60,r);
      const {move}=blades, clip=move.open ? 0 : blades.weight;
      solveDualGrip(root,rig.grip,clip ? Infinity : r.sinceShot,1,r,clip);
      const inBody=v=>v.sub(root.position).applyQuaternion(root.quaternion.clone().invert());
      if(was===blades.serial && before<CUT_TIME && r.sinceShot>=CUT_TIME && !move.open) {
        const tips=[second,holder].map(socket=>inBody(socket.localToWorld(new Vector3(0,0,blades.flip>.5 ? -.72 : .72))));
        const cutting=tips.filter((_,k)=>!move.hand || move.hand===(k ? "right" : "left"));
        const ahead=Math.max(...cutting.map(t=>t.z)), down=Math.min(...tips.map(t=>t.y));
        met.push(move);
        assert.ok(ahead>.75*root.scale.x/obriiPilotRig.scale || ahead>.75,"the blade is not in front at contact "+technique+" "+met.length+" "+ahead.toFixed(2));
        if(technique==="low") assert.ok(down<.75,"the points stay above a body on the ground "+down.toFixed(2));
      }
      const at=swordTravel(move.clip,swordFrame(move,r.sinceShot,blades.flow));
      const soles=["left","right"].map(side=>inBody(position(bones.get(side+"toebase"))));
      const down=soles[0].y<soles[1].y ? 0 : 1;
      if(previous?.down===down && previous.serial===blades.serial && blades.weight>.99 && r.cooldown)
        drift.push(Math.hypot(soles[down].x-previous.soles[down].x,soles[down].z-previous.soles[down].z+at-previous.at));
      previous={soles,down,at,serial:blades.serial};
    }
    assert.equal(met.length,{light:4,spin:0}[technique] ?? 1,technique);
  }
  const pairDrift=drift.sort((a,b)=>a-b)[drift.length>>1];
  assert.ok(pairDrift<.03,"the standing foot slides "+pairDrift);
  console.log("PASS: recorded strikes of the pair on "+path,"median sole drift cm/frame",(100*pairDrift).toFixed(2));
  console.log("PASS: recorded sword strikes on "+path, "wrist bend", elbows.right.toFixed(2), elbows.left.toFixed(2), "median sole drift cm/frame", (100*slides.sort((a,b)=>a-b)[slides.length>>1]).toFixed(2));
  console.log("PASS: rifle grip, aim, recoil and reload on " + path);
}

// The transfer may move the weapon, but must leave the recorded pilot pose intact.
{
  const glb = new GLTFLoader().register(() => ({ name: "EXT_texture_webp", loadTexture: async () => new Texture() }));
  const { scene: body, animations } = await glb.parseAsync(bytes(fieldModel), "");
  const root = new Group();
  root.add(body);
  body.scale.setScalar(obriiPilotRig.scale);
  body.rotation.y = Math.PI;
  const undress = dressPilot(body, desertOutfit);
  const pack = new FieldPack(root, body.getObjectByName("ArahOutfit"), (await glb.parseAsync(bytes(packModel), "")).scene);
  const mount = root.getObjectByName(BACK_MOUNT);
  const rig = buildRig(root, sources.map(([, group]) => group));
  const mixer = new AnimationMixer(body);
  mixer.clipAction(animations.find(clip => clip.name === "Walk")).play();
  const holder = new Group();
  holder.matrixAutoUpdate = false;
  const walk = NAMES.indexOf("walk");
  const b = { weights: NAMES.map((_, i) => +(walk === i)), times: NAMES.map(() => 0), fire: 0, reload: 0, reloadTime: 0 };
  for (const weapon of ["ak", "machineGun", "saw"]) {
    const hand = weapon === "saw" ? rig.grip.saw.right : rig.grip.right;
    const model = (await glb.parseAsync(bytes(WEAPONS[weapon].url), "")).scene;
    holder.add(model);
    for (const hz of [30, 60, 120]) {
      const motion = new EquipMotion();
      const dt = 1 / hz;
      b.armed = 0;
      let last;
      function tick(draw) {
        b.equipIndex = NAMES.indexOf(draw ? "draw" : "holster");
        const p = motion.advance(draw, true, dt, rig.clips[b.equipIndex].duration);
        const layered = draw || motion.active;
        b.armed += (Number(layered) - b.armed) * (1 - Math.exp(-(layered ? 14 : 10) * dt));
        if (b.armed > .999) b.armed = 1;
        b.equip = motion.clipWeight;
        b.equipTime = motion.clipTime;
        root.rotation.y += .4 * dt;
        mixer.update(dt);
        restoreRifle(rig);
        b.times[walk] = mixer.time % rig.clips[walk].duration;
        const held = mount.carry(rig, holder, weapon, p);
        sampleRifle(rig, b, 0);
        if (weapon === "saw") solveSawGrip(root, rig.grip, Infinity, held ? 1 : b.armed);
        else solveRifleGrip(root, rig.grip, null, 0, b.armed * (1 - b.equip), 0, 1, WEAPONS[weapon].heavy);
        for (const c of rig.channels) c.written.copy(c.bone.quaternion);
        rig.pelvis.written.copy(rig.pelvis.bone.position);
        pack.update(dt);
        for (const c of rig.channels) {
          assert.ok(c.bone.quaternion.equals(c.written), "pack changed " + c.bone.name);
        }
        mount.updateWorldMatrix(true, false);
        holder.updateWorldMatrix(true, false);
        const matrix = mount.matrixWorld.clone().invert().multiply(holder.matrixWorld);
        const at = v => v.clone().applyMatrix4(matrix);
        const points = [at(hand.wrist), at(RIFLE_POINTS.stock), at(RIFLE_POINTS.muzzle)];
        if (p >= EQUIP.swap + EQUIP.blend) {
          const wrist = mount.worldToLocal(position(rig.grip.right.hand));
          assert.ok(wrist.distanceTo(points[0]) < .001, weapon + " wrist leaves the grip at " + p);
        }
        // Bound the change across the old one-frame snap, including the muzzle.
        if (last && Math.abs(p - EQUIP.swap) <= EQUIP.blend + .04) {
          for (let i = 0; i < points.length; i++) {
            const limit = weapon === "saw" ? 19 : i === 2 ? 16 : 8;
            assert.ok(last[i].distanceTo(points[i]) < limit * dt, weapon + " snaps at " + p + " at " + hz + " Hz");
          }
        }
        last = points;
      }
      tick(false);
      assert.equal(holder.parent, mount);
      if (weapon !== "saw" && hz === 60) {
        assert.ok(last[2].y < last[1].y - .8, "muzzle down");
        // Inner surface of the actual receiver at both metal pads, in mount space.
        model.updateWorldMatrix(true, true);
        for (const y of [-.136, .136]) {
          let inner = Infinity;
          model.traverse(node => {
            if (!node.isMesh) return;
            const m = mount.matrixWorld.clone().invert().multiply(node.matrixWorld);
            const positions = node.geometry.getAttribute("position"), v = new Vector3();
            for (let i = 0; i < positions.count; i++) {
              v.fromBufferAttribute(positions, i).applyMatrix4(m);
              if (Math.abs(v.y - y) < .026 && Math.abs(v.z) < .057) inner = Math.min(inner, v.x);
            }
          });
          assert.ok(Math.abs(inner) < .008, weapon + " misses the pack pad at " + y);
        }
      }
      for (const draw of [true, false]) {
        let frames = 0;
        do {
          tick(draw);
          assert.ok(++frames <= 2 * hz);
        } while (motion.active);
        assert.ok(Math.abs(frames * dt - 5 / 3 / EQUIP.rate) < dt + 1e-5);
        assert.equal(holder.parent, draw ? rig.grip.right.hand : mount);
      }
      // Reverse twice around the hand-off without restarting either clip.
      for (const [draw, end] of [[true, .56], [false, .32], [true, .76], [false, 0]]) {
        while (draw ? motion.progress < end : motion.progress > end) tick(draw);
      }
    }
    holder.remove(model);
  }
  pack.dispose();
  undress();
  console.log("PASS: original reach, seated receivers and smooth weapon transfer at 30, 60 and 120 Hz");
}

rifleRuntime.mounted = true;
toggleRifle();
rifleRuntime.trigger = true;
assert.ok(useRifle.getState().equipping && !stepRifle(1 / 60));
useRifle.setState({ ammo: 1 });
startReload();
assert.equal(rifleRuntime.reload, -1);
rifleRuntime.mounted = false;
toggleRifle();
useRifle.setState({ ammo: RIFLE.magazine });

toggleRifle();
rifleRuntime.trigger = true;
assert.ok(stepRifle(1 / 60) && useRifle.getState().firing);
rifleRuntime.trigger = false;
stepRifle(2 / RIFLE.fireRate);
assert.equal(useRifle.getState().firing, false);
startReload();
assert.equal(stepRifle(RIFLE.reloadSeconds), false);
assert.equal(useRifle.getState().ammo, RIFLE.magazine);
toggleRifle();
assert.equal(useRifle.getState().armed, false);
console.log("PASS: trigger release, reload and holster");
