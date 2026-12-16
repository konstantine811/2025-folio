import { AlwaysStencilFunc, BackSide, BufferGeometry, Color, Mesh, NotEqualStencilFunc, ReplaceStencilOp, ShaderMaterial, Vector2, type Material, type Object3D } from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * The outline an item wears while E would take it, drawn like the country
 * borders on the bridge globe: a wide soft halo under a crisp line in the
 * accent colour. Each is a back-face shell pushed out along smoothed normals
 * by a fixed number of screen pixels, so the line keeps its weight at any
 * distance and only the silhouette shows round the model.
 */
export type ItemOutline = {
  /** 0 hidden … 1 fully drawn */
  set: (amount: number, time: number) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
};

const vertexShader = /* glsl */ `
  uniform float width;
  uniform vec2 resolution;
  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    vec2 dir = (projectionMatrix * vec4(normalize(normalMatrix * normal), 0.)).xy;
    dir = length(dir) > 1e-5 ? normalize(dir) : vec2(0.);
    clip.xy += dir * width * 2. / resolution * clip.w;
    gl_Position = clip;
  }
`;
const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  void main() { gl_FragColor = vec4(color, opacity); }
`;

/** One shell's material, whichever renderer draws it. */
export type Shell = {
  material: Material;
  setOpacity: (value: number) => void;
  setResolution: (width: number, height: number) => void;
};
export type ShellFactory = (color: Color, width: number) => Shell;

/** The stencil bit an outlined item marks where it is drawn. */
const STENCIL = 1;
/** Shells draw only round the silhouette: never over the item's own pixels (grooves included). */
export const shellStencil = { stencilWrite: true, stencilRef: STENCIL, stencilFunc: NotEqualStencilFunc };

/** WebGL: a GLSL shell. */
export const glShell: ShellFactory = (color, width) => {
  const material = new ShaderMaterial({
    uniforms: { color: { value: color }, opacity: { value: 0 }, width: { value: width }, resolution: { value: new Vector2(1, 1) } },
    vertexShader, fragmentShader,
    side: BackSide, transparent: true, depthWrite: false, toneMapped: false,
    ...shellStencil,
  });
  return {
    material,
    setOpacity: value => void (material.uniforms.opacity.value = value),
    setResolution: (w, h) => material.uniforms.resolution.value.set(w, h),
  };
};

export function outlineItem(model: Object3D, accent: string, makeShell: ShellFactory = glShell): ItemOutline {
  const base = new Color(accent);
  const glow = makeShell(base.clone(), 6);
  // the globe's line: the accent lifted halfway to white
  const line = makeShell(base.clone().lerp(new Color("#ffffff"), .45), 2.8);
  const geometries: BufferGeometry[] = [];
  const meshes: Mesh[] = [];
  model.traverse(node => { if (node instanceof Mesh) meshes.push(node); });
  const owned: Material[] = [];
  for (const mesh of meshes) {
    // The item marks its pixels so the shells keep off them (own copy: the GLTF's is shared).
    const marked = (mesh.material as Material).clone();
    Object.assign(marked, { stencilWrite: true, stencilRef: STENCIL, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp });
    mesh.material = marked;
    owned.push(marked);
    // Hard edges split vertices; weld them so the shell has no cracks at corners.
    const source = new BufferGeometry();
    source.setAttribute("position", mesh.geometry.getAttribute("position"));
    if (mesh.geometry.index) source.setIndex(mesh.geometry.index);
    const shell = mergeVertices(source, 1e-4);
    shell.computeVertexNormals();
    geometries.push(shell);
    for (const [{ material }, order] of [[glow, 1], [line, 2]] as const) {
      const outline = new Mesh(shell, material);
      outline.renderOrder = order;
      outline.raycast = () => {};
      outline.userData.camExcludeCollision = true;
      outline.visible = false;
      mesh.add(outline);
    }
  }
  const outlines = meshes.flatMap(m => m.children.filter(c => c instanceof Mesh && (c.material === glow.material || c.material === line.material)));
  return {
    set(amount, time) {
      const shown = amount > .01;
      for (const o of outlines) o.visible = shown;
      if (!shown) return;
      glow.setOpacity(amount * (.16 + .04 * Math.sin(time * 3)));
      line.setOpacity(amount * .95);
    },
    resize(width, height) {
      for (const shell of [glow, line]) shell.setResolution(width, height);
    },
    dispose() {
      geometries.forEach(g => g.dispose());
      owned.forEach(m => m.dispose());
      glow.material.dispose();
      line.material.dispose();
    },
  };
}
