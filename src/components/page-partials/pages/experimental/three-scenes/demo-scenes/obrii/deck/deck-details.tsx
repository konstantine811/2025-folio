import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, DynamicDrawUsage,
  Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, Quaternion, Raycaster,
  ShaderMaterial, SphereGeometry, Vector3, type Object3D,
} from "three";
import { deckLight } from "./deck-light";
import { vents } from "./deck-layout";
import { lifeCues } from "../audio/interface-cues";
import { deckHeight, type Journey } from "../tour/journey";
import { remark, shipPulse, useShipLife } from "../ship/ship-life";

const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
const { sin, cos, exp, random, min, hypot, PI } = Math;


// --- Drips into a puddle ------------------------------------------------------

const PUDDLE = { x: .95, z: 3.3 };

function puddle(deck: Object3D) {
  const ray = new Raycaster(new Vector3(PUDDLE.x, 1.6, PUDDLE.z), new Vector3(0, 1, 0), 0, 3);
  deck.updateMatrixWorld(true);
  const ceiling = ray.intersectObject(deck, true)[0]?.point.y ?? 2.7;
  const floor = deckHeight(PUDDLE.z, PUDDLE.x) + .004;
  const wet = new MeshBasicMaterial({ color: "#07090a", transparent: true, opacity: .55, depthWrite: false });
  const water = new Mesh(new CircleGeometry(.4, 28), wet);
  water.rotation.x = -PI / 2;
  water.scale.set(1, .72, 1);
  water.position.set(PUDDLE.x, floor, PUDDLE.z);
  const rings = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, drops: { value: [-9, -9, -9, -9] }, tint: { value: new Color() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
    `,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform float drops[4];
      uniform vec3 tint;
      varying vec2 vUv;
      void main() {
        float r = length(vUv), light = 0.;
        for (int i = 0; i < 4; i++) {
          float age = time - drops[i];
          if (age < 0. || age > 2.5) continue;
          float front = age * .55;
          for (int k = 0; k < 3; k++) {
            float ring = front - float(k) * .09;
            light += exp(-pow((r - ring) / .018, 2.)) * exp(-age * 2.1) * (1. - float(k) * .3);
          }
        }
        // A faint sheen on the water's surface, brightest towards the rim.
        float sheen = .06 * smoothstep(.2, .9, r) * (1. - smoothstep(.9, 1., r));
        gl_FragColor = vec4(tint * (light * .9 + sheen) * (1. - smoothstep(.85, 1., r)), 1.);
      }
    `,
  });
  const surface = new Mesh(new PlaneGeometry(.8, .8 * .72), rings);
  surface.rotation.x = -PI / 2;
  surface.position.set(PUDDLE.x, floor + .002, PUDDLE.z);
  const dropMaterial = new MeshBasicMaterial({ color: "#c7d2d4", transparent: true, opacity: .85 });
  const drop = new Mesh(new SphereGeometry(.011, 8, 6), dropMaterial);
  drop.position.set(PUDDLE.x + .05, ceiling - .01, PUDDLE.z - .04);
  const group = new Group();
  group.name = "Калюжа конденсату";
  group.userData.camExcludeCollision = true;
  group.add(water, surface, drop);
  return { group, rings, drop, ceiling, floor, materials: [wet, rings, dropMaterial], hang: 0, fall: -1, slot: 0, next: 0, splash: 0, said: false };
}

// --- Steam from the low vents --------------------------------------------------

const PER_VENT = 44;

