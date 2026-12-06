import {
   captureRules, defaultSettings, freshGameState, GameState, preferences, Session, SETTING_DEFINITIONS, validateSettings
} from "./core-state.js";
import {
   cardsInRound, isMiddleRound, maxCardsForPlayers, roundCount, scoreRound, selectionStatus
} from "./core-utils.js";
import { withWriteLock } from "./storage-coordination.js";

export const STORAGE_KEYS = Object.freeze({
   game : "justBoerenbridge.currentGame",
   settings : "justBoerenbridge.settings", prefix : "justBoerenbridge.game.", generation : "justBoerenbridge.generation"
});
export const SCHEMA_VERSION = 3;
let report = () => {};

/**
 * Register a callback for storage-related user notifications.
 *
 * @param {(key: string) => void} callback
 * @returns {void}
 */
export function setStorageReporter(callback) { report = callback; }

/**
 * Log a storage error and notify the application.
 *
 * @param {string} key Translation key for the notification.
 * @param {*} error
 * @returns {void}
 */
function warn(key, error) {
   console.error(key, error);
   report(key);
}

/**
 * Read a raw value from local storage.
 *
 * @param {string} key
 * @returns {string|null}
 */
function raw(key) { return window.localStorage.getItem(key); }

/**
 * Serialize and store a value in local storage.
 *
 * @param {string} key
 * @param {*} value
 * @returns {void}
 */
function put(key, value) { window.localStorage.setItem(key, JSON.stringify(value)); }

/**
 * Return the current storage generation.
 *
 * @returns {string}
 */
export function generation() { return raw(STORAGE_KEYS.generation) || "initial"; }

/**
 * Generate a cryptographically secure storage identifier.
 *
 * @returns {string}
 */
