import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { focusSelection } from "../editor-runtime";
import type { LevelObjectType } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";

export const TYPE_ICON: Record<LevelObjectType, string> = {
  box: "◼",
  cylinder: "⬤",
  sphere: "●",
  ramp: "◢",
  stairs: "▟",
  pointLight: "✦",
  glb: "▲",
  playerStart: "⚑",
};

const TYPE_LABEL: Record<LevelObjectType, string> = {
  box: "StaticMesh",
  cylinder: "StaticMesh",
  sphere: "StaticMesh",
  ramp: "StaticMesh",
  stairs: "StaticMesh",
  pointLight: "PointLight",
  glb: "Model",
  playerStart: "PlayerStart",
};

export function LevelSceneOutliner() {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const [filter, setFilter] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  /* F2 — rename selected (Unreal) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "F2") {
        const id = useLevelEditorStore.getState().selectedIds[0];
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
    const id = selectedIds[selectedIds.length - 1];
    if (!id) return;
    listRef.current
      ?.querySelector(`[data-id="${id}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedIds]);

  const q = filter.trim().toLowerCase();
  const rows = objects.filter((o) => !q || (o.name ?? o.type).toLowerCase().includes(q));
  const store = useLevelEditorStore.getState;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-white/10 px-2 py-1.5">
        <span className="text-[10px] font-semibold tracking-wide text-white/60 uppercase">Outliner</span>
        <input
          className="min-w-0 flex-1 rounded bg-white/5 px-2 py-0.5 text-[11px] outline-none focus:ring-1 focus:ring-sky-500/60"
          placeholder="Пошук…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="text-[10px] text-white/40">{objects.length}</span>
      </div>

      <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1" role="tree">
        {rows.map((object) => {
          const selected = selectedIds.includes(object.id);
          const label = object.name?.trim() || TYPE_LABEL[object.type];
          return (
            <li
              key={object.id}
              data-id={object.id}
              role="treeitem"
              aria-selected={selected}
              className={`group flex cursor-default items-center gap-1.5 px-2 py-[3px] select-none ${
                selected ? "bg-sky-700/70 text-white" : "text-white/80 hover:bg-white/8"
              } ${object.hidden ? "opacity-45" : ""}`}
              onClick={(e) => store().select(object.id, e.shiftKey || e.ctrlKey || e.metaKey)}
              onDoubleClick={() => {
                store().select(object.id);
                focusSelection();
              }}
            >
              <span
                className="w-4 text-center text-[11px]"
                style={{ color: object.color ?? "#94a3b8" }}
                aria-hidden
              >
                {TYPE_ICON[object.type]}
              </span>
              {renamingId === object.id ? (
                <input
                  autoFocus
                  className="min-w-0 flex-1 rounded bg-black/50 px-1 text-[11px] outline-none ring-1 ring-sky-500"
                  defaultValue={object.name ?? ""}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  onBlur={(e) => {
                    store().patchObject(object.id, { name: e.target.value });
                    setRenamingId(null);
                  }}
                />
              ) : (
                <span className="min-w-0 flex-1 truncate" onDoubleClick={(e) => { e.stopPropagation(); setRenamingId(object.id); }}>
                  {label}
                </span>
              )}
              <span className="text-[9.5px] text-white/35">{TYPE_LABEL[object.type]}</span>
              <button
                type="button"
                title={object.hidden ? "Показати" : "Сховати (H)"}
                className="px-0.5 text-white/40 hover:text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  store().patchObject(object.id, { hidden: !object.hidden });
                }}
              >
                {object.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-white/10 px-2 py-1 text-[10px] text-white/35">
        Подвійний клік по назві — перейменувати (F2) · по рядку — фокус
      </p>
    </div>
  );
}
