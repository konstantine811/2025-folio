import { usePlaySession } from "../play-session";
import { useRifle } from "../../../character-controller/rifle/rifle-store";
import { isBlade } from "../../../character-controller/rifle/weapons";
import { ArmoryHud } from "./armory-hud";

export function GreenhouseObjective({ top }: { top: number }) {
  const goal = usePlaySession(s => s.greenhouse);
  const blade = useRifle(s=>s.armed && isBlade(s.weapon));
  if (!goal) return null;
  const note = blade && goal.stage==="ride" && goal.note?.includes("ПКМ · приціл") ? "Заражені з обох боків! R · оберт   V · поштовх" : goal.note;
  return <div className="pointer-events-none fixed inset-x-0 z-40 text-white" style={{ top:top+68 }} data-greenhouse={goal.stage}>
    <div className="ml-4 w-fit max-w-[min(360px,90vw)] border-l-2 border-[#81e2b4] bg-[#0a2226df] px-4 py-3 shadow-lg">
      <div className="flex items-center justify-between gap-4 font-mono text-[11px] tracking-[.15em] text-[#a2ebc9]">
        <span>09 / ПЕРША ВИЛАЗКА</span>
        {goal.distance !== undefined && <span>{goal.distance} м</span>}
      </div>
      <div className="mt-1 text-sm leading-snug font-medium">{goal.title}</div>
      {goal.kills !== undefined && <div className="mt-2 flex items-center gap-2 border-t border-white/15 pt-2 text-xs text-[#ffcb88]">
        <span>Знищено заражених</span>
        <strong className="ml-auto font-mono">{goal.kills}{goal.left !== undefined && " / "+(goal.kills+goal.left)}</strong>
      </div>}
      {goal.endless && <div className="mt-1 flex items-center gap-4 text-xs text-[#ff9d88]">
        <span>Підкріплення з тунелів</span>
        <strong className="ml-auto text-xl leading-none" aria-label="Без кінця">∞</strong>
      </div>}
      {goal.progress !== undefined && <div className="mt-2 h-1 bg-white/15">
        <div className="h-full bg-[#81e2b4]" style={{ width: goal.progress+"%" }} />
      </div>}
    </div>
    {note && <div className="mt-1 ml-4 w-fit max-w-[min(279px,90vw)] bg-[#0b2026da] px-4 py-2 text-sm text-[#ffe1a6]" role="status">{note}</div>}
    <ArmoryHud />
    {goal.action && <div className="fixed inset-x-0 bottom-28 flex justify-center" role="status">
      <span className="flex items-center gap-3 rounded bg-[#102528eb] py-2 pr-4 pl-2 text-sm font-medium shadow-lg">
        <kbd className="rounded bg-[#b2fdd9] px-2 py-1 font-bold text-[#113b39]">E</kbd>{goal.action}
      </span>
    </div>}
  </div>;
}

export function Delivery({ onExit, onRetry }: { onExit: () => void; onRetry?: () => void }) {
  const title = usePlaySession(s => s.greenhouse?.title) ?? "Перегін відкрито";
  return <div className="fixed inset-0 z-50 flex flex-col items-center justify-end gap-4 bg-gradient-to-t from-[#06181df0] to-transparent pb-[12vh] text-white">
    <div className="font-mono text-xs tracking-[.22em] text-[#a2ebc9]">ОБРІЙ / ТЕПЛИЦЯ №9</div>
    <strong className="text-3xl font-semibold">{title}</strong>
    <div className="flex gap-5">
      {onRetry && <button className="rounded border border-white/30 px-4 py-2" onClick={onRetry}>Ще раз</button>}
      <button className="rounded bg-[#b2fdd9] px-4 py-2 font-medium text-[#123739]" onClick={onExit}>{onRetry ? "На корабель" : "До редактора"} · Esc</button>
    </div>
  </div>;
}
