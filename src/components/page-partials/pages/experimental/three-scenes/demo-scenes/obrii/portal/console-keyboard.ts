import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from "three";
import { workstations } from "../deck/deck-layout";
import { homeRow, keyPitch, keyTop, keyZ } from "../pilot/console-motion";
import { panel } from "./console-screen";

// One batch for the sloped keycaps and tray. Only the pressed cap moves.
export function keyboard() {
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
