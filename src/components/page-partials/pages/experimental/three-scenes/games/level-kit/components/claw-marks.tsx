import { useLayoutEffect, useRef } from "react";
import type { MeleeSplash } from "../enemies/level-combat";

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const TAU = Math.PI * 2;
/** Older marks make room, so a crowd cannot cover the view. */
const LIMIT = 2;

/** One gash from top to bottom: ragged skin, a wet dark core and hairline scratches beside it. */
function gash(g: CanvasRenderingContext2D, x: number, top: number, end: number, width: number, bow: number) {
  const steps = Math.max(24, Math.round((end - top) / 5));
  const left: [number, number][] = [], right: [number, number][] = [];
  const phase = rand(0, TAU);
  let l = 0, r = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // The claw bites at once and lifts off slowly.
    const body = Math.min(1, t / 0.08) ** 0.6 * (1 - t) ** 0.75;
    const cx = x + bow * Math.sin(Math.PI * t) + width * 0.05 * Math.sin(t * 5 + phase), y = top + (end - top) * t;
    // Torn, not wavy: each edge wanders on its own and now and then a flap sticks out.
    l = l * 0.6 + rand(-0.12, 0.12);
    r = r * 0.6 + rand(-0.12, 0.12);
    const flap = () => (Math.random() < 0.07 ? rand(0.15, 0.4) : 0);
    left.push([cx - width * body * (0.44 + l + flap()), y]);
    right.push([cx + width * body * (0.44 + r + flap()), y]);
  }
  const outline = (scale: number, shift = 0) => {
    g.beginPath();
    left.forEach(([px, y], i) => { const c = (px + right[i][0]) / 2; g.lineTo(c + shift + (px - c) * scale, y); });
    for (let i = steps; i >= 0; i--) { const c = (left[i][0] + right[i][0]) / 2; g.lineTo(c + shift + (right[i][0] - c) * scale, right[i][1]); }
    g.closePath();
  };
  // Hairlines where the claw only grazed.
  g.lineCap = "round";
  for (let k = 0; k < 4; k++) {
    const from = rand(0.05, 0.5), to = from + rand(0.15, 0.4), off = rand(0.7, 1.5) * (k % 2 ? 1 : -1) * width;
    g.strokeStyle = `rgba(96, 0, 4, ${rand(0.3, 0.65)})`;
    g.lineWidth = Math.max(1, width * rand(0.03, 0.08));
    g.beginPath();
    for (let t = from; t < to; t += 0.04) g.lineTo(x + off * (1 - 0.3 * t) + bow * Math.sin(Math.PI * t), top + (end - top) * t);
    g.stroke();
  }
  g.shadowColor = "rgba(70, 0, 3, 0.9)";
  g.shadowBlur = width * 0.7;
  g.fillStyle = "rgba(108, 2, 6, 0.9)";
  outline(1.1);
  g.fill();
  g.shadowBlur = 0;
  g.fillStyle = "rgba(58, 0, 3, 0.95)";
  outline(0.72, width * 0.05);
  g.fill();
  g.fillStyle = "rgba(12, 0, 1, 0.96)";
  outline(0.4, width * 0.09);
  g.fill();
}

function paint(g: CanvasRenderingContext2D, w: number, h: number, tilt: number, heavy: boolean) {
  const width = w * (heavy ? 0.072 : 0.056), claws = 4;
  // "Down" on the screen, seen from the tilted canvas.
  const dx = Math.sin(tilt), dy = Math.cos(tilt);
  for (let i = 0; i < claws; i++) {
    const middle = 1 - Math.abs(i - 1.35) / 2.4;
    const x = w * (0.2 + 0.2 * i) + rand(-0.02, 0.02) * w;
    const top = h * (0.17 - 0.12 * middle + rand(-0.02, 0.02)), end = h * (0.68 + 0.26 * middle + rand(-0.04, 0.03));
    const size = width * (0.68 + 0.4 * middle), bow = w * 0.075;
    // Blood runs from the wounds before the wounds are painted over it.
    for (let k = 0; k < 3; k++) {
      const t = rand(0.18, 0.75), px = x + bow * Math.sin(Math.PI * t), py = top + (end - top) * t;
      const run = h * rand(0.05, 0.17), r = size * rand(0.07, 0.13);
      g.strokeStyle = g.fillStyle = "rgba(112, 0, 4, 0.85)";
      g.lineCap = "round";
      g.lineWidth = r * 1.3;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + dx * run, py + dy * run);
      g.stroke();
      g.beginPath();
      g.arc(px + dx * run, py + dy * run, r, 0, TAU);
      g.fill();
    }
    gash(g, x, top, end, size, bow);
    // Drops thrown on by the claw as it leaves.
    for (let k = 0; k < 26; k++) {
      const d = Math.random() ** 1.7, r = size * rand(0.02, 0.12) * (1 - 0.6 * d);
      g.fillStyle = k % 3 ? "rgba(104, 1, 5, 0.86)" : "rgba(58, 0, 3, 0.9)";
      g.beginPath();
      g.ellipse(x + rand(-1, 1) * size * (0.5 + 1.3 * d), end - h * 0.1 + h * 0.17 * d, r, r * rand(1.2, 3.4), 0, 0, TAU);
      g.fill();
    }
  }
}

