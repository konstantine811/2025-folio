import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Box3, BoxGeometry, DoubleSide, EdgesGeometry, Group, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from "three";
import { LineSegments2 } from "three/examples/jsm/lines/webgpu/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { Line2NodeMaterial, MeshBasicNodeMaterial } from "three/webgpu";
import { editorRuntime } from "../editor-runtime";
import { useLevelEditorStore } from "../use-level-editor-store";

const LOCKED = "#fbbf24";
const OPEN = "#38bdf8";

const box = new BoxGeometry();
const edges = new LineSegmentsGeometry().fromEdgesGeometry(new EdgesGeometry(box));
// Drawn through everything: the object may stand behind a rock.
const through = { transparent: true, depthTest: false, depthWrite: false };
const look = (color: string) => ({
  line: new Line2NodeMaterial({ color, linewidth: 2.5, ...through }),
  fill: new MeshBasicNodeMaterial({ color, opacity: 0.22, side: DoubleSide, ...through }),
});
const looks = { locked: look(LOCKED), open: look(OPEN) };

type Bounded = Mesh & { boundingBox?: Box3 | null; computeBoundingBox?: () => void; isLineSegments2?: boolean };

/** Bounds in the object's own axes, so the frame turns and leans with it. */
function localBounds(node: Object3D) {
  node.updateWorldMatrix(true, true);
  const inverse = node.matrixWorld.clone().invert();
  const bounds = new Box3();
  const part = new Box3();
  const visit = (child: Object3D) => {
    const mesh = child as Bounded;
    if (mesh.isMesh && !mesh.isLineSegments2 && mesh.geometry?.attributes.position) {
      // skinned and instanced meshes know their real extent
      const own = mesh.computeBoundingBox ? mesh : mesh.geometry;
      if (!own.boundingBox) own.computeBoundingBox!();
      if (own.boundingBox && !own.boundingBox.isEmpty()) {
        bounds.union(part.copy(own.boundingBox).applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
      }
    }
    child.children.forEach((next) => next.visible && visit(next));
  };
  visit(node);
  if (bounds.isEmpty()) bounds.setFromCenterAndSize(new Vector3(), new Vector3(1, 1, 1));
  return new Matrix4().compose(
    bounds.getCenter(new Vector3()),
    new Quaternion(),
    bounds.getSize(new Vector3()).addScalar(0.03),
  );
}

function Mark({ id, locked, pointed }: { id: string; locked: boolean; pointed: boolean }) {
  const { line, fill } = locked ? looks.locked : looks.open;
  const frame = useMemo(() => {
    const group = new Group();
    group.matrixAutoUpdate = false;
    group.visible = false;
    const outline = new LineSegments2(edges, line);
    const body = new Mesh(box, fill);
    outline.renderOrder = 13;
    body.renderOrder = 12;
    for (const part of [outline, body]) {
      part.raycast = () => {};
      part.frustumCulled = false;
    }
    group.add(outline, body);
    return { group, body, node: null as Object3D | null, bounds: new Matrix4() };
  }, [line, fill]);
  useEffect(() => { frame.body.visible = pointed; }, [frame, pointed]);

  useFrame(() => {
    const node = editorRuntime.nodes.get(id) ?? null;
    if (node && node !== frame.node) frame.bounds = localBounds(node);
    frame.node = node;
    frame.group.visible = !!node;
    if (!node) return;
    frame.group.matrix.multiplyMatrices(node.matrixWorld, frame.bounds);
    frame.group.matrixWorldNeedsUpdate = true;
  });
  return <primitive object={frame.group} />;
}

/** Shows in the viewport which objects the Outliner talks about: the hovered row and picked locked ones. */
export function OutlinerMarks() {
  const markedIds = useLevelEditorStore((s) => s.markedIds);
  const pointedIds = useLevelEditorStore((s) => s.pointedIds);
  const objects = useLevelEditorStore((s) => s.level.objects);
  return <>
    {objects.filter((o) => markedIds.includes(o.id) || pointedIds.includes(o.id)).map((o) => (
      <Mark key={o.id} id={o.id} locked={!!o.locked} pointed={pointedIds.includes(o.id)} />
    ))}
  </>;
}