function steam() {
  const outlets = vents.filter(v => v[1] < .5).map(([x, y, z, , , facing]) => ({
    at: new Vector3(x, y, z), out: new Vector3(facing === "x" ? 1 : facing === "-x" ? -1 : 0, 0, facing === "z" ? 1 : facing === "-z" ? -1 : 0),
    next: 6 + random() * 12, emit: 0, slot: 0,
  }));
  const count = outlets.length * PER_VENT;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage));
  geometry.setAttribute("age", new BufferAttribute(new Float32Array(count).fill(1), 1).setUsage(DynamicDrawUsage));
  const velocity = new Float32Array(count * 3);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { pixels: { value: 1000 }, power: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float age;
      uniform float pixels;
      varying float vAlpha;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        vAlpha = age < 1. ? smoothstep(0., .08, age) * pow(1. - age, 1.6) : 0.;
        gl_PointSize = age < 1. ? clamp((.12 + .7 * age) * pixels / -view.z, 2., 260.) : 0.;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float power;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - .5);
        float puff = smoothstep(.5, 0., d);
        gl_FragColor = vec4(vec3(.72, .76, .77) * (.4 + .6 * power), puff * puff * vAlpha * .22);
      }
    `,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.name = "Пара з решіток";
  points.userData.camExcludeCollision = true;
  return { points, material, outlets, velocity };
}

// --- Footprints in the dust ----------------------------------------------------

const PRINTS = 90;

function footprints() {
  const geometry = new PlaneGeometry(.12, .29);
  // Flat on the deck with the toe along +Z, the pilot's forward.
  geometry.rotateX(-PI / 2).rotateY(PI);
  const born = new InstancedBufferAttribute(new Float32Array(PRINTS).fill(-999), 1);
  born.setUsage(DynamicDrawUsage);
  geometry.setAttribute("born", born);
  const material = new ShaderMaterial({
    // Left prints are mirrored instances, so draw both faces.
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float born;
      uniform float time;
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vUv = uv;
        float age = time - born;
        vFade = smoothstep(0., .15, age) * (1. - smoothstep(18., 30., age));
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vFade;
      void main() {
        vec2 p = vUv - .5;
        // A boot sole: a broad forefoot, a narrow waist and a heel block.
        float toe = length((p - vec2(.04, .2)) * vec2(2.3, 1.55));
        float waist = length((p - vec2(.0, 0.)) * vec2(3.3, 1.9));
        float heel = length((p - vec2(-.01, -.27)) * vec2(2.6, 2.9));
        float sole = min(min(toe, waist), heel);
        float body = 1. - smoothstep(.36, .46, sole);
        // Lugs in the tread leave lighter lines inside the print.
        float tread = .7 + .3 * step(.5, fract(vUv.y * 11.));
        gl_FragColor = vec4(vec3(.02, .02, .018), body * tread * vFade * .3);
      }
    `,
  });
  const mesh = new InstancedMesh(geometry, material, PRINTS);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const hidden = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < PRINTS; i++) mesh.setMatrixAt(i, hidden);
  mesh.frustumCulled = false;
  mesh.name = "Сліди в пилу";
  mesh.userData.camExcludeCollision = true;
  return { mesh, material, born, last: new Vector3(Infinity, 0, 0), travel: 0, side: 1, slot: 0 };
}

