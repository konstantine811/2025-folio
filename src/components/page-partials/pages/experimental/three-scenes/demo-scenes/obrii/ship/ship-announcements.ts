// Ship PA lines. Clip stems in /sound/obrii/pa/ and subtitles stay paired;
// scripts/obrii-life-sounds.mjs reads this table to bake the voice.
export const paLines = {
  pressure: "Увага екіпажу. Палуба три: перевірка тиску завершена. Відхилень не виявлено.",
  hatch: "Нагадування. Шлюз між оглядовою палубою та коридором зачиняється автоматично.",
  mice: "Прохання не годувати мишей у радіорубці. Вони й так добре харчуються.",
  orbit: "Корабель «Обрій» на стабільній орбіті. Висота чотириста дванадцять кілометрів.",
  portal: "Портальний контур у режимі очікування. Персоналу триматися поза кільцем.",
  lunch: "На борту обідня перерва. Кав'ярня по правому борту відчинена.",
  alarm: "Увага! Падіння тиску в магістралі три. Скиньте автомат на щитку в головному залі, за кріслом пілота.",
  restored: "Живлення відновлено. Усі системи в нормі.",
} as const;
export type PaLine = keyof typeof paLines;
/** The routine lines, in the order the PA cycles through them. */
export const routine: readonly PaLine[] = ["pressure", "mice", "orbit", "hatch", "portal", "lunch"];

// Stations on the RX-03 dial. "signal" is the original song.
export const stations = [
  { clip: "signal", frequency: "101.6", title: "Далека орбіта" },
  { clip: "radio-numbers", frequency: "88.4", title: "Цифрова станція" },
  { clip: "radio-morse", frequency: "94.0", title: "Маяк «Обрій»" },
  { clip: "radio-pulsar", frequency: "107.2", title: "Пульсар PSR B0329" },
] as const;
