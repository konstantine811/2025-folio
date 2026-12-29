import { use, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Bone, Check, Crosshair, Eye, EyeOff, Flashlight, Hand, LoaderCircle, MousePointer2,
  Move, Redo2, RotateCw, Save, Scan, SlidersHorizontal, Undo2,
} from "lucide-react";
import { Divider, EditorTab, EditorToolbar, Kbd, Splitter, ToolButton } from "../three-scenes/games/level-kit/components/editor-ui";
import { clampLayout, TOOLBAR_HEIGHT, useEditorLayout } from "../three-scenes/games/level-kit/components/editor-layout";
import { useHeaderSizeStore } from "@/storage/headerSizeStore";
import { useThemeStore } from "@/storage/themeStore";
import {
  GRIP, ZERO, insertKey, isProp, keyAt, setTrack, type Offset, type OffsetKey, type PoseId,
  type PoseLibrary, type PoseTrack, type Triple,
} from "../three-scenes/character-controller/character-animation/pose-corrections";
import {
  draftReady, useLevelEditorStore, selectedHero,
} from "../three-scenes/games/level-kit/use-level-editor-store";
import { heroRig, type LevelHero } from "../three-scenes/games/level-kit/level.types";
import { usePoseSync } from "../three-scenes/games/level-kit/use-pose-sync";
import { useLevelSfx } from "../three-scenes/games/level-kit/audio/use-level-sfx";
import type { Transport } from "./StudioViewport";
import { boneLabel, canAim, gearOf, isFinger, poseChoices, resetFingers, sideOf, type EditMode, type Focus, type Gear } from "./level-poses";
import LevelPoseViewport from "./LevelPoseViewport";
import PoseInspector from "./PoseInspector";
import PoseTimeline from "./PoseTimeline";
import KimodoPanel from "./KimodoPanel";
import { isMotionId, type GeneratedMotion } from "../three-scenes/character-controller/character-animation/generated-motion";
import "./level-pose-studio.css";

const EMPTY = {};
const emptyTrack: PoseTrack = { keys: [] };
const targets: [Focus, string][] = [["body", "Увесь зріст"], ["upper", "Хват"], ["right", "Права кисть"], ["left", "Ліва кисть"]];
const store = useLevelEditorStore.getState;

type Props = { onLevel: () => void; onAdvanced?: () => void };
type Snapshot = { poses: PoseLibrary; character: LevelHero; pose: PoseId; selected: string; time: number; keyed: boolean; mode: EditMode };

export default function LevelPoseStudio(props: Props) {
  use(draftReady);
  const levelId = useLevelEditorStore(s => s.level.id);
  return <PoseWorkspace key={levelId} {...props} />;
}

