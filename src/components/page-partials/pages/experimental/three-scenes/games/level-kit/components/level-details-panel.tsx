import { isBlade, isSwordLook, ROBOT_WEAPONS, WEAPONS } from "../../../character-controller/rifle/weapons";
import { Folder, Lock, Ungroup, Unlock, Group as GroupIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Row, ScrubField, Section } from "./details-ui";
import { DummyDetails } from "./dummy-details";
import { EnemyHealthSettings } from "./enemy-health-settings";
import { masonry } from "../greenhouse/wall/fracture";
import { MathUtils } from "three";
import { groupSelection } from "../editor-runtime";
import { selectedGroup } from "../level-groups";
import type { LevelGroup, LevelObject, LevelPhysics, Vec3 } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { isShape } from "./level-object-view";
import { RockDetails, RockGroupDetails } from "../landscape/rock-details";
import { DesertDetails } from "../landscape/desert-details";
import { isHeightfield } from "../landscape/desert";
import { foundryYaw } from "../foundry-shape";
import { TYPE_ICON } from "../level-objects";
import { ENEMY_KIND_LIST, ENEMY_KINDS, ENEMY_WEAPONS, enemyKindOf, type EnemyKind } from "../enemies/enemy-kinds";

const AXIS = [
  { key: "X", color: "bg-red-500" },
  { key: "Y", color: "bg-green-500" },
  { key: "Z", color: "bg-blue-500" },
] as const;

function Vec3Row({
  label,
  value,
  step,
  toDisplay = (v) => v,
  fromDisplay = (v) => v,
  onChange,
  extra,
}: {
  label: string;
  value: Vec3;
  step: number;
  toDisplay?: (v: number) => number;
  fromDisplay?: (v: number) => number;
  onChange: (axis: number, value: number) => void;
  extra?: ReactNode;
}) {
  return (
    <Row label={label}>
      {AXIS.map((axis, i) => (
        <ScrubField
          key={axis.key}
          label={axis.key}
          labelClass={axis.color}
          value={toDisplay(value[i])}
          step={step}
          onChange={(v) => onChange(i, fromDisplay(v))}
        />
      ))}
      {extra}
    </Row>
  );
}

