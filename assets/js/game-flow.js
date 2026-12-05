import {
   defaultSettings, GameState, preferences, resetGameState, SETTING_DEFINITIONS, validateSettings
} from "./core-state.js";
import { clearAppStorage, clearSavedGameState, saveGameState, saveSettings } from "./core-storage.js";
import {
   cardsInRound, isMiddleRound, maxCardsForPlayers, roundCount, scoreRound, selectionStatus
} from "./core-utils.js";
import { renderPlayers, renderScoreboard, renderSelectionTable, renderSettings } from "./game-tables.js";
import { t } from "./i18n.js";
import { byId, show } from "./ui-render.js";

let currentScreen = "overviewScreen";
const phaseScreens = {
   newGame : "newGameScreen",
   bid : "bidScreen",
   take : "takeScreen",
   score : "scoreboardScreen"
};
const currentCards = () => cardsInRound(GameState.currentRound,
   GameState.maxCardsThisGame,
   GameState.rules.roundWithoutTrump);

export function notify(key) {
   const node = byId("notification");
   node.textContent = t(key);
   show(node, true);
}

export function handleError(error) {
   console.error(error);
   notify("errors.unexpected");
}

function showScreen(id, focus = true) {
   for (const screen of byId("app").children) {
      show(screen, screen.id === id);
   }
   currentScreen = id;
   if (focus) {
      byId(id).focus();
   }
}

function commit() {
   saveGameState();
   renderCurrentPhase();
}

export function renderCurrentPhase(focus = true) {
   const { phase } = GameState;
   if (phase === "newGame") {
      renderPlayers();
      updateSetup(false);
   } else if (phase === "bid" || phase === "take") {
      renderSelectionTable(phase);
      const cards = currentCards();
      byId(`${ phase }ScreenTopInfo`).textContent =
         t(`round.${ phase }.${ cards === 1 ? "one" : "other" }`, {
            round : GameState.currentRound,
            dealer : GameState.players[GameState.currentDealerIndex],
            count : cards
         });
      if (phase === "bid") {
         const middle = isMiddleRound(GameState);
         show(byId("middleRoundText"), middle);
         show(byId("spadeRadioButtonsP"), GameState.rules.spadeDouble && ! middle);
         byId("spadeRadioButton").checked = GameState.spadeTrump[GameState.currentRound] === true;
         byId("otherTrumpRadioButton").checked =
            GameState.spadeTrump[GameState.currentRound] !== true;
      } else {
         show(byId("spadeTrumpTakeScreen"), ! isMiddleRound(GameState));
         byId("spadeTrumpTakeScreen").textContent =
            t(GameState.spadeTrump[GameState.currentRound] ? "round.spades" : "round.normal");
         show(byId("takeScreenToBidsButton"), GameState.currentRound < GameState.maxRounds);
      }
      renderSelections(phase);
   } else if (phase === "score") {
      renderScoreboard();
   }
   showScreen(phaseScreens[phase] || "overviewScreen", focus);
}

function renderSelections(phase) {
   const values = phase === "bid" ? GameState.currentBids : GameState.currentTakes;
   byId(`${ phase }InputTable`).querySelectorAll("button[data-player]").forEach(button => {
      const selected = values[Number(button.dataset.player)] === Number(button.dataset.value);
      button.classList.toggle("highlighted", selected);
      button.setAttribute("aria-pressed", String(selected));
   });
   const status = selectionStatus(values, GameState.players.length, currentCards(), phase);
   byId(`${ phase }InfoRow`).textContent =
      t("round.ratio", { sum : status.sum, cards : currentCards() });
   show(byId(`${ phase }sFilledAlert`), ! status.complete);
   show(byId(`${ phase }sEqualAlert`),
      phase === "bid" ? status.sum === currentCards() : status.sum !== currentCards());
   show(byId(`${ phase }ScreenButtonsTable`), status.valid);
   if (phase === "bid") {
      show(byId("spadeTrumpSelectAlert"), false);
   }
}

