import { useEffect, useRef, useState } from "react";
import { ChevronDown, CircleStop, Clapperboard, LoaderCircle, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { readMotion, type GeneratedMotion, type MotionRig } from "../three-scenes/character-controller/character-animation/generated-motion";
import { englishPrompt } from "./kimodo-prompt";

type Status = { ready: boolean; llama: boolean };
type Props = {
  rig: MotionRig;
  clips: GeneratedMotion[];
  selected?: GeneratedMotion;
  onCreate: (clip: GeneratedMotion) => void;
  onSelect: (clip: GeneratedMotion) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
};

const examples = [
  "Помахай правою рукою", "Підніми обидві руки", "Присядь, потім кивни головою",
  "Зроби кілька кроків, потім зупинись", "Подивись ліворуч", "Простягни ліву руку",
  "Поклонись", "Біжи, потім стрибни", "Танцюй", "Іди як зомбі",
];
const local = import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const headers = { "X-Level-Kit": "kimodo" };

type Mode = "text" | "poses";
async function createMotion(prompt: string, seconds: number, rig: MotionRig, mode: Mode, signal: AbortSignal, progress: (n: number) => void) {
  const response = await fetch("/__kimodo/generate", {
    method: "POST", signal, headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, seconds, rig, mode }),
  });
  if (!response.ok || !response.body) throw new Error("Локальний генератор недоступний.");
  const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { value, done } = await stream.read();
    if (done) break;
    const lines = (pending + value).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const data = JSON.parse(line);
      if (data.error) throw new Error(data.error);
      if (data.clip) {
        const clip = readMotion({ ...data.clip, name: "Kimodo" }, rig);
        if (!clip) throw new Error("Неповний рух. Згенеруйте ще один варіант.");
        return clip;
      }
      if (Number.isFinite(data.progress)) progress(data.progress);
    }
  }
  throw new Error("Генерація перервалася. Повторіть спробу.");
}

