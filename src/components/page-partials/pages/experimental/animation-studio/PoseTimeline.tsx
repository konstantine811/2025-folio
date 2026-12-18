import { useRef, useState } from "react";
import { ChevronFirst, ChevronLeft, ChevronRight, Clapperboard, Diamond, DiamondPlus, Pause, Play, Trash2, Volume2, VolumeX } from "lucide-react";
import { useSoundEnabledStore } from "@/storage/soundEnabled";
import { Kbd } from "../three-scenes/games/level-kit/components/editor-ui";
import type { OffsetKey } from "../three-scenes/character-controller/character-animation/pose-corrections";

export type TimelineProps = {
  clip: string;
  target: string;
  playing: boolean;
  time: number;
  duration: number;
  speed: number;
  keys: OffsetKey[];
  onToggle: () => void;
  onSeek: (time: number) => void;
  onStep: (sign: number) => void;
  onSpeed: (value: number) => void;
  onAdd: () => void;
  onRemove: () => void;
  onMove: (key: OffsetKey, time: number) => void;
  onKeyed: (keyed: boolean) => void;
};

export default function PoseTimeline(props: TimelineProps) {
  const { time, duration, keys, playing, onToggle, onSeek, onStep, speed, onSpeed } = props;
  const sound = useSoundEnabledStore(s => s.sceneSound);
  const phase = duration ? Math.min(1, time / duration) : 0;
  const current = keys.find(key => Math.abs(phase - key.time) < 1e-6);
  const line = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState<{ key: OffsetKey; phase: number }>();
  const frames = Math.max(1, Math.round(duration * 30));
  return <section className="ps-timeline" aria-label="Часова шкала">
    <div className="ps-transport">
      <button className="ps-icon" aria-label="На початок" onClick={() => onSeek(0)}><ChevronFirst /></button>
      <button className="ps-icon" aria-label="Попередній кадр" onClick={() => onStep(-1)}><ChevronLeft /></button>
      <button className="ps-icon ps-play" title="Пробіл" aria-label={playing ? "Пауза" : "Відтворити"} onClick={onToggle} disabled={!duration}>
        {playing ? <Pause /> : <Play />}
      </button>
      <button className="ps-icon" aria-label="Наступний кадр" onClick={() => onStep(1)}><ChevronRight /></button>
      <output>{time.toFixed(2)} <span>/ {duration.toFixed(2)} с</span></output>
      <select aria-label="Швидкість відтворення" value={speed} onChange={e => onSpeed(Number(e.target.value))}>
        {[0.1, 0.25, 0.5, 1, 2].map(n => <option key={n} value={n}>{n}×</option>)}
      </select>
      {sound && <button className="ps-icon" aria-label="Звук анімації" aria-pressed={sound.enabled}
        title={sound.enabled ? "Вимкнути звук (M)" : "Увімкнути звук (M)"} onClick={sound.toggle}>
        {sound.enabled ? <Volume2 /> : <VolumeX />}
      </button>}
      <button className="ps-key" aria-label="Додати ключ" disabled={!duration || !!current} title="Додати ключ (K)" onClick={props.onAdd}>
        <DiamondPlus /><span>Додати ключ</span><Kbd>K</Kbd>
      </button>
      <button className="ps-icon" disabled={!current} aria-label="Видалити ключ" title="Видалити ключ" onClick={props.onRemove}><Trash2 /></button>
    </div>
    <div className="ps-tracks">
      <div className="ps-labels">
        <span title={props.clip}><Clapperboard /><span>{props.clip}</span></span>
        <span title={props.target}><Diamond /><span>{props.target}</span></span>
      </div>
      <div className="ps-line" ref={line}>
        <div className="ps-ruler">{Array.from({ length: 6 }, (_, i) =>
          <span key={i}>{(duration * i / 5).toFixed(2)}</span>)}</div>
        <div className="ps-progress" style={{ width: phase * 100 + "%" }} />
        <input type="range" step="any" min={0} max={1} value={phase} aria-label="Час анімації"
          onChange={e => onSeek(e.target.valueAsNumber * duration)} />
        {keys.map(key => <button key={key.time} aria-pressed={current === key}
          aria-label={"Ключ " + (key.time * duration).toFixed(2) + " с"} title="Перетягніть, щоб змінити час ключа"
          style={{ left: (key === moving?.key ? moving.phase : key.time) * 100 + "%" }}
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setMoving({ key, phase: key.time });
            props.onKeyed(true);
            onSeek(key.time * duration);
          }}
          onPointerMove={e => {
            const rect = line.current?.getBoundingClientRect();
            if (!rect || moving?.key !== key || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const next = Math.min(1, Math.max(0, Math.round((e.clientX - rect.left) / rect.width * frames) / frames));
            setMoving({ key, phase: next });
            onSeek(next * duration);
          }}
          onPointerCancel={() => setMoving(undefined)}
          onPointerUp={() => {
            if (moving && Math.abs(moving.phase - key.time) > 1e-6) props.onMove(key, moving.phase);
            setMoving(undefined);
          }}
          onClick={e => { if (!e.detail) { props.onKeyed(true); onSeek(key.time * duration); } }}
        />)}
      </div>
    </div>
    <div className="ps-caption">
      <span>Кадр {Math.round(phase * frames)} / {frames}</span>
      <span>{keys.length ? "Перетягніть ◆ для зміни часу" : <><Kbd>Пробіл</Kbd> відтворення <Kbd>←</Kbd> <Kbd>→</Kbd> кадр</>}</span>
    </div>
  </section>;
}
