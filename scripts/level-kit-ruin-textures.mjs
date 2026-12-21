// node scripts/level-kit-ruin-textures.mjs
// Bake weathering, recessed seams and normals offline. Both 1K atlases use
// the same 4 x 4 layout as the UVs in landscape/arah-ruins.ts.
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "node:fs";

const tile = 256, size = 4 * tile;
const canvas = createCanvas(size, size), c = canvas.getContext("2d");
let seed = 7315;
const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
const noiseTable = Float32Array.from({ length: 256 * 256 }, () => rand() - .5);
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let a = x - i, b = y - j;
  a *= a * (3 - 2*a); b *= b * (3 - 2*b);
  const sample = (dx, dy) => noiseTable[((i + dx) & 255) + 256 * ((j + dy) & 255)];
  return (sample(0,0)*(1-a) + sample(1,0)*a)*(1-b) + (sample(0,1)*(1-a) + sample(1,1)*a)*b;
}
const unit = v => Math.min(1, Math.max(0, v));
// Red = relief, green = lightness, blue = painted marking.
function paint(h, l, mark = 0) { c.fillStyle = "rgb(" + h + "," + l + "," + mark + ")"; }
function rect(x,y,w,h,cut=0) {
  c.beginPath();
  c.moveTo(x+cut,y); c.lineTo(x+w-cut,y); c.lineTo(x+w,y+cut); c.lineTo(x+w,y+h-cut);
  c.lineTo(x+w-cut,y+h); c.lineTo(x+cut,y+h); c.lineTo(x,y+h-cut); c.lineTo(x,y+cut);
  c.fill();
}
function bolt(x,y) {
  paint(52,48); rect(x-5,y-5,10,10,3);
  paint(153,201); rect(x-3,y-3,6,6,2);
  paint(101,72); rect(x-2,y,4,1);
}
function panel(x,y,w,h,l=157,cut=9) {
  paint(55,43); rect(x,y,w,h,cut);
  paint(90,91); rect(x+2,y+2,w-4,h-4,cut);
  paint(144,l); rect(x+4,y+4,w-8,h-8,cut);
  for (const dx of [13,w-13]) for (const dy of [13,h-13]) bolt(x+dx,y+dy);
}
function vent(x,y,w,n) {
  paint(42,32); rect(x-5,y-5,w+10,n*10+10,6);
  for(let j=0;j<n;j++) {
    paint(118,113); rect(x,y+10*j,w,6,2);
    paint(136,188); rect(x,y+10*j,w,2);
  }
}
function stripe(x,w) {
  paint(146,159,120); rect(x,22,w,212);
  for(let j=0;j<7;j++) {
    c.save(); c.translate(x,28+j*29); c.transform(1,.54,0,1,0,0);
    paint(146,48); rect(0,0,w,13); c.restore();
  }
}
for(let t=0;t<16;t++) {
  c.save(); c.translate((t%4)*tile, (t>>2)*tile);
  paint(76,92); rect(0,0,256,256);
  panel(5,5,246,246,156,14);
  if (t===0 || t===1 || t===2 || t===3) {
    // Slab, air intake, maintenance hatch and a faded lane marking.
    if(t===1) { vent(32,36,192,12); panel(27,173,202,53,124); }
    if(t===2) { panel(38,32,180,192,131,18); vent(62,162,130,4); }
    if(t===3) { stripe(36,24); paint(145,196,248); rect(71,22,4,212); }
    for(const x of [4,232]) for(const y of [48,193]) {
      paint(82,54); rect(x,y,20,15,2); paint(148,132); rect(x+3,y+2,14,10,2);
    }
  } else if(t<8) {
    // Service bays with conduit, exposed fins and reinforcement channels.
    paint(44,36); rect(12,12,232,232,14);
    if(t===4 || t===6) {
      for(const x of [26,54,90,118,160,202]) {
        const w = x===118 || x===160 ? 32 : 20;
        paint(91,97); rect(x,10,w,236); paint(144,169); rect(x+4,10,w-9,236);
        paint(153,194); rect(x+5,10,3,236);
        for(const y of [41,192]) {paint(158,110);rect(x-2,y,w+4,12);}
      }
      if(t===6) panel(45,75,166,108,160,13);
    } else {
      vent(26,23,204,21);
      for(const x of [18,210]) panel(x,9,28,238,145,5);
      if(t===7) {panel(79,9,98,238,176);stripe(116,23);}
    }
  } else if(t<12) {
    // Worn through-fired enamel and sector glyphs.
    paint(145,148,52); rect(10,10,236,236,18);
    paint(147,215,247);
    if(t===8 || t===9) {
      c.save(); c.translate(128,128);
      for (let i=0; i<3; i++) {
        c.beginPath(); c.arc(0,0,65,.09,1.98); c.arc(0,0,53,1.98,.09,true); c.fill();
        c.rotate(2*Math.PI/3);
      }
      rect(-4,-91,8,182); rect(-15,-15,30,30,14); c.restore();
    } else {
      rect(35,44,180,6); rect(35,193,180,6);
      c.font="bold 112px monospace"; c.textAlign="center";
      c.fillText(t===10?"07":"12",128,164);
      paint(147,148,52); rect(39,121,180,4);
    }
    for (const x of [18,238]) for(const y of [18,238]) bolt(x,y);
  } else {
    if (t===12) { panel(7,7,242,115,153); panel(7,125,242,123,129); }
    if (t===13) { panel(7,7,119,242,133); panel(129,7,119,242,161); }
    if (t===14) { paint(135,120); rect(0,0,256,256); }
    if (t===15) { panel(29,8,198,240,123); stripe(112,32); }
  }
  c.restore();
}
const design = c.getImageData(0,0,size,size).data;
const albedo = c.createImageData(size,size), normals = c.createImageData(size,size);
const relief = new Float32Array(size*size);
for(let i=0;i<relief.length;i++) {
  const x=i%size, y=i>>10, k=i*4, id=(x>>8)+4*(y>>8);
  const cloud = noise(x/88,y/88)+.62*noise(x/29,y/30)+.35*noise(x/11,y/10)+.2*noise(x/4,y/4);
  const drip = noise(x/5,y/55)*.65+noise(x/1.6,y/33)*.35;
  const grit = rand()-.5, pit = noise(x/2,y/2);
  const edge = Math.max(0,1-Math.min(x%tile,y%tile,255-x%tile,255-y%tile)/28);
  const wear = cloud*.71+drip*.52+grit*.24+pit*.28+edge*.48;
  const rust = unit((wear-.18)*3);
  const exposed = unit((wear-.43)*9);
  const mark = design[k+2], ink = unit((.31-wear)*8);
  const light = design[k+1];
  const metal = [light*.98,light,light*1.025];
  const paintColor = mark>200 ? [237,217,180] : mark>90 ? [226,148,51] : id%2 ? [108,125,130] : [169,66,38];
  const stain = [-16,-57,-86];
  const speck = unit((Math.abs(pit)+grit*.24-.41)*13);
  const level = (1-.31*cloud-.23*drip-.24*exposed-.3*speck);
  relief[i]=design[k]/58 + .35*cloud+.18*grit+.16*pit-.26*speck-.17*exposed;
  for (let j=0;j<3;j++) {
    const base = mark ? metal[j]*(1-ink)+paintColor[j]*ink : metal[j];
    albedo.data[k+j] = (base+rust*stain[j])*level+grit*29;
  }
  albedo.data[k+3]=255;
}
for(let i=0;i<relief.length;i++) {
  const delta = n => (relief[i-n]??relief[i]) - (relief[i+n]??relief[i]);
  const dx = delta(1)*.62 + delta(2)*.22, dy = -delta(size)*.62 - delta(2*size)*.22;
  const len = Math.hypot(dx,dy,1);
  const k=4*i;
  normals.data.set([128+127*dx/len,128+127*dy/len,128+127/len,255],k);
  const bevel = 1 + .17*(dy-dx)/len;
  for(let j=0;j<3;j++) albedo.data[k+j]*=bevel;
}
const dir = "public/3d-models/arah";
mkdirSync(dir,{recursive:true});
for(const [name,image,quality] of [["plate",albedo,76],["relief",normals,72]]) {
  c.putImageData(image,0,0);
  const data=canvas.toBuffer("image/webp",quality);
  writeFileSync(dir+"/"+name+".webp",data);
  console.log(name,data.length,"bytes");
}
