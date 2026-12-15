// Remarks on life aboard. No recorded voice yet: subtitles only, silent.
export const pikRemarks = {
  mouse: "Миша! Не лякай її, вона на борту довше за мене.",
  rat: "Щур у залі. Запишу в журнал санобробки… вже втретє цього тижня.",
  caught: "Спіймав? Відпусти! Вона на обліку в екіпажу.",
  alarm: "Тривога! Щиток у головному залі, на стіні за кріслом. Скинь автомат!",
  restored: "Тиск у нормі. Дякую, пілоте!",
  dance: "Дивись! Тренувався під «Далеку орбіту».",
  window: "Земля обертається повільно. Почекай — і під нами пропливе Київ.",
  station: "Ця хвиля мені не подобається. Поверни «Далеку орбіту».",
  drip: "Знову капає. Конденсат з магістралі, нічого страшного.",
} as const;
/** Remarks have no recorded clip in /sound/obrii/pik/. */
export const voiced = (cue: string) => !(cue in pikRemarks);
