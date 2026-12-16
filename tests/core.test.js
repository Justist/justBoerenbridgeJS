import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
   captureRules, defaultSettings, GameState, preferences, resetGameState, Session, validateSettings
} from "../assets/js/core-state.js";
import {
   beginSession, captureGameState, clearSettingsStorage, deleteGame, listGames, loadSettings, migrateLegacyGame,
   openGame, readRecord, saveGameState, saveSettings, saveSnapshot, setStorageReporter, STORAGE_KEYS, validateSnapshot
} from "../assets/js/core-storage.js";
import {
   cardsInRound, maxCardsForPlayers, playerOrder, roundCount, scoreRound, selectionStatus, totalScores
} from "../assets/js/core-utils.js";
import { loadLocale, parseLocaleYaml, setMessages, t } from "../assets/js/i18n.js";

const catalogue = parseLocaleYaml(readFileSync(new URL("../assets/locales/nl-NL.yaml", import.meta.url), "utf8"));

function memoryStorage() {
   const data = new Map();
   return {
      get length() { return data.size; }, key : i => [...data.keys()][i] ?? null,
      getItem : key => data.get(key) ?? null, setItem : (key, value) => data.set(key, String(value)),
      removeItem : key => data.delete(key), clear : () => data.clear()
   };
}

function started() {
   resetGameState();
   beginSession();

   const players = ["Alice", "Bob"];
   const rules = captureRules();
   const maximum = maxCardsForPlayers(
      players.length,
      rules.maxCardsPossible
   );

   Object.assign(GameState, {
      phase : "bid",
      players,
      rules,
      currentDealerIndex : 0,
      currentRound : 1,
      maxCardsThisGame : maximum,
      maxRounds : roundCount(maximum, rules.roundWithoutTrump),
      createdAt : "2026-01-01T12:00:00.000Z",
      scores : { 0 : [0, 0] },
      spadeTrump : { 0 : false, 1 : false }
   });

   return captureGameState();
}

