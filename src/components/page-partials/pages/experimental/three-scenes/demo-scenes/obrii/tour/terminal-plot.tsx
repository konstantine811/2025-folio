import { useMemo, useRef } from "react";

type Shape = "terrain" | "globe" | "cube";

function glyph(shape: Shape, x: number, y: number) {
  if (shape === "terrain") {
    const h = y + .38 * Math.sin(x * 3.5) + .14 * Math.cos(x * 4) - .05;
    return h < -.33 || h > .65 ? " " : "#*+=:-.."[Math.floor((h + .33) * 8)];
  }
  if (shape === "globe") {
    const r = x*x + y*y;
    if (r > 1.04) return " ";
    const z = Math.sqrt(Math.max(0, 1 - r));
    const grid = Math.cos(9 * Math.atan2(x, z)) + Math.cos(13 * y);
    return r > .87 ? "+" : grid > .8 ? "#" : grid > 0 ? "=" : z > .7 ? ":" : ".";
  }
  const u = Math.abs(x) * .8;
  const v = Math.abs(y);
  if (u > .97 || v + u / 2 > 1.08) return " ";
  if (u > .91 || (u < .04 && y >= 0)) return "|";
  if (v + u / 2 >= .92 || Math.abs(y + u / 2) < .08) return "#";
  return y < -u / 2 ? "+" : x < 0 ? ":" : ".";
}

// Fixed text grids. Only the mask moves, no frame loop or per-glyph DOM nodes.
function grid(shape: Shape, encoded = false) {
  return Array.from({ length: 11 }, (_, row) =>
    Array.from({ length: 33 }, (_, col) => {
      const char = glyph(shape, (col - 16) / 10, (row - 5) / 5);
      return encoded && char !== " " ? "01/{}#+=%*"[((row + 3) * (col + 7) + col) % 10] : char;
    }).join("")
  ).join("\n");
}

export function TerminalPlot({ shape }: { shape: Shape }) {
  const scan = useRef<HTMLSpanElement>(null);
  const [plain, code] = useMemo(() => [grid(shape), grid(shape, true)], [shape]);
  return (
    <span className="terminal-plot" aria-hidden="true"
      onPointerMove={e => {
        const { offsetX, offsetY } = e.nativeEvent;
        e.currentTarget.style.setProperty("--spot", offsetX + "px " + offsetY + "px");
      }}
      onPointerDown={e => {
        if (e.button !== 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        scan.current?.animate(
          [{ clipPath: "inset(0 100% 0 -40%)" }, { clipPath: "inset(0 -40% 0 100%)" }],
          { duration: 660, easing: "ease-out" }
        );
      }}>
      {plain}
      <span>{code}</span>
      <span ref={scan}>{code}</span>
    </span>
  );
}
