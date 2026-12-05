import {
   defaultSettings, freshGameState, GameState, preferences, SETTING_DEFINITIONS, validateSettings
} from "./core-state.js";
import {
   cardsInRound, isMiddleRound, maxCardsForPlayers, roundCount, scoreRound, selectionStatus
} from "./core-utils.js";

export const STORAGE_KEYS = Object.freeze({
   game : "justBoerenbridge.currentGame",
   settings : "justBoerenbridge.settings"
});
export const SCHEMA_VERSION = 2;
let report = () => {};
const warnings = new Set();

export function setStorageReporter(callback) { report = callback; }

function warn(key, error) {
   console.error(key, error);
   if (! warnings.has(key)) {
      warnings.add(key);
      report(key);
   }
}

function read(key) {
   try { return window.localStorage.getItem(key); } catch (error) {
      warn("storage.unavailable",
         error);
      return null;
   }
}

function store(key, value) {
   try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
   } catch (error) {
      warn("storage.failed", error);
      return false;
   }
}

function remove(key) {
   try {
      window.localStorage.removeItem(key);
      return true;
   } catch (error) {
      warn("storage.unavailable", error);
      return false;
   }
}

export function loadSettings() {
   const defaults = defaultSettings();
   try {
      const raw = read(STORAGE_KEYS.settings);
      if (raw) {
         const saved = JSON.parse(raw);
         if (saved.version !== SCHEMA_VERSION || validateSettings(saved.values)) {
            console.error("Settings rejected", new Error("Invalid settings"));
            Object.assign(preferences, defaults);
            return;
         }
         Object.assign(preferences,
            Object.fromEntries(Object.keys(defaults)
               .map(key => [key, saved.values[key]])));
         return;
      }
      // Legacy storage contained entire setting definitions; import ONLY their values.
      const migrated = { ...defaults };
      let found = false;
      for (const key of Object.keys(defaults)) {
         const old = read(key);
         if (old !== null) {
            migrated[key] = JSON.parse(old).value;
            found = true;
         }
      }
      if (found && ! validateSettings(migrated)) {
         Object.assign(preferences, migrated);
         if (saveSettings()) {
            Object.keys(defaults).forEach(remove);
         }
      }
   } catch (error) {
      console.error("Settings rejected", error);
      Object.assign(preferences, defaults);
   }
}

export function saveSettings() {
   return store(STORAGE_KEYS.settings, { version : SCHEMA_VERSION, values : preferences });
}

export function captureGameState() {
   // Copy through JSON: a snapshot must not retain references to mutable arrays.
   return JSON.parse(JSON.stringify({
      version : SCHEMA_VERSION, phase : GameState.phase,
      settings : GameState.rules || preferences, state : GameState
   }));
}

export function saveGameState() {
   return GameState.players.length > 0 ? store(STORAGE_KEYS.game, captureGameState()) : false;
}

export function clearSavedGameState() { return remove(STORAGE_KEYS.game); }

export function clearAppStorage() {
   // Deliberately leave unrelated applications' localStorage entries alone.
   return [STORAGE_KEYS.game, STORAGE_KEYS.settings, ...Object.keys(SETTING_DEFINITIONS)]
      .map(remove).every(Boolean);
}

