import { Vector3 } from "three";
import type { FollowCameraConstraint, GuidedMovement } from "../../../character-controller/useCharacterControllerPhysics";
import { usePlaySession } from "../play-session";
import type { LevelObject } from "../level.types";
import type { GreenhouseRun } from "./run";

export function greenhouseDrive(run: GreenhouseRun, fallback: GuidedMovement): GuidedMovement {
  return (p,yaw,grounded,dt) => {
    if (run.stage !== "board" && !run.riding) return fallback(p,yaw,grounded,dt);
    if (run.riding || usePlaySession.getState().playMenu) return { vx:0, vz:0, facing:Math.PI/2 };
    const x = run.seatX-p.x, z = run.seatZ-p.z;
    const speed = Math.min(1/dt, 2.8/Math.max(.02,Math.hypot(x,z)));
    return { vx:x*speed, vz:z*speed, facing:Math.atan2(x,z) };
  };
}

export function railCamera(run: GreenhouseRun): FollowCameraConstraint {
  const chase = new Vector3(), offset = new Vector3();
  let blend = 0, arrival = 0;
  return (camera,target,dt) => {
    blend = Math.min(1, blend+dt*1.4);
    const mix = blend*blend*(3-2*blend);
    // Pass under the sign first, then pull out to show the loaded car.
    if (run.stage === "done") arrival = Math.min(1,arrival+dt*.56);
    const forward = Math.min(1,arrival*2.1), side = Math.max(0,arrival*2-1);
    offset.set(-5+3.5*forward+2*side,1.6+3*side,1.35+6*side);
    camera.position.lerp(chase.copy(target).add(offset),mix);
    target.x += (2.5-.9*side)*mix;
    target.y -= (.35+side*.62)*mix;
  };
}

export function isMover(run: GreenhouseRun, o: LevelObject) {
  const { lift, water, cart, gate, shutter, module } = run.parts;
  return o === lift || o === water || o === cart || o === gate || o === shutter || o === module;
}
