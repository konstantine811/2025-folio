import { MathUtils, Quaternion, Vector3, type Group, type Object3D } from "three";
import type { Physics } from "../enemies/enemy-fall";
import { Knockdown } from "../enemies/knockdown";
import type { stalkerRig } from "../enemies/stalker-rig";

/** One recorded flight for the whole pack: the shared poses know how the body
 * looks, this knows when each pose is due and how far the body has flown.
 * Empty until the pack's poses are baked. Metres are for a body of size 1. */
export const thrown = { seconds: 0, times: [] as number[], path: [] as number[], turn: 0, low: [0, 0] };

const STEP = 1/60;
const smooth = MathUtils.smoothstep;

/** Distance flown after `t` seconds. */
export function thrownPath(t: number) {
  const k = Math.min(thrown.path.length-1,Math.max(0,t/STEP)), i = Math.floor(k);
  return MathUtils.lerp(thrown.path[i],thrown.path[Math.min(i+1,thrown.path.length-1)],k-i);
}

/** Fractional frame of the take at `t` seconds. */
export function thrownFrame(t: number) {
  const { times } = thrown;
  let i = 0;
  while (i < times.length-2 && times[i+1] <= t) i++;
  return i + MathUtils.clamp((t-times[i])/(times[i+1]-times[i]),0,1);
}

/** Throw one body in a small world of its own and save it frame by frame,
 * standing at the origin and struck from the front. */
export function bakeThrow(rapier: Physics["rapier"], rig: ReturnType<typeof stalkerRig>, rises: Group[], count: number, save: (frame: number) => void) {
  const { model } = rig;
  const world = new rapier.World({ x:0,y:-9.81,z:0 });
  world.numSolverIterations = 8;
  world.createCollider(rapier.ColliderDesc.cuboid(30,.1,30).setTranslation(0,-.1,0));
  world.step();
  model.position.setScalar(0);
  model.rotation.set(0,0,0);
  rig.pose("Idle",0,1);
  const hips = model.getObjectByName("mixamorigHips")!;
  const joints: Object3D[] = [];
  hips.traverse(node => joints.push(node));
  const knock = new Knockdown({ world,rapier },model,"stalker",rises);
  const brain = { position:new Vector3(),home:new Vector3(),yaw:0 };
  const terrain = { ground:() => ({ y:0,nx:0,ny:1,nz:0 }),clear:() => true };
  knock.start(new Vector3(0,0,-1),{ bias:.45,power:.94 });
  const film: { root:Vector3; yaw:number; hips:Vector3; turns:Quaternion[] }[] = [];
  const shoot = () => film.push({ root:model.position.clone(),yaw:model.rotation.y,hips:hips.position.clone(),turns:joints.map(j => j.quaternion.clone()) });
  shoot();
  let rise = 0;
  for (let t=0; t<6 && knock.active; t+=STEP) {
    world.step();
    knock.step(STEP,brain,terrain);
    if (!rise && !world.bodies.len()) rise = t;
    shoot();
  }
  const end = film.length;
  // Ease into the idle pose that every runner shares.
  model.position.copy(brain.position);
  for (let t=0; t<.3; t+=STEP) {
    knock.restore();
    rig.pose("Idle",0,1);
    knock.blend(STEP);
    shoot();
  }
  knock.release(true);
  world.free();

  // The runner's own place follows the hips, and its feet once it stands.
  const at = new Vector3();
  const spots = film.map((f,i) => {
    at.copy(f.hips);
    hips.position.copy(at);
    model.position.copy(f.root);
    model.rotation.y = f.yaw;
    model.updateMatrixWorld(true);
    hips.getWorldPosition(at).setY(0);
    const stands = Math.max(1-smooth(i*STEP,0,.25),smooth(i*STEP,rise,(end-1)*STEP));
    return at.clone().lerp(i*STEP < rise ? new Vector3() : brain.position,stands).setY(0);
  });
  const last = (film.length-1)*STEP;
  // Dense in the air and on the way up, sparse while the body lies still.
  const flight = Math.round(count*.36), climb = count-flight;
  thrown.times = Array.from({ length:count },(_,i) => i<flight ? .95*i/flight
    : MathUtils.lerp(Math.max(1,rise-.05),last,(i-flight)/(climb-1)));
  thrown.path = spots.map(p => -p.z);
  thrown.turn = brain.yaw;
  thrown.low = [.42,rise+.75];
  thrown.seconds = last;
  thrown.times.forEach((t,k) => {
    const i = Math.min(film.length-1,Math.round(t/STEP)), f = film[i];
    joints.forEach((joint,j) => joint.quaternion.copy(f.turns[j]));
    hips.position.copy(f.hips);
    model.position.copy(f.root).sub(spots[i]);
    model.rotation.y = f.yaw;
    save(k);
  });
  model.position.setScalar(0);
  model.rotation.y = 0;
}
