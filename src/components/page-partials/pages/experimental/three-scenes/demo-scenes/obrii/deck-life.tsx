import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, Group,
  Mesh, MeshBasicMaterial, Points, Raycaster, ShaderMaterial, SphereGeometry, Vector3, type Camera, type Object3D,
} from "three";
import { isMobileDevice } from "@/utils/device-capabilities";
import { deckLight, fixtures } from "./deck-light";
import { deckHeight, SEAT, type Journey } from "./journey";
import { lifeCues } from "./interface-cues";
import { remark, toast, useShipLife } from "./ship-life";

const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
const up = new Vector3(0, 1, 0);

// The hall's ceiling panels are baked into the deck mesh. Their layout matches
// deck-light.ts: side strips every 5.6 m at |x| 4.3, centre panels every 11.2 m.
function hallLamps(deck: Object3D, ray: Raycaster) {
  const lamps: Vector3[] = [];
  deck.updateMatrixWorld(true);
  const hit = (x: number, z: number) => {
    ray.set(new Vector3(x, 1.6, z), up);
    ray.far = 3.2;
    const [first] = ray.intersectObject(deck, true);
    if (first && first.point.y > 2.6) lamps.push(new Vector3(x, first.point.y - .28, z));
  };
  for (let z = -1.4; z > -46; z -= 5.6) for (const x of [-4.3, 4.3]) hit(x, z);
  for (let z = -2.8; z > -46; z -= 11.2) hit(0, z);
  return lamps;
}

// Moths and midges circling every lamp. One draw call; each insect follows
// a few incommensurate sines around its lamp and now and then dives at it.
function insects(lamps: Vector3[]) {
  const centres: number[] = [], seeds: number[] = [];
  for (const lamp of lamps) {
    // The pilot's own cabin (port side, by the hatch) keeps only a couple of tiny midges.
    const berth = lamp.x < -2.25 && lamp.z > 0 && lamp.z < 5.2;
    const swarm = berth ? 2 : (isMobileDevice ? 4 : 7) + Math.floor(Math.random() * 6);
    for (let i = 0; i < swarm; i++) {
      centres.push(lamp.x, lamp.y - .12, lamp.z);
      seeds.push(Math.random(), Math.random(), Math.random(), berth ? 2 : Math.random() < .25 ? 1 : 0);
    }
  }
  const count = seeds.length / 4;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("lamp", new BufferAttribute(new Float32Array(centres), 3));
  geometry.setAttribute("seed", new BufferAttribute(new Float32Array(seeds), 4));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, pixels: { value: 1000 } },
    vertexShader: /* glsl */ `
      attribute vec3 lamp;
      attribute vec4 seed;
      uniform float time;
      uniform float pixels;
      varying float vGlow;
      void main() {
        // seed.w: 0 midge, 1 moth, 2 a tiny midge.
        float a = seed.x * 6.283, b = seed.y * 6.283, moth = float(seed.w == 1.), tiny = float(seed.w > 1.5);
        float t = time * mix(1., .55, moth) + seed.z * 50.;
        float radius = mix(.14, .5, seed.y) * mix(1., 1.5, moth);
        vec3 orbit = vec3(
          sin(t * 1.7 + a) + .45 * sin(t * 4.3 + b) + .2 * sin(t * 11.1),
          .5 * sin(t * 2.3 + b) + .3 * sin(t * 6.7 + a),
          cos(t * 1.3 + b) + .45 * cos(t * 3.7 + a) + .2 * cos(t * 9.3));
        // A short dive at the diffuser every few seconds.
        float dive = pow(max(0., sin(t * .9 + a * 3.)), 12.);
        vec3 p = lamp + orbit * radius * (1. - .75 * dive) + vec3(0., -.18 - .1 * seed.z + .16 * dive, 0.);
        vec4 view = modelViewMatrix * vec4(p, 1.);
        float depth = -view.z;
        float near = length(p - lamp) / (radius * 1.8);
        // Wings catch the light on each beat: a sharp flicker, unlike the dust.
        vGlow = (1. - .45 * clamp(near, 0., 1.)) * smoothstep(.3, 1., depth) * (1. - smoothstep(20., 30., depth))
          * (.45 + .55 * step(0., sin(time * (38. + 30. * seed.x) + seed.z * 9.)));
        gl_PointSize = clamp(mix(.012, .024, moth) * mix(1., .4, tiny) * pixels / max(depth, .01), mix(2., 1., tiny), 10.);
        vGlow *= mix(1., .55, tiny);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      void main() {
        float d = length(gl_PointCoord - .5);
        float body = smoothstep(.5, .15, d);
        gl_FragColor = vec4(vec3(1., .84, .52) * body * vGlow * 1.25, 1.);
      }
    `,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.name = "Комахи біля світла";
  points.userData.camExcludeCollision = true;
  return { points, material };
}

