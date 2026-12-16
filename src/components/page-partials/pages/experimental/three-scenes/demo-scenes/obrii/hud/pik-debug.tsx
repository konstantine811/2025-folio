import { useEffect, useState } from "react";
import type { PikLink } from "../pik/pik-dialogue";

const goals = { explore: "Вільний час", alarm: "Тривога", reader: "Зчитувач", portal: "Пульт порталу", follow: "Супровід" };
const steps = {
  walk: "Іду до об’єкта", inspect: "Оглядаю",
  follow: "Іду за пілотом", yield: "Звільняю прохід", lead: "Веду на місток",
  wait: "Чекаю пілота", terminal: "Показую термінал", turn: "Повертаюсь",
  point: "Показую рукою", lower: "Опускаю руку",
};

function describe(link: PikLink) {
  const { brain, motion } = link;
  if (!brain || !motion) return "ПІК вимкнений";
  const { follow, alarm, reader, portal } = brain.scores;
  const prediction = (goal: "reader" | "portal") => {
    const p = link.learning?.prediction(goal);
    return p === undefined ? "—" : Math.round(100 * p) + "%";
  };
  return [
    link.learning?.traits.name ?? "",
    `${goals[brain.action]} → ${steps[brain.step]}`,
    brain.life.outing?.task,
    motion.plan ? motion.blocked ? "NavMesh · шлях перекрито" : `NavMesh · точок до цілі ${motion.route.length}`
      : "За слідом пілота",
    `Супровід ${follow}   Тривога ${alarm}`,
    `Зчитувач ${reader.toFixed(1)}   Пульт ${portal.toFixed(1)}`,
    `Очікування ${brain.idle.toFixed(1)} с`,
    link.learning ? `Затримка жесту ${brain.delay.toFixed(1)} с` : "",
    link.learning ? `TF.js · до жесту · шлюз ${prediction("reader")} · портал ${prediction("portal")}` : "",
    brain.cooldown > 0 ? `Повтор через ${Math.ceil(brain.cooldown)} с` : "",
  ].filter(Boolean).join("\n");
}

export function PikDebug({ link }: { link: PikLink }) {
  const [text, setText] = useState(() => describe(link));
  useEffect(() => {
    const id = window.setInterval(() => setText(describe(link)), 200);
    return () => window.clearInterval(id);
  }, [link]);
  return <aside className="obrii-pik-debug"><b>ПІК · AI DEBUG · F8</b>{text}</aside>;
}