test.beforeEach(() => {
   globalThis.window = { localStorage : memoryStorage() };
   Object.defineProperty(globalThis, "crypto", { configurable : true, value : webcrypto });
   let tail = Promise.resolve();
   Object.defineProperty(globalThis, "navigator", {
      configurable : true, value : {
         locks : {
            request : (_, callback) => {
               const task = tail.then(callback);
               tail = task.catch(() => {});
               return task;
            }
         }
      }
   });
   Object.assign(preferences, defaultSettings());
   resetGameState();
   Object.assign(Session,
      {
         id : null, dirty : false, conflict : false, revision : 0, generation : "initial", status : "active",
         changeId : 0
      });
   setStorageReporter(() => {});
   setMessages(catalogue);
});
test("catalogue and literal named placeholders", () => {
   assert.ok(Object.keys(catalogue).length > 80);
   assert.equal(t("players.default", { number : 2 }), "Speler 2");
   assert.equal(t("round.bid.one", { round : 1, dealer : "$&", count : 1 }), "1e ronde, $& deelt 1 kaart");
});
test("missing translations and parameters are errors", () => {
   assert.throws(() => t("missing"));
   assert.throws(() => t("players.default"));
});
test("YAML supports comments, BOM, CRLF and block forms", () => {
   const result = parseLocaleYaml(
      "\uFEFF# comment\r\na: \"text\"\r\nb: >-\r\n  first\r\n  second\r\nc: |-\r\n  first\r\n  second");
   assert.deepEqual({ ...result }, { a : "text", b : "first second", c : "first\nsecond" });
});
test("YAML rejects duplicates, nesting, tags and non-string values", () => {
   for (const source of ["a: \"x\"\na: \"y\"", "a:\n  b: \"x\"", "a: false", "a: !tag text"]) {
      assert.throws(
         () => parseLocaleYaml(source));
   }
});
test("folded paragraphs retain paragraph boundaries", () => {
   assert.equal(parseLocaleYaml("a: >-\n  first\n  line\n\n  next\n  paragraph\n\nb: \"ok\"").a,
      "first line\nnext paragraph");
});
test("literal paragraphs retain all internal blank lines", () => {
   assert.equal(parseLocaleYaml("a: |-\n  first\n\n  next\n\nb: \"ok\"").a, "first\n\nnext");
});
test("folded blocks preserve more-indented content", () => {
   assert.equal(parseLocaleYaml("a: >-\n  first\n    indented\n  next").a, "first\n  indented\nnext");
});
test("locale HTTP failure does not replace the installed catalogue", async () => {
   await assert.rejects(loadLocale("ignored", { fetchImpl : async () => ({ ok : false, status : 404 }) }));
   assert.equal(t("meta.language"), "nl-NL");
});
test("invalid YAML never installs a partial catalogue", async () => {
   await assert.rejects(
      loadLocale("ignored", { fetchImpl : async () => ({ ok : true, text : async () => "a: \"x\"\na: \"y\"" }) }));
   assert.equal(t("meta.language"), "nl-NL");
});
test("a hanging fetch is bounded and aborted", async () => {
   let signal;
   await assert.rejects(loadLocale("ignored", {
      timeoutMs : 20, fetchImpl : (_, options) => {
         signal = options.signal;
         return new Promise(() => {});
      }
   }), /timed out/);
   assert.equal(signal.aborted, true);
});
test("a hanging response body is bounded too", async () => {
   await assert.rejects(loadLocale("ignored",
      { timeoutMs : 20, fetchImpl : async () => ({ ok : true, text : () => new Promise(() => {}) }) }), /timed out/);
});
test("supplemental locale merges instead of deleting existing strings", async () => {
   await loadLocale("ignored",
      { merge : true, fetchImpl : async () => ({ ok : true, text : async () => "new.key: \"value\"" }) });
   assert.equal(t("new.key"), "value");
   assert.equal(t("meta.language"), "nl-NL");
});
test("card schedules with and without middle round", () => {
   assert.deepEqual(Array.from({ length : 7 }, (_, i) => cardsInRound(i + 1, 3, true)), [1, 2, 3, 3, 3, 2, 1]);
   assert.deepEqual(Array.from({ length : 5 }, (_, i) => cardsInRound(i + 1, 3, false)), [1, 2, 3, 2, 1]);
});
test("maximum cards reserves an undealt card and obeys cap", () => {
   assert.equal(maxCardsForPlayers(4, 51), 12);
   assert.equal(maxCardsForPlayers(5, 51), 10);
   assert.equal(maxCardsForPlayers(2, 10), 10);
   assert.equal(roundCount(10, true), 21);
   assert.equal(roundCount(10, false), 19);
});
test("scores exact bids, misses, zero bids and spade double", () => {
   assert.deepEqual(scoreRound([0, 2, 4], [0, 2, 2]), [10, 16, -6]);
   assert.deepEqual(scoreRound([0, 2, 4], [0, 2, 2], true), [20, 32, -12]);
});
test("selection validation distinguishes zero, null, holes and invalid totals", () => {
   assert.equal(selectionStatus([0, 0], 2, 1, "bid").valid, true);
   assert.equal(selectionStatus([0, 1], 2, 1, "take").valid, true);
   for (const values of [[0, null], new Array(2), [0, 2]]) {
      assert.equal(selectionStatus(values, 2, 1, "bid").valid,
         false);
   }
});
test("dealer ordering rotates indices", () => {
   assert.deepEqual(playerOrder(3, 1, true), [2, 0, 1]);
   assert.deepEqual(playerOrder(3, 1, false), [0, 1, 2]);
});
test("settings accept all numeric boundary values", () => {
   const settings = defaultSettings();

   assert.equal(validateSettings({ ...settings, minPlayers : 1, maxPlayers : 51, maxCardsPossible : 51 }), null);
   assert.equal(validateSettings({ ...settings, minPlayers : 51, maxPlayers : 51, maxCardsPossible : 1 }), null);

   assert.ok(validateSettings({ ...settings, minPlayers : 0 }));
   assert.ok(validateSettings({ ...settings, maxPlayers : 52 }));
   assert.ok(validateSettings({ ...settings, maxCardsPossible : 0 }));
});

