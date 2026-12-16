import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { MathUtils, Quaternion, Vector3, type AnimationClip, type Group, type Interpolant, type Object3D } from "three";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import type { GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";

/** After the clip ends, its pose fades into the locomotion Idle over this (s). */
const FADE = 0.35;
/**
 * Seated, the model is lowered onto the deck (FootIK is off). FootIK comes on
 * as the clip ends; the lowering fades out over this window (s into the fade)
 * while FootIK's own pelvis drop takes it over, so the body does not bob up.
 */
const GROUND = [0.2, 0.8] as const;

/**
 * Play begun from the chair: the pilot stays seated where the tour left them
 * until the first move (or jump) key, then StandUp plays out from that point
 * and hands over to locomotion. The capsule waits where the clip ends (START),
 * the body is drawn back to the seat by the clip's own root travel.
 */
export class SeatStart {
  phase: "seated" | "rising" | "done";
  /** clip time (s) */
  time: number;
  private fade = 0;
  private readonly hold = { vx: 0, vz: 0, facing: Math.PI };
  /** the clip has ended: FootIK may take the feet */
  onLanding?: () => void;
  onDone?: () => void;

  constructor(rise: number, readonly duration: number) {
    this.phase = rise < 1 ? "seated" : "done";
    this.time = MathUtils.clamp(rise, 0, 1) * duration;
  }

  /** the clip pose's weight: whole while seated and rising, then fading out */
  get weight() {
    return this.phase === "done" ? 0 : 1 - MathUtils.smoothstep(this.fade, 0, FADE);
  }

  /** how far the model is lowered onto the deck */
  get grounding() {
    return this.phase === "done" ? 0 : 1 - MathUtils.smoothstep(this.fade, GROUND[0], GROUND[1]);
  }

  get active() {
    return this.phase !== "done";
  }

  /** Guided movement: hold the capsule still, facing the window, until the body is up. */
  drive: GuidedMovement = () => {
    if (this.phase === "done" || this.fade >= FADE) return undefined;
    if (this.phase === "seated") {
      const c = useControlStore.getState();
      if (c.forward || c.backward || c.leftward || c.rightward || c.jump) this.phase = "rising";
    }
    return this.hold;
  };

  update(dt: number) {
    if (this.phase !== "rising") return;
    this.time = Math.min(this.duration, this.time + dt);
    if (this.time < this.duration) return;
    if (this.fade === 0) this.onLanding?.();
    this.fade += dt;
    if (this.fade >= Math.max(FADE, GROUND[1])) {
      this.phase = "done";
      this.onDone?.();
    }
  }
}

type Channel = { bone: Object3D; sample: Interpolant; animated: Quaternion; written: Quaternion };
type Root = { bone: Object3D; sample: Interpolant; end: Vector3; rest: Vector3; animated: Vector3; written: Vector3 };

const q = new Quaternion();
const v = new Vector3();
const interpolant = (track: unknown) => (track as { createInterpolant(): Interpolant }).createInterpolant();

/**
 * Plays SeatStart's StandUp time over the locomotion pose (all bones, and the
 * hips' travel shifted so the clip ends on the capsule). Mount inside the
 * character model group, after the animated model and before FootIK.
 */
export function SeatPose({ seat, clip, floor }: { seat: SeatStart; clip: AnimationClip; floor: number }) {
  const anchor = useRef<Group>(null);
  /** the model group's own height under the capsule (FootIK, off while seated, would settle it) */
  const base = useRef<number | null>(null);
  useEffect(() => () => {
    const group = anchor.current?.parent;
    if (group && base.current !== null) group.position.y = base.current;
  }, []);
  const rig = useRef<{ root: Object3D; channels: Channel[]; hips: Root | null } | null>(null);
  const tracks = useMemo(() => clip.tracks, [clip]);

  useFrame((_, delta) => {
    seat.update(delta);
    const root = anchor.current?.parent;
    if (!root) return;
    if (rig.current?.root !== root) {
      const bones = new Map<string, Object3D>();
      root.traverse(o => { if ((o as { isBone?: boolean }).isBone) bones.set(o.name, o); });
      const channels: Channel[] = [];
      let hips: Root | null = null;
      for (const track of tracks) {
        const dot = track.name.lastIndexOf(".");
        const bone = bones.get(track.name.slice(0, dot));
        if (!bone) continue;
        const property = track.name.slice(dot + 1);
        if (property === "quaternion") {
          channels.push({ bone, sample: interpolant(track), animated: new Quaternion(), written: new Quaternion(NaN, NaN, NaN, NaN) });
        } else if (property === "position" && /hips$/i.test(bone.name)) {
          const sample = interpolant(track);
          // The seat is fixed: measure from where the hips stand now, not from
          // the live Idle pose, whose sway would slide the seated body about.
          hips = { bone, sample, end: new Vector3().fromArray(sample.evaluate(clip.duration) as unknown as number[]), rest: bone.position.clone(),
            animated: new Vector3(), written: new Vector3(NaN, NaN, NaN) };
        }
      }
      rig.current = { root, channels, hips };
    }
    const r = rig.current;
    // The mixer skips values that did not change between keys: put back the
    // locomotion pose our last write may have left in a bone.
    for (const c of r.channels) {
      if (c.bone.quaternion.equals(c.written)) c.bone.quaternion.copy(c.animated);
      c.animated.copy(c.bone.quaternion);
    }
    const h = r.hips;
    if (h) {
      if (h.bone.position.equals(h.written)) h.bone.position.copy(h.animated);
      h.animated.copy(h.bone.position);
    }
    const weight = seat.weight;
    // The capsule floats the model above the deck; seated, the feet and the
    // chair need it on the floor, as in the tour.
    base.current ??= root.position.y;
    root.position.y = base.current;
    root.updateWorldMatrix(true, false);
    root.position.y += (floor - root.getWorldPosition(v).y) * seat.grounding;
    if (weight <= 0) {
      for (const c of r.channels) c.written.set(NaN, NaN, NaN, NaN);
      h?.written.set(NaN, NaN, NaN);
      return;
    }
    for (const c of r.channels) {
      q.fromArray(c.sample.evaluate(seat.time) as unknown as number[]);
      c.bone.quaternion.slerp(q, weight);
      c.written.copy(c.bone.quaternion);
    }
    if (h) {
      // Seated, the body is the clip's whole travel behind where it ends: on the chair.
      v.fromArray(h.sample.evaluate(seat.time) as unknown as number[]);
      v.x += h.rest.x - h.end.x;
      v.z += h.rest.z - h.end.z;
      h.bone.position.lerp(v, weight);
      h.written.copy(h.bone.position);
    }
  });

  return <group ref={anchor} />;
}