function SingleDetails({ object }: { object: LevelObject }) {
  const patchObject = useLevelEditorStore((s) => s.patchObject);
  const [scaleLocked, setScaleLocked] = useState(false);
  const key = (field: string) => `${object.id}:${field}`;

  const setAxis = (field: "position" | "rotation" | "scale", axis: number, v: number) => {
    const next = [...object[field]] as Vec3;
    if (field === "scale") {
      v = Math.max(0.01, v);
      if (scaleLocked) {
        const ratio = v / (object.scale[axis] || 1);
        next.forEach((s, i) => (next[i] = Math.max(0.01, s * ratio)));
      }
    }
    next[axis] = v;
    patchObject(object.id, { [field]: next }, key(field));
  };

  const isMarker = object.type === "playerStart" || object.type === "pointLight" || object.type === "enemy" || object.type === "foundry" || object.type === "banner" || object.type === "weaponRack";

  return (
    <>
      <Section title="Об'єкт">
        <div className="flex items-center gap-2">
          <span className="text-base" style={{ color: object.color ?? "#94a3b8" }}>
            {TYPE_ICON[object.type]}
          </span>
          <input
            className="min-w-0 flex-1 rounded bg-input/30 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-primary/60"
            value={object.name ?? ""}
            placeholder={object.type}
            onChange={(e) => patchObject(object.id, { name: e.target.value }, key("name"))}
          />
        </div>
      </Section>

      <Section title="Transform">
        <Vec3Row
          label="Location"
          value={object.position}
          step={0.05}
          onChange={(axis, v) => setAxis("position", axis, v)}
        />
        {/* deformable layers are axis aligned */}
        {object.type === "foundry" ? <Row label="Поворот Y">
          <ScrubField label="Y" labelClass="bg-green-700" value={Math.round(MathUtils.radToDeg(foundryYaw(object.rotation)))}
            step={1} onChange={n => patchObject(object.id, { rotation: [0, MathUtils.degToRad(n), 0] }, key("rotation"))} />
        </Row> : object.type !== "deformable" && (
          <Vec3Row
            label="Rotation"
            value={object.rotation}
            step={1}
            toDisplay={(r) => Math.round(MathUtils.radToDeg(r) * 100) / 100}
            fromDisplay={(d) => MathUtils.degToRad(d)}
            onChange={(axis, v) => setAxis("rotation", axis, v)}
          />
        )}
        {(!isMarker || object.type === "banner") && (
          <Vec3Row
            label={isHeightfield(object) ? "Розмір, м" : "Scale"}
            value={object.scale}
            step={0.05}
            onChange={(axis, v) => setAxis("scale", axis, v)}
            extra={
              <button
                type="button"
                title="Пропорційний масштаб"
                className={`shrink-0 rounded p-1 ${scaleLocked ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setScaleLocked((v) => !v)}
              >
                {scaleLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              </button>
            }
          />
        )}
      </Section>

      {object.type === "rocks" && <RockDetails object={object} />}
      {isHeightfield(object) && <DesertDetails object={object} />}
      {object.type === "beacon" && <Section title="Запис експедиції">
        <textarea aria-label="Запис експедиції" rows={4} className="w-full rounded bg-foreground/5 p-2 text-xs"
          value={object.note ?? ""} onChange={e => patchObject(object.id, { note: e.target.value }, key("note"))} />
      </Section>}

      {object.type === "foundry" && <Section title="Фабрика роботів">
        <Row label="Хвиля, с"><ScrubField label="с" labelClass="bg-amber-600" value={object.waveSeconds ?? 4} step={0.5}
          onChange={n => patchObject(object.id, { waveSeconds: MathUtils.clamp(n, 1, 60) }, key("waveSeconds"))} /></Row>
        <Row label="Ліміт живих"><ScrubField label="шт" labelClass="bg-red-700" value={object.robotLimit ?? 12} step={1}
          onChange={n => patchObject(object.id, { robotLimit: MathUtils.clamp(Math.round(n), 1, 24) }, key("robotLimit"))} /></Row>
        <Row label="Прапори"><input type="checkbox" checked={object.banners !== false}
          onChange={e => patchObject(object.id, { banners: e.target.checked }, key("banners"))} /></Row>
        <p className="text-xs text-muted-foreground">По 3 роботи за хвилю. Поворот Y задає напрямок виходу. Залиш вільний майданчик перед воротами.</p>
      </Section>}
      {object.type !== "playerStart" && object.type !== "foundry" && object.type !== "banner" && object.type !== "weaponRack" && object.type !== "landmark" && object.type !== "rocks" && object.type !== "beacon" && (
        <Section title={object.type === "pointLight" ? "Light" : "Rendering"}>
          {object.type !== "glb" && (
            <Row label="Color">
              <input
                type="color"
                className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                value={object.color ?? "#ffffff"}
                onChange={(e) => patchObject(object.id, { color: e.target.value }, key("color"))}
              />
              <span className="font-mono text-[10px] text-muted-foreground">{object.color}</span>
            </Row>
          )}
          {isShape(object) && (
            <Row label="Grid">
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground/85">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 cursor-pointer accent-primary"
                  checked={object.gridTexture !== false}
                  onChange={(e) => patchObject(object.id, { gridTexture: e.target.checked })}
                />
                Сітка-текстура (1 м, як в Unreal)
              </label>
            </Row>
          )}
          {canCrumble(object) && (
            <Row label="Бетон">
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground/85" title="Кулі відколюють бетон у Play">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 cursor-pointer accent-primary"
                  checked={masonry(object)}
                  onChange={(e) => patchObject(object.id, { breakable: e.target.checked })}
                />
                Кришиться від куль
              </label>
            </Row>
          )}
          {object.type === "pointLight" && (
            <>
              <Row label="Intensity">
                <ScrubField
                  label="⚡"
                  labelClass="bg-amber-500"
                  value={object.intensity ?? 8}
                  step={0.25}
                  onChange={(v) => patchObject(object.id, { intensity: Math.max(0, v) }, key("intensity"))}
                />
              </Row>
              <Row label="Radius">
                <ScrubField
                  label="r"
                  labelClass="bg-amber-700"
                  value={object.distance ?? 12}
                  step={0.25}
                  onChange={(v) => patchObject(object.id, { distance: Math.max(0.5, v) }, key("distance"))}
                />
              </Row>
              <Row label="Ореол">
                <ScrubField
                  label="⌀"
                  labelClass="bg-red-700"
                  value={object.halo ?? 0}
                  step={0.1}
                  onChange={(v) => patchObject(object.id, { halo: v > 0 ? v : undefined }, key("halo"))}
                />
              </Row>
            </>
          )}
          {(object.landmark === "spruce" || object.landmark === "cliff" || object.landmark === "lamp") && (
            <Row label={object.landmark === "spruce" ? "Дерево" : "Форма"}>
              <ScrubField
                label="#"
                labelClass="bg-emerald-700"
                value={(object.variant ?? 0) + 1}
                step={1}
                onChange={(v) => patchObject(object.id, { variant: Math.max(0, Math.min(2, Math.round(v) - 1)) }, key("variant"))}
              />
            </Row>
          )}
          {isShape(object) && (
            <Row label="Іржа">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 cursor-pointer accent-primary"
                checked={object.finish === "rust"}
                onChange={(e) => patchObject(object.id, { finish: e.target.checked ? "rust" : undefined }, key("finish"))}
              />
            </Row>
          )}
          {object.type === "stairs" && (
            <Row label="Steps">
              <ScrubField
                label="#"
                labelClass="bg-orange-600"
                value={object.steps ?? 8}
                step={1}
                onChange={(v) =>
                  patchObject(object.id, { steps: Math.max(2, Math.min(40, Math.round(v))) }, key("steps"))
                }
              />
            </Row>
          )}
          {object.type === "deformable" && (
            <>
              <Row label="Surface">
                <div className="flex gap-1">
                  {(["snow", "sand"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        (object.surface ?? "snow") === kind
                          ? "bg-primary text-primary-foreground"
                          : "bg-foreground/10 text-foreground/80 hover:bg-foreground/20"
                      }`}
                      onClick={() =>
                        patchObject(object.id, { surface: kind, color: kind === "sand" ? "#dcbb84" : "#f4f7fb" })
                      }
                    >
                      {kind === "snow" ? "Сніг" : "Пісок"}
                    </button>
                  ))}
                </div>
              </Row>
              <p className="text-[10px] leading-snug text-muted-foreground">
                Scale X/Z — площа, Scale Y — глибина шару. Персонаж і фізичні об'єкти лишають сліди (WebGPU).
              </p>
            </>
          )}
          {object.type === "glb" && (
            <p className="truncate font-mono text-[10px] text-muted-foreground" title={object.asset}>
              {object.asset}
            </p>
          )}
        </Section>
      )}

      {!isMarker && object.type !== "landmark" && object.type !== "deformable" && !isHeightfield(object) && object.type !== "rocks" && object.type !== "beacon" && (
        <Section title="Physics">
          <PhysicsPicker
            value={object.physics}
            onChange={(physics) => patchObject(object.id, { physics })}
          />
        </Section>
      )}
    </>
  );
}

