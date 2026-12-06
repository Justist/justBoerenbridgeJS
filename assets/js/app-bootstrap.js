import { loadSettings, migrateLegacyGame, setStorageReporter } from "./core-storage.js";
import { bindEvents, notify, showOverview } from "./game-flow.js";
import { loadLocale, t } from "./i18n.js";
import { byId, renderAppShell } from "./ui-render.js";

const MAIN_LOCALE_URL = new URL("../locales/nl-NL.yaml", import.meta.url);
const LIBRARY_LOCALE_URL = new URL("../locales/library.nl-NL.yaml", import.meta.url);

/**
 * Set the translated label of an element.
 *
 * @param {string} id
 * @param {string} key
 * @returns {void}
 */
function setTranslatedText(id, key) {
   byId(id).textContent = t(key);
}

/**
 * Load the optional library translations.
 *
 * The application can continue with the main locale if the library locale
 * cannot be loaded.
 *
 * @returns {Promise<void>}
 */
async function loadLibraryLocale() {
   try {
      await loadLocale(LIBRARY_LOCALE_URL, { merge : true });
   } catch (error) {
      console.warn("Library locale failed to load; continuing with main locale", error);
   }
}

/**
 * Apply translated document and control labels.
 *
 * @returns {void}
 */
function applyTranslations() {
   document.documentElement.lang = t("meta.language");
   document.title = t("meta.title");

   setTranslatedText("retrySave", "storage.retry");
   setTranslatedText("exportUnsaved", "library.export");
   setTranslatedText("reloadSaved", "storage.reload");
}

/**
 * Load translations, render the application shell, and bind application events.
 *
 * @returns {Promise<void>}
 */
async function initializeApp() {
   await loadLocale(MAIN_LOCALE_URL);
   await loadLibraryLocale();

   applyTranslations();
   renderAppShell();

   setStorageReporter(notify);
   loadSettings();
   await migrateLegacyGame();

   bindEvents();
   showOverview(false);
   byId("loading").remove();
}

/**
 * Display the startup error state without relying on translated content.
 *
 * @param {*} error
 * @returns {void}
 */
function handleStartupError(error) {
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
}

initializeApp().catch(handleStartupError);
