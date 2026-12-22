import { useFrame, useThree } from "@react-three/fiber";
import { type RefObject, useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, MathUtils, type Mesh, Vector3 } from "three";
import { bindSignalPointer, createCableSignals } from "./cable-signals";
import type { CableDock } from "./cable-dock";
import { dockGeometry } from "./dock-geometry";
import { dockRing } from "../deck/deck-layout";

// One state per moving socket: piston travel, contact and the release flash.
const motion = /* glsl */ `
  attribute vec4 stroke;
  uniform vec3 sockets[8];
  varying vec3 state;
  vec3 actuate() {
    state = sockets[int(max(stroke.w, 0.0))];
    return position + state.x * stroke.xyz;
  }
`;
const vertexShader = motion + /* glsl */ `
  attribute vec4 finish;
  varying vec4 paint;
  varying vec2 st;
  varying vec3 viewRay;
  varying vec3 outward;
  void main() {
    vec3 point = actuate();
    outward = normal;
    paint = finish;
    st = uv;
    viewRay = cameraPosition - point;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(point,1.);
  }
`;
// Approximate the long strips of ceiling light in the polished parts without
// an environment capture. Draw the repeating vents and panel seams in UV space.
const fragmentShader = /* glsl */ `
  varying vec4 paint;
  varying vec2 st;
  varying vec3 viewRay;
  varying vec3 outward;
  varying vec3 state;
  void main() {
    vec3 N = normalize(outward), V = normalize(viewRay);
    vec3 R = reflect(-V,N);
    float rim = pow(1. - clamp(dot(V,N),0.,1.), 3.);
    float strip = smoothstep(.91, .995, abs(R.x*.94 + R.z*.31));
    float edge = smoothstep(.93, .998, abs(R.z*.83 - R.x*.55));
    float sky = .48 + .35*N.y + .17*N.z;
    // Contact shadows where adjacent rings meet and cool reflections from
    // the overhead lights along the otherwise dark side of the cylinders.
    float seam = smoothstep(0.,.19,min(st.y,1.-st.y));
    vec3 c = paint.rgb * (.18 + .9*sky) * (.67 + .33*seam);
    float shine = max(paint.w,.12);
    if (paint.w < -.5 && paint.w > -1.5) {
      vec2 tile = vec2(fract(16.*st.x),st.y);
      c *= .21 + .79*smoothstep(.005,.021,min(tile.x,1.-tile.x));
      if (tile.x>.13 && tile.x<.31 && abs(tile.y-.5)<.29) {
        c *= mix(.06,.86,step(.52,fract(24.*tile.x-tile.y*.38)));
      }
      if (abs(tile.x-.8)<.044) c = vec3(.56,.21,.083);
      if (abs(tile.x-.5)>.44 && abs(tile.y-.5)<.16) c *= .16;
      shine = .28;
    } else if (paint.w < -1.5 && paint.w > -2.5) {
      c = mix(vec3(.024), paint.rgb, step(.23,fract(st.x*12.))) * .80;
    } else if (paint.w < -2.5 && paint.w > -3.5) {
      float rib = smoothstep(.02,.09,abs(fract(st.x*4.)-.5));
      c = vec3(.023,.041,.045) + rib * (paint.rgb*state.y*1.68 + vec3(1.,.42,.09)*state.z*2.);
    } else if (paint.w < -4.5) {
      vec2 tile = vec2(fract(st.x*4.),st.y);
      c *= .46 + .54*smoothstep(0.,.055,min(tile.x,1.-tile.x));
      vec2 screw = (tile - vec2(.18,.64)) * vec2(1.85,1.);
      c *= .13 + .87*smoothstep(.08,.115,length(screw));
      if (abs(tile.x-.6)<.18 && abs(tile.y-.52)<.11) c = vec3(.044,.058,.067);
      shine = .18;
    } else if (paint.w < -3.5) {
      float grooves = smoothstep(.12,.21,abs(fract(4.*st.y)-.5));
      c *= mix(.22 + .78*grooves,.74,smoothstep(.05,.21,fwidth(st.y)));
      shine = .25;
    }
    c += (vec3(.40,.74,.85) * (strip*.85 + .33*rim) + vec3(.88,.79,.62)*edge*.58)*shine;
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }
`;

