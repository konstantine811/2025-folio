import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Quaternion, TubeGeometry, Vector3 } from "three";
import { dockPorts, dockRing } from "../deck/deck-layout";

// Material swatches for turned parts. The fourth component controls the
// reflection strength. Negative values identify the diffusers and markings.
const finishes = {
  seal: [0x10171d, .08], graphite: [0x303e45, .23], chrome: [0x73838b, .95],
  brass: [0xb17749, .46], ceramic: [0xd2d2c7, -5], enamel: [0xc5ccc7, -1],
  slit: [0xbfe9ef, -2], lamp: [0xfff6da, -3], flutes: [0x41494c, -4],
} as const;
type Finish = keyof typeof finishes;
type Section = [height: number, radius: number, finish?: Finish, slide?: number];
const up = new Vector3(0, 1, 0);

// Everything is built once in deck space. The xyz displacement and socket
// index on each vertex allow the sleeves and their hoses to move in one draw.
export function dockGeometry() {
  const xyz: number[] = [], normals: number[] = [], uv: number[] = [], coat: number[] = [];
  const stroke: number[] = [], indices: number[] = [];
  const tint = new Color(), offset = new Vector3(), p = new Vector3(), n = new Vector3();
  let socket = -1;
  function vertex(u: number, v: number, finish: Finish, travel: number) {
    xyz.push(p.x,p.y,p.z);
    normals.push(n.x,n.y,n.z);
    uv.push(u,v);
    const [paint, reflection] = finishes[finish];
    tint.setHex(paint);
    coat.push(tint.r,tint.g,tint.b,reflection);
    stroke.push(offset.x*travel,offset.y*travel,offset.z*travel,socket);
  }
  // Revolve a machined cross-section about an arbitrary axis. Duplicate the
  // profile at bevels so the highlights break sharply at the edges.
  function turn(origin: Vector3, axis: Vector3, sides: number, profile: Section[], travel = 0) {
    const rotation = new Quaternion().setFromUnitVectors(up, axis);
    for (let band = 1; band < profile.length; band++) {
      const [y0,r0] = profile[band-1], [y1,r1,finish = "graphite"] = profile[band];
      for (let k = 0; k <= sides; k++) {
        const t = k/sides, a = t * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
        const base = xyz.length / 3;
        n.set(x*(y1-y0),r0-r1,z*(y1-y0)).normalize().applyQuaternion(rotation);
        p.set(x*r0,y0,z*r0).applyQuaternion(rotation).add(origin);
        vertex(t,0,finish,profile[band-1][3] ?? travel);
        p.set(x*r1,y1,z*r1).applyQuaternion(rotation).add(origin);
        vertex(t,1,finish,profile[band][3] ?? travel);
        if (k === sides) continue;
        if (r0) indices.push(base,base+2,base+1);
        if (r1) indices.push(base+1,base+2,base+3);
      }
    }
  }
  function guide(a: Vector3, b: Vector3) {
    turn(a, new Vector3().subVectors(b,a).normalize(), 5, [[0,.009,"chrome",1],[a.distanceTo(b),.009,"chrome"]]);
  }
  function hose(path: Vector3[], radius: number, finish: Finish, flexible = false) {
    const tube = new TubeGeometry(new CatmullRomCurve3(path), path.length > 4 ? 14 : 10, radius, 4);
    const {position,normal,uv} = tube.attributes;
    const first = xyz.length / 3;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position,i);
      n.fromBufferAttribute(normal,i);
      const t = uv.getX(i);
      vertex(uv.getY(i),t,finish,flexible ? t*t : 0);
    }
    for (const i of tube.index!.array) indices.push(first + i);
    tube.dispose();
  }

  const { radius, y, z, ceiling } = dockRing;
  const hub = new Vector3(0,y,z);
  const radial = (a: number,r: number,h: number) => new Vector3(r*Math.sin(a),h,z+r*Math.cos(a));
  // Recessed ceiling flange and an open annulus, with the reveal on its underside.
  turn(new Vector3(0,ceiling,z), up, 32, [
    [0,.80],[-.10,.82,"graphite"],[-.11,1.12,"flutes"],[-.08,1.18,"chrome"],[.012,1.18,"seal"],
  ]);
  turn(hub,up,48,[
    [.14,1.165],[.065,1.165,"graphite"],[.031,1.165,"slit"],[-.014,1.165,"graphite"],
    [-.05,1.20,"chrome"],[-.05,1.244,"slit"],[-.05,1.389,"seal"],
    [-.036,1.426,"chrome"],[-.02,1.426,"slit"],[.017,1.426,"flutes"],
    [.024,1.41,"seal"],[.095,1.41,"enamel"],[.103,1.394,"chrome"],
    [.103,1.288,"graphite"],[.14,1.27,"seal"],[.14,1.165,"graphite"],
  ]);
  // Load-bearing forks and individual service loops from the ceiling.
  for (const side of [-1,1]) for (const angle of [.87,2.39]) {
    const a = side * angle, top = radial(a,.98,ceiling-.085);
    for (const shift of [-.095,.095]) {
      const foot = radial(a+shift,radius,y+.068);
      const length = top.distanceTo(foot);
      turn(foot,new Vector3().subVectors(top,foot).normalize(),8,[
        [0,.049],[.16,.049,"graphite"],[.18,.028,"chrome"],[length-.22,.028,"chrome"],
        [length-.20,.054,"brass"],[length,.054,"seal"],
      ]);
    }
    hose([top,radial(a+side*.19,1.35,3.84),radial(a+side*.29,1.52,3.54),
      radial(a+side*.22,1.3,y+.07)],.025,"graphite");
    hose([top,radial(a-side*.16,1.11,3.66),radial(a-side*.21,1.22,y+.09)],.013,"seal");
  }

  for (const [i, { mount, port, side, lane }] of dockPorts.entries()) {
    socket = i;
    const base = new Vector3(...port), joint = new Vector3(...mount);
    const axis = new Vector3().subVectors(joint,base).normalize();
    const length = joint.distanceTo(base);
    offset.copy(axis).multiplyScalar(dockRing.travel);
    const local = (dx: number, h: number, dz: number) =>
      base.clone().addScaledVector(axis,h).add(new Vector3(dx*side,0,dz));
    // Fixed barrel, bright piston and twin guide rods.
    turn(base,axis,8,[
      [.201,.036,"chrome",1],[length-.155,.036,"chrome"],[length-.153,.067,"chrome"],
      [length-.135,.067,"brass"],[length-.123,.083,"seal"],[length-.072,.083,"flutes"],
      [length-.059,.108,"chrome"],[length+.035,.108,"graphite"],
    ]);
    for (const s of [-1,1]) guide(local(.057*s,.187,.026), local(.057*s,length-.06,.026));
    // The inner bore stays dark after ejection. The ferrule, luminous glass
    // and ceramic collet travel together while the service loop flexes.
    turn(base,axis,10,[
      [.028,0],[.028,.023,"seal"],[-.024,.023,"seal"],[-.024,.036,"graphite"],[0,.048,"chrome"],
      [.032,.048,"brass"],[.034,.065,"seal"],[.065,.065,"flutes"],
      [.074,.078,"chrome"],[.124,.078,"lamp"],[.129,.084,"chrome"],
      [.198,.084,"ceramic"],[.216,.066,"graphite"],[.216,.036,"seal"],
    ],1);
    const bow = .055 + .032 * lane;
    hose([local(.06,length-.1,0),local(.13+bow,length-.16,.038),
      local(.16+bow,.235,.046),local(.066,.153,0)],.012,"graphite",true);
    hose([local(-.045,length-.065,.06),local(-.145,length-.14,.125),
      local(-.11,.255,.104),local(-.059,.165,.041)],.008,"graphite",true);
    if (lane % 2 === 1) {
      const a = (lane === 1 ? .38 : 1.11) * side;
      hose([radial(a,radius+.035,y-.026),local(.16,length-.12,.19),
        local(.245,.15,.20),local(.18,.033,.12),local(.055,.095,.045)],.013,"seal",true);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute(xyz,3));
  geometry.setAttribute("normal",new Float32BufferAttribute(normals,3));
  geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
  geometry.setAttribute("finish",new Float32BufferAttribute(coat,4));
  geometry.setAttribute("stroke",new Float32BufferAttribute(stroke,4));
  geometry.setIndex(indices);
  return geometry;
}
