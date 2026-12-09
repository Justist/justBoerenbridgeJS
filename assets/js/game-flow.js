import {
   captureRules, defaultSettings, GameState, preferences, resetGameState, Session, SETTING_DEFINITIONS, validateSettings
} from "./core-state.js";
import {
   beginSession, clearSettingsStorage, deleteGame, generation, openGame, readRecord, saveGameState, saveSettings,
   STORAGE_KEYS, validateSnapshot
} from "./core-storage.js";
import {
   cardsInRound, isMiddleRound, maxCardsForPlayers, roundCount, scoreRound, selectionStatus
} from "./core-utils.js";
import { downloadSnapshot, renderLibrary } from "./game-library.js";
import {
   renderPlayers, renderScoreboard, renderSelectionTable, renderSettings, updateSettingsIndicators
} from "./game-tables.js";
import { t } from "./i18n.js";
import { byId, show } from "./ui-render.js";

let currentScreen = "overviewScreen";
let queue = Promise.resolve();
const currentCards = () => cardsInRound(GameState.currentRound, GameState.maxCardsThisGame,
   GameState.rules.roundWithoutTrump);
const requiresTrump = () => GameState.rules.spadeDouble && ! isMiddleRound(GameState);
const trumpChosen = () => ! requiresTrump() || typeof GameState.spadeTrump[GameState.currentRound] === "boolean";

/** Display a translated notification message. @param {string} key */
export function notify(key) {
   byId("notification").textContent = t(key);
   show(byId("notification"), true);
}

/** Handle an asynchronous event error. @param {*} error */
export function handleError(error) {
   console.error(error);
   notify("errors.unexpected");
}

/** Update the unsaved-changes indicator and related controls. */
function saveIndicator() {
   const panel = byId("saveStatus");
   show(panel, Session.dirty || Session.conflict);
   byId("saveStatusText").textContent = t(Session.conflict ? "storage.conflict" : "storage.unsaved");
   byId("retrySave").disabled = Session.conflict;
}

/** Show an application screen. @param {string} id @param {boolean} focus */
function showScreen(id, focus = true) {
   for (const screen of byId("app").children) {
      show(screen, screen.id === id);
   }
   currentScreen = id;
   if (focus) {
      byId(id).focus();
   }
   saveIndicator();
}

/**
 * Render and display the game overview.
 *
 * @param {boolean} focus
 * @returns {void}
 */
export function showOverview(focus = true) {
   renderLibrary();
   showScreen("overviewScreen", focus);
}

/** Return whether the current game can be edited. */
function editable() {
   if (Session.conflict) {
      notify("storage.conflict");
      return false;
   }
   return Session.status === "active";
}

/** Persist the current game state. */
async function persist() {
   Session.dirty = true;
   const saved = await saveGameState();
   if (saved && [t("storage.failed"), t("storage.conflict")].includes(byId("notification").textContent)) {
      show(
         byId("notification"), false);
   }
   saveIndicator();
   return saved;
}

/** Persist the game and render its current phase. */
async function commit() {
   await persist();
   renderCurrentPhase();
}

/** Render a bidding or taking round. @param {"bid"|"take"} phase */
function renderRound(phase) {
   renderSelectionTable(phase);
   const cards = currentCards(), round = GameState.currentRound;
   byId(`${ phase }ScreenTopInfo`).textContent = t(`round.${ phase }.${ cards === 1 ? "one" : "other" }`, {
      round, dealer : GameState.players[GameState.currentDealerIndex], count : cards
   });

   const trump = GameState.spadeTrump[round];
   if (phase === "bid") {
      show(byId("middleRoundText"), isMiddleRound(GameState));
      show(byId("spadeRadioButtonsP"), requiresTrump());
      byId("spadeRadioButton").checked = trump === true;
      byId("otherTrumpRadioButton").checked = trump === false;
   } else {
      show(byId("spadeTrumpTakeScreen"), ! isMiddleRound(GameState));
      byId("spadeTrumpTakeScreen").textContent = t(trump ? "round.spades" : "round.normal");
      show(byId("takeScreenToBidsButton"), round < GameState.maxRounds);
   }
   renderSelections(phase);
}

