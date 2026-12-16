import { MathUtils, Quaternion, Spherical, Vector3, type Camera } from "three";
import type { GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";
import type { TypingHands } from "./typing-hands";

// GateHall in deck.glb has the worktop baked into the room's single mesh.
// Local +Z points through its screen. The pilot's left is local +X.
export const desk = new Vector3(2.687, 0, 17.346);
export const yaw = -.52;
export const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
const cos = Math.cos(yaw), sin = Math.sin(yaw);
const ease = MathUtils.smootherstep;
const stanceZ = -.69;
export const keyZ = -.173, keyTop = 1.469, keyPitch = .047;
export const homeRow = ["CAP", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "ENTER"];
export const keyX = (i: number) => (5.5 - i) * keyPitch;
// The pilot types the portal component on screen (portal-console.tsx). Hands
// alternate as in the opening burst, each hand at least ~.3 s between strikes,
// then the right hand reaches for ENTER to run it.
const opening = [.7, .88, 1.02, 1.18, 1.46, 1.63, 1.82, 1.98];
const rhythm = [.17, .15, .18, .16, .19, .15];
const letters = [..."DKFLSJDL" + "GHFKSJDLGHFK" + "SJDL", "ENTER"];
export const sequence = letters.map(label => ({ label, at: 0, x: keyX(homeRow.indexOf(label)), middle: label === "S" || label === "L" }));
sequence.forEach((stroke, i) => {
  stroke.at = i < opening.length ? opening[i]
    : sequence[i - 1].at + (stroke.label === "ENTER" ? .42 : rhythm[(i - opening.length) % rhythm.length]);
});
/** ENTER: the console runs the code it has typed. */
export const runAt = sequence[sequence.length - 1].at;
/** The pilot leaves the last line and ENTER to the visitor's bridge terminal. */
export const holdAt = runAt - .3;
/** The run output settles and the route picker takes over. */
export const openAt = runAt + .8;
export const keyDepth = (delta: number) => ease(delta, -.074, -.012) * (1 - ease(delta, .032, .115));

const closeTarget = new Vector3(-.025, 1.69, -.24).applyQuaternion(turn).add(desk);
const closeEye = new Vector3(-.90, 2.25, -.966).applyQuaternion(turn).add(desk);
// Sightline through the bay entry, inside the jamb even on narrow screens.
const wideTarget = new Vector3(1.65, 2.24, 20.222);
const wideEye = new Vector3(.86, 2.2, 11.72);
const release = .9;

export class ConsoleMotion {
  private readonly path: { x: number; z: number }[] = [];
  private readonly move = { vx: 0, vz: 0, facing: yaw };
  private readonly focus = new Vector3();
  private readonly offset = new Vector3();
  private readonly orbit = new Spherical();
  private readonly shot = new Spherical();
  private waiting = 0;
  private settled = false;
  private speed = 0;
  private done = false;
  private exit = 0;
  opened = false;
  time = 0;
  typed = 0;
  leaving = false;
  steppingBack = false;

  /** The component on the portal screen (set by it); its last line is the visitor's. */
  code: string[] = [];
  command = "";
  file = "";
  private started = false;
  /** Typed all but the last line; waiting for the visitor's ENTER. */
  held = false;
  private released = false;

  constructor(private readonly event: (event: "typing" | "await" | "ready" | "done") => void) {}

  /** What the pilot has typed so far, keystroke for keystroke with the portal screen. */
  typedText() {
    const first = sequence[0].at, last = sequence[sequence.length - 2].at;
    const progress = MathUtils.clamp((this.time - first + .06) / (last - first + .06), 0, 1);
    const pilot = this.code.slice(0, -1).map(line => line + "\n").join("");
    return pilot.slice(0, Math.round(progress * pilot.length));
  }

  /** The visitor ran the call: the pilot's right hand strikes ENTER. */
  run() {
    this.released = true;
  }

  // Clear the corners of the rotated desk even when starting behind the monitor.
  drive: GuidedMovement = (position, angle, grounded, dt) => {
    if (this.done) return;
    const m = this.move;
    m.vx = m.vz = 0;
    m.facing = yaw;
    if (this.settled) return m;
    this.waiting += dt;
    if (!grounded) return m;
    const x = (position.x - desk.x) * cos - (position.z - desk.z) * sin;
    const z = (position.x - desk.x) * sin + (position.z - desk.z) * cos;
    if (!this.path.length) {
      if (z > -.62) {
        const side = x < 0 ? -1 : 1;
        if (z > .31 && Math.abs(x) < .98) this.path.push({ x: side * 1.03, z: Math.max(z, .74) });
        this.path.push({ x: Math.abs(x) < .89 ? side * 1.03 : x, z: stanceZ });
      }
      this.path.push({ x: 0, z: stanceZ });
    }
    const dx = this.path[0].x - x, dz = this.path[0].z - z;
    const gap = Math.hypot(dx, dz);
    if (gap > (this.path.length > 1 ? .035 : .008)) {
      this.speed = Math.min(this.speed + 5.8 * dt, 1.55, gap * 9);
      m.vx = (dx * cos + dz * sin) * this.speed / gap;
      m.vz = (-dx * sin + dz * cos) * this.speed / gap;
      this.steppingBack = dz < -Math.abs(dx);
      m.facing += Math.atan2(dx, Math.max(.05, dz)) * ease(gap, .07, .39);
    } else if (this.path.length > 1) {
      this.path.shift();
    } else if (Math.cos(angle - yaw) > .9995) {
      this.settled = true;
    }
    return m;
  };

  update(hands: TypingHands, dt: number) {
    if (this.done) return;
    if (!this.settled) {
      if (this.waiting > 5) {
        this.done = true;
        this.event("done");
      }
      return;
    }
    const step = Math.min(.065, dt);
    if (!this.started) {
      this.started = true;
      this.event("typing");
    }
    this.time += step;
    if (!this.released && this.time > holdAt) {
      this.time = holdAt;
      if (!this.held) {
        this.held = true;
        this.event("await");
      }
    }
    if (this.leaving) this.exit += step;
    const lift = ease(this.time, 0, .57) * (1 - ease(this.exit, .04, .66));
    hands.type(this.time, lift);
    if (this.typed < sequence.length && this.time >= sequence[this.typed].at) this.typed++;
    if (!this.opened && this.time >= openAt) {
      this.opened = true;
      this.event("ready");
    }
    if (this.exit >= release) {
      this.done = true;
      this.event("done");
    }
  }

  // A close angle for the hands, then pull back to keep the live ring above
  // the thumbnails. Interpolate the orbit, never pass through the pilot.
  frame(camera: Camera, target: Vector3) {
    const mix = ease(this.time, 0, .67) * (1 - ease(this.exit, .26, release));
    if (!mix) return;
    const wide = ease(this.time, openAt - .41, openAt + .44);
    const portrait = ease(camera.projectionMatrix.elements[0], 2.1, 4.8);
    this.focus.copy(closeTarget).lerp(wideTarget, wide);
    this.focus.x -= wide * portrait * 1.65;
    this.focus.y -= wide * portrait * .74;
    this.offset.copy(closeEye).lerp(wideEye, wide);
    this.offset.x -= wide * portrait * .86;
    this.offset.y -= wide * portrait * .5;
    // Cross the threshold before turning back toward the pilot.
    const through = ease(this.exit, 0, .54);
    this.offset.z += 2.72 * through;
    const shot = this.shot.setFromVector3(this.offset.sub(this.focus));
    shot.radius *= 1 + portrait * (.68 - .44 * wide) * (1 - through);
    const orbit = this.orbit.setFromVector3(this.offset.subVectors(camera.position, target));
    const angle = shot.theta - orbit.theta;
    orbit.theta += Math.atan2(Math.sin(angle), Math.cos(angle)) * mix;
    orbit.phi = MathUtils.lerp(orbit.phi, shot.phi, mix);
    orbit.radius = MathUtils.lerp(orbit.radius, shot.radius, mix);
    target.lerp(this.focus, mix);
    camera.position.setFromSpherical(orbit).add(target);
    if (this.exit > 0 && Math.abs(camera.position.x) > 1.54) {
      camera.position.z = Math.max(camera.position.z, 13.6);
    }
  }
}
