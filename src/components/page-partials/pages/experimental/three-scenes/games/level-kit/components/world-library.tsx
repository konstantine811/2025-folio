import { addAfterEffect } from "@react-three/fiber";
import {
  ArrowUpRight, Bot, Boxes, Check, Copy, Download, Factory, MoonStar, MountainSnow, Warehouse,
  Mountain, Orbit, Power, Save, Snowflake, Sprout, Sunset, Swords, Trash2, X, Zap,
  BrickWall, Fence, Wind,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editorRuntime, saveCameraPose } from "../editor-runtime";
import { downloadWorld } from "../level-storage";
import { heroes, type LevelHero } from "../level.types";
import { useLevelEditorStore } from "../use-level-editor-store";
import { fromTemplate, openingCamera, templates, type TemplateId } from "../world-templates";
import { readWorlds, removeWorld, saveWorld, worldPath, type World } from "../worlds";
import { onVaultChange } from "../level-vault";
import "./world-library.css";

const icons = { parkour: Fence, greenhouse: Sprout, industrial: Warehouse, glacier: MountainSnow, redwall: BrickWall, winter: Snowflake, basalt: MoonStar, arah: Orbit, rocks: Mountain, foundry: Factory,
  flow: Wind, viter: Sunset, robot: Bot, stalker: Zap, weapons: Swords, blank: Boxes };
const store = useLevelEditorStore.getState;

function library() {
  const saved = readWorlds().sort((a, b) => b.level.updatedAt.localeCompare(a.level.updatedAt));
  const connected = new Map(readWorlds(true).map(world => [world.level.id, world]));
  return { saved, connected };
}

// Read the viewport immediately after the renderer presents it. No permanent
// readback buffer, full-size screenshot or editor grid in the portal texture.
function useCover() {
  const [cover, setCover] = useState<string>();
  const [capturing, setCapturing] = useState(true);
  useLayoutEffect(() => {
    const gameView = store().gameView;
    if (!gameView) store().toggleGameView();
    let attempts = 0;
    let done = false;
    const restore = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timeout);
      stop();
      if (!gameView && store().gameView) store().toggleGameView();
      setCapturing(false);
    };
    // A slow GPU may still be compiling the terrain. Enable the actions
    // while we wait for the first complete frame instead of discarding it.
    const timeout = window.setTimeout(() => setCapturing(false), 3500);
    const stop = addAfterEffect(() => {
      const canvas = editorRuntime.canvas;
      if (!canvas?.width || !canvas.height) return;
      if (++attempts > 16) return restore();
      try {
        const thumb = document.createElement("canvas");
        thumb.width = 640;
        thumb.height = 360;
        const ctx = thumb.getContext("2d")!;
        const scale = Math.max(640 / canvas.width, 360 / canvas.height);
        const w = scale * canvas.width, h = scale * canvas.height;
        ctx.drawImage(canvas, (640 - w) / 2, (360 - h) / 2, w, h);
        // Suspense can still be loading a newly opened world.
        if (!ctx.getImageData(320, 180, 1, 1).data[3]) return;
        setCover(thumb.toDataURL("image/jpeg", .77));
      } catch { /* A browser may disallow canvas capture. Use the default cover. */ }
      restore();
    });
    return restore;
  }, []);
  return { cover, capturing };
}

