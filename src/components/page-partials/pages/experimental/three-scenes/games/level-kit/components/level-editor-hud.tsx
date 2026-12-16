import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { LabsBackButtonInline } from "@/components/page-partials/pages/experimental/labs-back-button";
import {
  Box,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  Globe,
  Grid3x3,
  Magnet,
  MoveHorizontal,
  MoveRight,
  Repeat,
  Move,
  Play,
  Redo2,
  RotateCw,
  Save,
  Scaling,
  Square,
  Undo2,
  Video,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { clampLayout, useEditorLayout } from "./editor-layout";
import { downloadLevelJson, parseLevelFile } from "../level-storage";
import { PLAY_CHARACTERS, useLevelEditorStore, type PlayCharacter, type SnapSettings } from "../use-level-editor-store";
import { WorldSettingsPanel } from "./world-settings-panel";
import { LevelContentBrowser } from "./level-content-browser";
import { LevelDetailsPanel } from "./level-details-panel";
import { useLevelEditorHotkeys } from "./level-editor-hotkeys";
import { LevelSceneOutliner } from "./level-scene-outliner";
import { useCarry } from "../../../character-controller/carry/carry-store";
import { flashlightItem, MOVE_KEYS } from "../../../character-controller/carry/flashlight-controls";
import { GameMenu, GameMenuButton, type MenuItem, type MenuKey } from "../../../character-controller/hud/game-menu";
import { useGameMenu } from "../../../character-controller/hud/use-game-menu";
import { useControlStore } from "@/components/common/game-controller/store/control-game-store";

const PICKUP_LABELS: Record<string, string> = { flashlight: "Взяти ліхтарик" };

/** Play: what E does at the pick-up the player stands by. */
function PickupPrompt() {
  const focus = useCarry((s) => s.focus);
  const pickup = useLevelEditorStore((s) => (focus ? s.level.objects.find((o) => o.id === focus)?.pickup : undefined));
  if (!pickup) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center">
      <div className="flex items-center gap-2 rounded-full border border-border/20 bg-background/85 py-1.5 pr-4 pl-1.5 font-mono text-xs text-foreground backdrop-blur-md">
        <kbd className="grid size-6 place-items-center rounded-full bg-foreground text-[11px] font-bold text-background">E</kbd>
        {PICKUP_LABELS[pickup] ?? "Взяти"}
      </div>
    </div>
  );
}

const PLAY_KEYS: MenuKey[] = [
  ...MOVE_KEYS,
  { keys: ["E"], label: "взяти річ" },
  { keys: ["G"], label: "кинути річ з руки" },
  { keys: ["F"], label: "ліхтарик (миша — прицілитись)" },
  { keys: ["Клік"], label: "захопити мишу" },
  { keys: ["Esc"], label: "закрити меню · зупинити гру" },
  { keys: ["Tab"], label: "меню" },
];

/** Play: what the player carries — the level's pick-ups, or the torch a level without them starts with. */
function usePlayItems(): MenuItem[] {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const pickups = useMemo(() => objects.filter((o) => o.pickup === "flashlight"), [objects]);
  const light = useLevelEditorStore((s) => s.flashlightOn);
  const held = useCarry((s) => s.held);
  const busy = useCarry((s) => s.busy);
  const toggle = useLevelEditorStore.getState().toggleFlashlight;
  if (!pickups.length) return [flashlightItem({ id: "torch", light, busy: false, toggle, tossable: false })];
  // only what is in hand: an item left lying in the level is not listed
  return pickups.filter((o) => held.includes(o.id)).map((o) => flashlightItem({ id: o.id, light, busy, toggle }));
}

/** Play: Tab opens the game menu; the character stops while it is open. */
function PlayMenu() {
  const [open, setOpen] = useGameMenu(true);
  const items = usePlayItems();
  useEffect(() => {
    useLevelEditorStore.setState({ playMenu: open });
    if (open) useControlStore.getState().resetControls();
    return () => useLevelEditorStore.setState({ playMenu: false });
  }, [open]);
  return (
    <>
      <GameMenuButton onClick={() => setOpen(!open)} />
      <GameMenu open={open} onClose={() => setOpen(false)} items={items} keys={PLAY_KEYS} />
    </>
  );
}

/**
 * Drag handle between panels (Unreal splitter). `onDrag` gets the pointer
 * movement since the press; the caller turns it into a size.
 */
function Splitter({
  orientation,
  className,
  style,
  onStart,
  onDrag,
}: {
  orientation: "vertical" | "horizontal";
  className: string;
  style: CSSProperties;
  onStart: () => void;
  onDrag: (dx: number, dy: number) => void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={`group/split pointer-events-auto absolute z-10 touch-none ${
        orientation === "vertical" ? "w-2 cursor-col-resize" : "h-2 cursor-row-resize"
      } ${className}`}
      style={style}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
        onStart();
      }}
      onPointerMove={(e) => {
        if (start.current) onDrag(e.clientX - start.current.x, e.clientY - start.current.y);
      }}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
    >
      <div
        className={`absolute bg-primary opacity-0 transition-opacity group-hover/split:opacity-100 group-active/split:opacity-100 ${
          orientation === "vertical" ? "inset-y-0 left-1/2 w-0.5 -translate-x-1/2" : "inset-x-0 top-1/2 h-0.5 -translate-y-1/2"
        }`}
      />
    </div>
  );
}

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
      className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 font-mono text-[11px] tracking-wide uppercase transition-colors [&_svg]:size-3.5 ${
        active
          ? "border-primary/60 bg-primary/15 text-primary"
          : "border-transparent text-foreground/80 hover:border-border/25 hover:bg-foreground/5 hover:text-foreground"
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

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border/25 px-1 text-[9px] leading-[14px] text-muted-foreground">{children}</kbd>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-border/20" />;
}