/** Render the screen matching the current game phase. @param {boolean} focus */
/** Render the screen matching the current game phase. @param {boolean} focus */
export function renderCurrentPhase(focus = true) {
   const { phase } = GameState;
   if (Session.status === "abandoned") {
      if (phase !== "newGame") {
         showScores(focus);
         return;
      }
      byId("historySummary").textContent = t("library.archivedSummary",
         { players : GameState.players.filter(Boolean).join(", "), round : GameState.currentRound });
      showScreen("historyScreen", focus);
      return;
   }
   if (phase === "newGame") {
      renderPlayers();
      updateSetup(false);
   } else if (phase === "bid" || phase === "take") {
      renderRound(phase);
   } else if (phase === "score") {
      showScores(focus);
      return;
   } else {
      showOverview(focus);
      return;
   }
   showScreen(`${ phase }Screen`, focus);
}

/** Render and display the scoreboard. @param {boolean} focus */
function showScores(focus = true) {
   renderScoreboard();
   show(byId("scoreboardToBidButton"), Session.status === "active");
   show(byId("scoreboardToOtherButtons"), Session.status !== "active");
   showScreen("scoreboardScreen", focus);
}

/** Update selection controls and validation messages. @param {"bid"|"take"} phase */
/** Render the phase-specific selection controls. @param {"bid"|"take"} phase */
function renderSelections(phase) {
   const values = phase === "bid" ? GameState.currentBids : GameState.currentTakes;
   byId(`${ phase }InputTable`).querySelectorAll("button[data-player]").forEach(button => {
      const selected = values[Number(button.dataset.player)] === Number(button.dataset.value);
      button.classList.toggle("highlighted", selected);
      button.setAttribute("aria-pressed", String(selected));
      button.disabled = Session.conflict;
   });
   const status = selectionStatus(values, GameState.players.length, currentCards(), phase);
   byId(`${ phase }InfoRow`).textContent = t("round.ratio", { sum : status.sum, cards : currentCards() });
   show(byId(`${ phase }sFilledAlert`), ! status.complete);
   show(byId(`${ phase }sEqualAlert`), phase === "bid" ? status.sum === currentCards() : status.sum !== currentCards());
   show(byId(`${ phase }ScreenButtonsTable`), ! Session.conflict && status.valid && (phase !== "bid" || trumpChosen()));
   if (phase === "bid") {
      show(byId("spadeTrumpSelectAlert"), ! trumpChosen());
   }
}

/** Check whether replacing the current editing context is allowed. */
const canLeaveGame = () => ! Session.dirty || confirm(t("storage.discardUnsaved"));

/**
 * Start a new game setup session.
 *
 * @returns {Promise<void>}
 */
async function startSetup() {
   if (! canLeaveGame()) {
      return;
   }
   resetGameState();
   beginSession();
   GameState.phase = "newGame";
   GameState.setupRules = captureRules();
   GameState.createdAt = new Date().toISOString();
   await commit();
}

/**
 * Read and validate the values entered in the new-game form.
 *
 * @returns {{inputs: HTMLInputElement[], firstEmpty: number, players: string[],
 *    dealer: number, enough: boolean, unique: boolean, dealerValid: boolean}}
 */
function setupValues() {
   const inputs = Array.from(byId("newGameForm").querySelectorAll("input[data-player-input]"));
   let firstEmpty = inputs.findIndex(input => ! input.value.trim());
   if (firstEmpty < 0) {
      firstEmpty = inputs.length;
   }
   const players = inputs.slice(0, firstEmpty).map(input => input.value.trim());
   const dealerInput = byId("newGameForm").querySelector("input[name=firstDealer]:checked");
   const dealer = dealerInput ? Number(dealerInput.value) : -1;
   return {
      inputs, firstEmpty, players, dealer, enough : players.length >= GameState.setupRules.minPlayers,
      unique : new Set(players).size === players.length, dealerValid : dealer >= 0 && dealer < players.length
   };
}