export function DeckDetails({ deck, trip, actor, playing }: { deck: Object3D; trip: Journey; actor: Vector3; playing: boolean }) {
  const water = useMemo(() => puddle(deck), [deck]);
  const vapour = useMemo(steam, []);
  const prints = useMemo(footprints, []);
  const scratch = useMemo(() => ({
    light: new Color(), matrix: new Matrix4(), quaternion: new Quaternion(), position: new Vector3(), scale: new Vector3(),
    up: new Vector3(0, 1, 0),
  }), []);

  useEffect(() => () => {
    water.group.traverse(o => { if (o instanceof Mesh) o.geometry.dispose(); });
    water.materials.forEach(m => m.dispose());
    vapour.points.geometry.dispose();
    vapour.material.dispose();
    prints.mesh.geometry.dispose();
    prints.material.dispose();
  }, [water, vapour, prints]);

  useFrame(({ camera, clock, size, viewport }, delta) => {
    const still = !!reduced?.matches;
    const dt = still ? 0 : min(delta, .05);
    const t = clock.elapsedTime;
    const audio = trip.audio;
    const { alarm } = useShipLife.getState();
    const power = shipPulse.power;
    const fov = "fov" in camera ? (camera.fov as number) : 30;
    const pixels = size.height * viewport.dpr / (2 * Math.tan(fov * PI / 360));

    // Condensation: a bead swells on the pipe, lets go and lands in the puddle.
    const wet = water;
    const dropMesh = wet.drop;
    wet.rings.uniforms.time.value = t;
    deckLight(wet.rings.uniforms.tint.value, PUDDLE.x, wet.floor + .3, PUDDLE.z).multiplyScalar(.8);
    if (wet.fall < 0) {
      wet.hang += dt / (1.3 + .9 * sin(wet.slot * 1.7) ** 2);
      dropMesh.scale.setScalar(.3 + .7 * min(1, wet.hang));
      dropMesh.position.y = wet.ceiling - .012 - .006 * min(1, wet.hang);
      if (wet.hang >= 1) wet.fall = 0;
    } else {
      wet.fall += dt;
      dropMesh.position.y = wet.ceiling - .02 - 4.9 * wet.fall * wet.fall;
      dropMesh.scale.set(.8, 1.6, .8);
      if (dropMesh.position.y <= wet.floor) {
        wet.rings.uniforms.drops.value[wet.slot++ % 4] = t;
        wet.fall = -1;
        wet.hang = 0;
      }
    }
    // Stepping in the water sends out its own rings.
    const inPuddle = hypot(actor.x - PUDDLE.x, (actor.z - PUDDLE.z) / .72) < .4;
    if (playing && inPuddle && t > wet.splash) {
      wet.splash = t + .45;
      wet.rings.uniforms.drops.value[wet.slot++ % 4] = t;
      if (!wet.said) {
        wet.said = true;
        remark("drip");
      }
    }

    // Steam: a puff from each low vent every 10 – 25 s, every few seconds in an alarm.
    const pos = vapour.points.geometry.attributes.position.array as Float32Array;
    const age = vapour.points.geometry.attributes.age.array as Float32Array;
    vapour.outlets.forEach((vent, v) => {
      vent.next -= dt;
      if (vent.next <= 0) {
        vent.next = alarm ? 2.5 + random() * 3 : 10 + random() * 15;
        vent.emit = .45;
        audio?.effect(lifeCues.steam, [vent.at.x, vent.at.y, vent.at.z], 11, .75, .9 + .2 * random());
      }
      if (vent.emit > 0) {
        vent.emit -= dt;
        for (let k = 0; k < 2; k++) {
          const i = v * PER_VENT + (vent.slot++ % PER_VENT);
          pos.set([vent.at.x + vent.out.x * .05, vent.at.y + (random() - .5) * .2, vent.at.z + (random() - .5) * .3], 3 * i);
          const s = 1.6 + random() * 1.2;
          vapour.velocity.set([vent.out.x * s + (random() - .5) * .5, .15 + random() * .35, vent.out.z * s + (random() - .5) * .9], 3 * i);
          age[i] = 0;
        }
      }
    });
    for (let i = 0; i < age.length; i++) {
      if (age[i] >= 1) continue;
      age[i] = min(1, age[i] + dt / 2.6);
      const drag = exp(-dt * 1.4);
      vapour.velocity[3 * i] *= drag;
      vapour.velocity[3 * i + 2] *= drag;
      vapour.velocity[3 * i + 1] = vapour.velocity[3 * i + 1] * drag + .5 * dt;
      for (let j = 0; j < 3; j++) pos[3 * i + j] += vapour.velocity[3 * i + j] * dt;
    }
    vapour.points.geometry.attributes.position.needsUpdate = true;
    vapour.points.geometry.attributes.age.needsUpdate = true;
    vapour.material.uniforms.pixels.value = pixels;
    vapour.material.uniforms.power.value = power;

    // Prints: alternate feet every stride while the pilot walks the deck.
    prints.material.uniforms.time.value = t;
    if (!playing) {
      prints.last.set(Infinity, 0, 0);
      return;
    }
    const floor = deckHeight(actor.z, actor.x);
    const step = Math.hypot(actor.x - prints.last.x, actor.z - prints.last.z);
    if (!Number.isFinite(step) || step > 2) {
      prints.last.copy(actor);
      prints.travel = 0;
      return;
    }
    if (actor.y - floor > 1.15) return; // airborne
    prints.travel += step;
    const heading = Math.atan2(actor.x - prints.last.x, actor.z - prints.last.z);
    prints.last.copy(actor);
    if (prints.travel < .62 || step < 1e-4) return;
    prints.travel = 0;
    prints.side = -prints.side;
    const { matrix, quaternion, position, scale, up } = scratch;
    position.set(actor.x + prints.side * .1 * cos(heading), floor + .006, actor.z - prints.side * .1 * sin(heading));
    quaternion.setFromAxisAngle(up, heading);
    scale.set(prints.side, 1, 1);
    const i = prints.slot++ % PRINTS;
    prints.mesh.setMatrixAt(i, matrix.compose(position, quaternion, scale));
    prints.mesh.instanceMatrix.needsUpdate = true;
    prints.born.array[i] = t;
    prints.born.needsUpdate = true;
  });

  return <>
    <primitive object={water.group} />
    <primitive object={vapour.points} />
    <primitive object={prints.mesh} />
  </>;
}
