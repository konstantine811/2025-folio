import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { Divider, EditorTab, EditorToolbar, Kbd, Splitter, ToolButton } from "./editor-ui";
import {
  Box,
  Clapperboard,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  Globe,
  Grid3x3,
  LoaderCircle,
  Magnet,
  MoveHorizontal,
  MoveRight,
  Repeat,
  Move,
  Redo2,
  RotateCw,
  Save,
  Scaling,
  Square,
  Undo2,
  Video,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clampLayout, useEditorLayout } from "./editor-layout";
import { downloadLevelJson, parseLevelFile } from "../level-storage";
import { activeLevel, useLevelEditorStore, type SnapSettings } from "../use-level-editor-store";
import { DebugToggle } from "./frame-meter";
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
import { RIFLE } from "../../../character-controller/rifle/rifle-config";
import { useRifle } from "../../../character-controller/rifle/rifle-store";
import { MAX_HP, useVitals } from "../enemies/level-combat";
import { EnemyDebug } from "../enemies/enemy-debug";
import { BloodOnScreen } from "./melee-splash";

const PICKUP_LABELS: Record<string, string> = { flashlight: "Взяти ліхтарик" };

/** Play: what E does at the pick-up the player stands by. */
function PickupPrompt() {
  const focus = useCarry((s) => s.focus);
  const pickup = useLevelEditorStore((s) => (focus ? activeLevel(s).objects.find((o) => o.id === focus)?.pickup : undefined));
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
  { keys: ["1"], label: "дістати / сховати гвинтівку" },
  { keys: ["ПКМ"], label: "гвинтівка: цілитись" },
  { keys: ["ЛКМ"], label: "гвинтівка: стріляти" },
  { keys: ["R"], label: "перезарядити" },
  { keys: ["M"], label: "звук вкл / викл" },
  { keys: ["Клік"], label: "захопити мишу" },
  { keys: ["Esc"], label: "закрити меню · зупинити гру" },
  { keys: ["Tab"], label: "меню" },
];

function flashDamage(node: HTMLDivElement | null) {
  node?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 370, fill: "forwards" });
}

