import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Sprite, SpriteMaterial,
} from "three";
import type { Ear } from "../audio/acoustics";
import { wiring } from "../deck/deck-layout";
import type { Journey } from "../tour/journey";

const count = 56;
const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// A hot contact and a small halo on one depth-tested sprite. No global bloom.
function contact() {
  const material = new SpriteMaterial({ depthWrite: false, blending: AdditiveBlending, toneMapped: false });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
      vec2 p = vUv * 2. - 1.;
      float r = dot(p,p);
      float glow = .24 * exp(-5.8*r) + .52 * exp(-53.*r);
      float streak = .34 * exp(-abs(p.y)*162. - abs(p.x)*4.);
      diffuseColor.rgb = vec3(.39,.75,1.)*(glow + streak) + vec3(1.)*exp(-r*790.)*2.;
      diffuseColor.a *= 1.-smoothstep(.55,1.,r);
    `);
  };
  material.defines = { USE_UV: "" };
  const sprite = new Sprite(material);
  sprite.userData.camExcludeCollision = true;
  return sprite;
}

// One burst at a time. The contact, the pilot and the walls read the same
// position/intensity vector and the crack starts on the first visible frame.
export function CableSparks({ trip, ear }: { trip: Journey; ear: Ear }) {
  const fx = useMemo(() => {
    const geometry = new BufferGeometry();
    const pos = new Float32BufferAttribute(new Float32Array(count * 6), 3);
    const color = new Float32BufferAttribute(new Float32Array(count * 6), 3);
    geometry.setAttribute("position", pos);
    geometry.setAttribute("color", color);
    const lines = new LineSegments(geometry, new LineBasicMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, vertexColors: true, toneMapped: false,
    }));
    lines.visible = false;
    lines.frustumCulled = false;
    lines.userData.camExcludeCollision = true;
    const glow = contact();
    lines.add(glow);
    return { lines, glow, pos, color, wait: .28, next: 0, active: -1, age: 0, seed: 0 };
  }, []);
  useEffect(() => () => {
    trip.arc.w = 0;
    fx.lines.geometry.dispose();
    fx.lines.material.dispose();
    fx.glow.material.dispose();
  }, [fx, trip]);

  useFrame((_, dt) => {
    const step = Math.min(dt,.08);
    const arc = trip.arc;
    if (fx.active < 0) {
      // Stay dormant during the portfolio walk and behind the closed airlock.
      if (ear.z < -.25 || ear.z > 14 || Math.abs(ear.x) > 3.25) return;
      fx.wait -= step;
      if (fx.wait > 0) return;
      for (let j = 0; j < wiring.length; j++) {
        const i = (fx.next+j) % wiring.length;
        const p = wiring[i].tip;
        if (Math.hypot(ear.x-p[0],ear.z-p[2]) > 7.6) continue;
        fx.active = i;
        fx.next = (i+1) % wiring.length;
        fx.age = 0;
        fx.seed = Math.random() * 30;
        fx.lines.position.fromArray(p);
        arc.set(p[0],p[1],p[2],0);
        fx.lines.visible = true;
        trip.audio?.spark(ear, p);
        break;
      }
      if (fx.active < 0) return;
    }
    if (fx.age >= 1.03) {
      arc.w = 0;
      fx.active = -1;
      fx.lines.visible = false;
      fx.wait = .75 + 1.52 * Math.random();
      return;
    }
    const age = fx.age;
    const pulse = Math.exp(-age*8) + .54 * Math.exp(-Math.pow((age-.19)*15,2));
    const energy = reduced?.matches ? .13 * Math.exp(-age*4) : pulse;
    arc.w = 1.14 * energy;
    fx.glow.scale.setScalar(.58 + .49 * energy);
    fx.glow.material.opacity = Math.min(1,2.6*energy);
    const side = -Math.sign(arc.x);
    for (let i = 0; i < count; i++) {
      const seed = i * 9.71 + fx.seed;
      const t = age - .039 * (i % 6);
      const power = t < 0 ? 0 : Math.max(0,1-t/(.64 + .22*Math.cos(seed)));
      const vx = side * (1.69 + 1.52*Math.sin(seed));
      const vz = Math.cos(seed*3)*1.76;
      const vy = Math.sin(seed*4)*1.91 - .52;
      const flight = (vy + Math.sqrt(vy*vy+19.6*arc.y))/9.8;
      const length = .027 + .017*Math.sin(seed*5);
      for (let j = 0; j < 2; j++) {
        const k = 2*i+j;
        const a = Math.max(0,t + j*length);
        const bounce = Math.max(0,a-flight);
        const y = bounce ? -arc.y + Math.max(0, (.83-4.9*bounce)*bounce) + .004 : vy*a - 4.9*a*a;
        const heat = (j ? 1.8 : .13) * power * (reduced?.matches ? .22 : 1);
        // Hot droplets leave the contact white, cool to amber, then skip
        // once on the deck. The two feeder runs both lie above level floor.
        fx.pos.setXYZ(k, vx*a, y, vz*a);
        fx.color.setXYZ(k, heat, heat*(.09+.9*power**3), heat*(.015+1.17*power**6));
      }
    }
    fx.pos.needsUpdate = fx.color.needsUpdate = true;
    fx.age += step;
  }, -.04);
  return <primitive object={fx.lines} />;
}