export function WorldLibrary({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const level = useLevelEditorStore(s => s.level);
  const hero = level.hero ?? "hub";
  const [{ saved, connected }, setLibrary] = useState(library);
  const [notice, report] = useState("");
  const [error, fail] = useState("");
  const { cover, capturing } = useCover();
  const live = connected.get(level.id);
  const current = saved.find(w => w.level.id === level.id);
  const name = level.name.trim();
  const image = cover ?? current?.cover ?? live?.cover;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const stop = onVaultChange(() => setLibrary(library()));
    return () => { el.close(); stop(); };
  }, []);
  async function run(task: () => void | Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    fail("");
    report("");
    try {
      await task();
      setLibrary(library());
    } catch (e) {
      const { name = "", message = String(e) } = e as Partial<Error>;
      if (message !== "invalid-world") console.error(e);
      fail(message === "invalid-world" ? "Перевір назву, точку старту й моделі рівня."
        : name === "QuotaExceededError" ? "У браузері закінчилося місце. Збережи рівень у файл (Save JSON) і видали непотрібні світи."
        : "Не вийшло: " + message + ". Рівень лишився відкритим, збережи його у файл (Save JSON).");
    } finally { busy.current = false; }
  }
  function snapshot(): World {
    const { yaw, pitch, position } = editorRuntime.pose;
    return {
      level: { ...level, name: name || "Без назви", hero, updatedAt: new Date().toISOString() },
      cover: image,
      camera: { position: position.toArray(), yaw, pitch },
    };
  }
  async function open(world: World) {
    await saveWorld(snapshot());
    const camera = world.camera ?? openingCamera(world.level);
    store().setLevel(structuredClone(world.level));
    editorRuntime.focusTo = null;
    editorRuntime.pose.position.fromArray(camera.position);
    editorRuntime.pose.yaw = camera.yaw;
    editorRuntime.pose.pitch = camera.pitch;
    try { saveCameraPose(); } catch { /* The level itself is already saved. */ }
    close();
  }
  async function save(connect = false) {
    const world = snapshot();
    await saveWorld(world);
    if (connect) await saveWorld(world, true);
    report(connect ? "Версію для порталу збережено." : "Збережено в «Мої світи».");
  }
  return <dialog ref={dialog} className="kit-library" aria-labelledby="kit-library-title" data-lenis-prevent
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="kit-library-inner">
      <header>
        <h2 id="kit-library-title"><Orbit /> Світи</h2>
        <button type="button" aria-label="Закрити" onClick={close}><X /></button>
      </header>
      <div className="kit-library-body">
        <section>
          <h3>Поточний рівень</h3>
          <div className="kit-cover">
            {image ? <img src={image} alt="Кадр із редактора" /> : capturing ? "Готую обкладинку…" : "Стандартна обкладинка"}
            <span>Об’єкти · {level.objects.length}</span>
          </div>
          <label>Назва світу<input type="text" value={level.name} maxLength={64} placeholder="Назва світу"
            onChange={e => { store().setLevelName(e.target.value); report(""); }} /></label>
          <label>Герой<select value={hero} onChange={e => { store().setCharacter(e.target.value as LevelHero); report(""); }}>
            {Object.entries(heroes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <div className="kit-actions">
            <button disabled={!name} onClick={() => run(() => save())}><Save /> Зберегти</button>
            <button disabled={!name} onClick={() => run(() => open({ ...snapshot(), level: {
              ...level, name: name + " · копія", id: crypto.randomUUID() } }))}><Copy /> Створити копію</button>
          </div>
          <div className="kit-portal">
            <h3>Портал OBRII {live && <span><Check /> Підключено</span>}</h3>
            <p>У цьому браузері портал відкриває останню підключену версію. Зміни в чернетці залишаються в редакторі.</p>
            <div className="kit-actions">
              <button className="kit-connect" disabled={!name || capturing} onClick={() => run(() => save(true))}>
                <Orbit /> {live ? "Оновити в OBRII" : "Підключити до OBRII"}
              </button>
              {live && <button aria-label="Від’єднати від OBRII" title="Від’єднати від OBRII" onClick={() => run(async () => {
                await removeWorld(level.id, true);
                report("Локальну версію від’єднано. Рівень збережено.");
              })}><Power /></button>}
            </div>
            {live && <div className="kit-actions kit-links">
              <a target="_blank" rel="noopener" href={worldPath(level.id)}>Перевірити світ <ArrowUpRight /></a>
              <a target="_blank" rel="noopener" href="/three-obrii">На корабель <ArrowUpRight /></a>
            </div>}
            <details>
              <summary>Для всіх гравців</summary>
              <p>Поклади файл у <code>src/worlds/</code> і збери сайт. Для оновлення заміни попередній файл.</p>
              <button disabled={!name || capturing} onClick={() => run(() => downloadWorld(snapshot()))}><Download /> Експорт для сайту</button>
            </details>
          </div>
          <p role="status" data-error={!!error}>{error || notice}</p>
        </section>
        <section>
          <h3>Мої світи <span>{saved.length}</span></h3>
          <p>Перед переходом в інший світ поточний рівень збережеться в цьому браузері.</p>
          {!!saved.length && <div className="kit-shelf">
            {saved.map(world => {
              const { id, name, hero } = world.level;
              const active = level.id === id;
              return <div className="kit-saved" key={id}>
                <button disabled={active} aria-current={active} onClick={() => run(() => open(world))}>
                  {world.cover ? <img src={world.cover} alt="" /> : <Boxes />}
                  <span><b>{name}</b><small>{active ? "Відкрито" : heroes[hero ?? "hub"]}{connected.has(id) && " · OBRII"}</small></span>
                </button>
                {!active && !connected.has(id) && <button aria-label={"Видалити " + name} onClick={() => {
                  if (window.confirm("Видалити «" + name + "» з цього браузера?")) run(() => removeWorld(id));
                }}><Trash2 /></button>}
              </div>;
            })}
          </div>}
          <h3>Створити зі зразка</h3>
          <p>Кожен зразок відкривається як окремий рівень. Освітлення й погода змінюються в World Settings.</p>
          <div className="kit-templates">
            {(Object.keys(templates) as TemplateId[]).map(id => {
              const Icon = icons[id];
              const startHero = id === "viter" || id === "flow" ? "viter" : hero;
              return <button key={id} data-template={id} onClick={() => run(() => open({ level: fromTemplate(id, startHero) }))}>
                <Icon /><span><b>{templates[id][0]}</b><small>{templates[id][1]}</small></span>
              </button>;
            })}
          </div>
        </section>
      </div>
    </div>
  </dialog>;
}
