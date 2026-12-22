import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { mantleOptions } from "./field-armor";
import { Cape } from "../../character-controller/character-attachment/cape";

// Baked once per suit. Keep the simulation coarse, cut the worn hem and
// weave into the cloth using alpha-tested texels instead of extra strands.
function mantleFabric() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  let seed = 7919;
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const dye = ctx.createLinearGradient(0, 0, 0, 512);
  dye.addColorStop(0, "#383b42");
  dye.addColorStop(.47, "#464544");
  dye.addColorStop(.8, "#514942");
  dye.addColorStop(1, "#776352");
  ctx.fillStyle = dye;
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = "#786049";
  ctx.fillRect(17, 0, 6, 512);
  ctx.fillRect(27, 0, 1.5, 512);
  ctx.fillStyle = "#201f22";
  ctx.fillRect(7, 0, 3, 512);
  ctx.fillRect(245, 0, 3, 512);
  // Split orbital insignia of the Obrii crew.
  ctx.save();
  ctx.translate(129, 119);
  ctx.scale(1, .76);
  ctx.rotate(-.51);
  ctx.strokeStyle = "#907f63";
  ctx.lineWidth = 6;
  for (const a of [0, Math.PI]) {
    ctx.beginPath();
    ctx.arc(0, 0, 30, a + .27, a + Math.PI - .27);
    ctx.stroke();
  }
  ctx.fillStyle = "#ac9675";
  ctx.fillRect(-45, -3, 90, 6);
  ctx.restore();
  // Slight changes in dye and wear along the warp, worn streaks on the print.
  const cloth = ctx.getImageData(0, 0, 256, 512);
  for (let x = 0; x < 256; x++) {
    const wear = random() * .12;
    for (let y = 0; y < 512; y++) {
      const i = 4 * (y * 256 + x);
      const crease = Math.sin(x * .096 + .66 * Math.sin(y * .021));
      const stain = 1 - wear + (random() - .5) * .32 + .13 * crease + ((x+y) % 2) * .065;
      for (let c = 0; c < 3; c++) cloth.data[i+c] *= stain;
      if (y > 469 - x * .18 + Math.sin(x * .11) * 12 + Math.sin(x * .026) * 28 - random() * 12) {
        cloth.data[i+3] = 0;
      }
    }
  }
  ctx.putImageData(cloth, 0, 0);
  ctx.globalCompositeOperation = "destination-out";
  for (let j = 0; j < 32; j++) {
    const x = random() * 256;
    ctx.beginPath();
    ctx.moveTo(x - 6, 511);
    ctx.lineTo(x + 11 * random(), 426 - random() * (j % 5 ? 40 : 119));
    ctx.lineTo(x + 7, 511);
    ctx.fill();
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

export function StormMantle({ heading }: { heading: number }) {
  const fabric = useMemo(mantleFabric, []);
  useEffect(() => () => fabric.dispose(), [fabric]);
  return <Cape {...mantleOptions} color="white" map={fabric} windHeading={heading} />;
}