// Eight camera-facing halos share a 16-triangle surface. They follow the
// glass inserts even during a reverse scroll and never run a bloom pass.
function lightGeometry(dock: CableDock) {
  const positions: number[] = [], uv: number[] = [], stroke: number[] = [], triangles: number[] = [];
  for (const [i,{ port, axis }] of dock.leads.entries()) {
    const light = port.clone().addScaledVector(axis,.1);
    const shift = axis.clone().multiplyScalar(dockRing.travel);
    for (let j = 0; j < 4; j++) {
      positions.push(light.x,light.y,light.z);
      stroke.push(shift.x,shift.y,shift.z,i);
      uv.push(j%2*2-1, j<2 ? -1 : 1);
    }
    const k = 4*i;
    triangles.push(k,k+1,k+2,k+2,k+1,k+3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(positions,3));
  g.setAttribute("uv",new Float32BufferAttribute(uv,2));
  g.setAttribute("stroke",new Float32BufferAttribute(stroke,4));
  g.setIndex(triangles);
  return g;
}
const lightVertex = motion + /* glsl */ `
  varying vec2 local;
  void main() {
    local = uv;
    vec4 p = modelViewMatrix * vec4(actuate(),1.);
    p.xy += uv*(.36 + state.z*.12);
    p.z += .08;
    gl_Position = projectionMatrix*p;
  }
`;
const lightFragment = /* glsl */ `
  varying vec2 local;
  varying vec3 state;
  void main() {
    float d = dot(local,local);
    float light = (.35*exp(-5.6*d) + .68*exp(-27.*d)) * (1.-smoothstep(.47,1.,d));
    vec3 c = vec3(.68,.9,1.)*min(1.,state.y)*.72 + vec3(1.,.65,.31)*state.z;
    c += vec3(.15,.48,1.) * max(state.y - 1.,0.) * 1.55;
    gl_FragColor = vec4(c, light);
  }
`;

export function CableCrown({ dock, cables, count }: {
  dock: CableDock; cables: RefObject<{ visible: boolean } | null>; count: number;
}) {
  const canvas = useThree(state => state.gl.domElement);
  const signals = useMemo(() => createCableSignals(dock, count), [dock, count]);
  useEffect(() => () => signals.dispose(), [signals]);
  useEffect(() => {
    const root = canvas.closest<HTMLElement>(".folio-shell") ?? canvas.closest<HTMLElement>(".obrii");
    if (root) return bindSignalPointer(root, signals);
  }, [canvas, signals]);
  const lights = useRef<Mesh>(null);
  const geometry = useMemo(dockGeometry, []);
  const halo = useMemo(() => lightGeometry(dock), [dock]);
  const uniforms = useMemo(() => ({ sockets: {value: dock.leads.map(() => new Vector3())} }), [dock]);
  useEffect(() => () => { geometry.dispose(); halo.dispose(); }, [geometry,halo]);
  useFrame((_, delta) => {
    signals.update(!!cables.current?.visible, delta);
    let glowing = false;
    for (let i = 0; i < dock.leads.length; i++) {
      const { locked, catchUp, elapsed } = dock.leads[i];
      const lift = locked ? 1-catchUp : MathUtils.smootherstep(elapsed,.035,.46);
      const contact = locked ? MathUtils.smoothstep(catchUp,.75,1) : 0;
      const flash = locked ? 0 : 1 - MathUtils.smoothstep(elapsed,.055,.26);
      uniforms.sockets.value[i].set(lift,contact * (1 + signals.socketLight(i)),flash);
      if (contact || flash) glowing = true;
    }
    lights.current!.visible = glowing;
  });
  return <group name="Chair • ceiling coupler">
    <primitive object={signals.mesh} />
    <mesh geometry={geometry}>
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} />
    </mesh>
    <mesh ref={lights} geometry={halo}>
      <shaderMaterial uniforms={uniforms} vertexShader={lightVertex} fragmentShader={lightFragment}
        blending={AdditiveBlending} transparent depthWrite={false} />
    </mesh>
  </group>;
}
