import { ArrowLeft, Clapperboard, Play } from "lucide-react";
import { useRef, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { LabsBackButtonInline } from "@/components/page-partials/pages/experimental/labs-back-button";
import { PLAY_CHARACTERS, useLevelEditorStore, type PlayCharacter } from "../use-level-editor-store";

type Navigation = { openStudio: () => void } | { onLevel: () => void; beforeLabs: () => boolean };

/** Keep navigation and the play controls in the same places in both editors. */
export function EditorToolbar({ navigation, children, actions, onCharacter, onPlay }: {
  navigation: Navigation;
  children: ReactNode;
  actions: ReactNode;
  onCharacter?: (character: PlayCharacter) => void;
  onPlay: () => void;
}) {
  const studio = "onLevel" in navigation;
  const brand = <>Level<span className="text-primary">Kit</span></>;
  const animation = <><Clapperboard className="size-3.5" /> Анімації</>;
  const badge = "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[#65e396]/40 bg-[#65e396]/10 px-2.5 text-xs font-medium text-foreground";
  return (
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-20 flex h-10 items-center gap-1.5 border-b border-border/20 bg-background/90 px-2 text-xs text-foreground backdrop-blur-md">
      <div className={studio ? "hidden shrink-0 items-center gap-1.5 min-[1160px]:flex" : "flex shrink-0 items-center gap-1.5"}
        onClickCapture={e => { if (studio && !navigation.beforeLabs()) e.stopPropagation(); }}>
        <LabsBackButtonInline className="h-7 px-2.5 py-0" />
        <Divider />
      </div>
      {studio ? <>
        <button type="button" className="flex shrink-0 items-center gap-1.5 font-display text-sm tracking-[0.2em] uppercase hover:text-primary"
          aria-label="Level Kit" title="Зберегти й повернутися до редактора рівня" onClick={navigation.onLevel}>
          <ArrowLeft className="size-3.5" /><span>{brand}</span>
        </button>
        <h1 className={badge + " max-sm:hidden"} aria-label="Animation Studio">{animation}</h1>
      </> : <>
        <span className="mr-1 hidden font-display text-sm tracking-[0.2em] uppercase xl:inline">{brand}</span>
        <button type="button" title="Animation Studio · редагувати пози й хват" onClick={navigation.openStudio}
          className={badge + " hover:bg-[#65e396]/25"}>{animation}</button>
      </>}
      <div className="editor-tools flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&>*]:shrink-0">
        {children}
      </div>
      <div className="editor-actions ml-auto flex shrink-0 items-center gap-1.5">
        {actions}
        <CharacterPicker onChange={onCharacter} />
        <button
          type="button"
          aria-label={studio ? "У гру" : "Play"}
          title={studio ? "Зберегти й запустити Play з вибраним предметом" : "Play (Alt+P / F5)"}
          onClick={onPlay}
          className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-full bg-[#65e396] px-3.5 font-mono text-[11px] font-semibold tracking-[0.15em] text-black uppercase transition-opacity hover:opacity-85"
        >
          <Play className="size-3 fill-current" /> Play
        </button>
      </div>
    </header>
  );
}

/**
 * Drag handle between panels (Unreal splitter). `onDrag` gets the pointer
 * movement since the press; the caller turns it into a size.
 */
export function Splitter({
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

export function ToolButton({ active, className = "", ...props }: ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...props}
      className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 font-mono text-[11px] tracking-wide uppercase transition-colors disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5 ${
        active
          ? "border-primary/60 bg-primary/15 text-primary"
          : "border-transparent text-foreground/80 hover:border-border/25 hover:bg-foreground/5 hover:text-foreground"
      } ${className}`}
    />
  );
}

export function EditorTab({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`border-b-2 px-2.5 py-1.5 font-mono text-[10px] tracking-[0.15em] uppercase ${
        active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
      }`}>
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border/25 px-1 text-[9px] leading-[14px] text-muted-foreground">{children}</kbd>
  );
}

export function Divider() {
  return <span className="mx-1 h-5 w-px bg-border/20" />;
}

/** Who walks the level in Play: the hub traveller or the Obrii pilot. */
function CharacterPicker({ onChange }: { onChange?: (character: PlayCharacter) => void }) {
  const character = useLevelEditorStore((s) => s.character);
  return (
    <label className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-full border border-border/30 px-2.5 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
      <span>Герой</span>
      <select
        aria-label={onChange ? "Персонаж" : "Персонаж для Play"}
        value={character}
        onChange={(e) => (onChange ?? useLevelEditorStore.getState().setCharacter)(e.target.value as PlayCharacter)}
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
