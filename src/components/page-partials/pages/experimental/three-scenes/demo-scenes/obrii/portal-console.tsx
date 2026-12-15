import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, InstancedMesh, MathUtils, Matrix4,
  MeshBasicMaterial, SRGBColorSpace,
} from "three";
import { destinations } from "./expedition";
import { workstations } from "./deck-layout";
import { drawInsignia } from "./insignia";
import { deckTheme } from "./palette";
import { desk, holdAt, homeRow, keyDepth, keyPitch, keyTop, keyZ, runAt, sequence, yaw, type ConsoleMotion } from "./console-motion";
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

// The component the pilot types, then runs with ENTER. Power-on writes the
// portal from scratch; a later visit writes the retune hook for a new channel.
type Mode = "power" | "retune";
const programs: Record<Mode, { file: string; code: string[]; output: string[] }> = {
  power: {
    file: "open-portal.tsx",
    code: [
      'import { useEffect } from "react";',
      'import { usePortal } from "@obrii/rift";',
      "",
      "export function OpenPortal() {",
      "  const rift = usePortal({ deck: 3 });",
      "  useEffect(() => {",
      "    rift.charge(1.21);",
      "    return rift.open();",
      "  }, [rift]);",
      "  return null;",
      "}",
      "",
      "mount(<OpenPortal />);",
    ],
    output: ["rift.charge(1.21)   1.21 ГВт", "✓ ПОРТАЛ ВІДКРИТО  ·  ОБЕРИ СВІТ"],
  },
  retune: {
    file: "retune.tsx",
    code: [
      'import { useCallback } from "react";',
      'import { usePortal } from "@obrii/rift";',
      "",
      "export function useRetune() {",
      "  const rift = usePortal({ deck: 3 });",
      "  return useCallback((channel: number) => {",
      "    rift.release();",
      "    rift.align(rift.channels[channel]);",
      "  }, [rift]);",
      "}",
      "",
      "const retune = useRetune();",
      "retune(next);",
    ],
    output: ["rift.release()   канал вільний", "✓ КІЛЬЦЕ ГОТОВЕ  ·  ОБЕРИ СВІТ"],
  },
};

const syntax = {
  keyword: "#c9a8ff", call: "#8cc8ff", string: "#b4e2a0", number: "#f4b183",
  tag: "#7fe0d6", plain: "#e6e9e2", punctuation: "#8d9aa1",
};
const keywords = new Set(["import", "from", "export", "function", "const", "return", "null", "number"]);
const token = /(\s+)|("[^"]*")|(\d+(?:\.\d+)?)|(<\/?[A-Z][\w]*|\/>)|([A-Za-z_$][\w$]*)|(.)/g;

// Split each line into coloured runs once; typing only slices them.
function highlight(line: string) {
  const runs: { text: string; color: string }[] = [];
  for (const m of line.matchAll(token)) {
    const [text, space, string, number, tag, word] = m;
    const next = line[m.index + text.length];
    const color = space ? syntax.plain : string ? syntax.string : number ? syntax.number : tag ? syntax.tag
      : word ? keywords.has(word) ? syntax.keyword : next === "(" || /^use[A-Z]/.test(word) ? syntax.call : syntax.plain
      : syntax.punctuation;
    runs.push({ text, color });
  }
  return runs;
}
// The pilot types up to the last line; the visitor runs that call from the terminal.
const sources = Object.fromEntries(Object.entries(programs).map(([mode, { code }]) => [mode, {
  lines: code.map(highlight),
  total: code.reduce((sum, line) => sum + line.length + 1, 0),
  pilot: code.slice(0, -1).reduce((sum, line) => sum + line.length + 1, 0),
}])) as Record<Mode, { lines: ReturnType<typeof highlight>[]; total: number; pilot: number }>;

const SCALE = 1.5; // canvas pixels per layout unit, for legible code in the close shot
const SEGMENTS = 8;
const white = "#f0f1eb", muted = "#9daab1", line = "#465359", amber = "#f7c897", mint = "#b3e5d8";
const firstStroke = sequence[0].at, lastLetter = sequence[sequence.length - 2].at;