export function validateSnapshot(snapshot) {
   if (! snapshot || ! [1, SCHEMA_VERSION].includes(snapshot.version)) {
      throw new Error(
         "Unsupported snapshot version");
   }
   const phase = snapshot.phase;
   if (! ["newGame", "bid", "take", "score"].includes(phase)) {
      throw new Error("Invalid phase");
   }
   const source = snapshot.state;
   const rules = source?.rules || snapshot.settings;
   if (! source || validateSettings(rules)) {
      throw new Error("Invalid rules");
   }
   const players = source.players;
   if (! Array.isArray(players) || ! players.length || players.length > rules.maxPlayers ||
      players.some(name => typeof name !== "string" || ! name.trim() || name !== name.trim()) ||
      new Set(players).size !== players.length) {
      throw new Error("Invalid players");
   }
   const count = players.length;
   if (! Number.isInteger(source.currentDealerIndex) || source.currentDealerIndex < 0 ||
      source.currentDealerIndex >= count) {
      throw new Error("Invalid dealer");
   }
   const state = {
      ...freshGameState(), phase, players : [...players],
      currentDealerIndex : source.currentDealerIndex,
      rules : Object.fromEntries(Object.keys(defaultSettings())
         .map(key => [key,
            rules[key]])),
      createdAt : typeof source.createdAt === "string" && Number.isFinite(
         Date.parse(source.createdAt))
         ? source.createdAt : new Date().toISOString(),
      jsonFileName : typeof source.jsonFileName === "string"
         ? source.jsonFileName
         : ""
   };
   if (phase === "newGame") {
      state.rules = null;
      return state;
   }
   if (count < rules.minPlayers) {
      throw new Error("Too few players");
   }
   const maximum = maxCardsForPlayers(count, rules.maxCardsPossible);
   const rounds = roundCount(maximum, rules.roundWithoutTrump);
   if (source.maxCardsThisGame !== maximum || source.maxRounds !== rounds ||
      ! Number.isInteger(source.currentRound) || source.currentRound < 1 ||
      source.currentRound > rounds + (phase === "score" ? 1 : 0) ||
      (phase === "score" && source.currentRound < 2)) {
      throw new Error("Invalid round bounds");
   }
   Object.assign(state, {
      maxCardsThisGame : maximum, maxRounds : rounds,
      currentRound : source.currentRound, scores : { 0 : Array(count).fill(0) }
   });

   function selections(values, cards, required, selectionPhase) {
      if (! Array.isArray(values) || values.length > count) {
         throw new Error("Invalid selections");
      }
      const clean = Array.from(values, value => {
         if (value == null && ! required) {
            return null;
         }
         if (! Number.isInteger(value) || value < 0 || value > cards) {
            throw new Error(
               "Invalid selection");
         }
         return value;
      });
      if (required && ! selectionStatus(clean, count, cards, selectionPhase).valid) {
         throw new Error(
            "Incomplete round");
      }
      return clean;
   }

   for (let round = 1; round <= Math.min(state.currentRound, rounds); round++) {
      const completed = round < state.currentRound;
      const committedBid = completed || (phase === "take" && round === state.currentRound);
      const cards = cardsInRound(round, maximum, rules.roundWithoutTrump);
      const trump = source.spadeTrump?.[round];
      if (trump !== undefined && typeof trump !== "boolean") {
         throw new Error("Invalid trump");
      }
      if (committedBid && typeof trump !== "boolean") {
         throw new Error("Missing trump");
      }
      if (trump === true && (! rules.spadeDouble || isMiddleRound(state, round))) {
         throw new Error(
            "Unexpected trump");
      }
      if (typeof trump === "boolean") {
         state.spadeTrump[round] = trump;
      }
      if (committedBid) {
         state.bids[round] = selections(source.bids?.[round], cards, true, "bid");
      }
      if (completed) {
         state.takes[round] = selections(source.takes?.[round], cards, true, "take");
         state.scores[round] =
            scoreRound(state.bids[round], state.takes[round], rules.spadeDouble && trump);
      }
   }
   if (phase !== "score") {
      const cards = cardsInRound(state.currentRound, maximum, rules.roundWithoutTrump);
      state.currentBids = phase === "take" ? [...state.bids[state.currentRound]]
         : selections(source.currentBids, cards, false, "bid");
      state.currentTakes =
         phase === "take" ? selections(source.currentTakes, cards, false, "take") : [];
   }
   return state;
}

export function readGameState() {
   const raw = read(STORAGE_KEYS.game);
   if (! raw) {
      return null;
   }
   try { return validateSnapshot(JSON.parse(raw)); } catch (error) {
      warn("storage.invalid", error);
      // Keep the original value available for manual recovery; do not overwrite it on startup.
      return null;
   }
}