/**
 * Update setup validation messages and optionally synchronize game state.
 *
 * @param {boolean} changeState
 * @returns {boolean} Whether the setup is valid.
 */
function updateSetup(changeState = true) {
   const setup = setupValues();
   for (let i = 0; i < setup.inputs.length; i++) {
      show(byId(`playerRow${ i }`), i <= setup.firstEmpty || i < Math.min(2, GameState.setupRules.maxPlayers));
      byId(`radioDealer-${ i }`).setAttribute("aria-label", t("accessibility.dealer", {
         name : setup.inputs[i].value.trim() || t("players.default", { number : i + 1 })
      }));
   }
   show(byId("notEnoughPlayersAlert"), ! setup.enough);
   show(byId("doublePlayerNamesAlert"), ! setup.unique);
   show(byId("noValidDealerAlert"), ! setup.dealerValid);
   const valid = setup.enough && setup.unique && setup.dealerValid;
   show(byId("newGameButtonTable"), valid);
   if (changeState) {
      const draft = setup.inputs.map(input => input.value);
      while (draft.length && ! draft[draft.length - 1]) {
         draft.pop();
      }
      GameState.players = draft;
      GameState.currentDealerIndex = setup.dealer;
   }
   return valid;
}

/**
 * Validate and store the players before entering the bidding phase.
 *
 * @returns {Promise<void>}
 */
async function storePlayers() {
   if (! editable() || ! updateSetup()) {
      return;
   }
   const setup = setupValues();
   GameState.players = setup.players;
   GameState.rules = { ...GameState.setupRules };
   GameState.maxCardsThisGame = maxCardsForPlayers(GameState.players.length, GameState.rules.maxCardsPossible);
   GameState.maxRounds = roundCount(GameState.maxCardsThisGame, GameState.rules.roundWithoutTrump);
   GameState.scores = { 0 : Array(GameState.players.length).fill(0) };
   GameState.jsonFileName = `bb${ GameState.createdAt.replace(/\D/g, "").slice(0, 14) }`;
   await enterBids(false);
}

/**
 * Enter the bidding phase for the current round.
 *
 * @param {boolean} preserve Whether existing selections should be preserved.
 * @returns {Promise<void>}
 */
async function enterBids(preserve = true) {
   if (! editable() || GameState.currentRound > GameState.maxRounds) {
      return;
   }
   GameState.phase = "bid";
   if (! preserve) {
      GameState.currentBids = [];
      GameState.currentTakes = [];
      delete GameState.spadeTrump[GameState.currentRound];
   }

   await commit();
}

/**
 * Validate and store the current bids before entering the taking phase.
 *
 * @returns {Promise<void>}
 */
async function storeBids() {
   if (! editable() || GameState.phase !== "bid" || ! trumpChosen() ||
      ! selectionStatus(GameState.currentBids, GameState.players.length, currentCards(), "bid").valid) {
      return;
   }
   GameState.bids[GameState.currentRound] = [...GameState.currentBids];
   GameState.currentTakes = [];
   GameState.phase = "take";
   await commit();
}

/**
 * Validate and store takes, calculate scores, and advance the game.
 *
 * @param {boolean} continueGame Whether to begin the next round immediately.
 * @returns {Promise<void>}
 */