function PlayerHealth({ top }: { top: number }) {
  const { hp, hit, protected: grace, splash } = useVitals();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 overflow-hidden" style={{ top }}>
      {splash && <BloodOnScreen splash={splash} />}
      {hp === 0 ? (
        <div className="grid h-full place-items-center bg-black/40 text-sm font-medium text-white" role="status">
          Повернення на старт…
        </div>
      ) : hit > 0 && !grace && (
        <div key={hit} ref={flashDamage} className="absolute inset-0 shadow-[inset_0_0_90px_10px_#b91c1c88]" />
      )}
      <div className="absolute bottom-6 left-4 flex h-9 items-center gap-2 rounded-full border border-border/20 bg-background/85 px-4 font-mono text-xs text-foreground backdrop-blur-md">
        <span className={hp > 30 ? "text-emerald-500" : "text-red-500"}>✚</span>
        <div role="meter" aria-label="Здоров’я" aria-valuenow={hp} aria-valuemin={0} aria-valuemax={MAX_HP}
          className="h-1.5 w-24 overflow-hidden rounded-full bg-foreground/20">
          <div className={`h-full transition-all ${hp > 30 ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: (hp / MAX_HP) * 100 + "%" }} />
        </div>
        <span>{hp}</span>
        {grace && <span>Захист</span>}
      </div>
    </div>
  );
}

/** Play: the rifle key while it is away; ammo and reload while it is out. */
function RifleHud() {
  const armed = useRifle((s) => s.armed);
  const ammo = useRifle((s) => s.ammo);
  const reloading = useRifle((s) => s.reloading);
  const key = (k: string) => (
    <kbd className="grid h-6 min-w-6 place-items-center rounded-full bg-foreground px-1.5 text-[11px] font-bold text-background">{k}</kbd>
  );
  return (
    <div className="pointer-events-none fixed right-4 bottom-6 z-50 flex items-center gap-2 rounded-full border border-border/20 bg-background/85 py-1.5 pr-4 pl-1.5 font-mono text-xs text-foreground backdrop-blur-md">
      {armed ? (
        <>
          {key("R")}
          <span className={ammo === 0 ? "text-destructive" : undefined}>
            AK · {reloading ? "перезарядка…" : `${ammo} / ${RIFLE.magazine}`}
          </span>
        </>
      ) : (
        <>
          {key("1")}
          Гвинтівка
        </>
      )}
    </div>
  );
}

/** Play: what the player carries — the level's pick-ups, or the torch a level without them starts with. */
function usePlayItems(): MenuItem[] {
  const objects = useLevelEditorStore((s) => activeLevel(s).objects);
  const pickups = useMemo(() => objects.filter((o) => o.pickup === "flashlight"), [objects]);
  const test = useLevelEditorStore(s => s.testPose);
  const light = useLevelEditorStore((s) => s.flashlightOn);
  const held = useCarry((s) => s.held);
  const busy = useCarry((s) => s.busy);
  const toggle = useLevelEditorStore.getState().toggleFlashlight;
  if (test && /^(torch|lit)\./.test(test) || !test && !pickups.length) return [flashlightItem({ id: "torch", light, busy: false, toggle, tossable: false })];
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

export function LevelEditorHud({ openStudio }: { openStudio: () => void }) {
  useLevelEditorHotkeys();
  const headerSize = useHeaderSizeStore((s) => s.size);

  const mode = useLevelEditorStore((s) => s.mode);
  const playStatus = useLevelEditorStore((s) => s.playStatus);
  const hasEnemies = useLevelEditorStore(s => activeLevel(s).objects.some(o => o.type === "enemy"));
  const testPose = useLevelEditorStore(s => s.testPose);
  const transformMode = useLevelEditorStore((s) => s.transformMode);
  const space = useLevelEditorStore((s) => s.space);
  const snap = useLevelEditorStore((s) => s.snap);
  const flySpeed = useLevelEditorStore((s) => s.flySpeed);
  const gameView = useLevelEditorStore((s) => s.gameView);
  const flashlightOn = useLevelEditorStore((s) => s.flashlightOn);
  const armed = useRifle((s) => s.armed);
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
        {playStatus === "ready" ? <>
          {(flashlightOn || armed) && <Crosshair top={headerSize} />}
          <PickupPrompt />
          {hasEnemies && <PlayerHealth top={headerSize} />}
          <RifleHud />
        </> : (
          <div className="fixed inset-x-0 bottom-0 z-40 grid place-items-center bg-black/20 backdrop-blur-sm" style={{ top: headerSize }}>
            {playStatus === "error" ? (
              <div role="alert" className="flex max-w-sm flex-col gap-3 rounded-xl border border-border/20 bg-background p-4 text-sm text-foreground">
                Не вдалося запустити рівень. Поверніться до редактора та повторіть запуск.
                <button className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={() => store().setMode("edit")}>
                  До редактора
                </button>
              </div>
            ) : (
              <div role="status" data-level-loading className="flex items-center gap-2 rounded-full border border-border/20 bg-background/90 px-4 py-2 font-mono text-xs text-foreground">
                <LoaderCircle className="size-4 animate-spin text-[#65e396]" /> Запускаю рівень…
              </div>
            )}
          </div>
        )}
        <div className="pointer-events-none fixed inset-x-0 z-50 flex justify-center" style={{ top: headerSize + 12 }}>
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border/20 bg-background/85 py-1.5 pr-1.5 pl-4 font-mono text-[11px] text-foreground backdrop-blur-md">
            <span className="flex items-center gap-1.5 tracking-[0.15em] text-[#65e396] uppercase">
              <span className="size-1.5 animate-pulse rounded-full bg-[#65e396]" />
              Play
            </span>
            {playStatus === "ready" && <PlayMenu />}
            <DebugToggle />
            {hasEnemies && playStatus === "ready" && <EnemyDebug top={headerSize + 64} />}
            {testPose && <button className="inline-flex items-center gap-1" onClick={() => {
              if (document.pointerLockElement) document.exitPointerLock();
              store().setMode("edit");
              openStudio();
            }}><Clapperboard className="size-3.5" /> До пози</button>}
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
      <EditorToolbar
        navigation={{ openStudio }}
        onPlay={() => store().setMode("play")}
        actions={<>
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