export function newId() {
   const bytes = new Uint8Array(16);
   crypto.getRandomValues(bytes);
   return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

const validId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const gameKey = id => {
   if (! validId(id)) {
      throw new Error("Invalid game id");
   }
   return STORAGE_KEYS.prefix + id;
};

/**
 * Initialize the current editing session.
 *
 * @param {string} id
 * @returns {void}
 */
export function beginSession(id = newId()) {
   let epoch = "initial";
   try { epoch = generation(); } catch (error) { warn("storage.unavailable", error); }
   Object.assign(Session,
      { id, revision : 0, generation : epoch, dirty : true, conflict : false, status : "active", changeId : 0 });
}

/**
 * Create a serializable snapshot of the current game.
 *
 * @returns {Object}
 */
export function captureGameState() {
   return JSON.parse(JSON.stringify({
      version : SCHEMA_VERSION, phase : GameState.phase,
      settings : GameState.rules || GameState.setupRules || captureRules(), state : GameState
   }));
}

/**
 * Load settings from storage, including migration of legacy setting values.
 *
 * @returns {void}
 */
export function loadSettings() {
   const defaults = defaultSettings();
   try {
      const stored = raw(STORAGE_KEYS.settings);
      if (stored) {
         const saved = JSON.parse(stored);
         if (! [2, SCHEMA_VERSION].includes(saved.version) || validateSettings(saved.values)) {
            Object.assign(preferences, defaults);
            warn("storage.unavailable", new Error("Invalid settings"));
            return;
         }
         Object.assign(preferences, Object.fromEntries(Object.keys(defaults).map(key => [key, saved.values[key]])));
         return;
      }
      const migrated = { ...defaults };
      for (const key of Object.keys(defaults)) {
         const old = raw(key);
         if (old !== null) {
            migrated[key] = JSON.parse(old).value;
         }
      }
      if (validateSettings(migrated)) {
         Object.assign(preferences, defaults);
         warn("storage.unavailable", new Error("Invalid legacy settings"));
         return;
      }
      Object.assign(preferences, migrated);
      // Do not write during startup; saveSettings performs the eventual value-only migration.
   } catch (error) {
      Object.assign(preferences, defaults);
      warn("storage.unavailable", error);
   }
}

/**
 * Validate and persist application settings.
 *
 * @param {Object<string, boolean|number>} candidate
 * @returns {Promise<boolean>}
 */
export async function saveSettings(candidate = preferences) {
   if (validateSettings(candidate)) {
      return false;
   }
   try {
      await withWriteLock(() => {
         put(STORAGE_KEYS.settings, { version : SCHEMA_VERSION, values : candidate });
         for (const key of Object.keys(SETTING_DEFINITIONS)) {
            window.localStorage.removeItem(key);
         }
      });
      Object.assign(preferences, candidate);
      return true;
   } catch (error) {
      warn("storage.failed", error);
      return false;
   }
}

/**
 * Validate and normalize a stored game snapshot.
 *
 * @param {Object} snapshot
 * @returns {Object}
 * @throws {Error} If the snapshot is malformed or unsupported.
 */
export function validateSnapshot(snapshot) {
   if (! snapshot || ! [1, 2, SCHEMA_VERSION].includes(snapshot.version)) {
      throw new Error(
         "Unsupported snapshot version");
   }
   const source = snapshot.state, phase = snapshot.phase;
   if (! source || ! ["newGame", "bid", "take", "score"].includes(phase)) {
      throw new Error("Invalid phase");
   }
   const old = snapshot.version === 1;
   const suppliedRules = source.rules || source.setupRules || snapshot.settings;
   if (! suppliedRules || typeof suppliedRules !== "object") {
      throw new Error("Missing rules");
   }
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      if (definition.scope === "game" && ! Object.prototype.hasOwnProperty.call(suppliedRules, key)) {
         throw new Error(
            `Missing rule: ${ key }`);
      }
   }
   let rules = { ...defaultSettings(), ...suppliedRules };
   if (old && phase !== "newGame") {
      const maximum = source.maxCardsThisGame, rounds = source.maxRounds;
      if (! Number.isInteger(maximum) || maximum < 1 || maximum > 51) {
         throw new Error("Invalid legacy maximum");
      }
      if (rounds === maximum * 2 + 1) {
         rules.roundWithoutTrump = true;
      } else if (rounds === maximum * 2 - 1) {
         rules.roundWithoutTrump = false;
      } else {
         throw new Error("Unrecoverable legacy schedule");
      }
      rules.maxCardsPossible = maximum;
      rules.minPlayers = Math.min(rules.minPlayers, source.players?.length || 1);
      rules.maxPlayers = Math.max(rules.maxPlayers, source.players?.length || 1);
      // Historical scores can disambiguate a refreshed spade-double preference.
      const candidates = [false, true].filter(double => {
         for (let round = 1; round < source.currentRound; round++) {
            if (! Array.isArray(source.scores?.[round]) || ! Array.isArray(source.bids?.[round]) || ! Array.isArray(
               source.takes?.[round])) {
               continue;
            }
            const scores = scoreRound(source.bids[round], source.takes[round], double && source.spadeTrump?.[round]);
            if (scores.some((score, i) => score !== source.scores[round][i])) {
               return false;
            }
         }
         return true;
      });
      if (! candidates.length) {
         throw new Error("Inconsistent legacy scoring; retain original for recovery");
      }
      if (candidates.length === 1) {
         rules.spadeDouble = candidates[0];
      }
   }
   if (validateSettings(rules)) {
      throw new Error("Invalid rules");
   }
   rules = captureRules(rules);
   const players = source.players;
   if (! Array.isArray(players) || players.length > rules.maxPlayers || players.some(
      name => typeof name !== "string" || name.length > 256)) {
      throw new Error("Invalid players");
   }
   const state = {
      ...freshGameState(), phase, players : [...players], rules,
      currentDealerIndex : source.currentDealerIndex,
      createdAt : typeof source.createdAt === "string" && Number.isFinite(Date.parse(source.createdAt))
         ? source.createdAt : new Date().toISOString(),
      jsonFileName : typeof source.jsonFileName === "string" ? source.jsonFileName : ""
   };
   if (phase === "newGame") {
      if (! Number.isInteger(source.currentDealerIndex) || source.currentDealerIndex < -1 || source.currentDealerIndex
         >= rules.maxPlayers) {
         throw new Error("Invalid draft dealer");
      }
      state.setupRules = rules;
      state.rules = null;
      return state; // Incomplete/duplicate setup drafts are valid drafts, never valid started games.
   }
   const count = players.length;
   if (count < rules.minPlayers || players.some(name => ! name.trim() || name !== name.trim()) || new Set(players).size
      !== count) {
      throw new Error("Invalid started-game players");
   }
   if (! Number.isInteger(source.currentDealerIndex) || source.currentDealerIndex < 0 || source.currentDealerIndex
      >= count) {
      throw new Error("Invalid dealer");
   }
   const maximum = maxCardsForPlayers(count, rules.maxCardsPossible),
      rounds = roundCount(maximum, rules.roundWithoutTrump);
   if (source.maxCardsThisGame !== maximum || source.maxRounds !== rounds || ! Number.isInteger(source.currentRound)
      || source.currentRound < 1 ||
      source.currentRound > rounds + (phase === "score" ? 1 : 0) || (phase === "score" && source.currentRound
         < 2)) {
      throw new Error("Invalid round bounds");
   }
   Object.assign(state, {
      maxCardsThisGame : maximum, maxRounds : rounds, currentRound : source.currentRound,
      scores : { 0 : Array(count).fill(0) }
   });

   /**
    * Validate and normalize selections for one round.
    *
    * @param {Array< number|null|undefined>} values
    * @param {number} cards
    * @param {boolean} required
    * @param {"bid"|"take"} selectionPhase
    * @returns {Array<number|null>}
    */
   function selections(values, cards, required, selectionPhase) {
      if (! Array.isArray(values) || values.length > count) {
         throw new Error("Invalid selections");
      }
      const clean = Array.from(values, value => {
         if (value == null && ! required) {
            return null;
         }
         if (! Number.isInteger(value) || value < 0 || value > cards) {
            throw new Error("Invalid selection");
         }
         return value;
      });
      if (required && ! selectionStatus(clean, count, cards, selectionPhase).valid) {
         throw new Error("Incomplete round");
      }
      return clean;
   }

   for (let round = 1; round <= Math.min(state.currentRound, rounds); round++) {
      const completed = round < state.currentRound,
         committedBid = completed || (phase === "take" && round === state.currentRound);
      const cards = cardsInRound(round, maximum, rules.roundWithoutTrump);
      let trump = source.spadeTrump?.[round];
      if (trump != null && typeof trump !== "boolean") {
         throw new Error("Invalid trump");
      }
      if (! rules.spadeDouble || isMiddleRound(state, round)) {
         trump = false;
      }
      if (committedBid && typeof trump !== "boolean") {
         throw new Error("Missing trump");
      }
      if (typeof trump === "boolean") {
         state.spadeTrump[round] = trump;
      }
      if (committedBid) {
         state.bids[round] = selections(source.bids?.[round], cards, true, "bid");
      }
      if (completed) {
         state.takes[round] = selections(source.takes?.[round], cards, true, "take");
         state.scores[round] = scoreRound(state.bids[round], state.takes[round], rules.spadeDouble && trump);
      }
   }
   if (phase !== "score") {
      const cards = cardsInRound(state.currentRound, maximum, rules.roundWithoutTrump);
      state.currentBids =
         phase === "take" ? [...state.bids[state.currentRound]] : selections(source.currentBids, cards, false, "bid");
      state.currentTakes = phase === "take" ? selections(source.currentTakes, cards, false, "take") : [];
   }
   return state;
}

