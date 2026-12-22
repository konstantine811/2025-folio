import {
  BufferGeometry, Color, DataTexture, Float32BufferAttribute, Matrix4, MeshStandardMaterial,
  LinearFilter, LinearMipmapLinearFilter, Object3D, Quaternion, RepeatWrapping, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";

// Slot choices are independent of the pilot asset, rifle and animation mixer.
export type FieldOutfit = {
  helmet: "sealed" | "hood";
  chest: "cuirass" | "light";
  arms: "pauldrons" | "bracers";
  legs: "greaves" | "boots";
  mantle: "storm" | "none";
};

export const desertOutfit: FieldOutfit = {
  helmet: "sealed", chest: "cuirass", arms: "pauldrons", legs: "greaves", mantle: "storm",
};

export const mantleOptions = {
  cols: 19, rows: 22, length: 2.91, flare: 1.84, wind: 12, pleat: .043, damping: .994,
};

type Point = [number, number, number];
// Axial height, two radii, optional front/back offset and edge highlight.
type Section = [number, number, number, number?, number?];
const plate = 0x53585f, steel = 0x75797f, black = 0x1b1d21, fabric = 0x39393e;
const trim = 0xb88754, lens = 0x101d29;
const metal = 0, webbing = 1, glass = 2, rubber = 3;

// Tile fine sand abrasion across the armor independently of its finish index.
function wornFinish() {
  let state = 413;
  const random = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  const data = new Uint8Array(256 * 256 * 4);
  function paint(x: number, y: number, v: number) {
    const p = ((y & 255) * 256 + (x & 255)) * 4;
    data[p] = data[p+1] = data[p+2] = Math.max(0, Math.min(255, v));
    data[p+3] = 255;
  }
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const wear = Math.sin(x * .098 + 2 * Math.sin(y * .098)) * Math.cos(y * .074 + Math.cos(x * .147));
    paint(x, y, 138 + 43 * wear + 73 * random());
  }
  for (let i = 0; i < 1200; i++) {
    const x = random() * 256, y = random() * 256, a = random() * 6.28;
    const size = 1 + 18 * random() ** 6, tone = random() > .6 ? 255 : 64;
    for (let j = 0; j < size; j++) paint(x + j * Math.cos(a), y + j * Math.sin(a), tone);
  }
  const tile = new DataTexture(data, 256, 256);
  tile.generateMipmaps = true;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.magFilter = LinearFilter;
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.needsUpdate = true;
  return tile;
}