/** Store takes, calculate scores, and advance the game. @param {boolean} continueGame */
async function storeTakes(continueGame) {
   if (! editable() || GameState.phase !== "take" || ! selectionStatus(GameState.currentTakes, GameState.players.length,
      currentCards(), "take").valid) {
      return;
   }
   const round = GameState.currentRound;
   GameState.takes[round] = [...GameState.currentTakes];
   GameState.scores[round] = scoreRound(GameState.bids[round], GameState.currentTakes,
      GameState.rules.spadeDouble && GameState.spadeTrump[round]);
   for (const collection of ["bids", "takes", "scores", "spadeTrump"]) {
      for (const key of Object.keys(GameState[collection])) {
         if (Number(key) > round) {
            delete GameState[collection][key];
         }
      }
   }
   GameState.currentRound++;
   GameState.currentDealerIndex = (GameState.currentDealerIndex + 1) % GameState.players.length;
   GameState.currentBids = [];
   GameState.currentTakes = [];
   if (GameState.currentRound > GameState.maxRounds) {
      Session.status = "completed";
   }
   if (continueGame && Session.status === "active") {
      await enterBids(false);
   } else {
      GameState.phase = "score";
      await commit();
   }
}



/**
 * Navigate back according to the currently displayed game phase.
 *
 * @returns {Promise<void>}
 */
async function back() {
   if (Session.status !== "active") {
      showOverview();
      return;
   }
   if (currentScreen === "bidScreen") {
      if (GameState.currentRound > 1) {
         showScores();
         return;
      }
      if (! editable() || ! canLeaveGame()) {
         return;
      }
      const hasScoredRounds = Object.keys(GameState.scores).some(round => Number(round) > 0);
      if (hasScoredRounds && ! confirm(t("navigation.confirmSetupReset"))) {
         return;
      }
      // A started round-one record must not survive the return to an unsaved setup.
      // Delete before changing memory, and never reuse the tombstoned identifier.
      if (Session.id && Session.revision > 0 && ! await deleteGame(Session.id, Session.revision)) {
         notify("storage.conflict");
         return;
      }
      const players = [...GameState.players], dealer = GameState.currentDealerIndex,
         setupRules = { ...GameState.rules }, date = GameState.createdAt;
      resetGameState();
      beginSession();
      Object.assign(GameState,
         { phase : "newGame", players, currentDealerIndex : dealer, setupRules, createdAt : date });
      await commit();
   } else if (currentScreen === "takeScreen") {
      if (! editable()) {
         return;
      }
      // Back is navigation, not a save: retain any already stored round result.
      GameState.phase = "bid";
      renderCurrentPhase();
   } else if (currentScreen === "scoreboardScreen" &&
      (GameState.phase === "score" || GameState.phase === "bid")) {
      if (GameState.currentRound <= 1 || ! editable()) {
         showOverview();
         return;
      }
      const pendingBids = GameState.phase === "bid" && (
         GameState.currentBids.some(value => value != null) ||
         (requiresTrump() && Object.prototype.hasOwnProperty.call(GameState.spadeTrump, GameState.currentRound)));
      if (pendingBids && ! confirm(t("navigation.confirmPreviousRound"))) {
         return;
      }
      GameState.currentRound--;
      GameState.currentDealerIndex =
         (GameState.currentDealerIndex - 1 + GameState.players.length) % GameState.players.length;
      GameState.currentBids = [...GameState.bids[GameState.currentRound]];
      GameState.currentTakes = [...GameState.takes[GameState.currentRound]];
      GameState.phase = "take";
      // Keep Terug moving backward, but do not uncommit a score merely by viewing it.
      // Preserve dirty/conflict state; only an actual edit or forward action saves.
      renderCurrentPhase();
   } else if (currentScreen === "scoreboardScreen") {
      renderCurrentPhase();
   } else {
      showOverview();
   }
}

/**
 * Validate and save settings from the settings form.
 *
 * @returns {Promise<void>}
 */
async function applySettings() {
   const candidate = {};
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      candidate[key] = definition.type === "boolean"
         ? byId(`${ definition.id }radioId2`).checked : byId(`${ definition.id }numberId`).valueAsNumber;
   }
   const error = validateSettings(candidate);
   if (error) {
      const message = t(error.key, {
         ...error, setting : error.setting ? t(`settings.${ error.setting }`) : ""
      });

      alert(message);
      return;
   }
   if (await saveSettings(candidate)) {
      showOverview();
   }
}