/**
 * Wrap a game state in the current snapshot format.
 *
 * @param {Object} state
 * @returns {Object}
 */
function snapshotFor(state) {
   return {
      version : SCHEMA_VERSION, phase : state.phase, state, settings : state.rules || state.setupRules
   };
}

/**
 * Read and validate a saved game record.
 *
 * @param {string} id
 * @returns {Object|null}
 */
export function readRecord(id) {
   const text = raw(gameKey(id));
   if (! text) {
      return null;
   }
   const record = JSON.parse(text);
   if (record.generation !== generation()) {
      return null;
   }
   if (record.deleted) {
      return record;
   }
   if (record.id !== id || record.schemaVersion !== SCHEMA_VERSION || ! Number.isInteger(record.revision)
      || record.revision < 1 ||
      ! ["active", "completed", "abandoned"].includes(record.status)) {
      throw new Error("Invalid game record");
   }
   record.state = validateSnapshot(snapshotFor(record.state));
   if ((record.status === "completed") !== (record.state.phase === "score" && record.state.currentRound
      > record.state.maxRounds)) {
      throw new Error("Invalid completion status");
   }
   return record;
}

/**
 * Validate and save a game snapshot if its expected revision is current.
 *
 * @param {Object} snapshot
 * @param {Object} expected
 * @param {"active"|"completed"|"abandoned"} status
 * @returns {Promise<{record?: Object, conflict?: boolean}>}
 */
export async function saveSnapshot(snapshot, expected, status = "active") {
   const state = validateSnapshot(snapshot);
   return withWriteLock(() => {
      if (generation() !== expected.generation) {
         return { conflict : true };
      }
      const latest = readRecord(expected.id);
      if (latest?.deleted || (latest ? latest.revision !== expected.revision : expected.revision
         !== 0)) {
         return { conflict : true };
      }
      const now = new Date().toISOString();
      if (! ["active", "completed", "abandoned"].includes(status) ||
         ((status === "completed") !== (state.phase === "score" && state.currentRound
            > state.maxRounds))) {
         throw new Error("Invalid save status");
      }
      const record = {
         schemaVersion : SCHEMA_VERSION, id : expected.id, generation : expected.generation,
         revision : expected.revision + 1, status, createdAt : state.createdAt, updatedAt : now,
         completedAt : status === "completed" ? now : null, state
      };
      put(gameKey(record.id), record);
      return { record };
   });
}