// Build the plates in the GLB's bind coordinates (metres, facing -Z).
// One rigid weight per vertex keeps the plates hard while the suit flexes.
function armorGeometry(body: SkinnedMesh, outfit: FieldOutfit) {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [];
  const wear: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [];
  const names = body.skeleton.bones.map(b => b.name.replace(/^mixamorig/, ""));
  function joint(name: string) {
    const i = names.indexOf(name);
    if (i < 0) throw new Error("Obrii pilot missing joint " + name);
    return i;
  }
  const bind = (name: string) => new Vector3().setFromMatrixPosition(body.skeleton.boneInverses[joint(name)].clone().invert());
  const identity = new Matrix4();
  const up = new Vector3(0, 1, 0);
  function limb(from: string, to: string) {
    const a = bind(from), axis = a.clone().sub(bind(to)).normalize();
    return new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(up, axis)).setPosition(a);
  }
  function shell(name: string, color: number, sections: Section[], finish = metal, frame = identity, power = .74, segments = 16) {
    const bone = joint(name), base = positions.length / 3;
    const paint = new Color(color), p = new Vector3();
    const curve = (x: number) => Math.sign(x) * Math.abs(x) ** power;
    sections.forEach(([y, rx, rz, z = 0, edge = 1], j) => {
      for (let i = 0; i < segments; i++) {
        const theta = 2 * Math.PI * i / segments;
        p.set(rx * curve(Math.cos(theta)), y, z + rz * curve(Math.sin(theta))).applyMatrix4(frame);
        // Stepped breastplate and flared shoulder edges break the straight
        // silhouette while keeping all rings on the same rigid joint.
        if (name === chest && color === plate && frame === identity) {
          p.y += .054 * (Math.abs(p.x) / .235) ** 2 * Math.max(0, (1.55 - y) / .22);
        }
        if (name.endsWith("Arm") && !name.endsWith("ForeArm") && color === plate && segments === 16) {
          p.y -= .032 * (1 - Math.abs(Math.sin(theta))) * Math.min(1, rx / .12);
        }
        positions.push(p.x, p.y, p.z);
        wear.push((Math.cos(theta) * rx + Math.sin(theta) * rz * .53 + p.x * .32) * 3, (y + rz * .45 + p.z * .17) * 3);
        const light = edge * (.94 + .06 * Math.cos(7 * theta + j));
        colors.push(paint.r * light, paint.g * light, paint.b * light);
        uv.push((finish + .5) / 4, .5);
        joints.push(bone, 0, 0, 0);
        weights.push(1, 0, 0, 0);
        if (!j) continue;
        const a = base + (j - 1) * segments + i, b = a + (i + 1 === segments ? 1 - segments : 1);
        indices.push(a, a + segments, b, b, a + segments, b + segments);
      }
    });
    const last = base + (sections.length - 1) * segments;
    for (let i = 1; i < segments - 1; i++) {
      indices.push(base, base + i, base + i + 1, last, last + i + 1, last + i);
    }
  }
  // Chamfered rectangular fittings, buckles and webbing.
  function panel(name: string, color: number, at: Point, dim: Point, finish = metal, frame = identity) {
    const [w, h, d] = dim.map(x => x * .5);
    const bevel = Math.min(w, h, d) * .36;
    shell(name, color, [
      [-h, w - bevel, d - bevel], [-h + bevel, w, d], [h - bevel, w, d, 0, 1.18], [h, w - bevel, d - bevel],
    ], finish, frame.clone().multiply(new Matrix4().makeTranslation(...at)), .23, 8);
  }

  const head = "Head", chest = "Spine2";
  shell(head, black, [[1.568,.088,.1,.04],[1.63,.108,.12,.025],[1.76,.115,.132,.009],
    [1.825,.092,.103,.011],[1.868,.042,.055,.019],[1.872,.012,.014,.019]], rubber, identity, .92, 24);
  if (outfit.helmet === "sealed") {
    // Domed helmet, recessed smoked faceplate, jaw seal and respirator.
    shell(head, plate, [[1.668,.115,.139,.01],[1.689,.128,.148,.01,1.2],[1.76,.132,.154,.008],
      [1.811,.12,.14,.009],[1.854,.09,.111,.011],[1.88,.052,.066,.013],[1.89,.013,.018,.013]], metal, identity, .94, 24);
    shell(head, lens, [[1.667,.081,.065,-.077],[1.698,.115,.091,-.074],[1.766,.119,.099,-.068],
      [1.805,.112,.098,-.059],[1.843,.084,.081,-.047]], glass, identity, .77, 24);
    shell(head, plate, [[1.591,.073,.084,-.032],[1.621,.101,.118,-.022],[1.66,.121,.144,-.009],
      [1.683,.122,.141,.002,1.38]], metal, identity, .62);
    const filter = new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 1.639, -.147);
    shell(head, steel, [[-.019,.054,.052],[.015,.046,.044],[.023,.036,.035]], metal, filter, .94);
    shell(head, black, [[.022,.032,.032],[.031,.03,.03]], rubber, filter, 1);
    for (let i = -2; i <= 2; i++) panel(head, plate, [0,.033,i*.009], [.04,.005,.004], metal, filter);
    for (const s of [-1, 1]) {
      panel(head, black, [s*.121,1.71,.016], [.036,.117,.092], rubber);
      panel(head, plate, [s*.136,1.709,.012], [.021,.085,.074]);
      panel(head, trim, [s*.148,1.721,.012], [.004,.009,.046]);
    }
    for (const s of [-1, 1]) {
      const cheek = new Matrix4().makeRotationY(-s * .46).setPosition(s*.069,1.642,-.116);
      panel(head, plate, [0,0,0], [.069,.058,.039], metal, cheek);
      for (let j = 0; j < 3; j++) panel(head, black, [0,.014*(j-1),-.02], [.047,.007,.006], rubber, cheek);
    }
    panel(head, black, [0,1.723,.155], [.113,.074,.023]);
    for (const x of [-.029, 0, .029]) panel(head, trim, [x,1.731,.168], [.017,.007,.004]);
  }
  // Raised collar, segmented waist seals and overlapping thorax plates.
  shell(chest, fabric, [[1.46,.21,.166,.02],[1.526,.188,.163,.033],[1.595,.142,.147,.046],
    [1.603,.132,.141,.046,1.4]], webbing);
  for (let i = 0; i < 3; i++) {
    const y = 1.54 + .022 * i;
    shell(chest, fabric, [[y-.034,.199-.014*i,.175,.035],[y,.204-.014*i,.186,.031],
      [y+.024,.177-.013*i,.161,.036]], webbing, new Matrix4().makeRotationZ((i%2 ? -.07 : .066)).setPosition(i%2 ? -.104 : .101,0,0), .93);
  }
  for (let i = 0; i < 4; i++) {
    const h = 1.165 + i * .041, w = .167 + i * .009;
    shell(i < 2 ? "Spine" : "Spine1", fabric, [[h,w-.01,.127],[h+.013,w,.144,0,1.24],[h+.05,w,.139]], rubber);
  }
  if (outfit.chest === "cuirass") {
    shell(chest, plate, [[1.297,.17,.144,.01],[1.318,.2,.172,.011,1.42],[1.408,.219,.188,.012],
      [1.48,.224,.172,.016],[1.536,.194,.14,.021]], metal, identity, .68);
    shell(chest, black, [[1.422,.227,.191,.013],[1.44,.235,.194,.014],[1.514,.221,.183,.021],
      [1.558,.175,.156,.035]], rubber);
    shell(chest, plate, [[1.442,.23,.196,.013,1.36],[1.458,.237,.196,.014],[1.504,.222,.187,.021],
      [1.551,.18,.165,.028],[1.57,.161,.16,.034,1.35]]);
    for (const s of [-1, 1]) {
      const harness = new Matrix4().makeRotationY(-s*.19).multiply(new Matrix4().makeRotationZ(-s*.28)).setPosition(s*.129,1.444,-.14);
      panel(chest, black, [0,0,0], [.051,.206,.068], webbing, harness);
      panel(chest, steel, [0,.035,-.035], [.061,.046,.014], metal, harness);
      panel(chest, fabric, [0,.035,-.045], [.043,.026,.011], rubber, harness);
    }
    panel(chest, black, [0,1.47,-.181], [.091,.062,.022]);
    panel(chest, steel, [0,1.47,-.194], [.058,.037,.009]);
    panel(chest, trim, [0,1.47,-.2], [.033,.008,.005]);
  }
  shell("Hips", black, [[1.056,.183,.14],[1.067,.193,.151],[1.144,.186,.145],[1.154,.174,.139]], webbing);
  panel("Hips", steel, [0,1.105,-.154], [.102,.068,.024]);
  panel("Hips", black, [0,1.105,-.167], [.061,.036,.009]);

  for (const [side, s] of [["Left",-1],["Right",1]] as const) {
    const arm = side+"Arm", fore = side+"ForeArm", thigh = side+"UpLeg", shin = side+"Leg", foot = side+"Foot";
    const upper = limb(arm, fore), lower = limb(fore, side+"Hand");
    const leg = limb(thigh, shin), calf = limb(shin, foot);
    panel("Hips", fabric, [s*.178,1.049,-.06], [.105,.157,.11], webbing);
    panel("Hips", black, [s*.18,1.076,-.117], [.105,.075,.024], webbing);
    panel("Hips", steel, [s*.18,1.047,-.13], [.023,.037,.008]);
    // Shoulder lames follow each upper arm, independently of torso twist.
    if (outfit.arms === "pauldrons") {
      for (let j = 2; j >= 0; j--) {
        const y = -.076 - .055 * j, w = .132 - .009 * j;
        shell(arm, plate, [[y-.013,w-.012,w-.006],[y,w,w+.002,0,1.44],[y+.018,w,w],
          [y+.076,w-.014,w-.01],[y+(j ? .098 : .143),w*.64,w*.69],[y+(j ? .107 : .163),w*.32,w*.36]], metal, upper);
      }
      panel(arm, steel, [s*.112,-.073,0], [.043,.054,.075], metal, upper);
      panel(arm, trim, [s*.135,-.073,0], [.006,.019,.067], metal, upper);
    }
    shell(arm, fabric, [[-.312,.073,.075],[-.273,.087,.088],[-.218,.097,.098],[-.146,.096,.102]], webbing, upper);
    shell(arm, black, [[-.261,.089,.09],[-.223,.096,.101]], rubber, upper);
    shell(fore, black, [[-.243,.054,.057],[-.116,.079,.086],[-.013,.074,.077]], rubber, lower);
    for (let j = 0; j < 6; j++) {
      const y = -.239 + j * .034, r = .06 + Math.min(j, 4) * .007;
      shell(fore, j === 0 ? steel : plate, [[y,r-.007,r],[y+.007,r,r+.004,0,1.23],
        [y+.031,r+.002,r+.002],[y+.034,r-.004,r]], metal, lower, .78, 12);
    }
    panel(fore, black, [s*.07,-.13,.006], [.026,.153,.073], rubber, lower);
    panel(fore, steel, [s*.083,-.127,.006], [.012,.102,.047], metal, lower);
    // The thigh panels stop above the kneecaps so the leg can fully flex.
    shell(thigh, fabric, [[-.393,.081,.092],[-.286,.094,.103],[-.108,.115,.116],[-.048,.111,.114]], webbing, leg);
    for (const y of [-.345,-.158]) {
      const r = y < -.25 ? .096 : .115;
      shell(thigh, black, [[y,r,r+.006],[y+.041,r+.004,r+.011]], rubber, leg);
    }
    const flap = new Matrix4().makeRotationZ(-s * .125).setPosition(s * .015,-.05,-.115);
    panel(thigh, fabric, [0,-.069,0], [.173,.226,.06], webbing, leg.clone().multiply(flap));
    panel(thigh, black, [0,-.161,-.032], [.171,.018,.009], rubber, leg.clone().multiply(flap));
    if (outfit.legs === "greaves") {
      panel(thigh, plate, [s*.09,-.241,.004], [.059,.235,.151], metal, leg);
      shell(shin, plate, [[-.383,.065,.075],[-.24,.078,.091],[-.13,.088,.094],[-.071,.083,.083]], metal, calf);
      shell(shin, plate, [[-.104,.058,.061,-.022],[-.04,.089,.086,-.036,1.26],
        [.034,.083,.079,-.031],[.069,.054,.059,-.021]], metal, calf, .6);
      panel(shin, plate, [0,-.21,-.076], [.094,.248,.044], metal, calf);
      for (const y of [-.34,-.18]) {
        const r = y < -.25 ? .077 : .09;
        shell(shin, black, [[y,r,r+.006],[y+.032,r,r+.009]], webbing, calf);
        panel(shin, steel, [s*r,y+.016,.006], [.016,.035,.049], metal, calf);
      }
    }
    shell(shin, black, [[-.458,.069,.078],[-.422,.075,.087],[-.35,.068,.08]], rubber, calf);
    const boot = new Matrix4().makeTranslation(s*.223,0,-.038);
    shell(foot, black, [[-.009,.086,.165],[.017,.087,.166],[.029,.083,.159,0,1.4]], rubber, boot, .49);
    shell(foot, fabric, [[.025,.083,.156],[.065,.084,.149],[.096,.074,.111,.033],[.14,.064,.073,.073]], webbing, boot, .6);
    panel(foot, plate, [0,.056,-.104], [.16,.066,.105], metal, boot);
    for (const z of [-.047,-.017,.013]) panel(foot, black, [0,.094,z], [.146,.024,.02], webbing, boot);
    for (let j = -3; j <= 3; j++) panel(foot, black, [0,-.009,j*.046], [.155,.013,.027], rubber, boot);
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(wear, 2));
  geometry.setAttribute("uv1", new Float32BufferAttribute(uv, 2));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
  geometry.computeVertexNormals();
  return geometry;
}