test("settings reject fractions, NaN, wrong boolean types and inverted limits", () => {
   assert.equal(validateSettings(defaultSettings()), null);
   for (const patch of
      [{ minPlayers : 0 }, { minPlayers : 2.5 }, { maxPlayers : NaN }, { minPlayers : 4, maxPlayers : 3 },
         { spadeDouble : "false" }]) {
      assert.ok(validateSettings({ ...defaultSettings(), ...patch }));
   }
});
test("UI preferences are excluded from captured game rules", () => {
   assert.equal(captureRules().dealerLast, undefined);
   assert.equal(captureRules().spadeDouble, true);
});
test("reset clears all fields and optionally preserves setup", () => {
   started();
   resetGameState(true);
   assert.deepEqual(GameState.players, ["Alice", "Bob"]);
   assert.equal(GameState.maxCardsThisGame, -1);
   assert.equal(GameState.createdAt, null);
   assert.equal(GameState.rules, null);
   resetGameState();
   assert.deepEqual(GameState.players, []);
});
test("snapshots own their arrays", () => {
   const saved = started();
   GameState.players[0] = "Changed";
   assert.equal(saved.state.players[0], "Alice");
});
test("snapshot validation allowlists fields", () => {
   const saved = started();
   saved.state.untrusted = "discard";
   saved.state.reset = "discard";
   const state = validateSnapshot(saved);
   assert.equal(state.untrusted, undefined);
   assert.equal(state.reset, undefined);
});
test("snapshot validation rejects wrong bounds and malformed values", () => {
   for (const patch of
      [{ currentRound : 0 }, { currentDealerIndex : 2 }, { maxRounds : 999 }, { players : ["Alice", "Alice"] },
         { currentBids : [2, 0] }]) {
      const saved = started();
      Object.assign(saved.state, patch);
      assert.throws(() => validateSnapshot(saved));
   }
   const saved = started();
   saved.phase = "invalid";
   assert.throws(() => validateSnapshot(saved));
});
test("partial sparse selections survive JSON serialisation", () => {
   started();
   GameState.currentBids[1] = 0;
   assert.deepEqual(validateSnapshot(captureGameState()).currentBids, [null, 0]);
});
test("completed scores are recalculated and future rounds discarded", () => {
   started();
   Object.assign(GameState, {
      phase : "score", currentRound : 2, currentDealerIndex : 1,
      bids : { 1 : [0, 0], 99 : [0, 0] }, takes : { 1 : [1, 0] }, scores : { 1 : [999, 999] }
   });
   const state = validateSnapshot(captureGameState());
   assert.deepEqual(state.scores[1], [-3, 10]);
   assert.deepEqual(totalScores(state), [-3, 10]);
   assert.equal(state.bids[99], undefined);
});
test("take-phase snapshots require valid committed bids", () => {
   const saved = started();
   saved.phase = "take";
   saved.state.bids[1] = [0, 1];
   assert.throws(() => validateSnapshot(saved));
   saved.state.bids[1] = [0, 0];
   assert.deepEqual(validateSnapshot(saved).currentBids, [0, 0]);
});
test("started-game rules remain separate from next-game preferences", () => {
   started();
   preferences.maxCardsPossible = 3;
   assert.equal(GameState.rules.maxCardsPossible, 10);
});
test("incomplete and duplicate setup drafts can be restored", () => {
   const saved = started();
   saved.phase = "newGame";
   saved.state.players = ["Alice", "", "Alice"];
   saved.state.currentDealerIndex = -1;
   assert.deepEqual(validateSnapshot(saved).players, ["Alice", "", "Alice"]);
});
test("draft setup limits remain independent of defaults", () => {
   const saved = started();
   saved.phase = "newGame";
   preferences.maxPlayers = 1;
   assert.equal(validateSnapshot(saved).setupRules.maxPlayers, 8);
});
test("legacy setting labels and definitions are not imported", async () => {
   window.localStorage.setItem("maxPlayers", JSON.stringify({ value : 4, text : "wrong", max : 999 }));
   loadSettings();
   assert.equal(preferences.maxPlayers, 4);
   assert.equal(await saveSettings(), true);

   const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.settings));
   assert.equal(saved.values.maxPlayers, 4);
   assert.equal(saved.values.text, undefined);
   assert.equal(window.localStorage.getItem("maxPlayers"), null);
});

