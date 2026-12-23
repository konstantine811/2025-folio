import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { Divider, EditorTab, EditorToolbar, Kbd, Splitter, ToolButton } from "./editor-ui";
import {
  Box,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  Globe,
  Orbit,
  Grid3x3,
  Magnet,
  MoveHorizontal,
  MoveRight,
  Repeat,
  Move,
  Redo2,
  RotateCw,
  Save,
  Scaling,
  Undo2,
  Video,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { clampLayout, useEditorLayout } from "./editor-layout";
import { downloadLevelJson, parseLevelFile } from "../level-storage";
import { useLevelEditorStore, type SnapSettings } from "../use-level-editor-store";
import { WorldLibrary } from "./world-library";
import { WorldSettingsPanel } from "./world-settings-panel";
import { LevelContentBrowser } from "./level-content-browser";
import { LevelDetailsPanel } from "./level-details-panel";
import { useLevelEditorHotkeys } from "./level-editor-hotkeys";
import { LevelSceneOutliner } from "./level-scene-outliner";
import { DebugToggle } from "./frame-meter";
import { EnemyDebug } from "../enemies/enemy-debug";
import { PlayHud } from "./play-hud";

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
  label: ReactNode;
  title: string;
  on: boolean;
  value: number;
  values: number[];
  format: (v: number) => string;
  onToggle: () => void;
  onValue: (v: number) => void;
}) {
  return (
    <div className="flex h-7 items-center overflow-hidden rounded-md border border-border/20 font-mono text-[11px]" title={title}>
      <button
        type="button"
        onClick={onToggle}
        className={`flex h-full items-center px-2 [&_svg]:size-3.5 ${on ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-foreground/10"}`}
      >
        {label}
      </button>
      <select
        className="h-full cursor-pointer border-l border-border/20 bg-transparent px-1 text-foreground outline-none"
        value={value}
        onChange={(e) => onValue(Number(e.target.value))}
      >
        {values.map((v) => (
          <option key={v} value={v} className="bg-background">
            {format(v)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LevelEditorHud({ openStudio }: { openStudio: () => void }) {
  useLevelEditorHotkeys();
  const headerSize = useHeaderSizeStore((s) => s.size);

  const mode = useLevelEditorStore((s) => s.mode);
  const transformMode = useLevelEditorStore((s) => s.transformMode);
  const space = useLevelEditorStore((s) => s.space);
  const snap = useLevelEditorStore((s) => s.snap);
  const flySpeed = useLevelEditorStore((s) => s.flySpeed);
  const gameView = useLevelEditorStore((s) => s.gameView);
  const duplicateOffset = useLevelEditorStore((s) => s.duplicateOffset);
  const scaleOneSided = useLevelEditorStore((s) => s.scaleOneSided);
  const canUndo = useLevelEditorStore((s) => s.past.length > 0);
  const canRedo = useLevelEditorStore((s) => s.future.length > 0);
  const store = useLevelEditorStore.getState;

  const [worlds, showWorlds] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const layout = useEditorLayout();
  const rightColumnRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef(0);
  const setSnap = (patch: Partial<SnapSettings>) => store().setSnap(patch);

  if (mode === "play") return <PlayHud openStudio={openStudio} onExit={() => store().setMode("edit")}
    debug={(top, enemies) => <><DebugToggle />{enemies && <EnemyDebug top={top} />}</>} />;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50"
      style={{ top: headerSize }}
      // the site's smooth scroll (Lenis) eats the wheel — let the panels scroll natively
      data-lenis-prevent
      data-lenis-prevent-wheel
      data-lenis-prevent-touch
    >
      <EditorToolbar
        navigation={{ openStudio }}
        onPlay={() => store().setMode("play")}
        actions={<>
          <ToolButton title="Мої світи, зразки та портал OBRII" onClick={() => showWorlds(true)}
            className="border-border/30 bg-foreground/5">
            <Orbit /> Світи
          </ToolButton>
          <ToolButton title="Save JSON (Ctrl+S)" onClick={() => downloadLevelJson(store().level)}>
            <Save /> <span className="hidden xl:inline">Save</span>
          </ToolButton>
          <ToolButton title="Import JSON" onClick={() => fileRef.current?.click()}>
            <FolderOpen /> <span className="hidden xl:inline">Import</span>
          </ToolButton>
          <ToolButton
            title="New level"
            onClick={() => {
              if (window.confirm("Почати новий рівень? (Ctrl+Z поверне)")) store().resetToDefault();
            }}
          >
            <FilePlus2 /> <span className="hidden xl:inline">New</span>
          </ToolButton>
        </>}
      >
        <Divider />
        <ToolButton title="Undo (Ctrl+Z)" onClick={() => store().undo()} className={canUndo ? "" : "opacity-40"}>
          <Undo2 />
        </ToolButton>
        <ToolButton title="Redo (Ctrl+Y)" onClick={() => store().redo()} className={canRedo ? "" : "opacity-40"}>
          <Redo2 />
        </ToolButton>
        <Divider />
        <ToolButton active={transformMode === "translate"} title="Move (1)" onClick={() => store().setTransformMode("translate")}>
          <Move /> Move <Kbd>1</Kbd>
        </ToolButton>
        <ToolButton active={transformMode === "rotate"} title="Rotate (2)" onClick={() => store().setTransformMode("rotate")}>
          <RotateCw /> Rotate <Kbd>2</Kbd>
        </ToolButton>
        <ToolButton active={transformMode === "scale"} title="Scale (3)" onClick={() => store().setTransformMode("scale")}>
          <Scaling /> Scale <Kbd>3</Kbd>
        </ToolButton>
        <ToolButton
          title={
            scaleOneSided
              ? "Масштаб з одного боку: протилежна грань стоїть (Ctrl/⌘ під час тягнення — в інший бік). Клік — симетрично"
              : "Масштаб симетрично від центру (Unreal). Клік — з одного боку"
          }
          onClick={() => store().toggleScaleOneSided()}
        >
          {scaleOneSided ? <MoveRight /> : <MoveHorizontal />}
          {scaleOneSided ? "1-side" : "Both"}
        </ToolButton>
        <ToolButton title="World / Local (Ctrl+`)" onClick={() => store().toggleSpace()}>
          {space === "world" ? (
            <>
              <Globe /> World
            </>
          ) : (
            <>
              <Box /> Local
            </>
          )}
        </ToolButton>
        <Divider />
        <SnapControl
          label={<Grid3x3 />}
          title="Grid snap (translate)"
          on={snap.translateOn}
          value={snap.translate}
          values={[0.05, 0.1, 0.25, 0.5, 1, 2, 5]}
          format={(v) => (v < 1 ? `${Math.round(v * 100)} cm` : `${v} m`)}
          onToggle={() => setSnap({ translateOn: !snap.translateOn })}
          onValue={(v) => setSnap({ translate: v, translateOn: true })}
        />
        <SnapControl
          label={<RotateCw />}
          title="Rotation snap"
          on={snap.rotateOn}
          value={snap.rotateDeg}
          values={[5, 10, 15, 30, 45, 90]}
          format={(v) => `${v}°`}
          onToggle={() => setSnap({ rotateOn: !snap.rotateOn })}
          onValue={(v) => setSnap({ rotateDeg: v, rotateOn: true })}
        />
        <SnapControl
          label={<Scaling />}
          title="Scale snap"
          on={snap.scaleOn}
          value={snap.scale}
          values={[0.0625, 0.125, 0.25, 0.5, 1]}
          format={(v) => `${v}`}
          onToggle={() => setSnap({ scaleOn: !snap.scaleOn })}
          onValue={(v) => setSnap({ scale: v, scaleOn: true })}
        />
        <ToolButton
          active={snap.surfaceOn}
          title="Surface snapping — перетягування виділеного об'єкта ковзає по поверхнях (вимк. — по сітці на тій самій висоті)"
          onClick={() => setSnap({ surfaceOn: !snap.surfaceOn })}
        >
          <Magnet /> Surface
        </ToolButton>
        {duplicateOffset && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-[#65e396]/40 px-1.5 py-0.5 font-mono text-[10px] text-[#65e396]"
            title={`Ctrl+D повторить зсув останньої Alt-копії: ${duplicateOffset.join(", ")}`}
          >
            <Repeat className="size-3" /> Ctrl+D
          </span>
        )}
        <Divider />
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground" title="Camera speed — wheel while holding RMB">
          <Video className="size-3.5" /> ×{flySpeed.toFixed(flySpeed < 1 ? 2 : 1)}
        </span>
        <ToolButton active={gameView} title="Game view (G)" onClick={() => store().toggleGameView()}>
          <Gamepad2 /> <Kbd>G</Kbd>
        </ToolButton>
      </EditorToolbar>

      {worlds && <WorldLibrary close={() => showWorlds(false)} />}

      {/* ───── right column: outliner + details ───── */}
      <div
        ref={rightColumnRef}
        className="pointer-events-auto absolute top-10 right-0 bottom-0 flex flex-col border-l border-border/20 bg-background/90 text-xs text-foreground backdrop-blur-md"
        style={{ width: layout.rightWidth }}
      >
        <div className="min-h-0 border-b border-border/20" style={{ flex: `${layout.outlinerShare} 1 0` }}>
          <LevelSceneOutliner />
        </div>
        <div className="flex min-h-0 flex-col" style={{ flex: `${1 - layout.outlinerShare} 1 0` }}>
          <DetailsTabs />
        </div>
        <Splitter
          orientation="horizontal"
          className="inset-x-0"
          // sits on the Outliner / Details border
          style={{ top: `calc(${layout.outlinerShare * 100}% - 4px)` }}
          onStart={() => (dragStart.current = layout.outlinerShare)}
          onDrag={(_, dy) => {
            const h = rightColumnRef.current?.clientHeight ?? 1;
            layout.set({ outlinerShare: clampLayout("outlinerShare", dragStart.current + dy / h) });
          }}
        />
      </div>
      <Splitter
        orientation="vertical"
        className="top-10 bottom-0"
        style={{ right: layout.rightWidth - 4 }}
        onStart={() => (dragStart.current = layout.rightWidth)}
        onDrag={(dx) => layout.set({ rightWidth: clampLayout("rightWidth", dragStart.current - dx) })}
      />

      {/* ───── content browser ───── */}
      <div
        className="pointer-events-auto absolute bottom-0 left-0 border-t border-border/20 bg-background/90 text-xs text-foreground backdrop-blur-md"
        style={{ right: layout.rightWidth, height: layout.bottomHeight }}
      >
        <LevelContentBrowser />
      </div>
      <Splitter
        orientation="horizontal"
        className="left-0"
        style={{ right: layout.rightWidth, bottom: layout.bottomHeight - 4 }}
        onStart={() => (dragStart.current = layout.bottomHeight)}
        onDrag={(_, dy) => layout.set({ bottomHeight: clampLayout("bottomHeight", dragStart.current - dy) })}
      />

      {/* ───── viewport help ───── */}
      <div
        style={{ bottom: layout.bottomHeight + 8 }}
        className="absolute left-3 max-w-[60%] rounded-md border border-border/15 bg-background/70 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-muted-foreground backdrop-blur-sm">
        <b className="font-medium text-foreground">WASD/QE</b> — політ (Shift — швидше) · <b className="font-medium text-foreground">ПКМ</b> — огляд, колесо з ПКМ — швидкість · <b className="font-medium text-foreground">1/2/3</b> — рух/поворот/масштаб · <b className="font-medium text-foreground">ЛКМ</b> — вибір
        (Shift — додати) · <b className="font-medium text-foreground">тягни виділене</b> — по поверхнях ·{" "}
        <b className="font-medium text-foreground">V</b> при русі — до вершини · <b className="font-medium text-foreground">Ctrl+Alt+ЛКМ</b> — рамка · Alt+ЛКМ — орбіта · СКМ — пан · <b className="font-medium text-foreground">F</b> — фокус ·{" "}
        <b className="font-medium text-foreground">End</b> — на підлогу · Alt+тягни — копія, далі Ctrl+D — повтор зсуву · H / Ctrl+H — сховати / показати · <b className="font-medium text-foreground">Ctrl+G</b> — група, Shift+G — розгрупувати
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

/** Unreal-style tabs over the lower right panel: object Details / World Settings. */
function DetailsTabs() {
  const [tab, setTab] = useState<"details" | "world">("details");
  return (
    <>
      <div className="flex border-b border-border/20">
        <EditorTab active={tab === "details"} onClick={() => setTab("details")}>Details</EditorTab>
        <EditorTab active={tab === "world"} onClick={() => setTab("world")}>World Settings</EditorTab>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "details" ? <LevelDetailsPanel /> : <WorldSettingsPanel />}
      </div>
    </>
  );
}
