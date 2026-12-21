import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// імпортуємо переклади
import translationEN from "./locales/en/translation.json";
import gameEN from "./locales/en/game.json";
import gameUA from "./locales/ua/game.json";
import translationUA from "./locales/ua/translation.json";

export enum LanguageType {
  EN = "en",
  UA = "ua",
}

// ресурси
const resources = {
  en: {
    translation: { ...translationEN, game: gameEN },
  },
  ua: {
    translation: { ...translationUA, game: gameUA },
  },
};

i18n.on("languageChanged", language => {
  document.documentElement.lang = language === LanguageType.UA ? "uk" : "en";
});

i18n
  .use(initReactI18next) // підключаємо до React
  .init({
    resources,
    lng: document.documentElement.lang === "en" ? LanguageType.EN : LanguageType.UA,
    fallbackLng: LanguageType.EN, // якщо немає перекладу, підставить англійську

    interpolation: {
      escapeValue: false, // react вже екранує HTML
    },
  });

export default i18n;
