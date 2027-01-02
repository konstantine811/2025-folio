import { memo, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { HeightfieldCollider, RigidBody } from "@react-three/rapier";
import { BackSide, Vector3, type Group } from "three";
import { useGroundMesh } from "./use-rock-ground";
import { TERRAIN_SHADOW_MASK } from "./shadow-layers";
import { createSandCompute } from "./desert-compute";
import { MeshStandardNodeMaterial, type WebGPURenderer } from "three/webgpu";
import { color, materialColor, mix, mx_noise_float, mx_worley_noise_vec2, normalWorld, positionLocal, positionView, positionWorld, sin, smoothstep, vec2 } from "three/tsl";
import { renderGeometry, terrainRaycast, tileDetail, type Detail } from "./desert-lod";
import { DesertTracks, type DesertTrail } from "./desert-tracks";
import type { LevelObject } from "../level.types";
import { requestField } from "./desert-loader";
import { useLevelSource } from "../play-session";
import { desertLayout, sandColor, type DesertField } from "./desert";
import { reliefOf, reliefShape } from "./reliefs";
import { snowSurface } from "./snow-material";

// Keep standard lighting, fog, shadows and the pilot's real spot light.
// Let the terrain normals and height tint define the dunes without repeating stripes.
function DesertMesh({ object, field, detail, selected, trail }: { detail: Detail; trail?: DesertTrail; object: LevelObject; field: DesertField; selected?: boolean }) {
  const geometry = useMemo(() => renderGeometry(field,detail),[field,detail]);
  const raycast = useMemo(() => terrainRaycast(field),[field]);
  const ground = useGroundMesh(geometry);
  useEffect(() => () => {
    if (geometry!==field.geometry) geometry.dispose();
  },[geometry,field]);
  const renderer = useThree(state=>state.gl) as unknown as WebGPURenderer;
  const { level } = useLevelSource();
  const windblown = level.id === "arah" || level.scenery === "arah";
  const painted = level.desertStyle === "twin-suns";
  const relief = reliefOf(object);
  // The dearest pixels of the picture: drawn after all that may stand in front of them.
  const land = relief && !reliefShape(relief).lake;
  const sand = useMemo(() => {
    const material = new MeshStandardNodeMaterial({ color: object.color ?? sandColor, roughness: .96 });
    // Only the lee side casts terrain shadows. Sampling the sun-facing
    // slope against its own depth produces stripes at grazing angles.
    material.shadowSide = BackSide;
    material.vertexColors = true;
    const tint = materialColor.rgb.mul(positionLocal.y.mul(.17).add(.89));
    material.colorNode = tint;
    if (relief) {
      const { size, lake: pool } = reliefShape(relief);
      // Keep the ice, drifts and fine wind streaks on the same grid as the footsteps.
      const x = positionLocal.x.mul(size[0]), z = positionLocal.z.mul(size[2]);
      const p = vec2(x, z);
      const wind = mx_noise_float(p.mul(vec2(.043, .13)));
      const grain = mx_noise_float(p.mul(vec2(.68, 4.4)).add(wind.mul(3)));
      const near = smoothstep(8, 44, positionView.z.negate()).oneMinus();
      const slope = smoothstep(.48, .92, normalWorld.y.add(wind.mul(.11)));
      const rock = color("#495973").mul(wind.mul(.44).add(.89));
      const snow = materialColor.rgb.mul(near.mul(grain).mul(.104).add(wind.mul(.084)).add(.96));
      const ground = mix(rock, snow, slope);
      if (pool) {
        const glaze = vec2(x.sub(pool.x).div(pool.rx), z.sub(pool.z).div(pool.rz)).length();
        const lake = smoothstep(.76, .98, glaze.add(wind.mul(.09))).oneMinus();
        const cells = mx_worley_noise_vec2(p.mul(vec2(.092, .167)).add(wind.mul(.075)).add(grain.mul(.004)));
        const gap = cells.y.sub(cells.x);
        const cracks = smoothstep(.002, .014, gap).oneMinus().mul(near.mul(.74).add(.26));
        const ice = mix(color("#315e78"), color("#a0c8da"), wind.mul(.39).add(cracks.mul(.67)).add(.39));
        material.colorNode = mix(ground, ice, lake);
        material.roughnessNode = lake.mul(wind.mul(.08).sub(.55)).add(.96);
      } else {
        const surface = snowSurface(x, z, size);
        material.colorNode = surface.color;
        material.roughnessNode = surface.roughness;
        material.normalNode = surface.normal;
      }
    } else if (painted) {
      // Long patches of ochre and coral follow the grade of the dunes.
      const drift = mx_noise_float(positionWorld.xz.mul(vec2(.19, .87)));
      const wash = normalWorld.z.add(normalWorld.x.mul(.35)).add(drift.mul(.083));
      const base = mix(color("#ca7059"), color("#f5a262"), smoothstep(-.077, -.048, wash));
      material.colorNode = mix(base, color("#ffbd77"), smoothstep(.045, .074, wash))
        .mul(drift.mul(.085).add(.97));
    } else if (windblown) {
      // World-space wind ripples fade out before the crests become subpixel.
      const x = positionWorld.x, z = positionWorld.z;
      const drift = x.mul(.62).add(z.mul(.94)).add(sin(x.mul(.83).sub(z.mul(.27))).mul(.23));
      const dune = sin(x.mul(1.3).add(z.mul(.87))).mul(sin(z.mul(1.47).sub(x.mul(.91))));
      const near = smoothstep(4,18,positionView.z.negate()).oneMinus();
      const ripple = sin(drift.mul(23).add(dune.mul(2))).mul(.5).add(.5).pow(3);
      const wind = mx_noise_float(positionWorld.xz.mul(.47));
      const gravel = mx_noise_float(positionWorld.xz.mul(47)).mul(.16).mul(near);
      const streaks = ripple.mul(wind.add(.47).clamp()).mul(.16).add(gravel).mul(near);
      material.colorNode = tint.mul(streaks.add(wind.mul(.19)).add(dune.mul(.038)).add(.92));
    }
    if (selected) material.emissive.setRGB(.035, .018, 0);
    return material;
  }, [object.color, relief, selected, windblown, painted]);
  const gpu = useMemo(()=>trail && (renderer.backend as {isWebGPUBackend?: boolean}).isWebGPUBackend
    ? createSandCompute(renderer,sand,object.scale,field.settings) : undefined,[renderer,sand,object,field,trail]);
  const tracks = useMemo(() => trail ? new DesertTracks(field,object,gpu) : undefined,[field,object,trail,gpu]);
  const shadowGeometry = useMemo(()=>tracks?.createShadowGeometry(),[tracks]);
  useEffect(() => () => shadowGeometry?.dispose(), [shadowGeometry]);
  useEffect(() => () => gpu?.material.dispose(), [gpu]);
  useEffect(() => () => sand.dispose(), [sand]);
  useLayoutEffect(() => {
    if (!tracks || !trail) return;
    tracks.material = sand;
    const unregister = trail.register(tracks);
    return () => { unregister(); tracks.clear(); };
  }, [tracks, trail, sand]);
  return (
    <mesh ref={ground} renderOrder={land ? 1 : 0} geometry={geometry} raycast={raycast} material={sand} userData={{ snowSurface: true }} receiveShadow castShadow={!tracks}>
      {shadowGeometry && <mesh geometry={shadowGeometry} material={sand}
        layers-mask={TERRAIN_SHADOW_MASK} castShadow userData={{ snowSurface: true }} />}
      {tracks && <primitive object={tracks.group} />}
    </mesh>
  );
}

type WindowProps = {
  object: LevelObject;
  selected?: boolean;
  play?: { initial: Map<string, DesertField>; anchor: RefObject<Group | null>; spawn: Vector3; groups: number; trail?: DesertTrail };
};

// LOD changes never remount the physical tile or regenerate its heightfield.
const GroundCollider = memo(function GroundCollider({field,tile,groups}: {
  field: DesertField; tile: LevelObject; groups: number;
}) {
  const [x,y,z]=tile.scale;
  return <HeightfieldCollider args={[field.rows,field.cols,field.heights,{x,y,z}]} collisionGroups={groups} />;
});

const Tile = memo(function Tile({ object, selected, play, layout, x, z, detail }: WindowProps & {
  layout: ReturnType<typeof desertLayout>; x: number; z: number; detail: Detail;
}) {
  const tile = useMemo(() => layout.tile(x,z),[layout,x,z]);
  const {width, depth, settings} = layout;
  // Scrubbing footprint controls in Details must not rebuild 25 terrain grids.
  const {seed, spacing, wind, crest, warp, roughness, resolution, infinite} = settings;
  const playSettings = play ? settings : undefined;
  const initial=play?.initial;
  const terrain=useMemo(()=>playSettings ?? {
    seed, spacing, wind, crest, warp, roughness, resolution, infinite,
  },[playSettings,seed,spacing,wind,crest,warp,roughness,resolution,infinite]);
  const relief=reliefOf(object);
  const request=useMemo(()=>[width,depth,terrain,x,z,relief] as const,[width,depth,terrain,x,z,relief]);
  const [loaded,setLoaded]=useState(()=>{
    const field=initial?.get(x+","+z);
    return field ? {request,field} : undefined;
  });
  useEffect(()=>{
    // The startup batch hands ownership to individual tiles on mount.
    initial?.delete(x+","+z);
    if (loaded?.request===request) return;
    return requestField([...request],detail,field=>setLoaded({request,field}));
  },[initial,x,z,request,detail,loaded]);
  const field=loaded?.field;
  useEffect(() => () => field?.geometry.dispose(), [field]);
  if (!field) return null;
  const mesh = <DesertMesh object={tile} field={field} detail={detail} selected={selected}
    trail={detail===1 ? play?.trail : undefined} />;
  if (!play) {
    // The editor already applies the authored transform on the parent.
    const sx = width/object.scale[0], sz = depth/object.scale[2];
    return <group position={[x*sx,0,z*sz]} scale={[sx,1,sz]}>{mesh}</group>;
  }
  return (
    <RigidBody type="fixed" colliders={false} position={tile.position} rotation={tile.rotation}>
      <group scale={tile.scale}>{mesh}</group>
      <GroundCollider field={field} tile={tile} groups={play.groups} />
    </RigidBody>
  );
});

export function DesertWindow(props: WindowProps) {
  const {object,play} = props;
  const layout = useMemo(() => desertLayout(object),[object]);
  const point = useMemo(() => new Vector3(),[]);
  const camera = useThree(state=>state.camera);
  const {radius} = layout;
  const [view,setView] = useState(() => {
    const target=play?.spawn ?? camera.position;
    const [cx,cz]=layout.locate(target);
    const local=layout.localPoint(target);
    const details: Detail[]=[];
    for(let z=-radius;z<=radius;z++) for(let x=-radius;x<=radius;x++) {
      details.push(tileDetail(layout,local,cx+x,cz+z));
    }
    return {cx,cz,details};
  });
  // Foot IK (0) can replace a patch that also contains older prints.
  // Compute its relief this frame, before LevelExperience draws it (2).
  useFrame(({camera},delta) => {
    const actor = play?.anchor.current?.getWorldPosition(point);
    play?.trail?.advance(delta,actor);
    if (!radius || (play && !actor)) return;
    const target=actor ?? camera.getWorldPosition(point);
    const [cx,cz]=layout.locate(target);
    const local=layout.localPoint(target);
    const side=radius*2+1;
    const moved=cx!==view.cx || cz!==view.cz;
    let changed: Detail[] | undefined;
    for(let z=-radius;z<=radius;z++) for(let x=-radius;x<=radius;x++) {
      const i=(z+radius)*side+x+radius;
      const dx=cx+x-view.cx, dz=cz+z-view.cz;
      const previous=Math.abs(dx)<=radius && Math.abs(dz)<=radius
        ? view.details[(dz+radius)*side+dx+radius] : undefined;
      const detail=tileDetail(layout,local,cx+x,cz+z,previous);
      if (view.details[i]!==detail) {
        changed ??= view.details.slice();
        changed[i]=detail;
      }
    }
    if (moved || changed) setView({cx,cz,details:changed ?? view.details});
  }, play?.trail ? 1 : 0);
  const {cx,cz}=view;
  const tiles = [];
  for (let z=-radius;z<=radius;z++) for (let x=-radius;x<=radius;x++) {
    const tx = radius ? x+cx : 0, tz = radius ? z+cz : 0;
    tiles.push(<Tile key={tx+","+tz} {...props} layout={layout} x={tx} z={tz} detail={radius ? view.details[tiles.length] ?? 1 : 1} />);
  }
  return <>{tiles}</>;
}

export const EditorDesert = DesertWindow;