/**
 * Store a bid or take selected by a player.
 *
 * @param {HTMLButtonElement} button
 * @returns {Promise<void>}
 */
async function selection(button) {
   if (! editable() || GameState.phase !== button.dataset.phase) {
      return;
   }
   const player = Number(button.dataset.player), value = Number(button.dataset.value);
   if (! Number.isInteger(player) || player < 0 || player >= GameState.players.length || ! Number.isInteger(value)
      || value < 0 || value > currentCards()) {
      return;
   }
   (GameState.phase === "bid" ? GameState.currentBids : GameState.currentTakes)[player] = value;
   await persist();
   renderSelections(GameState.phase);
}

/**
 * Toggle a scoreboard cell between the score and bid/take details.
 *
 * @param {HTMLButtonElement} button
 * @returns {void}
 */
function toggleScore(button) {
   const round = Number(button.dataset.round), player = Number(button.dataset.player),
      details = button.getAttribute("aria-pressed") !== "true";
   button.setAttribute("aria-pressed", String(details));
   button.textContent =
      details ? t("round.ratio", { sum : GameState.bids[round][player], cards : GameState.takes[round][player] })
         : GameState.scores[round][player];
}

/**
 * Resume a saved game.
 *
 * @param {string} id
 * @param {boolean} discard Whether to bypass the current-session check.
 * @returns {Promise<void>}
 */
async function resume(id, discard = false) {
   if (id === Session.id && ! discard) {
      renderCurrentPhase();
      return;
   }
   if (! canLeaveGame()) {
      return;
   }
   openGame(id);
   renderCurrentPhase();
}

const actions = {
   overview : async () => {
      if (canLeaveGame()) {
         showOverview();
      }
   },
   newGame : startSetup, rules : () => showScreen("gameRulesScreen"),
   settings : () => {
      renderSettings();
      showScreen("settingsScreen");
   }, back, storePlayers, storeBids,
   storeTakesToBids : () => storeTakes(true), storeTakesToScores : () => storeTakes(false),
   continue : () => GameState.phase === "score" ? enterBids(false) : renderCurrentPhase(),
   selection, toggleScore, applySettings, resume : button => resume(button.dataset.id),
   export : button => {
      const { id } = button.dataset;
      if (! id || id === Session.id) {
         downloadSnapshot();
      } else {
         const record = readRecord(id);
         if (record && ! record.deleted) {
            downloadSnapshot(
               { version : 3, phase : record.state.phase, state : record.state });
         }
      }
   },
   retry : async () => {
      await persist();
      if (currentScreen === "overviewScreen") {
         renderLibrary();
      }
   },
   reloadSaved : async () => {
      if (! Session.id || ! canLeaveGame()) {
         return;
      }
      const record = readRecord(Session.id);
      if (record && ! record.deleted) {
         openGame(Session.id);
         renderCurrentPhase();
      } else {
         resetGameState();
         Object.assign(Session, { id : null, dirty : false, conflict : false, revision : 0 });
         showOverview();
      }
   },
   delete : async button => {
      const { id } = button.dataset;
      if (! confirm(t("library.confirmDelete"))) {
         return;
      }
      if (id === Session.id && ! canLeaveGame()) {
         return;
      }
      const unsavedOnly = id === Session.id && Session.revision === 0 && ! readRecord(id);
      if (unsavedOnly || await deleteGame(id, Number(button.dataset.revision))) {
         if (id === Session.id) {
            resetGameState();
            Object.assign(Session, { id : null, dirty : false, conflict : false });
         }
         showOverview();
      } else {
         notify("storage.conflict");
      }
   },
   import : () => byId("importGame").click(),
   clear : async () => {
      if (! confirm(t("library.confirmClear"))) {
         return;
      }
      if (await clearSettingsStorage()) {
         Object.assign(preferences, defaultSettings());
         renderSettings();
         notify("settings.reset");
      }
   }
};