test("invalid settings are rejected without changing preferences or storage", async () => {
   const valid = { ...defaultSettings(), maxPlayers : 4 };
   assert.equal(await saveSettings(valid), true);

   const beforePreferences = { ...preferences };
   const beforeStorage = window.localStorage.getItem(STORAGE_KEYS.settings);

   const invalid = { ...valid, maxPlayers : 0 };
   assert.equal(await saveSettings(invalid), false);

   assert.deepEqual(preferences, beforePreferences);
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.settings), beforeStorage);
});
test("legacy v1 round schedule overrides refreshed preferences", () => {
   const saved = started();
   saved.version = 1;
   delete saved.state.rules;
   saved.settings =
      { ...defaultSettings(), maxCardsPossible : 3, roundWithoutTrump : false, minPlayers : 3, maxPlayers : 3 };
   const state = validateSnapshot(saved);
   assert.equal(state.maxRounds, 21);
   assert.equal(state.rules.roundWithoutTrump, true);
   assert.equal(state.rules.maxCardsPossible, 10);
});
test("legacy scoring can disambiguate a refreshed spade-double flag", () => {
   const saved = started();
   saved.version = 1;
   delete saved.state.rules;
   saved.phase = "score";
   Object.assign(saved.state, {
      currentRound : 2, bids : { 1 : [0, 0] }, takes : { 1 : [1, 0] }, scores : { 1 : [-6, 20] },
      spadeTrump : { 1 : true }
   });
   saved.settings = { ...defaultSettings(), spadeDouble : false };
   assert.equal(validateSnapshot(saved).rules.spadeDouble, true);
});
test("setup drafts are not saved as games", async () => {
   resetGameState();
   beginSession();
   GameState.phase = "newGame";
   GameState.setupRules = captureRules();

   assert.equal(await saveGameState(), true);
   assert.equal(listGames().length, 0);
   assert.equal(Session.dirty, false);
});

test("separate games survive saving another game", async () => {
   started();
   await saveGameState();
   const first = Session.id;
   started();
   GameState.players[0] = "Carol";
   await saveGameState();
   assert.equal(listGames().length, 2);
   assert.equal(readRecord(first).state.players[0], "Alice");
});
test("invalid game ids are rejected", () => {
   for (const id of ["", "../other", "with spaces", "x".repeat(101), null]) {
      assert.throws(() => readRecord(id));
   }
});

test("opening a saved game does not write storage", async () => {
   started();
   await saveGameState();
   const { id } = Session;
   window.localStorage.setItem = () => { throw new Error("Unexpected write"); };
   assert.equal(openGame(id).state.phase, "bid");
});
test("a changed storage generation causes a save conflict", async () => {
   const snapshot = started();
   await saveGameState();

   const expected = { ...Session };
   const beforeStorage = window.localStorage.getItem(STORAGE_KEYS.prefix + Session.id);
   window.localStorage.setItem(STORAGE_KEYS.generation, "another-tab");

   const result = await saveSnapshot(snapshot, expected);

   assert.equal(result.conflict, true);
   assert.equal(readRecord(Session.id), null);
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.prefix + Session.id), beforeStorage);
});