function startSetup(preserve = false) {
   resetGameState(preserve);
   GameState.phase = "newGame";
   GameState.createdAt = new Date().toISOString();
   clearSavedGameState();
   renderCurrentPhase();
   if (preserve) {
      saveGameState();
   }
}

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
      inputs, firstEmpty, players, dealer,
      enough : players.length >= preferences.minPlayers,
      unique : new Set(players).size === players.length,
      dealerValid : dealer >= 0 && dealer < players.length
   };
}

function updateSetup(persist = true) {
   const setup = setupValues();
   for (let i = 0; i < setup.inputs.length; i++) {
      show(byId(`playerRow${ i }`),
         i <= setup.firstEmpty || i < Math.min(2, preferences.maxPlayers));
      byId(`radioDealer-${ i }`).setAttribute("aria-label", t("accessibility.dealer", {
         name : setup.inputs[i].value.trim() || t("players.default", { number : i + 1 })
      }));
   }
   show(byId("notEnoughPlayersAlert"), ! setup.enough);
   show(byId("doublePlayerNamesAlert"), ! setup.unique);
   show(byId("noValidDealerAlert"), ! setup.dealerValid);
   const valid = setup.enough && setup.unique && setup.dealerValid;
   show(byId("newGameButtonTable"), valid);
   // Retain the full form draft in memory; persist only unambiguous valid setups.
   GameState.players = setup.players;
   GameState.currentDealerIndex = setup.dealer;
   if (persist) {
      if (valid) {
         saveGameState();
      } else {
         clearSavedGameState();
      }
   }
   return valid;
}

function storePlayers() {
   if (! updateSetup(false)) {
      return;
   }
   GameState.rules = { ...preferences };
   GameState.maxCardsThisGame =
      maxCardsForPlayers(GameState.players.length, GameState.rules.maxCardsPossible);
   GameState.maxRounds = roundCount(GameState.maxCardsThisGame, GameState.rules.roundWithoutTrump);
   GameState.scores = { 0 : Array(GameState.players.length).fill(0) };
   GameState.jsonFileName = `bb${ GameState.createdAt.replace(/\D/g, "").slice(0, 14) }`;
   enterBids();
}

function enterBids(preserve = false) {
   if (GameState.currentRound > GameState.maxRounds) {
      return;
   }
   GameState.phase = "bid";
   if (! preserve) {
      GameState.currentBids = [];
      GameState.currentTakes = [];
   }
   if (! preserve || ! GameState.rules.spadeDouble || isMiddleRound(GameState)) {
      GameState.spadeTrump[GameState.currentRound] = false;
   }
   commit();
}

function storeBids() {
   if (GameState.phase !== "bid" || ! selectionStatus(GameState.currentBids,
      GameState.players.length,
      currentCards(),
      "bid").valid) {
      return;
   }
   GameState.bids[GameState.currentRound] = [...GameState.currentBids];
   GameState.currentTakes = [];
   GameState.phase = "take";
   commit();
}

function storeTakes(continueGame) {
   if (GameState.phase !== "take" || ! selectionStatus(GameState.currentTakes,
      GameState.players.length,
      currentCards(),
      "take").valid) {
      return;
   }
   const round = GameState.currentRound;
   GameState.takes[round] = [...GameState.currentTakes];
   GameState.scores[round] = scoreRound(GameState.bids[round], GameState.currentTakes,
      GameState.rules.spadeDouble && GameState.spadeTrump[round]);
   // Editing an earlier round invalidates all later history.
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
   if (continueGame && GameState.currentRound <= GameState.maxRounds) {
      enterBids();
   } else {
      GameState.phase = "score";
      commit();
   }
}

