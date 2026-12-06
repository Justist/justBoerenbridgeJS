import { loadSettings, migrateLegacyGame, setStorageReporter } from "./core-storage.js";
import { bindEvents, notify, showOverview } from "./game-flow.js";
import { loadLocale, t } from "./i18n.js";
import { byId, renderAppShell } from "./ui-render.js";

/**
 * Load translations, render the application shell, and bind application events.
 *
 * @returns {Promise<void>}
 */
async function initializeApp() {
   await loadLocale(new URL("../locales/nl-NL.yaml", import.meta.url));

   try {
      await loadLocale(new URL("../locales/library.nl-NL.yaml", import.meta.url), { merge : true });
   } catch (error) {
      console.warn("Library locale failed to load; continuing with main locale", error);
   }

   document.documentElement.lang = t("meta.language");
   document.title = t("meta.title");
   renderAppShell();
   byId("retrySave").textContent = t("storage.retry");
   byId("exportUnsaved").textContent = t("library.export");
   byId("reloadSaved").textContent = t("storage.reload");
   setStorageReporter(notify);
   loadSettings();
   await migrateLegacyGame();
   bindEvents();
   showOverview(false);
   byId("loading").remove();
}

initializeApp().catch(error => {
   console.error("Application startup failed", error);
   document.documentElement.dataset.startupFailed = "true";

   const loading = byId("loading");
   if (loading) {
      loading.classList.add("startup-failed");
      loading.setAttribute("aria-label", "De website kon niet worden geladen");
      loading.remove();
   }
   const errorPanel = byId("startupError");
   if (errorPanel) {
      errorPanel.hidden = false;
      errorPanel.focus();
   }
});