/**
 * Save the current game state for the active session.
 *
 * @returns {Promise<boolean>}
 */
export async function saveGameState() {
   Session.dirty = true;
   if (Session.conflict) {
      report("storage.conflict");
      return false;
   }
   if (! Session.id) {
      beginSession();
   }
   try {
      const changeId = Session.changeId;
      const result = await saveSnapshot(captureGameState(), { ...Session }, Session.status);
      if (result.conflict) {
         Session.conflict = true;
         report("storage.conflict");
         return false;
      }
      Session.revision = result.record.revision;
      Session.dirty = Session.changeId !== changeId;
      return true;
   } catch (error) {
      warn("storage.failed", error);
      return false;
   }
}

/**
 * List all non-deleted saved games sorted by modification time.
 *
 * @returns {Object[]}
 */
export function listGames() {
   const result = [];
   try {
      const storage = window.localStorage;
      for (let i = 0; i < storage.length; i++) {
         const key = storage.key(i);
         if (! key?.startsWith(STORAGE_KEYS.prefix)) {
            continue;
         }
         try {
            const record = readRecord(key.slice(STORAGE_KEYS.prefix.length));
            if (record && ! record.deleted) {
               result.push(record);
            }
         } catch (error) { warn("storage.invalid", error); }
      }
   } catch (error) { warn("storage.unavailable", error); }
   return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Load a saved game into the shared game and session state.
 *
 * @param {string} id
 * @returns {Object}
 */
export function openGame(id) {
   const record = readRecord(id);
   if (! record || record.deleted) {
      throw new Error("Game no longer exists");
   }
   Object.assign(GameState, freshGameState(), record.state);
   Object.assign(Session, {
      id, revision : record.revision, generation : record.generation, dirty : false, conflict : false,
      status : record.status, changeId : 0
   });
   return record;
}

/**
 * Delete a saved game using a revision-checked tombstone.
 *
 * @param {string} id
 * @param {number} expectedRevision
 * @returns {Promise<boolean>}
 */
export async function deleteGame(id, expectedRevision) {
   return withWriteLock(() => {
      const record = readRecord(id);
      if (! record || record.deleted || record.revision !== expectedRevision) {
         return false;
      }
      put(gameKey(id), {
         schemaVersion : SCHEMA_VERSION, id, generation : generation(), revision : record.revision + 1, deleted : true
      });
      return true;
   });
}

/**
 * Migrate the legacy single-game storage record into the game library.
 *
 * @returns {Promise<boolean>}
 */
export async function migrateLegacyGame() {
   try {
      return await withWriteLock(() => {
         const text = raw(STORAGE_KEYS.game);
         if (! text) {
            return false;
         }
         const snapshot = JSON.parse(text), state = validateSnapshot(snapshot);
         const id = "legacy-current", key = gameKey(id);
         // Deterministic destination makes retry after an interrupted migration idempotent.
         if (raw(key)) {
            // Never remove the only source merely because a destination key exists.
            const existing = JSON.parse(raw(key));
            if (existing.legacySource !== text) {
               throw new Error("Legacy migration destination already exists");
            }
         } else {
            const completed = state.phase === "score" && state.currentRound > state.maxRounds;
            put(key, {
               schemaVersion : SCHEMA_VERSION, id, generation : generation(), revision : 1,
               status : completed ? "completed" : "active", createdAt : state.createdAt,
               updatedAt : state.createdAt, completedAt : completed ? state.createdAt : null, legacySource : text, state
            });
         }
         window.localStorage.removeItem(STORAGE_KEYS.game); // Only after destination was written.
         if (snapshot.version === 1) {
            report("storage.legacyRules");
         }
         return true;
      });
   } catch (error) {
      warn("storage.invalid", error);
      return false;
   }
}

/**
 * Logically clear application-owned storage while preserving unrelated data.
 *
 * @returns {Promise<boolean>}
 */
export async function clearAppStorage() {
   try {
      await withWriteLock(() => {
         // Logical clear first. Stale tabs retain the old generation and cannot resurrect records.
         window.localStorage.setItem(STORAGE_KEYS.generation, newId());
         const storage = window.localStorage, keys = [];
         for (let i = 0; i < storage.length; i++) {
            keys.push(storage.key(i));
         }
         for (const key of keys) {
            if (key?.startsWith(STORAGE_KEYS.prefix) || [STORAGE_KEYS.game, STORAGE_KEYS.settings,
               ...Object.keys(SETTING_DEFINITIONS)].includes(key)) {
               storage.removeItem(key);
            }
         }
      });
      return true;
   } catch (error) {
      warn("storage.failed", error);
      return false;
   }
}