export default function KimodoPanel(props: Props) {
  const { rig, clips, selected, onCreate, onSelect, onDelete, onRename } = props;
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState(3);
  const [status, setStatus] = useState<Status>();
  const [preferredMode, setMode] = useState<Mode>("text");
  const mode = status?.llama ? preferredMode : "poses";
  const translate = mode === "text" && /[а-яіїєґ]/i.test(prompt);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const busy = progress !== undefined;
  const request = useRef<AbortController | null>(null);
  // Use the latest draft if the artist edits a different bone while waiting.
  const created = useRef(onCreate);
  useEffect(() => { created.current = onCreate; });
  useEffect(() => () => { request.current?.abort(); }, []);
  useEffect(() => {
    if (!local || !open || busy) return;
    const controller = new AbortController();
    const check = async () => {
      try {
        const res = await fetch("/__kimodo/status", { headers, signal: controller.signal });
        if (!res.ok) throw new Error();
        const { ready, llama } = await res.json();
        if (!controller.signal.aborted) setStatus({ ready: !!ready, llama: !!llama });
      } catch {
        if (!controller.signal.aborted) setStatus({ ready: false, llama: false });
      }
    };
    void check();
    const timer = window.setInterval(check, 15000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [open, busy, refresh]);

  async function generate() {
    if (request.current || !status?.ready || !prompt.trim()) return;
    const controller = request.current = new AbortController();
    setError("");
    setProgress(0);
    try {
      const input = translate ? await englishPrompt(prompt, controller.signal) : prompt;
      const next = await createMotion(input, seconds, rig, mode, controller.signal, setProgress);
      if (!controller.signal.aborted) created.current(next);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Помилка генерації.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setProgress(undefined);
    }
  }

  if (!local && !clips.length) return null;
  return <div className="ps-group ps-kimodo">
    {local && <>
      <button className="ps-kimodo-open" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Sparkles /> Рух за описом {busy ? <LoaderCircle className="animate-spin" /> : <ChevronDown />}
      </button>
      {open && <div className="ps-generator">
        <div className="ps-heading"><h2>Kimodo</h2>
          <button aria-label="Оновити стан Kimodo" disabled={busy} onClick={() => setRefresh(n => n + 1)}>
            {status?.ready ? status.llama ? "Готово" : "За позами" : status ? "Недоступно" : "Перевіряю"} <RefreshCw />
          </button>
        </div>
        {status && !status.ready && <p className="ps-help">Підключіть диск із моделлю Kimodo для Forma й оновіть стан.</p>}
        {status?.llama && <select className="w-full" aria-label="Режим Kimodo" value={mode} disabled={busy}
          onChange={e => { setMode(e.target.value as Mode); setError(""); }}>
          <option value="text">Вільний опис</option>
          <option value="poses">За позами</option>
        </select>}
        <textarea aria-label="Опис руху" placeholder={mode === "text" ? "Пілот піднімає обидві руки й відступає на крок" : examples[0]}
          maxLength={400} rows={3} value={prompt} disabled={busy} onChange={e => { setPrompt(e.target.value); setError(""); }}
          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void generate(); }} />
        <div className="ps-kimodo-options">
          <select aria-label="Приклад опису руху" disabled={busy} value="" onChange={e => { setPrompt(e.target.value); setError(""); }}>
            <option disabled value="">Приклади</option>
            {examples.map(t => <option key={t}>{t}</option>)}
          </select>
          <select aria-label="Тривалість руху" disabled={busy} value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
            {Array.from({ length: 9 }, (_, i) => <option key={i} value={i + 2}>{i + 2} с</option>)}
          </select>
        </div>
        {busy ? <div role="status">
          <progress aria-label="Генерація руху" value={progress} max="1" />
          <button className="ps-generate" onClick={() => { request.current?.abort(); setProgress(undefined); }}>
            <CircleStop /> Скасувати · {Math.round(progress * 100)}%
          </button>
        </div> : <button className="ps-generate" disabled={!prompt.trim() || !status?.ready} onClick={generate}>
          <Sparkles /> {translate ? "Перекласти й створити" : "Створити рух"}
        </button>}
        {error && <p className="ps-help" role="alert">{error}</p>}
        {status?.ready && <p className="ps-help">{busy
          ? !progress && translate ? "Перекладаю в браузері…" : progress < .14 ? "Завантажую модель з диска…" : progress < .98 ? "Створюю рух на цьому Mac…" : "Переношу рух на скелет…"
          : mode === "text" ? "Опис англійською або українською з локальним перекладом. Chrome може завантажити мовний пакет."
          : "До чотирьох дій із прикладів. З’єднуйте їх словом «потім». " + (status.llama ? "Довільний опис — англійською." : "Для вільного опису завантажте Llama 3 у Forma.")}</p>}
      </div>}
    </>}
    {clips.length > 0 && <div className="ps-takes">
      <div className="ps-heading"><h2>Мої рухи</h2><small>{clips.length}</small></div>
      {clips.map(clip => <button className="ps-take" key={clip.id} aria-pressed={selected === clip} onClick={() => onSelect(clip)}>
        <Clapperboard /><span>{clip.name}</span><small>{clip.frames / 30} с</small>
      </button>)}
      {selected && <>
        <div className="ps-take-edit">
          <input key={selected.id + selected.name} aria-label="Назва руху" defaultValue={selected.name} maxLength={60}
            onKeyDown={e => {
              if (e.key === "Escape") e.currentTarget.value = selected.name;
              if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            }}
            onBlur={e => {
              const name = e.target.value.trim();
              if (name && name !== selected.name) onRename(name);
              else e.target.value = selected.name;
            }} />
          <button className="ps-icon" aria-label="Видалити рух" title="Видалити рух" onClick={onDelete}><Trash2 /></button>
        </div>
        <p className="ps-help">Редагуйте кістки та ключі. Play повторює рух, коли герой стоїть без предмета.</p>
      </>}
    </div>}
  </div>;
}
