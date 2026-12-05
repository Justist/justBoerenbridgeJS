import { GameState } from "./core-state.js";
import { loadSettings, readGameState, setStorageReporter } from "./core-storage.js";
import { bindEvents, notify, renderCurrentPhase } from "./game-flow.js";
import { loadLocale, t } from "./i18n.js";
import { byId, renderAppShell } from "./ui-render.js";

async function initializeApp() {
   await loadLocale(new URL("../locales/nl-NL.yaml", import.meta.url));
   document.documentElement.lang = t("meta.language");
   document.title = t("meta.title");
   renderAppShell();
   setStorageReporter(notify);
   loadSettings();
   const saved = readGameState();
   if (saved) {
      Object.assign(GameState, saved);
   }
   bindEvents();
   renderCurrentPhase(false);
   byId("loading").remove();
}

initializeApp().catch(error => {
   console.error("Application startup failed", error);
   document.documentElement.dataset.startupFailed = "true";
   const loading = byId("loading");
   if (loading) {
      loading.max = 1;
      loading.value = 0;
      loading.classList.add("startup-failed");
   }
   try { notify("errors.unexpected"); } catch (_) {
      // If YAML itself could not load, avoid an untranslated hard-coded fallback.
      // The failed startup indicator and console diagnostics remain available.
   }
});