/** Selected group: its pivot transform moves all members (like the gizmo). */
function GroupDetails({ group, count }: { group: LevelGroup; count: number }) {
  const patchGroup = useLevelEditorStore((s) => s.patchGroup);
  const setGroupTransform = useLevelEditorStore((s) => s.setGroupTransform);
  const ungroupSelected = useLevelEditorStore((s) => s.ungroupSelected);
  const [scaleLocked, setScaleLocked] = useState(true);
  const key = (field: string) => `group:${group.id}:${field}`;

  const setAxis = (field: "position" | "rotation" | "scale", axis: number, v: number) => {
    const next = [...group[field]] as Vec3;
    if (field === "scale") {
      v = Math.max(0.01, v);
      if (scaleLocked) {
        const ratio = v / (group.scale[axis] || 1);
        next.forEach((s, i) => (next[i] = Math.max(0.01, s * ratio)));
      }
    }
    next[axis] = v;
    const { position, rotation, scale } = group;
    setGroupTransform(group.id, { position, rotation, scale, [field]: next }, key(field));
  };

  return (
    <>
      <Section title="Група">
        <div className="flex items-center gap-2">
          <Folder className="h-4 w-4 shrink-0 text-primary" />
          <input
            className="min-w-0 flex-1 rounded bg-input/30 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-primary/60"
            value={group.name}
            onChange={(e) => patchGroup(group.id, { name: e.target.value }, key("name"))}
          />
          <span className="shrink-0 text-[10px] text-muted-foreground">{count} об'єкт.</span>
        </div>
        <button
          type="button"
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded bg-foreground/5 px-2 py-1 text-[11px] text-foreground/85 hover:bg-foreground/10"
          onClick={ungroupSelected}
        >
          <Ungroup className="h-3.5 w-3.5" /> Розгрупувати (Shift+G)
        </button>
        <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
          Клік по об'єкту групи у вікні — вибрати його окремо, по іншому місці — знову всю групу.
        </p>
      </Section>

      <Section title="Transform групи">
        <Vec3Row
          label="Location"
          value={group.position}
          step={0.05}
          onChange={(axis, v) => setAxis("position", axis, v)}
        />
        <Vec3Row
          label="Rotation"
          value={group.rotation}
          step={1}
          toDisplay={(r) => Math.round(MathUtils.radToDeg(r) * 100) / 100}
          fromDisplay={(d) => MathUtils.degToRad(d)}
          onChange={(axis, v) => setAxis("rotation", axis, v)}
        />
        <Vec3Row
          label="Scale"
          value={group.scale}
          step={0.05}
          onChange={(axis, v) => setAxis("scale", axis, v)}
          extra={
            <button
              type="button"
              title="Пропорційний масштаб"
              className={`shrink-0 rounded p-1 ${scaleLocked ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setScaleLocked((v) => !v)}
            >
              {scaleLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            </button>
          }
        />
      </Section>
    </>
  );
}

function PhysicsPicker({ value, onChange }: { value: LevelPhysics; onChange: (v: LevelPhysics) => void }) {
  const options: [LevelPhysics, string][] = [
    ["static", "Static"],
    ["dynamic", "Simulate"],
    ["none", "No collision"],
  ];
  return (
    <div className="flex gap-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`flex-1 rounded px-2 py-1 text-[11px] ${
            value === v ? "bg-primary text-primary-foreground" : "bg-foreground/5 text-foreground/70 hover:bg-foreground/10"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const isDummy = (o: LevelObject) => o.type === "enemy" && enemyKindOf(o) === "dummy";
/** The greenhouse picks its own breakable walls. */
const canCrumble = (o: LevelObject) => o.type === "box" && o.physics === "static" && !o.id.startsWith("gh9-");

const NOTE = "mt-2 text-[11px] leading-relaxed text-muted-foreground";

function EnemyKindDetails({ object }: { object: LevelObject }) {
  const patchSelected = useLevelEditorStore((s) => s.patchSelected);
  const info = ENEMY_KINDS[enemyKindOf(object)];
  return (
    <Section title="Тип ворога">
      <select
        aria-label="Тип ворога"
        className="w-full rounded border border-border/30 bg-background p-1.5 text-xs"
        value={enemyKindOf(object)}
        onChange={e => {
          const enemyKind = e.target.value as EnemyKind;
          const { name } = object;
          // Keep a name the author typed. Replace a default one.
          const rename = !name || ENEMY_KIND_LIST.some(kind => ENEMY_KINDS[kind].name === name);
          patchSelected({ enemyKind, weapon: undefined, name: rename ? ENEMY_KINDS[enemyKind].name : name });
        }}
      >
        {ENEMY_KIND_LIST.map(kind => <option key={kind} value={kind}>{ENEMY_KINDS[kind].option}</option>)}
      </select>
      {info.hint && !(info.armed && object.weapon) && <p className={NOTE}>{info.hint}</p>}
    </Section>
  );
}

/** PlayerStart picks the starting weapon; an armed enemy picks what it carries. */
function WeaponDetails({ object }: { object: LevelObject }) {
  const patchSelected = useLevelEditorStore((s) => s.patchSelected);
  const player = object.type === "playerStart";
  return (
    <Section title={player ? "Стартова зброя" : "Зброя робота"}>
      <select aria-label="Озброєння" className="w-full rounded border border-border/30 bg-background p-1.5 text-xs"
        value={player && object.blade === "sword" ? object.swordLook ?? "flat" : (player && object.blade) || object.weapon || ""}
        onChange={e => {
          const weapon = e.target.value;
          patchSelected(player && isSwordLook(weapon) ? { blade:"sword",swordLook:weapon,weapon:undefined }
            : player && isBlade(weapon) ? { blade:weapon,swordLook:undefined,weapon:undefined }
            : { blade:undefined,swordLook:undefined,weapon:(weapon || undefined) as LevelObject["weapon"] });
        }}>
        <option value="">{player ? "AK" : "Кігті"}</option>
        {player && <><option value="flat">Клинок</option><option value="medieval">Меч</option><option value="dual">Парні тесаки</option></>}
        {ROBOT_WEAPONS.map(weapon => <option key={weapon} value={weapon}>{WEAPONS[weapon].name}</option>)}
      </select>
      {!player && object.weapon && (
        <p className={NOTE}>
          {ENEMY_WEAPONS[object.weapon].hint}
          {" "}Після перемоги підійди й натисни E, щоб обміняти зброю.
        </p>
      )}
    </Section>
  );
}

export function LevelDetailsPanel() {
  const objects = useLevelEditorStore((s) => s.level.objects);
  const selectedIds = useLevelEditorStore((s) => s.selectedIds);
  const patchSelected = useLevelEditorStore((s) => s.patchSelected);
  const level = useLevelEditorStore((s) => s.level);
  const locked = useLevelEditorStore((s) => s.markedIds.length);
  const selected = objects.filter((o) => selectedIds.includes(o.id));
  const group = selectedGroup(level, selectedIds);

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected.length === 0 && locked > 0 && (
          <p className="px-3 py-4 text-[11px] leading-relaxed text-muted-foreground">
            {locked === 1 ? "Об'єкт заблоковано." : `Заблоковано: ${locked}.`} Натисніть «Розблокувати» під списком, щоб редагувати.
          </p>
        )}
        {selected.length === 0 && !locked && (
          <p className="px-3 py-4 text-[11px] leading-relaxed text-muted-foreground">
            Виберіть об'єкт у вікні перегляду або в Outliner.
            <br />
            Перетягніть щось із Content Browser унизу, щоб додати.
          </p>
        )}
        {selected.length === 1 && selected[0].type === "enemy" && <EnemyKindDetails object={selected[0]} />}
        {selected.length === 1 && (selected[0].type === "playerStart" || selected[0].type === "enemy" && ENEMY_KINDS[enemyKindOf(selected[0])].armed) && (
          <WeaponDetails object={selected[0]} />
        )}
        {selected.length > 0 && selected.every((o) => (o.type === "enemy" && !isDummy(o)) || o.type === "foundry") && <EnemyHealthSettings />}
        {selected.length > 0 && selected.every(isDummy) && <DummyDetails objects={selected} />}
        {selected.length === 1 && <SingleDetails key={selected[0].id} object={selected[0]} />}
        {selected.length > 1 && (
          <>
            {group ? (
              <GroupDetails key={group.id} group={group} count={selected.length} />
            ) : (
              <Section title={`Вибрано: ${selected.length}`}>
                <p className="text-[11px] text-muted-foreground">
                  Гізмо рухає/обертає/масштабує всі разом. Ctrl+D — дублювати, End — на підлогу.
                </p>
                <button
                  type="button"
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded bg-primary px-2 py-1 text-[11px] text-primary-foreground hover:bg-primary/85"
                  onClick={groupSelection}
                >
                  <GroupIcon className="h-3.5 w-3.5" /> Згрупувати (Ctrl+G)
                </button>
              </Section>
            )}
            {selected.every(o => o.type === "rocks") ? <RockGroupDetails selected={selected} /> : <>
            <Section title="Rendering">
              <Row label="Color">
                <input
                  type="color"
                  className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                  value={selected[0].color ?? "#ffffff"}
                  onChange={(e) => patchSelected({ color: e.target.value }, "multi-color")}
                />
              </Row>
              {selected.some(isShape) && (
                <Row label="Grid">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground/85">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 cursor-pointer accent-primary"
                      checked={selected.filter(isShape).every((o) => o.gridTexture !== false)}
                      onChange={(e) => patchSelected({ gridTexture: e.target.checked })}
                    />
                    Сітка-текстура
                  </label>
                </Row>
              )}
              {selected.some(canCrumble) && (
                <Row label="Бетон">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground/85" title="Кулі відколюють бетон у Play">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 cursor-pointer accent-primary"
                      checked={selected.filter(canCrumble).every(masonry)}
                      onChange={(e) => patchSelected({ breakable: e.target.checked })}
                    />
                    Кришиться від куль
                  </label>
                </Row>
              )}
            </Section>
            <Section title="Physics">
              <PhysicsPicker value={selected[0].physics} onChange={(physics) => patchSelected({ physics })} />
            </Section>
            </>}
          </>
        )}
      </div>
    </div>
  );
}
