import { Check, Diamond, Move, RotateCw, RotateCcw, Scan, Undo2 } from "lucide-react";
import { ScrubField } from "../three-scenes/games/level-kit/components/details-ui";
import { EditorTab, Kbd } from "../three-scenes/games/level-kit/components/editor-ui";
import { GRIP, ITEM, type PoseEdit, type Offset, type Triple } from "../three-scenes/character-controller/character-animation/pose-corrections";
import { arm, body, boneLabel, fingerRows, isFinger, sideOf, type EditMode, type HandSide } from "./level-poses";

type Props = {
  selected: string;
  gripLimited: boolean;
  fingers: boolean;
  pilot: boolean;
  item: string;
  edit: PoseEdit;
  mode: EditMode;
  keyed: boolean;
  value: Offset;
  phase: number;
  onMode: (mode: EditMode) => void;
  onKeyed: (keyed: boolean) => void;
  onSelect: (bone: string) => void;
  onChange: (value: Offset, axis: number) => void;
  onReset: () => void;
  onResetFingers: (side: HandSide) => void;
  onCopy: () => void;
  onFocus: () => void;
  onPause: () => void;
};

const axisColors = ["bg-red-500", "bg-green-500", "bg-blue-500"];

export default function PoseInspector(props: Props) {
  const { selected, pilot, item, edit, mode, keyed, value, onSelect, onChange } = props;
  const side = sideOf(selected);
  const finger = isFinger(selected);
  const fingersChanged = Object.keys(edit).some(name => name.startsWith(side) && isFinger(name));
  const rotate = mode === "rotation";
  const target = boneLabel(selected, pilot, item);
  const together = selected === GRIP;
  const changed = keyed ? edit[selected]?.keys.some(k => Math.abs(k.time - props.phase) < 1e-6) : !!edit[selected]?.base;
  function joint(name: string, label: string) {
    return <button key={name} title={boneLabel(name, pilot, item || "Предмет")}
      aria-label={boneLabel(name, pilot, item || "Предмет")}
      aria-pressed={selected === name} className={edit[name] ? "ps-edited" : ""} onClick={() => onSelect(name)}>{label}</button>;
  }
  return <aside className="ps-inspector ps-side" aria-label="Налаштування пози">
    <div className="ps-parts">
      <EditorTab active={side === "right"} onClick={() => onSelect("righthand")}>Права</EditorTab>
      <EditorTab active={side === "left"} onClick={() => onSelect("lefthand")}>Ліва</EditorTab>
      <EditorTab active={side === "body"} onClick={() => onSelect("spine2")}>Тіло</EditorTab>
      {item && <EditorTab active={side === "item"} onClick={() => onSelect(GRIP)}>Предмет</EditorTab>}
    </div>
    <div className="ps-group">
      <div className="ps-heading">
        <h2>{side === "item" ? item : side === "body" ? "Кістки тіла" : side === "right" ? "Права рука" : "Ліва рука"}</h2>
        <button onClick={props.onFocus} title="Наблизити вибрану частину (F)" aria-label="Наблизити вибрану частину">
          <Scan /> Фокус <Kbd>F</Kbd>
        </button>
      </div>
      {side === "body" ? <div className="ps-joints">{Object.keys(body).map(name => joint(name, body[name]))}</div>
        : side === "item" ? <>
          <div className="ps-segments ps-grip-options">
            <button aria-pressed={together} onClick={() => onSelect(GRIP)}>{item === "AK" ? "Разом із руками" : "Разом із рукою"}</button>
            <button aria-pressed={!together} onClick={() => onSelect(ITEM)}>Лише предмет</button>
          </div>
          <p className="ps-help">{together
            ? (rotate
              ? "Поворот змінює напрямок " + (item === "AK" ? "ствола" : "променя") + " і зберігає хват."
              : "Тягніть стрілки в 3D або змінюйте зсув у мм. " + (item === "AK" ? "Обидві кисті рухаються разом з AK." : "Права кисть утримує ліхтарик."))
            : "Предмет рухається відносно кистей. Положення рук зберігається."}</p>
          {together && props.gripLimited && <p className="ps-help ps-reach" role="status">
            {item === "AK" ? "Руки" : "Рука"} на межі досяжності. Зменште зсув або поворот.
          </p>}
        </>
          : <>
            <div className="ps-joints">{Object.keys(arm).map(name => joint(side + name, arm[name]))}</div>
            <div className="ps-fingers">
              <div><span>Пальці</span><small title="1 — біля долоні, 2 — посередині, 3 — біля кінчика">
                {props.fingers ? (rotate ? "↔ Тягніть точку для згину" : "↔ Тягніть точку для зсуву") : "Від долоні до кінчика"}
              </small></div>
              {fingerRows(side, pilot).map(({ label, color, joints }) => <div key={label}>
                <span><i style={{ background: color }} />{label}</span>
                {joints.map((name, i) => joint(name, String(i + 1)))}
              </div>)}
              {!pilot && <div className="ps-together" title="Спільний згин усіх пальців, крім великого">
                <span>Чотири разом</span>
                {[1, 2, 3].map(i => joint(side + "handindex" + i, String(i)))}
              </div>}
            </div>
            <div className="ps-finger-state">
              {fingersChanged
                ? <button className="ps-copy" onClick={() => props.onResetFingers(side)}
                  title="Прибрати зсуви, повороти й ключі пальців цієї руки лише в поточному кліпі">
                  <RotateCcw /> Відновити пальці · цей кліп
                </button>
                : <span><Check /> Базова поза пальців</span>}
            </div>
          </>}
    </div>
    <div className="ps-adjust ps-group">
      <div className="ps-heading"><strong>{target}</strong>
        <button title="Скинути правку" aria-label="Скинути правку" disabled={!changed} onClick={props.onReset} className="ps-icon"><RotateCcw /></button>
      </div>
      <div className="ps-segments">
        <button aria-pressed={rotate} onClick={() => props.onMode("rotation")}><RotateCw />Поворот, °</button>
        <button aria-pressed={!rotate} onClick={() => props.onMode("shift")}><Move />Зсув, мм</button>
      </div>
      <div className="ps-axes">
        {["X", "Y", "Z"].map((axis, i) => {
          const change = (v: number) => {
            const next = value[mode].slice() as Triple;
            next[i] = v;
            onChange({ ...value, [mode]: next }, i);
          };
          const v = value[mode][i];
          const range = Math.max(rotate ? 90 : finger ? 12 : together ? 150 : 80, Math.ceil(Math.abs(v)));
          const title = (rotate ? "Поворот " : "Зсув ") + axis;
          return <div key={axis} className="ps-axis">
            <ScrubField live key={selected + mode + keyed + i} label={axis} labelClass={axisColors[i]} ariaLabel={title}
              value={Math.round(v * 100) / 100} step={0.5} onChange={change} onStart={props.onPause} />
            <input aria-label={title + " · повзунок"} title={finger && rotate && !i ? "Згин пальця" : title} type="range" min={-range} max={range} step={0.5}
              value={v} onPointerDown={props.onPause} onChange={e => change(e.target.valueAsNumber)} />
            <button title={"Обнулити " + axis} aria-label={"Обнулити " + axis} className="ps-icon" disabled={!v} onClick={() => change(0)}><Undo2 /></button>
          </div>;
        })}
      </div>
      <div className="ps-segments ps-scope">
        <button aria-pressed={!keyed} onClick={() => props.onKeyed(false)}>Весь кліп</button>
        <button aria-pressed={keyed} onClick={() => props.onKeyed(true)}><Diamond />Ключі</button>
      </div>
      {finger && rotate && !pilot && <p className="ps-help">Згин регулюється по осі X. Для всіх чотирьох пальців виберіть «Чотири разом».</p>}
      <p className="ps-help">{keyed
        ? "Зміна додає ключ на поточному кадрі. Між ключами рух плавний."
        : "Правка діє на весь кліп. Для окремих кадрів виберіть «Ключі»."}</p>
      {item && !keyed && changed && <button className="ps-copy" onClick={props.onCopy} title="Замінити цю постійну правку в усіх кліпах предмета. Ключі залишаться.">
        Скопіювати цю правку на всі пози з {item === "AK" ? "AK" : "ліхтариком"}
      </button>}
    </div>
    {!!Object.keys(edit).length && <div className="ps-affected ps-group">
      <h2>Змінено в кліпі</h2>
      {Object.keys(edit).map(name => <button key={name} onClick={() => onSelect(name)} aria-pressed={name === selected}>
        {boneLabel(name, pilot, item || "Предмет")}{edit[name].keys.length > 0 && <small>◆ {edit[name].keys.length}</small>}
      </button>)}
    </div>}
  </aside>;
}