function PoseWorkspace({ onLevel, onAdvanced }: Props) {
  const header = useHeaderSizeStore(s => s.size);
  const colorScheme = useThemeStore(s => s.selectedTheme);
  const layout = useEditorLayout();
  const stage = useRef<HTMLElement>(null);
  const dragStart = useRef(0);
  const hero = useLevelEditorStore(selectedHero);
  const character = heroRig(hero);
  const level = useLevelEditorStore(s => s.level);
  const saved: PoseLibrary = level.poses ?? EMPTY;
  const [draft, setDraft] = useState<PoseLibrary | null>(null);
  const poses = draft ?? saved;
  const dirty = poses !== saved;
  usePoseSync(!!onAdvanced, dirty);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const last = useRef({ id: "", at: 0 });
  const [currentPose, setPose] = useState<PoseId>(() => store().studioPose);
  const clips = poses.motions?.[character] ?? [];
  const motion = clips.find(clip => clip.id === currentPose);
  const pose = isMotionId(currentPose) && !motion ? "free.idle"
    : character === "hub" && currentPose.endsWith(".walk") ? currentPose.replace(".walk", ".run") as PoseId : currentPose;
  const [bone, setSelected] = useState(motion ? "hips" : "righthand");
  const pilot = character === "obrii";
  // Another studio tab may have changed the active character.
  const selected = pilot ? bone.replace("finger", "hand") : bone.replace(/hand(?=middle|ring|pinky)/, "finger");
  const [mode, setMode] = useState<EditMode>("rotation");
  const [keyed, setKeyed] = useState(false);
  const [focus, setFocus] = useState<{view: Focus}>({ view: motion ? "body" : "upper" });
  const [original, setOriginal] = useState(false);
  const [showFingers, setShowFingers] = useState(true);
  const handView = focus.view === "right" || focus.view === "left";
  const fingers = handView && showFingers && !original;
  const [gripLimited, setGripLimited] = useState(false);
  const [pitch, setPitch] = useState(0);
  const [panel, setPanel] = useState<"library" | "inspector">("library");
  const [visible, setVisible] = useState(true);
  const [trial, setTrial] = useState<Gear | null>(null);
  const [skeleton, setSkeleton] = useState(false);
  const [gizmo, setGizmo] = useState(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>();
  const transport = useRef<Transport>({ time: 0, playing: false, speed: 1 });
  const gear = gearOf(pose);
  const attachment = trial ?? gear;
  const audible = attachment === "rifle" && (pose === "rifle.fire" || pose === "rifle.reload");
  const sound = useLevelSfx(audible ? "preview" : null);
  const item = gear === "free" ? "" : gear === "rifle" ? "AK" : "Ліхтарик";
  const choices = poseChoices(character, gear);
  const walks = choices.filter(c => c.id.startsWith("rifle.aimWalk"));
  const walking = pose.startsWith("rifle.aimWalk");
  const actions = choices.filter(c => !c.id.startsWith("rifle.aimWalk") || c.id === "rifle.aimWalk");
  const edit = poses[character]?.[pose] ?? {};
  const track = edit[selected] ?? emptyTrack;
  const phase = duration ? Math.min(time / duration, 1) : 0;
  const value = keyed ? keyAt(track.keys, phase) : track.base ?? ZERO;
  const frames = Math.max(1, Math.round(duration * 30));

  function pause() {
    sound.current?.stopEffects();
    transport.current.playing = false;
    setPlaying(false);
    setTime(transport.current.time);
  }
  function seek(t: number) {
    transport.current.time = t;
    pause();
  }
  function step(sign: number) {
    seek(Math.min(frames, Math.max(0, Math.round(phase * frames) + sign)) * duration / frames);
  }
  function toggle() {
    if (!duration) return;
    if (playing) return pause();
    sound.current?.resume();
    transport.current.playing = true;
    setPlaying(true);
  }
  function changeSpeed(n: number) {
    transport.current.speed = n;
    setSpeed(n);
  }
  function choose(id: PoseId, next = hero) {
    if (id === pose && next === hero) return;
    if (next !== hero) store().setCharacter(next);
    useLevelEditorStore.setState({ studioPose: id });
    setTrial(null);
    setPose(id);
    setDuration(0);
    seek(0);
    setVisible(true);
    setOriginal(false);
    setKeyed(false);
    if ((isProp(selected) && gearOf(id) === "free") || next !== hero) setSelected(handView ? focus.view + "hand" : "righthand");
    last.current.id = "";
  }
  function chooseGear(next: Gear) {
    if (gear !== next || motion) choose(next === "rifle" ? "rifle.aimIdle" : next === "torch" ? "lit.idle" : "free.idle");
  }
  function select(name: string) {
    setPanel("inspector");
    pause();
    setSelected(name);
    if (isProp(name)) {
      setTrial(null);
      setVisible(true);
      setOriginal(false);
      if (name === GRIP) {
        setMode("shift");
        setGizmo(true);
      }
    }
    const side = sideOf(name);
    if (isFinger(name)) {
      setShowFingers(true);
      setOriginal(false);
    }
    if (side === "right" || side === "left") {
      if ((handView || isFinger(name)) && focus.view !== side) setFocus({ view: side });
    } else if (handView) setFocus({ view: side === "body" ? "body" : "upper" });
  }
  function transform(next: EditMode) {
    pause();
    setOriginal(false);
    setGizmo(true);
    setMode(next);
  }
  function focusSelected() {
    const side = sideOf(selected);
    setShowFingers(true);
    setFocus({ view: side === "body" ? "body" : side === "item" ? "upper" : side });
  }
  function snapshot(): Snapshot {
    return { poses, character: hero, pose, selected, time: transport.current.time, keyed, mode };
  }
  function commit(next: PoseLibrary, merge = "") {
    pause();
    setOriginal(false);
    setNotice(undefined);
    if (isProp(selected)) setVisible(true);
    const now = performance.now();
    const id = merge && [character, pose, selected, keyed ? phase : "base", mode, merge].join("/");
    if (!id || id !== last.current.id || now - last.current.at > 650) setHistory(prev => [...prev.slice(-79), snapshot()]);
    last.current = { id, at: now };
    setFuture([]);
    setDraft(next);
  }
  function change(next?: PoseTrack, merge = "") {
    commit(setTrack(poses, character, pose, selected, next), merge);
  }
  function previewMotion(clip: GeneratedMotion) {
    choose(clip.id);
    setFocus({ view: "body" });
    setGizmo(false);
    setSelected("hips");
    setKeyed(false);
    setTrial(null);
    setOriginal(false);
    transport.current.time = 0;
    transport.current.playing = true;
    setTime(0);
    setPlaying(true);
  }
  function createMotion(clip: GeneratedMotion) {
    let index = clips.length + 1;
    while (clips.some(c => c.name === "Kimodo " + index)) index++;
    const next = { ...clip, name: "Kimodo " + index };
    commit({ ...poses, motions: { ...poses.motions, [character]: [next, ...clips] } });
    previewMotion(next);
    setNotice({ message: "Рух додано до чернетки. Save збереже його в рівні." });
  }
  function deleteMotion() {
    if (!motion) return;
    const motions = { ...poses.motions, [character]: clips.filter(c => c !== motion) };
    const edits = { ...poses[character] };
    delete edits[motion.id];
    if (!motions[character]?.length) delete motions[character];
    const library: PoseLibrary = { ...poses, [character]: edits, motions };
    if (!Object.keys(motions).length) delete library.motions;
    if (!Object.keys(edits).length) delete library[character];
    commit(library);
    choose("free.idle");
    setNotice({ message: "Рух видалено. Ctrl/⌘ Z відновить його." });
  }
  function copyBase() {
    if (!track.base) return;
    let next = poses;
    for (const { id } of choices) {
      const previous = poses[character]?.[id]?.[selected];
      next = setTrack(next, character, id, selected, { base: track.base, keys: previous?.keys ?? [] });
    }
    commit(next);
    setNotice({ message: `Правку скопійовано · ${choices.length} кліпів` });
  }
  function adjust(offset: Offset, axis = -1) {
    const limit = (v: Triple, max: number) => v.map(n => Math.min(max, Math.max(-max, Math.round(n * 100) / 100))) as Triple;
    const next = { rotation: limit(offset.rotation, 180), shift: limit(offset.shift, 300) };
    if (keyed) change({ ...track, keys: insertKey(track.keys, { ...next, time: phase }) }, String(axis));
    else change({ ...track, base: next }, String(axis));
  }
  function addKey() {
    setKeyed(true);
    change({ ...track, keys: insertKey(track.keys, { ...keyAt(track.keys, phase), time: phase }) });
  }
  function removeKey() {
    change({ ...track, keys: track.keys.filter(k => Math.abs(k.time - phase) > 1e-6) });
  }
  function moveKey(key: OffsetKey, next: number) {
    if (track.keys.some(k => k !== key && Math.abs(k.time - next) < 1e-6)) {
      seek(key.time * duration);
      return;
    }
    change({ ...track, keys: insertKey(track.keys.filter(k => k !== key), { ...key, time: next }) });
    seek(next * duration);
  }
  function travel(redo: boolean) {
    const from = redo ? future : history;
    const next = from[from.length - 1];
    if (!next) return;
    (redo ? setHistory : setFuture)(prev => [...prev, snapshot()]);
    (redo ? setFuture : setHistory)(from.slice(0, -1));
    choose(next.pose, next.character);
    setDraft(next.poses);
    select(next.selected);
    setMode(next.mode);
    setTrial(null);
    setKeyed(next.keyed);
    seek(next.time);
    setOriginal(false);
    setNotice(undefined);
    last.current.id = "";
  }
  function save() {
    try {
      if (dirty) store().savePoses(poses).catch(() =>
        setNotice({ error: true, message: "Не вдалося зберегти. Перевірте доступ до сховища браузера." }));
      setDraft(null);
      last.current.id = "";
      setNotice({ message: "Збережено в рівні" });
      return true;
    } catch (error) {
      setNotice({ error: true, message: error instanceof Error && error.message === "level-changed"
        ? "В іншій вкладці відкрито інший рівень. Поверніть попередній рівень, щоб зберегти правки."
        : "Не вдалося зберегти. Перевірте доступ до сховища браузера." });
      return false;
    }
  }
  function leave(fn: () => void) {
    if (dirty && !save()) return;
    fn();
  }
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = window.setTimeout(() => setNotice(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.code === "KeyS") { e.preventDefault(); save(); }
        if ((e.target as HTMLElement)?.matches("textarea, input[type=text], input:not([type]), [contenteditable]")) return;
        if (e.code === "KeyZ" || e.code === "KeyY") { e.preventDefault(); travel(e.shiftKey || e.code === "KeyY"); }
        return;
      }
      if ((e.target as HTMLElement)?.matches("input:not([type=range]),select,textarea,[contenteditable]")) return;
      if (e.code === "Space") { e.preventDefault(); if (!e.repeat) toggle(); }
      if (e.code === "KeyK" && duration && !e.repeat) addKey();
      if (e.code === "KeyF") focusSelected();
      if (e.code === "Digit1") transform("shift");
      if (e.code === "Digit2") transform("rotation");
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") { e.preventDefault(); step(e.code === "ArrowLeft" ? -1 : 1); }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });

  return <main className="pose-studio bg-background text-xs text-foreground" data-panel={panel}
    data-lenis-prevent data-lenis-prevent-wheel data-lenis-prevent-touch
    style={{
      top: header, colorScheme,
      "--toolbar": TOOLBAR_HEIGHT + "px", "--inspector": layout.rightWidth + "px", "--timeline": layout.bottomHeight + "px",
    } as CSSProperties}>
    <EditorToolbar
      navigation={{ onLevel: () => leave(onLevel), beforeLabs: () => !dirty || save() }}
      onCharacter={next => choose(motion && heroRig(next) !== character ? "free.idle"
        : next === "hub" && pose.endsWith(".walk") ? pose.replace(".walk", ".run") as PoseId : pose, next)}
      onPlay={() => leave(() => { store().setMode("play", pose); onLevel(); })}
      actions={<>
        <span className="ps-status" role="status">{dirty ? "Є зміни" : <><Check />Збережено</>}</span>
        <ToolButton active={dirty} aria-label="Зберегти" onClick={save} title="Зберегти правки в рівні (Ctrl/⌘ S)">
          <Save /><span className="max-sm:hidden">Save</span>
        </ToolButton>
      </>}
    >
      <Divider />
      <ToolButton aria-label="Скасувати" title="Скасувати (Ctrl/⌘ Z)" disabled={!history.length} onClick={() => travel(false)}><Undo2 /></ToolButton>
      <ToolButton aria-label="Повторити" title="Повторити (Ctrl/⌘ Y)" disabled={!future.length} onClick={() => travel(true)}><Redo2 /></ToolButton>
      <Divider />
      <ToolButton active={gizmo && !original && mode === "shift"} title="Зсув у 3D (1)" onClick={() => transform("shift")}>
        <Move /> Move <Kbd>1</Kbd>
      </ToolButton>
      <ToolButton active={gizmo && !original && mode === "rotation"} title="Поворот у 3D (2)" onClick={() => transform("rotation")}>
        <RotateCw /> Rotate <Kbd>2</Kbd>
      </ToolButton>
      <Divider />
      <ToolButton active={skeleton} title="Показати скелет для вибору кісток" aria-label="Скелет" onClick={() => setSkeleton(!skeleton)}>
        <Bone /> Скелет
      </ToolButton>
      <ToolButton active={gizmo && !original} onClick={() => { setOriginal(false); setGizmo(!gizmo || original); }}
        title="Змінювати кістку в 3D" aria-label="3D-маніпулятор"><MousePointer2 />3D</ToolButton>
      <span className="ps-level" title={level.name}>{level.name}</span>
    </EditorToolbar>
    <div className="ps-switch">
      <EditorTab active={panel === "library"} onClick={() => setPanel("library")}>Пози та предмети</EditorTab>
      <EditorTab active={panel === "inspector"} onClick={() => setPanel("inspector")}>Кістки та ключі</EditorTab>
    </div>
    <aside className="ps-library ps-side" aria-label="Бібліотека поз">
      <KimodoPanel key={character} rig={character} clips={clips} selected={motion} onCreate={createMotion}
        onSelect={previewMotion} onDelete={deleteMotion} onRename={name => commit({ ...poses,
          motions: { ...poses.motions, [character]: clips.map(c => c === motion ? { ...c, name } : c) },
        })} />
      <div className="ps-group">
        <h2>Набір поз</h2>
        <div className="ps-equipment">
          <button aria-pressed={gear === "rifle"} onClick={() => chooseGear("rifle")}><Crosshair />AK</button>
          <button aria-pressed={gear === "torch"} onClick={() => chooseGear("torch")}><Flashlight />Ліхтарик</button>
          <button aria-pressed={gear === "free"} onClick={() => chooseGear("free")}><Hand />Без предмета</button>
        </div>
      </div>
      <div className="ps-heading"><h2>Анімації</h2><small>{choices.length}</small></div>
      <div className="ps-clips">
        {actions.map(({ id, label }, i) => {
          const walk = id === "rifle.aimWalk";
          const changed = walk ? walks.some(w => poses[character]?.[w.id]) : poses[character]?.[id];
          return <div key={id}>
            <button aria-pressed={walk ? walking : id === pose} onClick={() => choose(id)}>
              <small>{String(i + 1).padStart(2, "0")}</small>{label}{walk && <small>×{walks.length}</small>}
              {changed && <i title="Власні правки" />}
            </button>
            {walk && walking && <select aria-label="Напрямок ходьби з прицілом" value={pose} onChange={e => choose(e.target.value as PoseId)}>
              {walks.map(w => <option key={w.id} value={w.id}>
                {w.id === id ? "Вперед" : w.label.replace("Приціл · ", "")}{poses[character]?.[w.id] && " •"}
              </option>)}
            </select>}
          </div>;
        })}
      </div>
      <div className="ps-try ps-group">
        <div className="ps-heading">
          <h2>Предмет у руці</h2>
          {attachment !== "free" && <button aria-label={visible ? "Сховати предмет" : "Показати предмет"} title={visible ? "Сховати предмет" : "Показати предмет"}
            onClick={() => setVisible(!visible)} className="ps-icon">{visible ? <Eye /> : <EyeOff />}</button>}
        </div>
        <select aria-label="Предмет у руці" value={attachment} onChange={e => {
          const prop = e.target.value as Gear;
          setTrial(prop === gear ? null : prop);
          setVisible(true);
          if (isProp(selected)) setSelected("righthand");
        }}>
          {(["rifle", "torch", "free"] as Gear[]).map(id => <option key={id} value={id}>
            {id === "rifle" ? "AK" : id === "torch" ? "Ліхтарик" : "Без предмета"}{id === gear ? " · як у грі" : ""}
          </option>)}
        </select>
        {trial && <p className="ps-help">Примірка діє лише тут. У грі спорядження визначає вибрана дія.</p>}
      </div>
      <div className="ps-library-end ps-group">
        {onAdvanced && <button onClick={() => leave(onAdvanced)}><SlidersHorizontal />Імпорт і експорт Mixamo</button>}
        <p className="ps-help">Правки героя зберігаються в поточному рівні та входять до його JSON.</p>
      </div>
    </aside>
    <section ref={stage} className="ps-stage" aria-label="Перегляд пози">
      <div className="ps-views">
        <div className="ps-segments">
          {targets.map(([view, label]) => <button key={view} aria-pressed={focus.view === view}
            onClick={() => {
              setFocus({ view });
              if (view === "right" || view === "left") {
                setShowFingers(true);
                setPanel("inspector");
                if (sideOf(selected) !== view) setSelected(view + "hand");
              }
            }}>
            {view === "body" && <Scan />}{label}</button>)}
          <button className="ps-finger-toggle" aria-label="Пальці" aria-pressed={fingers}
            title={fingers ? "Приховати суглоби пальців" : "Наблизити кисть і показати суглоби пальців"}
            onClick={() => {
              if (!handView) {
                const side = sideOf(selected) === "left" ? "left" : "right";
                if (sideOf(selected) !== side) select(side + "hand");
                setFocus({ view: side });
              }
              setPanel("inspector");
              setOriginal(false);
              setShowFingers(!fingers);
            }}><Hand /><span>Пальці</span></button>
        </div>
        {!trial && item && <div className="ps-segments ps-grip-action">
          <button aria-pressed={selected === GRIP && !original} title="Перемістити предмет разом із хватом у 3D"
            onClick={() => select(GRIP)}><Move />{boneLabel(GRIP, pilot, item)}</button>
        </div>}
        {notice && <span className="ps-notice" role={notice.error ? "alert" : "status"}>{notice.message}</span>}
      </div>
      <LevelPoseViewport field={hero === "arah"} character={character} pose={pose} motion={motion} edits={original ? EMPTY : poses[character] ?? EMPTY} selected={selected}
        focus={focus} pitch={pitch} visible={visible} attachment={attachment} fingers={fingers} skeleton={skeleton} gizmo={gizmo && !original && !!duration}
        mode={mode} keyed={keyed} value={value} transport={transport} sound={sound} onGripLimited={setGripLimited} onDuration={setDuration} onTime={setTime} onSelect={select}
        onPause={pause} onChange={adjust} />
      {!duration && <span className="ps-loading"><LoaderCircle /> Завантажую позу…</span>}
      <div className="ps-stage-foot">
        {canAim(pose) && <label>Нахил <input aria-label="Нахил прицілу" type="range" min={-50} max={55} step={1}
          value={pitch} onChange={e => setPitch(e.target.valueAsNumber)} /><button title="Вирівняти" onClick={() => setPitch(0)}>{pitch}°</button></label>}
        <button aria-pressed={original} disabled={!Object.keys(edit).length} onClick={() => setOriginal(!original)}>{original ? "Показати правки" : "Оригінал"}</button>
      </div>
    </section>
    <Splitter orientation="vertical" className="ps-split-side" style={{ left: -4 }}
      onStart={() => { dragStart.current = window.innerWidth - stage.current!.getBoundingClientRect().right; }}
      onDrag={dx => layout.set({ rightWidth: clampLayout("rightWidth", dragStart.current - dx) })} />
    <Splitter orientation="horizontal" className="ps-split-time" style={{ top: -4 }}
      onStart={() => { dragStart.current = window.innerHeight - stage.current!.getBoundingClientRect().bottom; }}
      onDrag={(_, dy) => layout.set({ bottomHeight: clampLayout("bottomHeight", dragStart.current - dy) })} />
    <PoseTimeline clip={motion?.name ?? choices.find(c => c.id === pose)?.label ?? ""} target={boneLabel(selected, pilot, item)}
      playing={playing} time={time} duration={duration} keys={track.keys} speed={speed} onToggle={toggle} onSeek={seek}
      onStep={step} onSpeed={changeSpeed} onAdd={addKey} onRemove={removeKey} onMove={moveKey} onKeyed={setKeyed} />
    <PoseInspector gripLimited={gripLimited} fingers={fingers} selected={selected} pilot={pilot} item={trial ? "" : item} edit={edit} mode={mode} keyed={keyed} phase={phase} value={value}
      onMode={isProp(selected) ? transform : setMode} onKeyed={next => { pause(); setKeyed(next); }} onSelect={select} onChange={adjust} onFocus={focusSelected} onCopy={copyBase}
      onResetFingers={side => {
        commit(resetFingers(poses, character, pose, side));
        setNotice({ message: "Базову позу пальців відновлено" });
      }}
      onPause={pause} onReset={() => keyed ? removeKey() : change({ keys: track.keys })} />
  </main>;
}
