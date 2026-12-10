import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { useRef, type ReactNode } from "react";
import { downloadLevelJson, parseLevelFile } from "../level-storage";
import { useLevelEditorStore, type SnapSettings } from "../use-level-editor-store";
import { LevelContentBrowser } from "./level-content-browser";
import { LevelDetailsPanel } from "./level-details-panel";
import { useLevelEditorHotkeys } from "./level-editor-hotkeys";
import { LevelSceneOutliner } from "./level-scene-outliner";

const RIGHT_W = "w-80";
const BOTTOM_H = "h-44";

function ToolButton({
  active,
  title,
  onClick,
  children,
  className = "",
}: {
  active?: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`rounded px-2 py-1 transition-colors ${
        active ? "bg-sky-600 text-white" : "bg-white/5 text-white/80 hover:bg-white/15"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function SnapControl({
  label,
  title,
  on,
  value,
  values,
  format,
  onToggle,
  onValue,
}: {
  label: string;
  title: string;
  on: boolean;
  value: number;
  values: number[];
  format: (v: number) => string;
  onToggle: () => void;
  onValue: (v: number) => void;
}) {
  return (
    <div className="flex items-center overflow-hidden rounded bg-white/5" title={title}>
      <button
        type="button"
        onClick={onToggle}
        className={`px-2 py-1 ${on ? "bg-sky-600 text-white" : "text-white/60 hover:bg-white/15"}`}
      >
        {label}
      </button>
      <select
        className="cursor-pointer bg-transparent px-1 py-1 text-white/90 outline-none"
        value={value}
        onChange={(e) => onValue(Number(e.target.value))}
      >
        {values.map((v) => (
          <option key={v} value={v} className="bg-slate-900">
            {format(v)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-white/15" />;
}

export function LevelEditorHud() {
  useLevelEditorHotkeys();
  const headerSize = useHeaderSizeStore((s) => s.size);

  const mode = useLevelEditorStore((s) => s.mode);
  const transformMode = useLevelEditorStore((s) => s.transformMode);
  const space = useLevelEditorStore((s) => s.space);
  const snap = useLevelEditorStore((s) => s.snap);
  const flySpeed = useLevelEditorStore((s) => s.flySpeed);
  const gameView = useLevelEditorStore((s) => s.gameView);
  const canUndo = useLevelEditorStore((s) => s.past.length > 0);
  const canRedo = useLevelEditorStore((s) => s.future.length > 0);
  const store = useLevelEditorStore.getState;

  const fileRef = useRef<HTMLInputElement>(null);
  const setSnap = (patch: Partial<SnapSettings>) => store().setSnap(patch);

  if (mode === "play") {
    return (
      <div
        className="pointer-events-none fixed inset-x-0 z-50 flex justify-center"
        style={{ top: headerSize + 12 }}
      >
        <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-slate-950/80 px-3 py-2 text-xs text-white backdrop-blur-md">
          <span className="font-semibold text-emerald-300">● Play</span>
          <span className="text-white/70">WASD · Space · Shift · клік — захопити мишу</span>
          <button
            type="button"
            className="rounded bg-rose-600 px-3 py-1 font-medium hover:bg-rose-500"
            onClick={() => store().setMode("edit")}
          >
            ■ Stop (Esc)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50" style={{ top: headerSize }}>
      {/* ───── toolbar ───── */}
      <div className="pointer-events-auto absolute inset-x-0 top-0 flex h-10 items-center gap-1.5 border-b border-white/10 bg-slate-950/90 pr-3 pl-44 text-xs text-white backdrop-blur-md">
        <span className="mr-1 font-semibold text-sky-300">Level Kit</span>
        <Divider />
        <ToolButton title="Undo (Ctrl+Z)" onClick={() => store().undo()} className={canUndo ? "" : "opacity-40"}>
          ↶
        </ToolButton>
        <ToolButton title="Redo (Ctrl+Y)" onClick={() => store().redo()} className={canRedo ? "" : "opacity-40"}>
          ↷
        </ToolButton>
        <Divider />
        <ToolButton active={transformMode === "translate"} title="Move (1)" onClick={() => store().setTransformMode("translate")}>
          ✥ Move <kbd className="opacity-60">1</kbd>
        </ToolButton>
        <ToolButton active={transformMode === "rotate"} title="Rotate (2)" onClick={() => store().setTransformMode("rotate")}>
          ⟳ Rotate <kbd className="opacity-60">2</kbd>
        </ToolButton>
        <ToolButton active={transformMode === "scale"} title="Scale (3)" onClick={() => store().setTransformMode("scale")}>
          ⤡ Scale <kbd className="opacity-60">3</kbd>
        </ToolButton>
        <ToolButton title="World / Local (Ctrl+`)" onClick={() => store().toggleSpace()}>
          {space === "world" ? "🌐 World" : "📦 Local"}
        </ToolButton>
        <Divider />
        <SnapControl
          label="▦"
          title="Grid snap (translate)"
          on={snap.translateOn}
          value={snap.translate}
          values={[0.05, 0.1, 0.25, 0.5, 1, 2, 5]}
          format={(v) => (v < 1 ? `${Math.round(v * 100)} cm` : `${v} m`)}
          onToggle={() => setSnap({ translateOn: !snap.translateOn })}
          onValue={(v) => setSnap({ translate: v, translateOn: true })}
        />
        <SnapControl
          label="∠"
          title="Rotation snap"
          on={snap.rotateOn}
          value={snap.rotateDeg}
          values={[5, 10, 15, 30, 45, 90]}
          format={(v) => `${v}°`}
          onToggle={() => setSnap({ rotateOn: !snap.rotateOn })}
          onValue={(v) => setSnap({ rotateDeg: v, rotateOn: true })}
        />
        <SnapControl
          label="⤢"
          title="Scale snap"
          on={snap.scaleOn}
          value={snap.scale}
          values={[0.0625, 0.125, 0.25, 0.5, 1]}
          format={(v) => `${v}`}
          onToggle={() => setSnap({ scaleOn: !snap.scaleOn })}
          onValue={(v) => setSnap({ scale: v, scaleOn: true })}
        />
        <Divider />
        <span className="text-white/50" title="Camera speed — wheel while holding RMB">
          🎥 ×{flySpeed.toFixed(flySpeed < 1 ? 2 : 1)}
        </span>
        <ToolButton active={gameView} title="Game view (G)" onClick={() => store().toggleGameView()}>
          G
        </ToolButton>

        <div className="ml-auto flex items-center gap-1.5">
          <ToolButton title="Save JSON (Ctrl+S)" onClick={() => downloadLevelJson(store().level)}>
            💾 Save
          </ToolButton>
          <ToolButton title="Import JSON" onClick={() => fileRef.current?.click()}>
            📂 Import
          </ToolButton>
          <ToolButton
            title="New level"
            onClick={() => {
              if (window.confirm("Почати новий рівень? (Ctrl+Z поверне)")) store().resetToDefault();
            }}
          >
            ✚ New
          </ToolButton>
          <button
            type="button"
            title="Play (Alt+P / F5)"
            onClick={() => store().setMode("play")}
            className="ml-1 rounded bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
          >
            ▶ Play
          </button>
        </div>
      </div>

      {/* ───── right column: outliner + details ───── */}
      <div className={`pointer-events-auto absolute top-10 right-0 bottom-0 flex ${RIGHT_W} flex-col border-l border-white/10 bg-slate-950/92 text-xs text-white backdrop-blur-md`}>
        <div className="min-h-0 flex-[2] border-b border-white/10">
          <LevelSceneOutliner />
        </div>
        <div className="min-h-0 flex-[3]">
          <LevelDetailsPanel />
        </div>
      </div>

      {/* ───── content browser ───── */}
      <div className={`pointer-events-auto absolute bottom-0 left-0 right-80 ${BOTTOM_H} border-t border-white/10 bg-slate-950/92 text-xs text-white backdrop-blur-md`}>
        <LevelContentBrowser />
      </div>

      {/* ───── viewport help ───── */}
      <div className="absolute bottom-[11.5rem] left-3 max-w-[60%] rounded bg-slate-950/60 px-2 py-1 text-[10.5px] leading-relaxed text-white/70">
        <b className="text-white/90">WASD/QE</b> — політ (Shift — швидше) · <b className="text-white/90">ПКМ</b> — огляд, колесо з ПКМ — швидкість · <b className="text-white/90">1/2/3</b> — рух/поворот/масштаб · <b className="text-white/90">ЛКМ</b> — вибір
        (Shift — додати) · Alt+ЛКМ — орбіта · СКМ — пан · <b className="text-white/90">F</b> — фокус ·{" "}
        <b className="text-white/90">End</b> — на підлогу · Ctrl+D / Alt+тягни — копія · H / Ctrl+H — сховати / показати
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          try {
            store().setLevel(await parseLevelFile(file));
          } catch {
            window.alert("Invalid level file");
          }
        }}
      />
    </div>
  );
}