export function dressPilot(model: Object3D, outfit: FieldOutfit) {
  const body = model.getObjectByName("ObriiPilot") as SkinnedMesh;
  const portrait = model.getObjectByName("Portrait")!, helmet = model.getObjectByName("Helmet")!;
  const original = body.material, face = portrait.visible, shell = helmet.visible;
  const suit = new MeshStandardMaterial({ name: "Arah undersuit", color: 0x282a31, emissive: 0x090a0c, roughness: .91 });
  // One texel per surface finish, shared between the roughness and metalness samplers.
  const finishes = new DataTexture(new Uint8Array([
    0, 122, 120, 255, 0, 224, 4, 255, 0, 40, 165, 255, 0, 174, 18, 255,
  ]), 4, 1);
  finishes.channel = 1;
  finishes.needsUpdate = true;
  const wear = wornFinish();
  const plates = new MeshStandardMaterial({ name: "Arah armor", vertexColors: true,
    map: wear, emissive: 0x101216, emissiveMap: wear, roughnessMap: finishes, metalnessMap: finishes, metalness: 1 });
  const armor = new SkinnedMesh(armorGeometry(body, outfit), plates);
  armor.name = "ArahArmor";
  armor.bind(body.skeleton, body.bindMatrix);
  armor.frustumCulled = false;
  armor.castShadow = armor.receiveShadow = true;
  armor.userData.camExcludeCollision = true;
  body.add(armor);
  body.material = suit;
  portrait.visible = helmet.visible = false;
  return () => {
    armor.removeFromParent();
    portrait.visible = face;
    helmet.visible = shell;
    body.material = original;
    armor.geometry.dispose();
    plates.dispose();
    suit.dispose();
    finishes.dispose();
    wear.dispose();
  };
}
