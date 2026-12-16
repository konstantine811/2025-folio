// Remarks on life aboard. No recorded voice yet: subtitles only, silent.
export const pikRemarks = {
  mouse: "Миша! Не лякай її, вона на борту довше за мене.",
  rat: "Щур у залі. Запишу в журнал санобробки… вже втретє цього тижня.",
  caught: "Спіймав? Відпусти! Вона на обліку в екіпажу.",
  alarm: "Тривога, падає тиск! Йди за мною — відведу до бортового комп'ютера на містку.",
  alarmTerminal: "Ось термінал. Натисни E, щоб його відкрити.",
  alarmType: "Набери pressure.reset() і натисни Enter. Забудеш — help підкаже.",
  restored: "Тиск у нормі. Дякую, пілоте!",
  dance: "Дивись! Тренувався під «Далеку орбіту».",
  window: "Земля обертається повільно. Почекай — і під нами пропливе Київ.",
  station: "Ця хвиля мені не подобається. Поверни «Далеку орбіту».",
  launch: "Набираю компонент порталу… Останній рядок — твій: введи в терміналі mount(<OpenPortal />); і натисни Enter.",
  retune: "Набираю хук перемикання… Останній рядок — твій: введи в терміналі retune(next); і натисни Enter.",
  drip: "Знову капає. Конденсат з магістралі, нічого страшного.",
} as const;
/** Remarks have no recorded clip in /sound/obrii/pik/. */
export const voiced = (cue: string) => !(cue in pikRemarks);