/** Play crosshair (flashlight aim): centered on the canvas, which starts below the header. */
function Crosshair({ top }: { top: number }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-center justify-center" style={{ top }}>
      <div className="relative h-6 w-6">
        <div className="absolute top-1/2 left-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90 shadow-[0_0_3px_rgba(0,0,0,0.9)]" />
        <div className="absolute inset-0 rounded-full border border-white/50 shadow-[0_0_3px_rgba(0,0,0,0.6)]" />
      </div>
    </div>
  );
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
  const flashlightOn = useLevelEditorStore((s) => s.flashlightOn);
  const duplicateOffset = useLevelEditorStore((s) => s.duplicateOffset);
  const scaleOneSided = useLevelEditorStore((s) => s.scaleOneSided);
  const canUndo = useLevelEditorStore((s) => s.past.length > 0);
  const canRedo = useLevelEditorStore((s) => s.future.length > 0);
  const store = useLevelEditorStore.getState;

  const fileRef = useRef<HTMLInputElement>(null);
  const layout = useEditorLayout();
  const rightColumnRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef(0);
  const setSnap = (patch: Partial<SnapSettings>) => store().setSnap(patch);

  if (mode === "play") {
    return (
      <>
        {flashlightOn && <Crosshair top={headerSize} />}
        <PickupPrompt />
        <div className="pointer-events-none fixed inset-x-0 z-50 flex justify-center" style={{ top: headerSize + 12 }}>
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border/20 bg-background/85 py-1.5 pr-1.5 pl-4 font-mono text-[11px] text-foreground backdrop-blur-md">
            <span className="flex items-center gap-1.5 tracking-[0.15em] text-[#65e396] uppercase">
              <span className="size-1.5 animate-pulse rounded-full bg-[#65e396]" />
              Play
            </span>
            <PlayMenu />
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-full bg-destructive/90 px-3 py-1 tracking-wide text-white uppercase hover:bg-destructive"
              onClick={() => store().setMode("edit")}
            >
              <Square className="size-3 fill-current" /> Stop · Esc
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50"
      style={{ top: headerSize }}
      // the site's smooth scroll (Lenis) eats the wheel — let the panels scroll natively
      data-lenis-prevent
      data-lenis-prevent-wheel
      data-lenis-prevent-touch
    >
      {/* ───── toolbar ───── */}
      <div className="pointer-events-auto absolute inset-x-0 top-0 flex h-10 items-center gap-1.5 border-b border-border/20 bg-background/90 px-2 text-xs text-foreground backdrop-blur-md">
        <LabsBackButtonInline className="h-7 px-2.5 py-0" />
        <Divider />
        <span className="mr-1 font-display text-sm tracking-[0.2em] text-foreground uppercase">
          Level<span className="text-primary">Kit</span>
        </span>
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

        <div className="ml-auto flex items-center gap-1.5">
          <ToolButton title="Save JSON (Ctrl+S)" onClick={() => downloadLevelJson(store().level)}>
            <Save /> Save
          </ToolButton>
          <ToolButton title="Import JSON" onClick={() => fileRef.current?.click()}>
            <FolderOpen /> Import
          </ToolButton>
          <ToolButton
            title="New level"
            onClick={() => {
              if (window.confirm("Почати новий рівень? (Ctrl+Z поверне)")) store().resetToDefault();
            }}
          >
            <FilePlus2 /> New
          </ToolButton>
          <CharacterPicker />
          <button
            type="button"
            title="Play (Alt+P / F5)"
            onClick={() => store().setMode("play")}
            className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-full bg-[#65e396] px-3.5 font-mono text-[11px] font-semibold tracking-[0.15em] text-black uppercase transition-opacity hover:opacity-85"
          >
            <Play className="size-3 fill-current" /> Play
          </button>
        </div>
      </div>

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
  const tabClass = (active: boolean) =>
    `px-2.5 py-1.5 text-[10px] font-mono tracking-[0.15em] uppercase ${
      active ? "border-b-2 border-primary text-foreground" : "text-muted-foreground hover:text-foreground"
    }`;
  return (
    <>
      <div className="flex border-b border-border/20">
        <button type="button" className={tabClass(tab === "details")} onClick={() => setTab("details")}>
          Details
        </button>
        <button type="button" className={tabClass(tab === "world")} onClick={() => setTab("world")}>
          World Settings
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "details" ? <LevelDetailsPanel /> : <WorldSettingsPanel />}
      </div>
    </>
  );
}

/** Who walks the level in Play: the hub traveller or the Obrii pilot. */
function CharacterPicker() {
  const character = useLevelEditorStore((s) => s.character);
  return (
    <label className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-full border border-border/30 px-2.5 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
      Герой
      <select
        aria-label="Персонаж для Play"
        value={character}
        onChange={(e) => useLevelEditorStore.getState().setCharacter(e.target.value as PlayCharacter)}
        className="cursor-pointer bg-transparent text-[11px] tracking-normal text-foreground normal-case outline-none"
      >
        {(Object.keys(PLAY_CHARACTERS) as PlayCharacter[]).map((id) => (
          <option key={id} value={id} className="bg-background">
            {PLAY_CHARACTERS[id]}
          </option>
        ))}
      </select>
    </label>
  );
}
