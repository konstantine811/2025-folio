import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, FolderOpen, Lock, LockOpen } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { focusSelection } from "../editor-runtime";
import { ENEMY_KINDS, enemyKindOf } from "../enemies/enemy-kinds";
import { TYPE_ICON } from "../level-objects";
import { selectedGroup } from "../level-groups";
import type { LevelGroup, LevelObject, LevelObjectType } from "../level.types";
import { pickedIds, useLevelEditorStore } from "../use-level-editor-store";

const EMPTY_GROUPS: LevelGroup[] = [];

const TYPE_LABEL: Record<LevelObjectType, string> = {
  box: "StaticMesh",
  cylinder: "StaticMesh",
  sphere: "StaticMesh",
  ramp: "StaticMesh",
  stairs: "StaticMesh",
  pointLight: "PointLight",
  glb: "Model",
  foundry: "Foundry",
  banner: "Flag",
  weaponRack: "Зброя",
  landmark: "Декорація",
  desert: "Landscape",
  glacier: "Льодовик",
  beacon: "Маяк",
  rocks: "Скелі",
  deformable: "Surface",
  enemy: "Enemy",
  playerStart: "PlayerStart",
};

const labelOf = (object: LevelObject) => object.name?.trim() || TYPE_LABEL[object.type];

/** An icon on a picked row acts on everything picked. */
function targets(ids: string[]) {
  const picked = pickedIds(useLevelEditorStore.getState());
  return ids.every((id) => picked.includes(id)) ? picked : ids;
}

/** Hovering a row outlines its objects in the viewport. */
const pointing = (ids: string[]) => ({
  onMouseEnter: () => useLevelEditorStore.getState().pointAt(ids),
  onMouseLeave: () => useLevelEditorStore.getState().pointAt([]),
});

/** One action for all picked rows. */
function PickBar({ objects }: { objects: LevelObject[] }) {
  const ids = objects.map((o) => o.id);
  const { setLocked, setHidden } = useLevelEditorStore.getState();
  const button = "flex items-center gap-1 rounded bg-foreground/8 px-1.5 py-0.5 text-[10.5px] text-foreground/90 hover:bg-foreground/15";
  return (
    <div className="flex flex-wrap items-center gap-1 border-t border-border/20 px-2 py-1">
      <span className="mr-auto max-w-full truncate text-[10.5px] text-muted-foreground">
        {objects.length === 1 ? labelOf(objects[0]) : `Вибрано: ${objects.length}`}
      </span>
      {objects.some((o) => o.locked) && (
        <button type="button" className={button} onClick={() => setLocked(ids, false)}>
          <LockOpen className="h-3 w-3" /> Розблокувати
        </button>
      )}
      {objects.some((o) => !o.locked) && (
        <button type="button" className={button} onClick={() => setLocked(ids, true)}>
          <Lock className="h-3 w-3" /> Заблокувати
        </button>
      )}
      {objects.some((o) => o.hidden) && (
        <button type="button" className={button} onClick={() => setHidden(ids, false)}>
          <Eye className="h-3 w-3" /> Показати
        </button>
      )}
      {objects.some((o) => !o.hidden) && (
        <button type="button" className={button} onClick={() => setHidden(ids, true)}>
          <EyeOff className="h-3 w-3" /> Сховати
        </button>
      )}
    </div>
  );
}

