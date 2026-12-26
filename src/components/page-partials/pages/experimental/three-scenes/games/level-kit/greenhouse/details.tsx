import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { useMemo, type ReactNode } from "react";
import { SRGBColorSpace } from "three";
import type { LevelObject } from "../level.types";
import { SCENERY_GROUPS } from "../physics-layers";
import { useLevelSource } from "../play-session";
import { crawlway, JAMB, TUNNEL } from "./crawlway";
import { trim, type Sign } from "./trim";
import { LiftConsole } from "./lift-console";
import type { GreenhouseRun } from "./run";
import { IndustrialFinish } from "./industrial-finish";
import { BatchGeometry } from "./batch-geometry";

export function Plate({ sign, dim=false }: { sign: Sign; dim?:boolean }) {
  const [text, position, width, yaw, accent, lit] = sign;
  const plate = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 768;
    canvas.height = 144;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = lit ? accent : "#12292f";
    ctx.fillRect(0,0,768,144);
    if (lit) {
      // Mullions and a dusty lower edge on a lit window.
      ctx.fillStyle = "#3d3323";
      for (let x=0; x<=768; x+=128) ctx.fillRect(x-5,0,10,144);
      ctx.fillStyle = "#00000030";
      ctx.fillRect(0,96,768,48);
    }
    if (!lit) {
      ctx.fillStyle = accent;
      ctx.fillRect(6,6,14,132);
      ctx.fillRect(748,6,14,132);
      ctx.fillStyle = "#fffce8";
      ctx.font = "bold 78px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(text,384,99,672);
    }
    return canvas;
  }, [text,accent,lit]);
  // Let the renderer release the texture with the plate. React can replay
  // effect cleanup while the sign is still visible to WebGPU.
  return <mesh position={position} rotation={[0,yaw,0]}>
    <planeGeometry args={[width,width*144/768]} />
    <meshBasicMaterial toneMapped={false} color={dim ? lit ? "#090908" : "#414547" : "#ffffff"}>
      <canvasTexture attach="map" args={[plate]} anisotropy={4} colorSpace={SRGBColorSpace} />
    </meshBasicMaterial>
  </mesh>;
}

function Passage({ object, editor, children }: { object: LevelObject; editor: boolean; children: ReactNode }) {
  const { level } = useLevelSource();
  const { flip, depth } = crawlway(object, level.objects.find(o => o.greenhouse === "vault"));
  const [w,h] = object.scale, mid = depth + TUNNEL/2;
  return <group rotation-y={flip ? Math.PI : 0}>
    {children}
    {!editor && <mesh position={[0,0,depth+.02]}>
      <planeGeometry args={[w,h]} />
      <meshBasicMaterial color="black" />
    </mesh>}
    {!editor && object.physics !== "none" && <RigidBody type="fixed" colliders={false}>
      {[-1,1].map(s => <CuboidCollider key={s} position={[s*(w-JAMB)/2,0,mid]}
        args={[JAMB/2,h/2,TUNNEL/2]} collisionGroups={SCENERY_GROUPS} />)}
      <CuboidCollider position={[0,h/2+.14,mid]} args={[w/2,.14,TUNNEL/2]} collisionGroups={SCENERY_GROUPS} />
    </RigidBody>}
  </group>;
}

// Dimensions for the procedural fittings are metres. The editor's parent
// already carries the object's scale, unlike the physics body in Play.
export function Details({ object, editor = false, run }: { object: LevelObject; editor?: boolean; run?: GreenhouseRun }) {
  const { geometry, signs } = useMemo(() => trim(object, editor), [object, editor]);
  const [w,h,d] = object.scale;
  const fittings = <group scale={editor ? [1/w,1/h,1/d] : undefined} userData={{ camExcludeCollision: true }}>
    {/* A new mesh for a new shape. Swapping the buffers of the old one leaves three
        with a stale list of them: WebGPU refuses the frame and the view freezes. */}
    {geometry && <mesh key={geometry.uuid} receiveShadow castShadow>
      {!editor && (object.greenhouse==="vent" || object.greenhouse==="cage" || object.greenhouse==="hoist")
        ? <IndustrialFinish source={geometry} metal={object.greenhouse!=="vent"} />
        : <><BatchGeometry source={geometry} /><meshStandardMaterial vertexColors roughness={.69} metalness={.16} /></>}
    </mesh>}
    {object.greenhouse==="hoist" && <LiftConsole object={object} editor={editor} run={run} />}
    {signs.map((s,i) => <Plate key={i} sign={s} dim={!editor && object.id.startsWith("gh9-bunker-")} />)}
  </group>;
  return object.greenhouse === "vent" ? <Passage object={object} editor={editor}>{fittings}</Passage> : fittings;
}