/** Queue an event callback and route failures to the error handler.
 * @param {() => Promise<*>} callback
 * @returns {Promise<*>}
 */
const enqueue = callback => queue = queue.then(callback).catch(handleError);

/**
 * Bind delegated application event handlers once.
 *
 * @returns {void}
 */
export function bindEvents() {
   const app = byId("app");
   if (app.dataset.eventsBound) {
      return;
   }
   // The global save-status panel is outside the screen container.
   document.body.addEventListener("click", event => {
      const trigger = event.target.closest("[data-action]");
      if (! trigger || ! document.body.contains(trigger)) {
         return;
      }

      // A submit button belongs to the form's submit handler. Do not dispatch
      // the same action again through delegated click handling.
      if (trigger.type === "submit" && trigger.form) {
         return;
      }

      const action = Object.prototype.hasOwnProperty.call(actions, trigger.dataset.action)
         && actions[trigger.dataset.action];
      if (action) {
         event.preventDefault();
         void enqueue(() => action(trigger));
      }
   });
   app.addEventListener("submit", event => {
      event.preventDefault();
      const name = event.target.dataset.submitAction;
      if (Object.prototype.hasOwnProperty.call(actions, name)) {
         void enqueue(() => actions[name]());
      }
   });
   app.addEventListener("input", event => {
      if (event.target.closest("#settingsForm")) {
         updateSettingsIndicators();
      }
      if (event.target.matches("[data-player-input]") && editable()) {
         Session.changeId++;
         Session.dirty = true;
         updateSetup();
         void enqueue(() => persist());
      }
   });
   app.addEventListener("change", event => {
      if (event.target.closest("#settingsForm")) {
         updateSettingsIndicators();
      }
      if (event.target.matches("[data-dealer]") && editable()) {
         Session.changeId++;
         Session.dirty = true;
         updateSetup();
         void enqueue(() => persist());
      }
      if (event.target.matches("[data-trump]") && editable() && GameState.phase === "bid") {
         const spades = byId("spadeRadioButton").checked;
         void enqueue(async () => {
            GameState.spadeTrump[GameState.currentRound] = requiresTrump() && spades;
            await persist();
            renderSelections("bid");
         });
      }
      if (event.target.id === "importGame") {
         const file = event.target.files[0];
         event.target.value = "";
         void enqueue(async () => {
            if (! file || ! canLeaveGame()) {
               return;
            }
            if (file.size > 2 * 1024 * 1024) {
               notify("library.invalidImport");
               return;
            }
            let state;
            try { state = validateSnapshot(JSON.parse(await file.text())); } catch (error) {
               console.error(error);
               notify("library.invalidImport");
               return;
            }
            // Setup drafts are not supported library games. Reject before replacing memory.
            if (state.phase === "newGame") {
               notify("library.invalidImport");
               return;
            }
            resetGameState();
            Object.assign(GameState, state);
            beginSession();
            if (state.phase === "score" && state.currentRound > state.maxRounds) {
               Session.status = "completed";
            }
            await persist();
            showOverview();
         });
      }
   });
   window.addEventListener("beforeunload", event => {
      if (Session.dirty) {
         event.preventDefault();
      }
   });
   window.addEventListener("storage", event => {
      if (Session.id && (event.key === null || event.key === STORAGE_KEYS.generation || event.key
         === STORAGE_KEYS.prefix + Session.id)) {
         try {
            const latest = readRecord(Session.id);
            if (generation() !== Session.generation || ! latest || latest.deleted || latest.revision
               !== Session.revision) {
               Session.conflict = true;
            }
         } catch (_) { Session.conflict = true; }
         saveIndicator();
         if (["bidScreen", "takeScreen"].includes(currentScreen)) {
            renderSelections(GameState.phase);
         }
      }
      if (currentScreen === "overviewScreen") {
         renderLibrary();
      }
   });
   app.dataset.eventsBound = "true";
}