/** Closed: it can be found and picked, but not moved, edited or deleted. */
function LockButton({ ids, locked, name }: { ids: string[]; locked: boolean; name: string }) {
  return (
    <button
      type="button"
      aria-pressed={locked}
      title={locked ? `Розблокувати ${name}` : `Заблокувати ${name}: не можна зсунути чи змінити`}
      className={`px-0.5 hover:text-foreground ${locked ? "text-primary" : "text-muted-foreground/45 group-hover:text-muted-foreground"}`}
      onClick={(e) => {
        e.stopPropagation();
        useLevelEditorStore.getState().setLocked(targets(ids), !locked);
      }}
    >
      {locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
    </button>
  );
}

function ObjectRow({
  object,
  nested,
  selected,
  marked,
  renaming,
  setRenaming,
  onPick,
}: {
  object: LevelObject;
  nested: boolean;
  selected: boolean;
  /** Picked while locked. */
  marked: boolean;
  renaming: boolean;
  setRenaming: (id: string | null) => void;
  onPick: (e: MouseEvent, key: string, ids: string[]) => void;
}) {
  const store = useLevelEditorStore.getState;
  const label = labelOf(object);
  return (
    <li
      data-id={object.id}
      role="treeitem"
      aria-selected={selected || marked}
      {...pointing([object.id])}
      className={`group flex cursor-default items-center gap-1.5 py-[3px] pr-2 select-none ${nested ? "pl-8" : "pl-2"} ${
        selected ? "bg-primary/25 text-foreground" : marked ? "bg-amber-400/20 text-foreground" : "text-foreground/85 hover:bg-foreground/5"
      } ${object.hidden ? "opacity-45" : ""}`}
      // a member row selects just that member (exact); the group row selects all
      onClick={(e) => onPick(e, object.id, [object.id])}
      onDoubleClick={() => {
        store().pickRows([object.id]);
        focusSelection();
      }}
    >
      <span className="w-4 text-center text-[11px]" style={{ color: object.color ?? "#94a3b8" }} aria-hidden>
        {TYPE_ICON[object.type]}
      </span>
      {renaming ? (
        <input
          autoFocus
          className="min-w-0 flex-1 rounded bg-input/50 px-1 text-[11px] outline-none ring-1 ring-primary"
          defaultValue={object.name ?? ""}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setRenaming(null);
          }}
          onBlur={(e) => {
            store().patchObject(object.id, { name: e.target.value });
            setRenaming(null);
          }}
        />
      ) : (
        <span
          className="min-w-0 flex-1 truncate"
          onDoubleClick={(e) => {
            e.stopPropagation();
            setRenaming(object.id);
          }}
        >
          {label}
        </span>
      )}
      <span className="text-[9.5px] text-muted-foreground/80">
        {object.type === "enemy" ? ENEMY_KINDS[enemyKindOf(object)].tag : TYPE_LABEL[object.type]}
      </span>
      <LockButton ids={[object.id]} locked={!!object.locked} name="об’єкт" />
      <button
        type="button"
        title={object.hidden ? "Показати" : "Сховати (H)"}
        className="px-0.5 text-muted-foreground hover:text-foreground"
        onClick={(e) => {
          e.stopPropagation();
          store().setHidden(targets([object.id]), !object.hidden);
        }}
      >
        {object.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
      </button>
    </li>
  );
}

