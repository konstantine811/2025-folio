// Names are shared with poses.py. Resolve each requested action separately so
// that "підніми ліву руку, потім помахай правою" keeps both sides and the order.
const commands = [
  ["zombie", /зомб|заражен|zombie/],
  ["wave", /махн|мах[аоуі]|маш[еи]|привіт|вітає|wave|waving|greet/],
  ["squat", /прис[яіае]|присід|навпочіп|squat|crouch/],
  ["pick", /підбе|підбир|підняти з|із земл|з земл|з підлог|pick.?up|from the (floor|ground)/],
  ["spread", /розвед|розвод|в боки|у боки|в сторони|spread/],
  ["reach", /тягн|простяг|витяг|покаж.*рук|вказу|reach|point|extend/],
  ["lift", /підійм|піднім|підні[сма]|підня|здійм|здійня|рук.*(вгору|угору)|raise|lift|arms? up/],
  ["bow", /поклон|вклон|уклон|нахил|bow|bend forward/],
  ["nod", /кив|кива|кивн|nod/],
  ["look", /диви|озир|погля|глян|повер.*голов|look|turn.*head/],
  ["jump", /стриб|стриба|скач|скок|jump|leap/],
  ["dance", /танц|dance|dancing/],
  ["run", /біж|біг|спринт|run|sprint/],
  ["walk", /крок|іде|йде|йти|іди|ход[ьиуа]|ходьб|walk|step/],
  ["stop", /зупин|завм|стої|стань|stop|stand|idle/],
];

export function describeMotion(text) {
  const phrases = text.toLowerCase().replace(/будь ласка/g, "").trim()
    .split(/\s*(?:[,;.!?]+|\s+(?:потім|згодом|тоді|далі|після цього|[ійа]|та|then|and|afterwards)\s+)\s*/u)
    .map(part => part.trim()).filter(part => part && !/^(?:а|тоді|потім|далі|then|and)$/.test(part));
  const plan = [];
  for (const part of phrases) {
    const name = commands.find(([, expression]) => expression.test(part))?.[0];
    if (!name) {
      // An introductory phrase may precede the first action.
      if (!plan.length && /анімац|зроби|створи|покажи|animation|create/.test(part)) continue;
      return null;
    }
    const side = /обидв|обом|двом|дві|двох|both/.test(part) ? "both"
      : /лів|left/.test(part) ? "left" : /прав|right/.test(part) ? "right"
      : /руки|руками|hands|arms/.test(part) || name === "spread" ? "both" : "right";
    plan.push({ name, side });
  }
  return plan.length && plan.length <= 4 ? plan : null;
}