function frame(c: CanvasRenderingContext2D) {
  c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  const gradient = c.createLinearGradient(0,0,0,296);
  gradient.addColorStop(0,"#1b2227");
  gradient.addColorStop(1,"#080c10");
  c.fillStyle = gradient;
  c.fillRect(0,0,512,296);
  c.textBaseline = "alphabetic";
  c.textAlign = "left";
}

function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, color: string, max = 249) {
  c.fillStyle = color;
  c.font = 'bold ' + px + 'px "JetBrains Mono", monospace';
  c.fillText(s,x,y,max);
}

function scanlines(c: CanvasRenderingContext2D) {
  c.fillStyle = "#05070836";
  for (let y=0;y<296;y+=4) c.fillRect(0,y,512,1);
}

/** Code editor: `chars` typed so far, `shown` output lines after ENTER. */
function editor({ texture, c }: ReturnType<typeof panel>, mode: Mode, chars: number, shown: number, cursor: boolean, waiting = false) {
  const { file, output } = programs[mode];
  const { lines, total } = sources[mode];
  const running = shown > 0, done = shown >= output.length;
  frame(c);
  drawInsignia(c,20,13,40,white,deckTheme.primary);
  text(c,"ОБРІЙ  /  03",73,35,18,white);
  c.fillStyle = "#26323a";
  c.fillRect(250,18,160,24);
  c.fillStyle = mode === "power" ? amber : mint;
  c.fillRect(258,27,6,6);
  text(c,file,270,35,13,white,136);
  text(c,done ? "ОНЛАЙН" : running ? "▶ RUN" : waiting ? "ЧЕКАЄ ↵" : "НАБІР",418,35,16,done || waiting ? mint : amber,80);
  c.fillStyle = line;
  c.fillRect(22,53,468,1);
  c.fillRect(22,241,468,1);

  const top = 70, step = 12.6, x0 = 50;
  c.font = 'bold 11.5px "JetBrains Mono", monospace';
  const advance = c.measureText("M").width;
  let left = chars, cx = x0, cy = top;
  for (let row = 0; row < lines.length && left >= 0; row++) {
    cy = top + row * step;
    c.fillStyle = "#53626a";
    c.textAlign = "right";
    c.fillText(String(row + 1), 40, cy);
    c.textAlign = "left";
    cx = x0;
    for (const run of lines[row]) {
      if (left <= 0) break;
      const piece = run.text.slice(0, left);
      c.fillStyle = run.color;
      c.fillText(piece, cx, cy);
      cx += piece.length * advance;
      left -= piece.length;
    }
    if (left > 0) left--; // the newline
    else break;
  }
  if (cursor) {
    c.fillStyle = mode === "power" ? amber : mint;
    c.fillRect(cx + 1, cy - 9.5, 6.5, 12);
  }

  if (waiting) {
    text(c,"ЗАПУСТИ З БОРТОВОГО ТЕРМІНАЛУ  ↵",22,262,13,mint,468);
    text(c,"> " + programs[mode].code[programs[mode].code.length - 1],22,281,13,muted,468);
  } else if (!running) {
    const progress = Math.round(100 * chars / total);
    text(c,"З’ЄДНАННЯ  /  НАБІР КОДУ  " + progress + "%",22,274,15,amber,300);
    c.fillStyle = muted;
    for (let i=0;i<=30;i++) c.fillRect(308+i*6,261,1.5,i%5 ? 6 : 12);
    c.fillStyle = amber;
    c.fillRect(308,281,180 * chars / total,3);
  } else {
    output.slice(0, shown).forEach((s, i) => {
      text(c,(i === output.length - 1 ? "" : "› ") + s,22,262 + i * 19,13,i === output.length - 1 ? mint : muted,468);
    });
  }
  scanlines(c);
  texture.needsUpdate = true;
}