// A low-poly rodent, lit like the deck vents by sampling the baked light.
function rodent() {
  const fur = new MeshBasicMaterial({ color: "#5b4f45" });
  const skin = new MeshBasicMaterial({ color: "#8c6a63" });
  const crumb = new MeshBasicMaterial({ color: "#c9a560" });
  const shade = new MeshBasicMaterial({ color: "#000", transparent: true, opacity: .45, depthWrite: false });
  const root = new Group();
  root.name = "Гризун";
  root.userData.camExcludeCollision = true;
  const body = new Mesh(new SphereGeometry(1, 12, 8), fur);
  body.scale.set(.032, .027, .058);
  body.position.set(0, .03, 0);
  // The head pivots at the neck so it can bob while eating and scan around.
  const neck = new Group();
  neck.position.set(0, .034, .045);
  const head = new Mesh(new ConeGeometry(.022, .055, 9), fur);
  head.rotation.x = Math.PI / 2;
  head.position.z = .03;
  const ears = [-1, 1].map(side => {
    const ear = new Mesh(new CircleGeometry(.011, 8), skin);
    ear.position.set(side * .016, .021, .013);
    ear.rotation.y = side * .5;
    return ear;
  });
  neck.add(head, ...ears);
  // Three chained segments so the tail can swing in a wave.
  const tail = new Group();
  tail.position.set(0, .022, -.055);
  let link: Object3D = tail;
  const segments: Group[] = [];
  for (let i = 0; i < 3; i++) {
    const joint = new Group();
    const piece = new Mesh(new CylinderGeometry(.0028 - i * .0006, .0034 - i * .0006, .045, 5), skin);
    piece.rotation.x = Math.PI / 2;
    piece.position.z = -.0225;
    joint.add(piece);
    link.add(joint);
    if (i) joint.position.z = -.045;
    segments.push(joint);
    link = joint;
  }
  const blob = new Mesh(new CircleGeometry(1, 12), shade);
  blob.rotation.x = -Math.PI / 2;
  blob.scale.set(.04, .075, 1);
  blob.position.y = .002;
  const figure = new Group();
  figure.add(body, neck, tail);
  root.add(figure, blob);
  root.visible = false;
  // A few crumbs where it stops to eat.
  const crumbs = new Group();
  crumbs.name = "Крихти";
  crumbs.userData.camExcludeCollision = true;
  const bit = new SphereGeometry(.007, 5, 3);
  for (let i = 0; i < 7; i++) {
    const piece = new Mesh(bit, crumb);
    const a = i * 2.4, r = .015 + .028 * ((i * .37) % 1);
    piece.position.set(r * Math.cos(a), .004, r * Math.sin(a));
    piece.scale.set(1, .6, 1.2 - .1 * i);
    crumbs.add(piece);
  }
  crumbs.visible = false;
  return { root, figure, neck, segments, fur, skin, crumb, shade, crumbs };
}

type Lane = { z: number; from: number; to: number };
type Waypoint = { x: number; z: number };
type Phase = "sneak" | "eat" | "leave" | "flee";
type Critter = {
  rat: boolean; x: number; z: number; heading: number; speed: number; phase: Phase;
  route: Waypoint[]; food: Waypoint; side: number; dash: number; eat: number; nextBite: number;
  age: number; seed: number;
};

const LANE_START = -44, LANE_STEP = .9, LANE_END = 17;

