import { Vector3 } from "three";
import type { FollowCameraConstraint, GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";
import { usePlaySession } from "../play-session";
import type { LevelObject } from "../level.types";
import type { GreenhouseRun } from "./run";

export function greenhouseDrive(run: GreenhouseRun, fallback: GuidedMovement): GuidedMovement {
  return (p,yaw,grounded,dt) => {
    const boarding = run.stage === "board" || run.stage === "reboard";
    if (!boarding && (!run.riding || run.freeDeck)) return fallback(p,yaw,grounded,dt);
    const { dx, dz } = run.pose;
    if (run.riding || usePlaySession.getState().playMenu) return { vx:0, vz:0, facing:Math.atan2(dx,dz) };
    let x = run.seatX-p.x, z = run.seatZ-p.z;
    // The module overhangs the car. Walk beside it before stepping onto the rear deck.
    if (run.stage === "reboard" && p.x > run.pose.x-1.78) {
      const clearance = run.parts.module.scale[2]/2 + .6;
      if (Math.abs(z) < clearance - .1) x = 0;
      z -= (z > 0 ? 1 : -1) * clearance;
    }
    const speed = Math.min(1/dt, 2.8/Math.max(.02,Math.hypot(x,z)));
    return { vx:x*speed, vz:z*speed, facing:Math.atan2(x,z) };
  };
}

// Inside the greenhouse the camera chases the car. On the open line it hands
// the view back to the player, then frames the arrival.
export function railCamera(run: GreenhouseRun): FollowCameraConstraint {
  const chase = new Vector3();
  let blend = 0, arrival = 0, heading: number | undefined;
  return (camera,target,dt,pivot) => {
    // On the ground keep the sightline above the pack behind the pilot.
    // The car can turn or stop independently until the pilot reaches safety.
    if (run.onFoot) {
      camera.position.y += 1.55*(1-run.secured);
      target.y += .65*(1-run.secured);
      return;
    }
    const open = run.stage === "ride" || (run.stage === "onward" && run.time > 1.6);
    blend = Math.max(0, Math.min(1, blend + dt*(open ? -.7 : 1.4)));
    const mix = blend*blend*(3-2*blend);
    const { dx, dz } = run.pose;
    // The orbit behind the chase view faces forward, so the hand-over starts
    // looking down the line. On the open line it only follows the car's turns.
    const face = Math.atan2(-dx,-dz) - Math.PI;
    const wrap = (a: number) => Math.atan2(Math.sin(a),Math.cos(a));
    if (open && heading !== undefined) pivot.rotation.y += wrap(face-heading);
    else pivot.rotation.y += wrap(face-pivot.rotation.y)*Math.min(1,dt*4);
    heading = face;
    let back = -5, up = 1.6, right = 1.35, ahead = 2.5, drop = .35;
    if (run.stage === "exit" || run.stage === "ride") {
      const reveal = Math.min(1, Math.max(0, (run.distance - 10) / 10));
      drop -= 2.8 * reveal;
      back -= 1.5 * reveal;
    }
    if (run.stage === "done") {
      arrival = Math.min(1,arrival+dt*.4);
      // Rise behind the car and look along the viaduct.
      const lift = arrival*arrival*(3-2*arrival);
      back -= 4.5*lift; up += 2.9*lift; right += 1.4*lift; ahead += 16*lift; drop -= 6.6*lift;
    }
    chase.copy(target);
    chase.x += dx*back - dz*right;
    chase.z += dz*back + dx*right;
    chase.y += up;
    camera.position.lerp(chase,mix);
    // Keep the rails visible above the cargo, easing back to the walking camera at the station.
    const height = (1-mix) * (run.stage === "ride" ? Math.min(1,run.remaining/18) : 1);
    camera.position.y += 1.55*height;
    target.y += .65*height;
    target.x += dx*ahead*mix;
    target.z += dz*ahead*mix;
    target.y -= drop*mix;
  };
}

export function isMover(run: GreenhouseRun, o: LevelObject) {
  const { lift, water, cart, gate, shutter, module, barrier, key, medkit, exitRail, hatch, cage, headRail } = run.parts;
  return o === hatch || o === cage || o.id === run.parts.hoist?.id || o === headRail
    || o === lift || o === water || o === cart || o === gate || o === shutter || o === module
    || o === barrier || o === key || o === medkit || o === exitRail;
}
