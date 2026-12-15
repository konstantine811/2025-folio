import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4,
  MeshBasicMaterial, SRGBColorSpace,
} from "three";
import { destinations } from "./expedition";
import { workstations } from "./deck-layout";
import { drawInsignia } from "./insignia";
import { deckTheme } from "./palette";
import { desk, homeRow, keyDepth, keyPitch, keyTop, keyZ, sequence, yaw, type ConsoleMotion } from "./console-motion";
import type { Journey } from "./journey";

function panel(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, c: canvas.getContext("2d")! };
}

// One batch for the sloped keycaps and tray. Only the pressed cap moves.
function keyboard() {
  const { texture, c } = panel(960, 320);
  const xyz: number[] = [], uv: number[] = [], indices: number[] = [];
  const caps = new Map<string, number>();
  const rows = [
    ["ESC", ..."1234567890-=", "DEL"],
    ["TAB", ..."QWERTYUIOP[]", "↵"],
    homeRow,
    ["SHIFT", ..."ZXCVBNM,./", "SHIFT"],
    ["CTRL", "FN", "ALT", " ", "ALT", "◀", "▼", "▲", "▶"],
  ];
  const widths = [[1,2], [1.5,1.5], [2.5,1.5], [3,2], [1.5,1,1.5,6,1,1,1,1,1]];
  c.fillStyle = "#1a1e1d";
  c.fillRect(0,0,960,320);
  function quad(x: number, y: number, z: number, w: number, d: number,
                u: number, v: number, du: number, dv: number, cap = false) {
    const start = xyz.length / 3;
    for (const [i,j] of [[0,0],[1,0],[1,1],[0,1]]) {
      xyz.push(x + (.5-i)*w, y, z + (.5-j)*d);
      uv.push((u + i*du)/960, 1 - (v + j*dv)/320);
    }
    if (cap) indices.push(start,start+1,start+2, start,start+2,start+3);
    else for (let i=0; i<4; i++) {
      const a = start+i, b = start+(i+1)%4;
      indices.push(a,b,a+4,b,b+4,a+4);
    }
  }
  quad(0,1.432,-.137,.802,.346,0,0,1,1);
  quad(0,1.448,-.137,.79,.334,0,0,1,1,true);
  c.font = "bold 23px monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (const [row, keys] of rows.entries()) {
    let pos = 0;
    for (const [i, label] of keys.entries()) {
      const units = row === 4 ? widths[row][i] : i === 0 ? widths[row][0] : i === keys.length - 1 ? widths[row][1] : 1;
      const x = (7.5 - pos - units / 2) * keyPitch;
      const z = keyZ + (2-row) * .045;
      const u = pos*64, v = row*64, w = units*64;
      const special = units > 1 && label !== " ";
      c.fillStyle = special ? "#343d3d" : "#737b71";
      c.fillRect(u+2,v+2,w-4,60);
      c.fillStyle = label === "ENTER" ? "#396cbd" : label === "ESC" ? "#be753e" : special ? "#515d59" : "#c9c8b8";
      c.fillRect(u+6,v+5,w-12,50);
      c.fillStyle = special || label === "ESC" ? "#eceee5" : "#1b2422";
      c.fillText(label,u+w/2,v+30,w-17);
      if (row === 2) caps.set(label,xyz.length/3 + 4);
      quad(x,1.448,z,keyPitch*units-.002,.043,u,v,w,64);
      quad(x,keyTop,z,keyPitch*units-.009,.036,u+4,v+3,w-8,55,true);
      pos += units;
    }
  }
  const geometry = new BufferGeometry();
  const position = new Float32BufferAttribute(xyz, 3);
  geometry.setAttribute("position", position);
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const press = (label: string, amount: number) => {
    const start = caps.get(label)!;
    for (let i=start; i<start+4; i++) position.setY(i, keyTop - .005 * amount);
    position.addUpdateRange(start*3,12);
    position.needsUpdate = true;
  };
  // Freeze the caps on the remote desks. Only the portal's position
  // attribute is updated while typing. All seven share the same legends.
  texture.anisotropy = 4;
  const material = new MeshBasicMaterial({ map: texture, side: DoubleSide });
  const bank = new InstancedMesh(geometry.clone(), material, workstations.length);
  bank.name = "Клавіатури · місток, сад, радіорубка";
  bank.userData.camExcludeCollision = true;
  const centre = new Matrix4().makeTranslation(0, -1.432, .137);
  workstations.forEach(({ x, y, z, yaw, scale }, i) => {
    const matrix = new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    bank.setMatrixAt(i, matrix.multiply(new Matrix4().makeScale(scale, .84, scale)).multiply(centre));
  });
  return { geometry, material, texture, press, bank };
}