test("stale revisions cannot overwrite a more recent move", async () => {
   const snapshot = started();
   await saveGameState();
   const stale = { ...Session };
   GameState.currentBids = [0];
   await saveGameState();
   const result = await saveSnapshot(snapshot, stale);
   assert.equal(result.conflict, true);
   assert.deepEqual(readRecord(Session.id).state.currentBids, [0]);
});
test("competing same-revision writes are serialised", async () => {
   const snapshot = started();
   await saveGameState();
   const expected = { ...Session };
   const results = await Promise.all([saveSnapshot(snapshot, expected), saveSnapshot(snapshot, expected)]);
   assert.equal(results.filter(result => result.conflict).length, 1);
});
test("deletion rejects a stale revision and preserves the game", async () => {
   started();
   await saveGameState();

   const result = await deleteGame(Session.id, Session.revision - 1);

   assert.equal(result, false);
   assert.ok(readRecord(Session.id));
   assert.equal(listGames().length, 1);
});

test("deletion tombstones prevent resurrection", async () => {
   const snapshot = started();
   await saveGameState();
   const expected = { ...Session };
   assert.equal(await deleteGame(Session.id, Session.revision), true);
   assert.equal((await saveSnapshot(snapshot, expected)).conflict, true);
   assert.equal(listGames().length, 0);
});
test("clearing settings removes only application settings", async () => {
   const settings = {
      ...defaultSettings(),
      maxCardsPossible : 3,
      dealerLast : true
   };

   assert.equal(await saveSettings(settings), true);
   window.localStorage.setItem("unrelated", "keep");

   assert.ok(window.localStorage.getItem(STORAGE_KEYS.settings));
   assert.equal(window.localStorage.getItem("maxCardsPossible"), null);

   started();

   assert.equal(
      await saveGameState(),
      true,
      "The fixture game must save successfully before clearing settings"
   );

   const gameId = Session.id;
   const before = readRecord(gameId);

   assert.ok(before, "The fixture game must exist before clearing settings");
   assert.equal(before.state.maxCardsThisGame, 3);
   assert.equal(before.state.maxRounds, 7);

   assert.equal(await clearSettingsStorage(), true);

   assert.equal(window.localStorage.getItem(STORAGE_KEYS.settings), null);
   assert.equal(window.localStorage.getItem("maxCardsPossible"), null);
   assert.equal(window.localStorage.getItem("dealerLast"), null);
   assert.equal(window.localStorage.getItem("unrelated"), "keep");

   const after = readRecord(gameId);

   assert.ok(after, "Clearing settings must preserve the saved game");
   assert.deepEqual(after, before);
});
test("legacy migration keeps the source until the destination write succeeds", async () => {
   const snapshot = started();
   snapshot.version = 2;
   window.localStorage.setItem(STORAGE_KEYS.game, JSON.stringify(snapshot));
   const put = window.localStorage.setItem;
   window.localStorage.setItem = () => { throw new Error("quota"); };
   const log = console.error;
   console.error = () => {};
   try { assert.equal(await migrateLegacyGame(), false); } finally { console.error = log; }
   assert.ok(window.localStorage.getItem(STORAGE_KEYS.game));
   window.localStorage.setItem = put;
   assert.equal(await migrateLegacyGame(), true);
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.game), null);
   assert.equal(listGames().length, 1);
});
test("invalid legacy JSON remains available for manual recovery", async () => {
   window.localStorage.setItem(STORAGE_KEYS.game, "broken");
   const log = console.error;
   console.error = () => {};
   try { assert.equal(await migrateLegacyGame(), false); } finally { console.error = log; }
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.game), "broken");
});
test("quota failure preserves dirty memory and permits retry", async () => {
   started();
   const original = window.localStorage.setItem;
   window.localStorage.setItem = () => { throw new Error("quota"); };
   const log = console.error;
   console.error = () => {};
   try { assert.equal(await saveGameState(), false); } finally { console.error = log; }
   assert.equal(Session.dirty, true);
   assert.equal(GameState.players[0], "Alice");
   window.localStorage.setItem = original;
   assert.equal(await saveGameState(), true);
   assert.equal(Session.dirty, false);
});
test("denied localStorage access is caught", () => {
   globalThis.window = Object.defineProperty({}, "localStorage", { get() { throw new Error("denied"); } });
   const log = console.error;
   console.error = () => {};
   try {
      loadSettings();
      assert.deepEqual(preferences, defaultSettings());
      assert.deepEqual(listGames(), []);
   } finally { console.error = log; }
});
