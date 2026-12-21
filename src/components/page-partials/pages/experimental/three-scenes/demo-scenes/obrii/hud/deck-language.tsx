import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { LocalStorageKey } from "@/config/local-storage.config";
import "./deck-button.css";

export function DeckLanguage() {
  const { i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const change = (code: "ua" | "en") => {
    try { localStorage.setItem(LocalStorageKey.lang, JSON.stringify(code)); } catch { /* In-memory only. */ }
    if (i18n.language === code) return;
    void i18n.changeLanguage(code);
    const search = new URLSearchParams(location.search);
    if (search.has("lang")) {
      search.set("lang", code === "ua" ? "uk" : code);
      navigate({ search: search.toString(), hash: location.hash }, { replace: true, state: location.state });
    }
  };
  return (
    <div className="deck-language" role="group" aria-label={i18n.language === "ua" ? "Мова" : "Language"}>
      <button type="button" lang="uk" aria-label="Українська" title="Українська"
        aria-pressed={i18n.language === "ua"} onClick={() => change("ua")}>UA</button>
      <button type="button" lang="en" aria-label="English" title="English"
        aria-pressed={i18n.language === "en"} onClick={() => change("en")}>EN</button>
    </div>
  );
}