export function LevelSceneOutliner() {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const groups = useLevelEditorStore((s) => s.level.groups) ?? EMPTY_GROUPS;
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const markedIds = useLevelEditorStore((s) => s.markedIds);
  /** Row a Shift+click counts from. */
  const anchor = useRef<string | null>(null);
  const [filter, setFilter] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const listRef = useRef<HTMLUListElement>(null);

  /* F2 — rename selected (Unreal) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "F2") {
        const state = useLevelEditorStore.getState();
        const picked = pickedIds(state);
        // a selected group renames the group
        const id = selectedGroup(state.level, picked)?.id ?? picked[0];
        if (id) {
          e.preventDefault();
          setRenamingId(id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* keep the selected row visible */
  useEffect(() => {
    // a selected group scrolls to its own row — not its last member, which made
    // the list jump between the clicks of a double-click (rename hit a member)
    const { level } = useLevelEditorStore.getState();
    const picked = [...selectedIds, ...markedIds];
    const id = selectedGroup(level, picked)?.id ?? picked[picked.length - 1];
    if (!id) return;
    const rowOf = (key?: string) => key && listRef.current?.querySelector(`[data-id="${key}"]`);
    // a member of a collapsed group has no row of its own
    const row = rowOf(id) || rowOf(level.objects.find((o) => o.id === id)?.groupId);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [selectedIds, markedIds]);

  // rows that vanish under the cursor never report that it left
  useEffect(() => () => useLevelEditorStore.getState().pointAt([]), []);

  const q = filter.trim().toLowerCase();
  const picks = objects.filter((o) => selectedIds.includes(o.id) || markedIds.includes(o.id));
  const matches = (o: LevelObject) => !q || (o.name ?? o.type).toLowerCase().includes(q);
  const store = useLevelEditorStore.getState;

  // object order, with each group's members gathered under its first member
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const seen = new Set<string>();
  const entries: ({ kind: "object"; object: LevelObject } | { kind: "group"; group: LevelGroup; members: LevelObject[] })[] = [];
  for (const object of objects) {
    const group = object.groupId ? groupById.get(object.groupId) : undefined;
    if (!group) {
      if (matches(object)) entries.push({ kind: "object", object });
      continue;
    }
    if (seen.has(group.id)) continue;
    seen.add(group.id);
    const members = objects.filter((o) => o.groupId === group.id);
    const groupHit = !q || group.name.toLowerCase().includes(q);
    const shown = groupHit ? members : members.filter(matches);
    if (shown.length) entries.push({ kind: "group", group, members: shown });
  }

  /* Ctrl/⌘ adds or removes a row, Shift takes every row from the last clicked one. */
  const onPick = (e: MouseEvent, key: string, ids: string[]) => {
    const rows = entries.flatMap((entry) => {
      if (entry.kind === "object") return [{ key: entry.object.id, ids: [entry.object.id] }];
      const { group, members } = entry;
      return collapsed.has(group.id)
        ? [{ key: group.id, ids: members.map((m) => m.id) }]
        : [{ key: group.id, ids: [] as string[] }, ...members.map((m) => ({ key: m.id, ids: [m.id] }))];
    });
    const from = rows.findIndex((r) => r.key === anchor.current);
    const to = rows.findIndex((r) => r.key === key);
    if (e.shiftKey && from >= 0 && to >= 0) {
      const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((r) => r.ids);
      store().pickRows([...new Set([...range, ...ids])]);
      return;
    }
    anchor.current = key;
    store().pickRows(ids, e.ctrlKey || e.metaKey);
  };

  const row = (object: LevelObject, nested: boolean) => (
    <ObjectRow
      key={object.id}
      object={object}
      nested={nested}
      selected={selectedIds.includes(object.id)}
      marked={markedIds.includes(object.id)}
      onPick={onPick}
      renaming={renamingId === object.id}
      setRenaming={setRenamingId}
    />
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border/20 px-2 py-1.5">
        <span className="text-[10px] font-mono tracking-[0.15em] text-muted-foreground uppercase">Outliner</span>
        <input
          className="min-w-0 flex-1 rounded bg-foreground/5 px-2 py-0.5 text-[11px] outline-none focus:ring-1 focus:ring-primary/60"
          placeholder="Пошук…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="text-[10px] text-muted-foreground">{objects.length}</span>
      </div>

      <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1" role="tree">
        {entries.map((entry) => {
          if (entry.kind === "object") return row(entry.object, false);
          const { group, members } = entry;
          const open = !collapsed.has(group.id);
          const ids = members.map((m) => m.id);
          const picked = ids.filter((id) => selectedIds.includes(id) || markedIds.includes(id)).length;
          const all = picked === ids.length;
          const some = !all && picked > 0;
          const hidden = members.every((m) => m.hidden);
          return (
            <li key={group.id} role="treeitem" aria-expanded={open} aria-selected={all}>
              <div
                data-id={group.id}
                {...pointing(ids)}
                className={`group flex cursor-default items-center gap-1.5 px-2 py-[3px] select-none ${
                  all ? "bg-primary/25 text-foreground" : some ? "bg-primary/10 text-foreground" : "text-foreground/90 hover:bg-foreground/5"
                } ${hidden ? "opacity-45" : ""}`}
                onClick={(e) => onPick(e, group.id, ids)}
                onDoubleClick={() => {
                  store().pickRows(ids);
                  focusSelection();
                }}
              >
                <button
                  type="button"
                  className="w-4 text-muted-foreground hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsed((c) => {
                      const next = new Set(c);
                      if (open) next.add(group.id);
                      else next.delete(group.id);
                      return next;
                    });
                  }}
                >
                  {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </button>
                {open ? <FolderOpen className="h-3.5 w-3.5 text-primary" /> : <Folder className="h-3.5 w-3.5 text-primary" />}
                {renamingId === group.id ? (
                  <input
                    autoFocus
                    className="min-w-0 flex-1 rounded bg-input/50 px-1 text-[11px] outline-none ring-1 ring-primary"
                    defaultValue={group.name}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    onBlur={(e) => {
                      if (e.target.value.trim()) store().patchGroup(group.id, { name: e.target.value.trim() });
                      setRenamingId(null);
                    }}
                  />
                ) : (
                  <span
                    className="min-w-0 flex-1 truncate font-medium"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(group.id);
                    }}
                  >
                    {group.name}
                  </span>
                )}
                <span className="text-[9.5px] text-muted-foreground/80">Group · {members.length}</span>
                <LockButton ids={ids} locked={members.every((m) => m.locked)} name="групу" />
                <button
                  type="button"
                  title={hidden ? "Показати групу" : "Сховати групу"}
                  className="px-0.5 text-muted-foreground hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    store().setHidden(targets(ids), !hidden);
                  }}
                >
                  {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
              </div>
              {open && <ul role="group">{members.map((m) => row(m, true))}</ul>}
            </li>
          );
        })}
      </ul>
      {picks.length > 0 ? <PickBar objects={picks} /> : (
        <p className="border-t border-border/20 px-2 py-1 text-[10px] text-muted-foreground/80">
          Наведи на рядок — підсвітить у сцені · Shift / ⌘ (Ctrl) — кілька рядків · двічі по назві — перейменувати (F2)
        </p>
      )}
    </div>
  );
}
