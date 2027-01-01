import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";
import { Flag, Wind } from "lucide-react";
import { usePlayerPositionStore } from "../../../character-controller/physics-world/usePlayerPositionStore";
import { Kbd } from "../../../character-controller/hud/game-menu";
import { useInventory } from "../inventory/inventory-store";
import { usePlaySession } from "../play-session";

// One store notification per cue, not a React render on each physics tick.
const cues = {
  start: [1, ""], gate: [1, "C"], wall: [2, "space"], ledge: [3, "space"],
  upper: [2, "A"], return: [3, ""],
  gap: [4, "space"], transfer: [5, "space"], flip: [5, "space"], follow: [5, ""],
  curve: [6, "space"], vault: [7, "space"], finish: [7, ""], done: [7, ""],
  backFlip: [5, "space"], drop: [3, "space"], backWall: [2, "space"],
  backGate: [1, "C"], backStart: [1, ""],
  rideCurve: [6, ""], rideWall: [2, ""],
} as const;
function cue(x: number, z: number, reverse: boolean): keyof typeof cues {
  if (reverse) {
    if (x < -19.6) return "vault";
    if (z > 91) return x < -10.68 ? "curve" : "rideCurve";
    if (z > 81) return "transfer";
    if (z > 62) return z <= 74.6 && z > 71.5 && x < -1.6 ? "backFlip" : "follow";
    if (z > 54) return "gap";
    if (z > 41) return "drop";
    if (z > 20) return z > 30.8 ? "backWall" : "rideWall";
    return z > 10 ? "backGate" : "backStart";
  }
  if (z < 3.5) return "start";
  if (z < 12.9) return "gate";
  if (x > .67 && z > 22 && z < 47) return "return";
  if (z > 22 && z < 29) return "upper";
  if (z < 30) return "wall";
  if (z < 41) return "ledge";
  if (z < 54) return "gap";
  if (z < 65) return "transfer";
  if (z < 71 && x > -1.6) return "flip";
  if (z < 80) return "follow";
  if (x > -10) return "curve";
  if (x > -20) return "vault";
  return x <= -30 ? "done" : "finish";
}

export function FlowHud({ armed }: { armed: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: "game" });
  const backward = useControlStore(s => s.backward);
  const [name, setName] = useState<keyof typeof cues>("start");
  useEffect(() => {
    let reverse = false;
    let previous: keyof typeof cues | undefined;
    return usePlayerPositionStore.subscribe(({ position: p }, { position: last }) => {
      if (!p) return;
      // The track turns from +Z to -X. Keep the last direction when idle.
      if (last) {
        const travel = p.z > 95 && p.x < -5 ? last.x - p.x : p.z - last.z;
        if (Math.abs(travel) > .005 && Math.abs(travel) < 1) reverse = travel < 0;
      }
      const next = cue(p.x, p.z, reverse);
      if (previous !== next) {
        previous = next;
        setName(next);
      }
    });
  }, []);
  const menu = usePlaySession(s => s.playMenu);
  const inventory = useInventory(s => s.open);
  if (menu || inventory) return null;
  const [stage, key] = cues[name], done = name === "done";
  const hint = name === "rideCurve" || name === "rideWall" ? "follow" : name;
  const Icon = done ? Flag : Wind;
  return <div className="pointer-events-none fixed inset-x-0 bottom-[5%] z-30 mx-auto w-[min(90vw,420px)] overflow-hidden rounded-xl border border-white/20 bg-[#081c32]/85 text-white shadow-xl backdrop-blur-md">
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="flex shrink-0 flex-col items-center gap-1 text-[#69f3d6]">
        <Icon size={20} />
        <span className="font-mono text-[10px] font-semibold tracking-wider">0{stage}/07</span>
      </div>
      <div className="flex grow flex-col gap-1.5 border-l border-white/20 pl-3">
        <strong className="text-sm leading-tight">{t(armed ? "flow.armed" : "flow." + hint)}</strong>
        <div className="flex flex-wrap items-center gap-1 text-xs text-white/75">
          {armed ? <Kbd>1</Kbd> : done ? <><Kbd>R</Kbd> {t("flow.again")}</> : <>
            <Kbd>Shift</Kbd><Kbd>{backward ? "S" : "W"}</Kbd>
            {key && <><span className="mx-1 text-amber-300">+</span>{key === "A" && <Kbd>A</Kbd>}<Kbd>{key === "C" ? key : t("space")}</Kbd></>}
            <span className="ml-auto"><Kbd>R</Kbd> {t("flow.retry")}</span>
          </>}
        </div>
      </div>
    </div>
    <div className="flex h-[3px] gap-1" aria-hidden>
      {Array.from({ length: 7 }, (_, i) => <div key={i} className={"flex-1 " + (i < stage - 1 || done ? "bg-[#69f3d6]" : i < stage ? "bg-orange-400" : "bg-white/20")} />)}
    </div>
  </div>;
}