// The eight stations on the dial. Redraw only on a change of destination.
function routeView({ texture, c }: ReturnType<typeof panel>, route: number) {
  const tint = mint;
  frame(c);
  drawInsignia(c,20,13,40,white,deckTheme.primary);
  text(c,"ОБРІЙ  /  03",73,35,18,white);
  text(c,"КАНАЛ  0" + (route+1),377,35,18,tint);
  c.fillStyle = line;
  c.fillRect(22,53,468,1);
  c.fillRect(22,241,468,1);

  c.save();
  c.translate(119,147);
  const step = Math.PI * 2 / SEGMENTS;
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
  for (let i=0;i<SEGMENTS;i++) {
    c.beginPath();
    c.arc(0,0,64,-Math.PI/2+.046,-Math.PI/2+step-.046);
    c.lineWidth = 6;
    c.strokeStyle = tint;
    c.stroke();
    c.rotate(step);
  }
  c.rotate((route+1) * step - .4);
  c.lineWidth = 1.6;
  c.strokeStyle = tint;
  c.beginPath(); c.ellipse(0,0,55,17,0,0,2*Math.PI); c.stroke();
  c.fillStyle = white; c.fillRect(51,-4,8,8);
  c.restore();
  drawInsignia(c,87,122,67,white,deckTheme.primary);

  text(c,"ПРИЗНАЧЕННЯ",232,103,16,muted);
  text(c,destinations[route].title.toUpperCase(),232,159,39,white,258);
  for (let i=0;i<SEGMENTS;i++) {
    c.fillStyle = tint;
    c.fillRect(232+33*i,194,26,5);
  }
  text(c,"СИГНАЛ СТАБІЛЬНИЙ",22,274,16,tint);
  c.fillStyle = muted;
  for (let i=0;i<=30;i++) c.fillRect(308+i*6,261,1.5,i%5 ? 6 : 12);
  scanlines(c);
  texture.needsUpdate = true;
}

export function PortalConsole({ motion, route, trip }: {
  motion?: ConsoleMotion; route: number | "off"; trip: Journey;
}) {
  const keys = useMemo(keyboard, []);
  const screen = useMemo(() => panel(512 * SCALE, 296 * SCALE), []);
  const previous = useRef({
    typed: -1, view: "", pressed: "",
    motion: undefined as ConsoleMotion | undefined, mode: "power" as Mode, ran: false,
  });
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
    if (last.motion !== motion) {
      // Decide once per visit: the committed route changes while the pilot leaves.
      last.motion = motion;
      last.mode = route === "off" ? "power" : "retune";
      last.ran = false;
      last.typed = -1;
      if (motion) {
        const { code, file } = programs[last.mode];
        motion.code = code;
        motion.command = code[code.length - 1];
        motion.file = file;
      }
    }
    const typed = motion?.typed ?? 0;
    const next = sequence[typed];
    const active = motion && next && next.at - motion.time < .074 ? next : sequence[typed - 1];
    const depth = active && motion ? keyDepth(motion.time - active.at) : 0;
    const label = depth && active ? active.label : "";
    if (last.pressed && last.pressed !== label) keys.press(last.pressed, 0);
    if (label) keys.press(label, depth);
    last.pressed = label;
    if (motion && typed > last.typed && typed && last.typed >= 0) trip.audio?.keystroke(typed - 1);
    last.typed = typed;

    let view: string;
    if (motion && (!motion.opened || route === "off")) {
      const t = motion.time;
      const progress = MathUtils.clamp((t - firstStroke + .06) / (lastLetter - firstStroke + .06), 0, 1);
      const { pilot, total } = sources[last.mode];
      // Once released, the visitor's line lands in the editor just before ENTER.
      const chars = Math.round(progress * pilot) + Math.round(MathUtils.clamp((t - holdAt) / .2, 0, 1) * (total - pilot));
      const waiting = motion.held && t <= holdAt;
      const shown = t < runAt + .12 ? 0 : t < runAt + .5 ? 1 : 2;
      if (shown && !last.ran) {
        last.ran = true;
        if (last.mode === "power") trip.audio?.ignite();
      }
      // Solid while keys are moving, blinking while it waits or runs.
      const cursor = (t > firstStroke - .1 && t < lastLetter + .2) || Math.floor(t * 2.6) % 2 === 0;
      view = `${last.mode}|${chars}|${shown}|${cursor}|${waiting}`;
      if (view !== last.view) editor(screen, last.mode, chars, shown, cursor, waiting);
    } else {
      view = String(route);
      if (view !== last.view && route !== "off") routeView(screen, route);
    }
    last.view = view;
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