// The eight stations on the dial latch to the very same key presses as
// the keyboard. Redraw only on an input or a change of destination.
function display({ texture, c }: ReturnType<typeof panel>, typed: number, route: number | "off") {
  const online = typeof route === "number";
  const white = "#f0f1eb", muted = "#9daab1", line = "#465359";
  const tint = online ? "#b3e5d8" : "#f7c897";
  const count = online ? sequence.length : typed;
  const gradient = c.createLinearGradient(0,0,0,296);
  gradient.addColorStop(0,"#1b2227");
  gradient.addColorStop(1,"#080c10");
  c.fillStyle = gradient;
  c.fillRect(0,0,512,296);
  const text = (s: string, x: number, y: number, px: number, color: string, max = 249) => {
    c.fillStyle = color;
    c.font = 'bold ' + px + 'px "JetBrains Mono", monospace';
    c.fillText(s,x,y,max);
  };
  drawInsignia(c,20,13,40,white,deckTheme.primary);
  text("ОБРІЙ  /  03",73,35,18,white);
  text(online ? "КАНАЛ  0" + (route+1) : "ДОСТУП",377,35,18,tint);
  c.fillStyle = line;
  c.fillRect(22,53,468,1);
  c.fillRect(22,241,468,1);

  c.save();
  c.translate(119,147);
  const step = Math.PI * 2 / sequence.length;
  c.strokeStyle = line;
  for (const r of [38,56,71,86]) {
    c.beginPath(); c.arc(0,0,r,0,2*Math.PI); c.stroke();
  }
  for (let i=0;i<64;i++) {
    const major = i%8 === 0;
    c.fillStyle = major ? white : muted;
    c.fillRect(-.65,-85,1.3,major ? 10 : 4);
    c.rotate(step/8);
  }
  for (let i=0;i<sequence.length;i++) {
    c.beginPath();
    c.arc(0,0,64,-Math.PI/2+.046,-Math.PI/2+step-.046);
    c.lineWidth = 6;
    c.strokeStyle = i<count ? tint : line;
    c.stroke();
    c.rotate(step);
  }
  c.rotate((online ? route+1 : count) * step - .4);
  c.lineWidth = 1.6;
  c.strokeStyle = tint;
  c.beginPath(); c.ellipse(0,0,55,17,0,0,2*Math.PI); c.stroke();
  c.fillStyle = white; c.fillRect(51,-4,8,8);
  c.restore();
  drawInsignia(c,87,122,67,white,deckTheme.primary);

  text(online ? "ПРИЗНАЧЕННЯ" : "КОД СИНХРОНІЗАЦІЇ",232,103,16,muted);
  const code = sequence.map((s,i) => (i === 4 ? " " : "") + (i < typed ? s.label : "_")).join("");
  text(online ? destinations[route].title.toUpperCase() : code,232,159,39,white,258);
  for (let i=0;i<sequence.length;i++) {
    c.fillStyle = i<count ? tint : line;
    c.fillRect(232+33*i,194,26,5);
  }
  text(online ? "СИГНАЛ СТАБІЛЬНИЙ" : "З’ЄДНАННЯ  /  " + typed + " З " + sequence.length,22,274,16,tint);
  c.fillStyle = muted;
  for (let i=0;i<=30;i++) c.fillRect(308+i*6,261,1.5,i%5 ? 6 : 12);
  c.fillStyle = "#05070836";
  for (let y=0;y<296;y+=4) c.fillRect(0,y,512,1);
  texture.needsUpdate = true;
}

export function PortalConsole({ motion, route, trip }: {
  motion?: ConsoleMotion; route: number | "off"; trip: Journey;
}) {
  const keys = useMemo(keyboard, []);
  const screen = useMemo(() => panel(512,296), []);
  const previous = useRef({ typed: -1, route: -1 as number | "off", pressed: "" });
  useEffect(() => () => {
    keys.texture.dispose();
    keys.material.dispose();
    keys.bank.geometry.dispose();
    keys.bank.dispose();
    keys.geometry.dispose();
    screen.texture.dispose();
  }, [keys, screen]);
  useFrame(() => {
    const last = previous.current;
    const typed = motion?.typed ?? 0;
    const next = sequence[typed];
    const active = motion && next && next.at - motion.time < .074 ? next : sequence[typed - 1];
    const depth = active && motion ? keyDepth(motion.time - active.at) : 0;
    const label = depth && active ? active.label : "";
    if (last.pressed && last.pressed !== label) keys.press(last.pressed, 0);
    if (label) keys.press(label, depth);
    last.pressed = label;
    const screenRoute = motion && !motion.opened ? "off" : route;
    if (last.typed === typed && last.route === screenRoute) return;
    if (typed > last.typed && typed) trip.audio?.keystroke(typed - 1);
    display(screen, typed, screenRoute);
    last.typed = typed;
    last.route = screenRoute;
  });
  return <>
    <primitive object={keys.bank} />
    <group position={desk} rotation-y={yaw} userData={{ camExcludeCollision: true }}>
      <mesh name="Клавіатура" geometry={keys.geometry} material={keys.material} dispose={null} />
      {(motion || route !== "off") && (
        <mesh name="Термінал порталу" position={[0,1.822,.035]} rotation-y={Math.PI}>
          <planeGeometry args={[.846,.492]} />
          <meshBasicMaterial map={screen.texture} />
        </mesh>
      )}
    </group>
  </>;
}