/** Two torn rows of teeth, closing on the middle of the canvas. */
function paintBite(g: CanvasRenderingContext2D, w: number, h: number) {
  const pool = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.47);
  pool.addColorStop(0, "rgba(44, 0, 2, 0.6)");
  pool.addColorStop(0.62, "rgba(74, 0, 3, 0.42)");
  pool.addColorStop(1, "rgba(90, 0, 4, 0)");
  g.fillStyle = pool;
  g.fillRect(0, 0, w, h);
  for (const jaw of [-1, 1]) for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 2.3, fang = i === 2 || i === 6 ? 1.6 : 1;
    const x = w * (0.5 + 0.34 * Math.sin(a)) + rand(-3, 3), y = h * (0.5 + jaw * (0.1 + 0.2 * Math.cos(a)));
    const long = h * 0.075 * fang * rand(0.8, 1.25);
    g.save();
    g.translate(x, y);
    g.rotate(jaw * a * -0.5 + (jaw > 0 ? Math.PI : 0) + rand(-0.12, 0.12));
    gash(g, 0, -long * 0.6, long * 1.15, w * 0.056 * fang, rand(-3, 3));
    g.restore();
    if (i % 2) continue;
    g.strokeStyle = "rgba(112, 0, 4, 0.8)";
    g.lineCap = "round";
    g.lineWidth = w * rand(0.008, 0.016);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + h * rand(0.07, 0.2));
    g.stroke();
  }
}

/** Bloody claw marks raked across the view on the side the blow came from.
 * Each is painted once. The compositor plays the swipe and the fade. */
export function ClawMarks({ splash, bearing }: { splash: MeleeSplash | null; bearing: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const from = useRef(bearing);
  from.current = bearing;
  useLayoutEffect(() => {
    const host = ref.current!;
    if (!splash) return host.replaceChildren();
    if (!splash.mark) return;
    const bite = splash.mark === "bite";
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d");
    if (!g) return;
    const across = from.current === null ? 0 : Math.sin(from.current);
    const side = Math.abs(across) > 0.3 ? Math.sign(across) : Math.random() < 0.5 ? -1 : 1;
    const height = host.clientHeight * (bite ? 0.44 : splash.heavy ? 0.78 : 0.66), width = bite ? height * 0.95 : Math.min(height * 0.62, host.clientWidth * 0.5);
    const ratio = Math.min(1.5, 900 / height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    // Rake from the shoulder on that side towards the middle.
    const tilt = side * (bite ? rand(0, 0.3) : rand(0.36, 0.68));
    if (bite) paintBite(g, canvas.width, canvas.height);
    else paint(g, canvas.width, canvas.height, tilt, splash.heavy);
    Object.assign(canvas.style, {
      position: "absolute", width: width + "px", height: height + "px",
      left: host.clientWidth * (0.5 + side * rand(0.22, 0.3)) - width / 2 + "px",
      top: host.clientHeight * rand(0.44, 0.54) - height / 2 + "px",
      transform: `rotate(${tilt}rad)`,
    });
    while (host.childElementCount >= LIMIT) host.firstElementChild!.remove();
    host.append(canvas);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) canvas.animate(
      bite ? [{ scale: 1.35 }, { scale: 1 }] : [{ clipPath: "inset(0 -20% 100% -20%)" }, { clipPath: "inset(0 -20% 0% -20%)" }],
      { duration: bite ? 90 : 130, easing: "cubic-bezier(.3,0,.5,1)" });
    canvas.animate([
      { opacity: 1 }, { opacity: 0.94, offset: 0.3 }, { opacity: 0 },
    ], { duration: splash.heavy ? 2600 : 2100, fill: "forwards" }).onfinish = () => canvas.remove();
  }, [splash]);
  return <div ref={ref} aria-hidden className="absolute inset-0" />;
}