function back() {
   if (currentScreen === "bidScreen") {
      if (GameState.currentRound === 1) {
         startSetup(true);
      } else {
         GameState.phase = "score";
         commit();
      }
   } else if (currentScreen === "takeScreen") {
      enterBids(true);
   } else if (currentScreen === "scoreboardScreen") {
      if (GameState.currentRound <= 1) {
         return;
      }
      GameState.currentRound--;
      GameState.currentDealerIndex =
         (GameState.currentDealerIndex - 1 + GameState.players.length) % GameState.players.length;
      GameState.currentBids = [...GameState.bids[GameState.currentRound]];
      GameState.currentTakes = [...GameState.takes[GameState.currentRound]];
      GameState.phase = "take";
      commit();
   } else {
      if (currentScreen === "newGameScreen") {
         clearSavedGameState();
      }
      showScreen("overviewScreen");
   }
}

function applySettings() {
   const candidate = {};
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      candidate[key] = definition.type === "boolean"
         ? byId(`${ definition.id }radioId2`).checked
         : byId(`${ definition.id }numberId`).valueAsNumber;
   }
   const error = validateSettings(candidate);
   if (error) {
      alert(t(error.key,
         { ...error, setting : error.setting ? t(`settings.${ error.setting }`) : "" }));
      return;
   }
   Object.assign(preferences, candidate);
   saveSettings();
   showScreen("overviewScreen");
}

function selection(button) {
   const { phase } = button.dataset;
   if (GameState.phase !== phase) {
      return;
   }
   const player = Number(button.dataset.player);
   const value = Number(button.dataset.value);
   if (! Number.isInteger(player) || player < 0 || player >= GameState.players.length ||
      ! Number.isInteger(value) || value < 0 || value > currentCards()) {
      return;
   }
   const values = phase === "bid" ? GameState.currentBids : GameState.currentTakes;
   values[player] = value;
   saveGameState();
   renderSelections(phase);
}

function toggleScore(button) {
   const round = Number(button.dataset.round), player = Number(button.dataset.player);
   const details = button.getAttribute("aria-pressed") !== "true";
   button.setAttribute("aria-pressed", String(details));
   button.textContent = details ? t("round.ratio", {
      sum : GameState.bids[round][player], cards : GameState.takes[round][player]
   }) : GameState.scores[round][player];
}

const actions = {
   overview : () => showScreen("overviewScreen"),
   newGame : () => startSetup(),
   rules : () => showScreen("gameRulesScreen"),
   settings : () => {
      renderSettings();
      showScreen("settingsScreen");
   },
   back,
   storePlayers,
   storeBids,
   storeTakesToBids : () => storeTakes(true),
   storeTakesToScores : () => storeTakes(false),
   continue : () => enterBids(),
   selection,
   toggleScore,
   applySettings,
   clear : () => {
      clearAppStorage();
      Object.assign(preferences, defaultSettings());
      resetGameState();
      showScreen("overviewScreen");
   }
};

export function bindEvents() {
   const app = byId("app");
   if (app.dataset.eventsBound) {
      return;
   }

   function safely(callback) { try { callback(); } catch (error) { handleError(error); } }

   app.addEventListener("click", event => {
      const trigger = event.target.closest("[data-action]");
      if (! trigger || ! app.contains(trigger)) {
         return;
      }
      event.preventDefault();
      const action = actions[trigger.dataset.action];
      if (action) {
         safely(() => action(trigger));
      }
   });
   app.addEventListener("submit", event => {
      event.preventDefault();
      const action = actions[event.target.dataset.submitAction];
      if (action) {
         safely(() => action());
      }
   });
   app.addEventListener("input", event => {
      if (event.target.matches("[data-player-input]")) {
         safely(() => updateSetup());
      }
   });
   app.addEventListener("change", event => safely(() => {
      if (event.target.matches("[data-player-input], [data-dealer]")) {
         updateSetup();
      }
      if (event.target.matches("[data-trump]") && GameState.phase === "bid") {
         GameState.spadeTrump[GameState.currentRound] = GameState.rules.spadeDouble &&
            ! isMiddleRound(GameState) && byId(
               "spadeRadioButton").checked;
         saveGameState();
      }
   }));
   app.dataset.eventsBound = "true";
}