export function DeckLife({ deck, actor, inspecting, trip }: { deck: Object3D; actor: Vector3; inspecting: boolean; trip: Journey }) {
  const ray = useMemo(() => new Raycaster(), []);
  const lamps = useMemo(() => [...fixtures, ...hallLamps(deck, ray)], [deck, ray]);
  const swarm = useMemo(() => insects(lamps), [lamps]);
  const mouse = useMemo(rodent, []);
  const state = useMemo(() => ({
    grid: [] as (Lane | undefined)[], lanes: [] as Lane[], nextLane: LANE_START,
    critter: undefined as Critter | undefined,
    wait: 3 + Math.random() * 4, light: new Color(), base: new Color(), probe: new Vector3(),
    pilot: new Vector3().copy(actor), pilotSpeed: 0, remarked: -Infinity,
    avoid: [-SEAT, ...[1, 2, 3, 4, 5, 6].map(i => deck.getObjectByName("Hologram_0" + i)?.position.z ?? 99)],
  }), [deck, actor]);

  useEffect(() => () => {
    swarm.points.geometry.dispose();
    swarm.material.dispose();
    for (const group of [mouse.root, mouse.crumbs]) group.traverse(o => { if (o instanceof Mesh) o.geometry.dispose(); });
    for (const m of [mouse.fur, mouse.skin, mouse.shade, mouse.crumb]) m.dispose();
  }, [swarm, mouse]);

  // Measure one crossing per frame: the free deck at ankle height from wall
  // to wall (or furniture), skipping the chair, projector bases, hatch and steps.
  function surveyLane() {
    const z = state.nextLane;
    if (z > LANE_END) return;
    state.nextLane += LANE_STEP;
    const index = Math.round((z - LANE_START) / LANE_STEP);
    if (state.avoid.some(a => Math.abs(a - z) < 1.4) || Math.abs(z) < .9 || (z > 10.2 && z < 11.8)) return;
    const y = deckHeight(z, 0) + .07;
    const reach = (sign: number) => {
      ray.set(state.probe.set(0, y, z), new Vector3(sign, 0, 0));
      ray.far = 8.5;
      const [first] = ray.intersectObject(deck, true);
      return first ? sign * (first.distance - .06) : undefined;
    };
    const left = reach(-1), right = reach(1);
    if (left !== undefined && right !== undefined && right - left > 2.4) {
      const lane = { z, from: left, to: right };
      state.grid[index] = lane;
      state.lanes.push(lane);
    }
  }
  const laneAt = (z: number) => state.grid[Math.round((z - LANE_START) / LANE_STEP)];
  const wallX = (lane: Lane, side: number) => side > 0 ? lane.to - .08 : lane.from + .08;

  // A run along the wall in steps of one lane, as far as the deck continues.
  function alongWall(z: number, side: number, dir: number, metres: number) {
    const route: Waypoint[] = [];
    for (let d = LANE_STEP * .5; d <= metres; d += LANE_STEP * .5) {
      const lane = laneAt(z + dir * d);
      if (!lane) break;
      route.push({ x: wallX(lane, side), z: z + dir * d });
    }
    return route;
  }

  function spawn(camera: Camera) {
    // Where the viewer will see it: in frame, 4 – 13 m from the camera, clear of the pilot.
    const options = state.lanes.filter(lane => {
      if (Math.abs(lane.z - state.pilot.z) < 3) return false;
      const mid = state.probe.set((lane.from + lane.to) / 2, deckHeight(lane.z, 0) + .1, lane.z);
      const distance = mid.distanceTo(camera.position);
      if (distance < 4 || distance > 13) return false;
      mid.project(camera);
      return Math.abs(mid.x) < .8 && Math.abs(mid.y) < .9 && mid.z < 1;
    });
    if (!options.length) return false;
    // Plan a few walks and keep one whose meal happens in plain view.
    // Prefer a lit patch of deck: a mouse in the dark is just a sound.
    let plan, best = -1;
    for (let attempt = 0; attempt < 16; attempt++) {
      const lane = options[Math.floor(Math.random() * options.length)];
      const side = Math.random() < .5 ? 1 : -1;
      const dir = Math.random() < .5 ? 1 : -1;
      const route = alongWall(lane.z, side, dir, 1.4 + Math.random() * 2.2);
      const last = route[route.length - 1] ?? { x: wallX(lane, side), z: lane.z };
      const foodLane = laneAt(last.z) ?? lane;
      const inward = Math.min(.6 + Math.random() * 2, (foodLane.to - foodLane.from) * .4);
      const food = { x: wallX(foodLane, side) - side * inward, z: last.z + dir * .25 * Math.random() };
      const seen = state.probe.set(food.x, deckHeight(food.z, food.x) + .05, food.z);
      const distance = seen.distanceTo(camera.position);
      seen.project(camera);
      if (!(distance > 3 && distance < 14 && Math.abs(seen.x) < .85 && Math.abs(seen.y) < .85 && seen.z < 1)) continue;
      deckLight(state.light, food.x, deckHeight(food.z, food.x) + .05, food.z);
      const lit = state.light.r + state.light.g + state.light.b + .3 * Math.random();
      if (lit > best) {
        best = lit;
        plan = { lane, side, dir, route: [...route, food], food };
      }
    }
    if (!plan) return false;
    const { lane, side, dir, route, food } = plan;
    const rat = lane.z < -3 && Math.random() < .3;
    state.critter = {
      rat, x: wallX(lane, side), z: lane.z, heading: dir > 0 ? 0 : Math.PI, speed: 0, phase: "sneak",
      route, food, side, dash: .5, eat: 3.5 + Math.random() * 4.5, nextBite: 0, age: 0, seed: Math.random() * 10,
    };
    state.base.set(rat ? "#6a5c50" : "#8a7a6b");
    mouse.root.scale.setScalar(rat ? 2.1 : 1.45);
    mouse.crumbs.position.set(food.x, deckHeight(food.z, food.x), food.z);
    mouse.crumbs.visible = true;
    mouse.root.visible = true;
    return true;
  }

  function startFlee(critter: Critter) {
    const { pilot } = state;
    const lane = laneAt(critter.z);
    // Away from the pilot: to the nearer wall unless the pilot stands on that side.
    let side = lane && critter.x - lane.from < lane.to - critter.x ? -1 : 1;
    if (Math.sign(pilot.x - critter.x) === side && Math.abs(pilot.x - critter.x) < 1.2) side = -side;
    const dir = Math.sign(critter.z - pilot.z) || 1;
    const route = lane ? [{ x: wallX(lane, side), z: critter.z + dir * .3 }] : [];
    critter.route = [...route, ...alongWall(critter.z + dir * .3, side, dir, 1.6 + Math.random())];
    critter.phase = "flee";
    critter.side = side;
    const at = [critter.x, .05, critter.z] as const;
    trip.audio?.effect(critter.rat ? lifeCues.squeal : lifeCues.squeak, at, 10, 1, .95 + .1 * Math.random());
    trip.audio?.effect(lifeCues.scurry, at, 8, .8, critter.rat ? .85 : 1.1);
    const now = performance.now() / 1000;
    if (now - state.remarked > 50) {
      state.remarked = now;
      remark(critter.rat ? "rat" : "mouse");
    }
  }

  function finish(wait = 8 + Math.random() * 14) {
    state.critter = undefined;
    state.wait = wait;
    mouse.root.visible = false;
    mouse.crumbs.visible = false;
  }

  useFrame(({ camera, clock, size, viewport }, delta) => {
    const still = reduced?.matches;
    const { uniforms } = swarm.material;
    uniforms.time.value = still ? 0 : clock.elapsedTime;
    const fov = "fov" in camera ? (camera.fov as number) : 30;
    uniforms.pixels.value = size.height * viewport.dpr / (2 * Math.tan(fov * Math.PI / 360));
    swarm.points.visible = !inspecting;

    surveyLane();
    const dt = Math.min(delta, .05);
    state.pilotSpeed = state.pilot.distanceTo(actor) / Math.max(dt, 1e-3);
    state.pilot.copy(actor);
    const critter = state.critter;
    if (!critter) {
      if (still || inspecting) return;
      state.wait -= dt;
      if (state.wait <= 0) state.wait = spawn(camera) ? 0 : 2;
      return;
    }
    if (inspecting) return finish(4);
    critter.age += dt;
    const t = clock.elapsedTime;
    const near = Math.hypot(actor.x - critter.x, actor.z - critter.z);
    const audio = trip.audio;
    const at = [critter.x, .05, critter.z] as const;

    // Caught: a squeal, a count, and it slips out of the glove.
    if (near < .42 && critter.age > .5 && actor.y < 1.2 + deckHeight(critter.z, critter.x)) {
      audio?.effect(lifeCues.squeal, at, 8, 1, critter.rat ? .8 : 1.25);
      const caught = useShipLife.getState().caught + 1;
      useShipLife.setState({ caught });
      toast(`${critter.rat ? "Щура" : "Мишу"} спіймано й відпущено · ${caught}`);
      remark("caught");
      return finish();
    }
    if (critter.phase !== "flee" && near < (state.pilotSpeed > 2.6 ? 3.6 : 2.4)) startFlee(critter);

    // Eating: sit up on the haunches, bob over the crumbs, glance around.
    if (critter.phase === "eat") {
      critter.eat -= dt;
      critter.speed = 0;
      if (t >= critter.nextBite) {
        critter.nextBite = t + .75 + Math.random() * .5;
        audio?.effect(Math.random() < .12 ? lifeCues.squeak : lifeCues.nibble, at, 6, Math.random() < .12 ? .35 : .7, critter.rat ? .8 : 1.15);
      }
      if (critter.eat <= 0) {
        const lane = laneAt(critter.z);
        const dir = Math.random() < .5 ? 1 : -1;
        critter.route = lane ? [{ x: wallX(lane, critter.side), z: critter.z }, ...alongWall(critter.z, critter.side, dir, .9 + Math.random())] : [];
        critter.phase = "leave";
        critter.dash = .4;
        mouse.crumbs.visible = false;
      }
    } else {
      const target = critter.route[0];
      if (!target) {
        if (critter.phase === "sneak") {
          critter.phase = "eat";
          critter.nextBite = t + .3;
          return;
        }
        return finish();
      }
      // Stop-and-go dashes, except when fleeing.
      const flee = critter.phase === "flee";
      critter.dash -= dt;
      if (critter.dash <= 0) {
        const moving = critter.speed > .2;
        critter.dash = moving && !flee ? .12 + Math.random() * .45 : .3 + Math.random() * .6;
        if (!moving && Math.random() < .3) audio?.effect(lifeCues.scurry, at, 6, .45, critter.rat ? .85 : 1.1);
        critter.speed = moving && !flee ? 0 : 1;
      }
      const top = (critter.rat ? 1.6 : 2.2) * (flee ? 1.7 : 1);
      const going = flee || critter.speed > 0 ? top : 0;
      const dx = target.x - critter.x, dz = target.z - critter.z;
      const distance = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz) + (flee ? .25 : .45) * Math.sin(t * 6 + critter.seed) * Math.min(1, distance);
      const turn = Math.atan2(Math.sin(want - critter.heading), Math.cos(want - critter.heading));
      critter.heading += Math.sign(turn) * Math.min(Math.abs(turn), (flee ? 16 : 10) * dt);
      // Slow into tight turns so the path curves instead of orbiting the point.
      const step = going * dt * Math.max(.25, Math.cos(turn));
      const x = critter.x + Math.sin(critter.heading) * step, z = critter.z + Math.cos(critter.heading) * step;
      const lane = laneAt(z);
      if (lane) {
        critter.x = Math.min(lane.to - .04, Math.max(lane.from + .04, x));
        critter.z = z;
      } else critter.route.shift();
      if (distance < .1) critter.route.shift();
      if (critter.age > 40) return finish();
    }

    const { x, z } = critter;
    const y = deckHeight(z, x);
    mouse.root.position.set(x, y, z);
    mouse.root.rotation.y = critter.heading;
    const moving = critter.phase !== "eat" && (critter.phase === "flee" || critter.speed > 0);
    const stride = t * (critter.rat ? 20 : 27);
    const { figure, neck } = mouse;
    if (critter.phase === "eat") {
      // Rear up, front paws to the mouth.
      figure.rotation.x = -.42 + .04 * Math.sin(t * 3);
      figure.position.y = .012;
      neck.rotation.x = .35 + .12 * Math.max(0, Math.sin(t * 14)) * (Math.sin(t * 1.3 + critter.seed) > -.4 ? 1 : 0);
      neck.rotation.y = .5 * Math.max(0, Math.sin(t * .9 + critter.seed)) ** 6 * Math.sign(Math.sin(t * .37 + critter.seed));
    } else if (moving) {
      figure.rotation.x = .05 * Math.sin(stride);
      figure.position.y = .006 * Math.abs(Math.sin(stride));
      neck.rotation.set(.05 * Math.sin(stride * .5), 0, 0);
    } else {
      // Sniffing between dashes.
      figure.rotation.x = -.08;
      figure.position.y = 0;
      neck.rotation.set(-.15 + .06 * Math.sin(t * 22), .35 * Math.sin(t * 2.3 + critter.seed), 0);
    }
    mouse.segments.forEach((joint, i) => {
      joint.rotation.y = (moving ? .45 : .2) * Math.sin(t * (moving ? 12 : 2.5) - i * 1.1);
      joint.rotation.x = .12 + .05 * i;
    });
    // Baked deck light at the rodent, so it darkens under the furniture.
    deckLight(state.light, x, y + .05, z).multiplyScalar(1.25);
    // Never quite black: keep a silhouette against the darkest deck.
    state.light.r = Math.max(state.light.r, .24);
    state.light.g = Math.max(state.light.g, .24);
    state.light.b = Math.max(state.light.b, .26);
    mouse.fur.color.copy(state.base).multiply(state.light);
    mouse.skin.color.set("#8c6a63").multiply(state.light);
    mouse.crumb.color.set("#c9a560").multiply(state.light);
  });

  return <>
    <primitive object={swarm.points} />
    <primitive object={mouse.root} />
    <primitive object={mouse.crumbs} />
  </>;
}
