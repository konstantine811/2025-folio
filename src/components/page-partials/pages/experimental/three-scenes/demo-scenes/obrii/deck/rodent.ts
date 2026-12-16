import { CircleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, type Object3D } from "three";

// A low-poly rodent, lit like the deck vents by sampling the baked light.
export function rodent() {
  const fur = new MeshBasicMaterial({ color: "#3a332d" });
  const skin = new MeshBasicMaterial({ color: "#5e4843" });
  const crumb = new MeshBasicMaterial({ color: "#c9a560" });
  const shade = new MeshBasicMaterial({ color: "#000", transparent: true, opacity: .45, depthWrite: false });
  const root = new Group();
  root.name = "Гризун";
  root.userData.camExcludeCollision = true;
  const body = new Mesh(new SphereGeometry(1, 12, 8), fur);
  body.scale.set(.032, .027, .058);
  body.position.set(0, .03, 0);
  // The head pivots at the neck so it can bob while eating and scan around.
  const neck = new Group();
  neck.position.set(0, .034, .045);
  const head = new Mesh(new ConeGeometry(.022, .055, 9), fur);
  head.rotation.x = Math.PI / 2;
  head.position.z = .03;
  const ears = [-1, 1].map(side => {
    const ear = new Mesh(new CircleGeometry(.011, 8), skin);
    ear.position.set(side * .016, .021, .013);
    ear.rotation.y = side * .5;
    return ear;
  });
  neck.add(head, ...ears);
  // Three chained segments so the tail can swing in a wave.
  const tail = new Group();
  tail.position.set(0, .022, -.055);
  let link: Object3D = tail;
  const segments: Group[] = [];
  for (let i = 0; i < 3; i++) {
    const joint = new Group();
    const piece = new Mesh(new CylinderGeometry(.0028 - i * .0006, .0034 - i * .0006, .045, 5), skin);
    piece.rotation.x = Math.PI / 2;
    piece.position.z = -.0225;
    joint.add(piece);
    link.add(joint);
    if (i) joint.position.z = -.045;
    segments.push(joint);
    link = joint;
  }
  const blob = new Mesh(new CircleGeometry(1, 12), shade);
  blob.rotation.x = -Math.PI / 2;
  blob.scale.set(.04, .075, 1);
  blob.position.y = .002;
  const figure = new Group();
  figure.add(body, neck, tail);
  root.add(figure, blob);
  root.visible = false;
  // A few crumbs where it stops to eat.
  const crumbs = new Group();
  crumbs.name = "Крихти";
  crumbs.userData.camExcludeCollision = true;
  const bit = new SphereGeometry(.007, 5, 3);
  for (let i = 0; i < 7; i++) {
    const piece = new Mesh(bit, crumb);
    const a = i * 2.4, r = .015 + .028 * ((i * .37) % 1);
    piece.position.set(r * Math.cos(a), .004, r * Math.sin(a));
    piece.scale.set(1, .6, 1.2 - .1 * i);
    crumbs.add(piece);
  }
  crumbs.visible = false;
  return { root, figure, neck, segments, fur, skin, crumb, shade, crumbs };
}
