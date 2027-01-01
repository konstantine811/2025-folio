import { useEffect, useMemo } from "react";
import { BoxGeometry, CylinderGeometry, TorusGeometry, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import { color as tint, mix, normalWorld, smoothstep, uv, vec3 } from "three/tsl";

const SIDE = Math.PI / 2;
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
/** A round bar along Z, or along Y when `up`. */
const bar = (r0: number, r1: number, long: number, x = 0, y = 0, z = 0, up = false, open = false) => {
  const g = new CylinderGeometry(r0, r1, long, 20, 1, open);
  return (up ? g : g.rotateX(SIDE)).translate(x, y, z);
};
type Shape = { body: BufferGeometry; lens: BufferGeometry };
/** A floodlight on a bracket. The glass looks along +Z, the wall is 1.5 m behind it. */
function flood(): Shape {
  const ribs = [0, 1, 2, 3, 4].map(i => bar(.5, .5, .05, 0, 0, -.62 + i * .12));
  const cage = [0, 1, 2].flatMap(i => [box(.035, 1.08, .035, -.28 + i * .28, 0, .2), box(1.08, .035, .035, 0, -.28 + i * .28, .2)]);
  const body = mergeGeometries([
    box(1.1, 1.7, .1, 0, -.3, -1.45), ...[-.42, .42].flatMap(x => [-.98, .38].map(y => bar(.06, .06, .08, x, y, -1.38))),
    box(.16, .2, .95, 0, -.85, -1), box(.16, .9, .16, 0, -.62, -.55).rotateX(0), box(1.34, .12, .2, 0, -.72, -.35),
    box(.08, .8, .2, -.66, -.36, -.35), box(.08, .8, .2, .66, -.36, -.35), bar(.05, .05, 1.4, 0, 0, -.35).rotateY(SIDE).translate(.35, 0, -.35),
    bar(.42, .3, .7, 0, 0, -.4), ...ribs, bar(.6, .44, .22, 0, 0, -.02), new TorusGeometry(.58, .05, 8, 28).translate(0, 0, .12),
    // A visor keeps the snow off the glass.
    new CylinderGeometry(.66, .62, .55, 20, 1, true, SIDE, Math.PI).rotateX(SIDE).translate(0, 0, .3), ...cage,
    bar(.035, .035, 1.1, .3, .1, -1.1).rotateX(.18),
  ].map(g => g.index ? g.toNonIndexed() : g))!;
  return { body, lens: new CylinderGeometry(.54, .54, .06, 28).rotateX(SIDE).translate(0, 0, .1) };
}
/** A warning light on a post. The glass is at the origin, the post stands 2 m below it. */
function post(): Shape {
  const cage = [0, 1, 2, 3].map(i => new TorusGeometry(.3, .022, 6, 16, Math.PI).rotateY(i * Math.PI / 4).scale(1, 1.15, 1));
  const body = mergeGeometries([bar(.09, .12, 1.7, 0, -1.15, 0, true), bar(.3, .36, .12, 0, -1.96, 0, true), bar(.34, .3, .18, 0, -.24, 0, true),
    new TorusGeometry(.31, .03, 6, 20).rotateX(SIDE), box(.28, .36, .2, 0, -1.2, .16), ...cage].map(g => g.index ? g.toNonIndexed() : g))!;
  return { body, lens: mergeGeometries([bar(.22, .24, .3, 0, 0, 0, true), bar(.1, .22, .12, 0, .2, 0, true)])! };
}
/** A tin shade on a cord, for a room. The bulb is at the origin, the cord is .8 m long. */
function pendant(): Shape {
  const body = mergeGeometries([new CylinderGeometry(.09, .34, .2, 24, 1, true).translate(0, .1, 0), bar(.05, .08, .1, 0, .24, 0, true), bar(.012, .012, .6, 0, .55, 0, true), bar(.06, .06, .04, 0, .83, 0, true)]
    .map(g => g.index ? g.toNonIndexed() : g))!;
  return { body, lens: mergeGeometries([bar(.05, .07, .08, 0, .04, 0, true), bar(.07, .04, .06, 0, -.03, 0, true)])! };
}
const shapes: Shape[] = [], MAKE = [flood, post, pendant];
let steel: MeshStandardNodeMaterial | undefined;
function painted() {
  if (steel) return steel;
  steel = new MeshStandardNodeMaterial({ metalness: .35, roughness: .55, side: 2 });
  steel.colorNode = mix(vec3(.035, .036, .04), vec3(.82, .86, .9), smoothstep(.6, .9, normalWorld.y));
  return steel;
}

/** The lamp as a thing: bracket, housing, cage and coloured glass. The light is a point light beside it. */
export function WallLamp({ variant = 0, color = "#ff2a1c", selected = false }: { variant?: number; color?: string; selected?: boolean }) {
  const kind = Math.max(0, Math.min(2, Math.round(variant))), { body, lens } = shapes[kind] ??= MAKE[kind]();
  const glass = useMemo(() => {
    const m = new MeshBasicNodeMaterial({ toneMapped: false }), middle = uv().sub(.5).length().mul(2);
    // The lamp burns behind coloured glass: hot in the middle, its own colour at the rim.
    m.colorNode = kind ? tint(color).mul(1.3) : mix(tint(color).mul(1.4).add(vec3(.25, .09, .06)), tint(color).mul(.7), smoothstep(0, .9, middle));
    return m;
  }, [color, kind]);
  useEffect(() => () => glass.dispose(), [glass]);
  return <>
    <mesh geometry={body} material={painted()} castShadow={kind !== 2} receiveShadow />
    <mesh geometry={lens} material={glass} />
    {selected && <mesh geometry={body} raycast={() => {}}><meshBasicMaterial color="#ffb35c" wireframe transparent opacity={.35} /></mesh>}
  </>;
}
