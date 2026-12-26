import { editorRuntime, saveCameraPose } from "../editor-runtime";
import type { Vec3 } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { openingCamera } from "../world-templates";
import { railway } from "./layout";

const line = railway();
const end = line.at(line.length);
const views: [label: string, eye: Vec3, target: Vec3][] = [
  ["Бункер", [-76,-44,50], [-73,-72,26]],
  ["Кімната", [-104,-69.9,29.4], [-97,-70.6,24.6]],
  ["Зала", [-91,-68.6,38], [-66,-70.6,22]],
  ["Шахта", [-42.6,-42,27.6], [-24,-38,25.5]],
  ["Арка", [36,14,34], [72,11,12]],
  ["Ліс", [244,24,34], [280,0,6]],
  ["Станція", [610,61,34], [610,0,10]],
  ["Склад", [607,32,26], [607,0,16]],
  ["Купол №10", [end.x,22,end.z], [end.x+55,26,end.z-205]],
];

// Editor bookmarks only. Changing the view never relocates the player or advances the quest.
function look(eye?: Vec3, target?: Vec3) {
  const { level, select } = useLevelEditorStore.getState();
  const { pose } = editorRuntime;
  select(null);
  editorRuntime.focusTo = null;
  if (eye && target) {
    const x = eye[0]-target[0], z = eye[2]-target[2];
    pose.position.fromArray(eye);
    pose.yaw = Math.atan2(x,z);
    pose.pitch = Math.atan2(target[1]-eye[1], Math.hypot(x,z));
  } else {
    const start = openingCamera(level);
    pose.position.fromArray(start.position);
    pose.yaw = start.yaw;
    pose.pitch = start.pitch;
  }
  try { saveCameraPose(); } catch { /* Camera persistence is optional. */ }
}

export function GreenhouseViews() {
  const gameView = useLevelEditorStore(s => s.gameView);
  if (gameView) return null;
  const button = "rounded px-2 py-1 text-xs font-medium text-white/90 hover:bg-white/15 focus-visible:bg-white/20";
  return <nav aria-label="Камера вздовж колії" className="absolute top-3 left-3 flex max-w-[90%] flex-wrap items-center rounded-lg border border-white/15 bg-[#0b2026eb] p-1 shadow">
    <button className={button} onClick={() => look()}>Теплиця №9</button>
    {views.map(([label,eye,target]) => <button key={label} className={button}
      onClick={() => look(eye,target)}>{label}</button>)}
  </nav>;
}
