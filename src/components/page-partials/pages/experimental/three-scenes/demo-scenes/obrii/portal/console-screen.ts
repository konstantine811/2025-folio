import { CanvasTexture, SRGBColorSpace } from "three";
import { destinations } from "../ship/expedition";
import { drawInsignia } from "../deck/insignia";
import { deckTheme } from "../deck/palette";
import { programs, sources, type Mode } from "./console-program";

export function panel(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return { texture, c: canvas.getContext("2d")! };
}

export const SCALE = 1.5; // canvas pixels per layout unit, for legible code in the close shot
const SEGMENTS = 8;

const white = "#f0f1eb", muted = "#9daab1", line = "#465359", amber = "#f7c897", mint = "#b3e5d8";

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
export function editor({ texture, c }: ReturnType<typeof panel>, mode: Mode, chars: number, shown: number, cursor: boolean, waiting = false) {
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
export function routeView({ texture, c }: ReturnType<typeof panel>, route: number) {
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
