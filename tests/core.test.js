import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultSettings, GameState, preferences, resetGameState, validateSettings } from "assets/js/core-state";
import {
  captureGameState, clearAppStorage, loadSettings, readGameState, saveGameState, saveSettings, setStorageReporter,
  STORAGE_KEYS, validateSnapshot
} from "assets/js/core-storage";
import {
  cardsInRound, maxCardsForPlayers, playerOrder, roundCount, scoreRound, selectionStatus, totalScores
} from "assets/js/core-utils";
import { parseLocaleYaml, setMessages, t } from "assets/js/i18n";

const catalogue = parseLocaleYaml(readFileSync(new URL("../assets/locales/nl-NL.yaml", import.meta.url), "utf8"));

function memoryStorage() {
   const data = new Map();
   return {
      getItem : key => data.get(key) ?? null, setItem : (key, value) => data.set(key, String(value)),
      removeItem : key => data.delete(key), clear : () => data.clear()
   };
}

function started() {
   resetGameState();
   Object.assign(GameState, {
      phase : "bid", players : ["Alice", "Bob"], rules : defaultSettings(),
      currentDealerIndex : 0, currentRound : 1, maxCardsThisGame : 10, maxRounds : 21,
      createdAt : "2026-01-01T12:00:00.000Z", scores : { 0 : [0, 0] }, spadeTrump : { 0 : false, 1 : false }
   });
   return captureGameState();
}

test("catalogue parses, contains string values and resolves named placeholders", () => {
   setMessages(catalogue);
   assert.ok(Object.keys(catalogue).length > 80);
   assert.equal(t("players.default", { number : 2 }), "Speler 2");
   assert.equal(t("round.bid.one", { round : 1, dealer : "$&", count : 1 }), "1e ronde, $& deelt 1 kaart");
});
test("missing messages and missing parameters fail visibly to the developer", () => {
   setMessages(catalogue);
   assert.throws(() => t("missing"));
   assert.throws(() => t("players.default"));
});
test("YAML supports comments, CRLF, quoted strings, folded and literal blocks", () => {
   const parsed = parseLocaleYaml(
      "# comment\r\na: \"tekst\"\r\nb: >-\r\n  first\r\n  second\r\nc: |-\r\n  first\r\n  second");
   assert.deepEqual({ ...parsed }, { a : "tekst", b : "first second", c : "first\nsecond" });
});
test("YAML rejects duplicates, unsupported nesting, non-string values and tags", () => {
   for (const source of ["a: \"x\"\na: \"y\"", "a:\n  b: \"x\"", "a: false", "a: !tag text"]) {
      assert.throws(() => parseLocaleYaml(source));
   }
});
test("card schedule includes the optional three maximum-card rounds", () => {
   assert.deepEqual(Array.from({ length : 7 }, (_, i) => cardsInRound(i + 1, 3, true)), [1, 2, 3, 3, 3, 2, 1]);
   assert.deepEqual(Array.from({ length : 5 }, (_, i) => cardsInRound(i + 1, 3, false)), [1, 2, 3, 2, 1]);
});
test("maximum cards reserves an undealt card and obeys the cap", () => {
   assert.equal(maxCardsForPlayers(4, 51), 12);
   assert.equal(maxCardsForPlayers(5, 51), 10);
   assert.equal(maxCardsForPlayers(2, 10), 10);
   assert.equal(roundCount(10, true), 21);
   assert.equal(roundCount(10, false), 19);
});
test("scoring handles exact bids, misses, zero bids and double points", () => {
   assert.deepEqual(scoreRound([0, 2, 4], [0, 2, 2]), [10, 16, -6]);
   assert.deepEqual(scoreRound([0, 2, 4], [0, 2, 2], true), [20, 32, -12]);
});
test("selection validation does not confuse zero, null and sparse slots", () => {
   assert.equal(selectionStatus([0, 0], 2, 1, "bid").valid, true);
   assert.equal(selectionStatus([0, 1], 2, 1, "take").valid, true);
   assert.equal(selectionStatus([0, null], 2, 1, "bid").valid, false);
   assert.equal(selectionStatus(new Array(2), 2, 1, "bid").valid, false);
   assert.equal(selectionStatus([0, 2], 2, 1, "bid").valid, false);
});
test("dealer ordering rotates without changing player indices", () => {
   assert.deepEqual(playerOrder(3, 1, true), [2, 0, 1]);
   assert.deepEqual(playerOrder(3, 1, false), [0, 1, 2]);
});
test("settings reject fractions, NaN, wrong boolean types and inverted limits", () => {
   assert.equal(validateSettings(defaultSettings()), null);
   for (const patch of [{ minPlayers : 0 }, { minPlayers : 2.5 }, { maxPlayers : NaN },
      { minPlayers : 4, maxPlayers : 3 }, { spadeDouble : "false" }]) {
      assert.ok(validateSettings({ ...defaultSettings(), ...patch }));
   }
});
test("reset clears all game-specific fields while optionally preserving setup", () => {
   started();
   resetGameState(true);
   assert.deepEqual(GameState.players, ["Alice", "Bob"]);
   assert.equal(GameState.maxCardsThisGame, -1);
   assert.equal(GameState.createdAt, null);
   assert.equal(GameState.rules, null);
   resetGameState();
   assert.deepEqual(GameState.players, []);
});
test("snapshots copy arrays instead of retaining live references", () => {
   const saved = started();
   GameState.players[0] = "Changed";
   assert.equal(saved.state.players[0], "Alice");
});
test("valid snapshot round trips and allowlists state fields", () => {
   const saved = started();
   saved.state.untrusted = "discard";
   saved.state.reset = "discard";
   const state = validateSnapshot(saved);
   assert.equal(state.phase, "bid");
   assert.equal(state.untrusted, undefined);
   assert.equal(state.reset, undefined);
});
test("snapshot validation rejects bounds, phases and malformed selections", () => {
   for (const patch of [{ currentRound : 0 }, { currentDealerIndex : 2 },
      { maxRounds : 999 }, { players : ["Alice", "Alice"] }, { currentBids : [2, 0] }]) {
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
test("restoration recomputes scores and ignores future history", () => {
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
test("per-game rules remain independent of current preferences", () => {
   started();
   const original = preferences.maxCardsPossible;
   preferences.maxCardsPossible = 3;
   assert.equal(GameState.rules.maxCardsPossible, 10);
   preferences.maxCardsPossible = original;
});
test("settings migration imports legacy values but not definitions or labels", () => {
   globalThis.window = { localStorage : memoryStorage() };
   window.localStorage.setItem("maxPlayers", JSON.stringify({ value : 4, text : "wrong", max : 999 }));
   loadSettings();
   assert.equal(preferences.maxPlayers, 4);
   const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.settings));
   assert.equal(saved.values.maxPlayers, 4);
   assert.equal(saved.values.text, undefined);
   assert.equal(window.localStorage.getItem("maxPlayers"), null);
   Object.assign(preferences, defaultSettings());
});
test("legacy v1 snapshots migrate without injecting methods or text", () => {
   const saved = started();
   saved.version = 1;
   delete saved.state.rules;
   const state = validateSnapshot(saved);
   assert.deepEqual(state.rules, defaultSettings());
});
test("clearing application data leaves unrelated storage untouched", () => {
   globalThis.window = { localStorage : memoryStorage() };
   window.localStorage.setItem("unrelated", "keep");
   saveSettings();
   started();
   saveGameState();
   clearAppStorage();
   assert.equal(window.localStorage.getItem("unrelated"), "keep");
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.game), null);
});
test("restoration reads without writing", () => {
   globalThis.window = { localStorage : memoryStorage() };
   started();
   saveGameState();
   window.localStorage.setItem = () => { throw new Error("Unexpected write"); };
   assert.equal(readGameState().phase, "bid");
});
test("invalid saved JSON is retained for recovery", () => {
   globalThis.window = { localStorage : memoryStorage() };
   window.localStorage.setItem(STORAGE_KEYS.game, "broken");
   const log = console.error;
   console.error = () => {};
   try { assert.equal(readGameState(), null); } finally { console.error = log; }
   assert.equal(window.localStorage.getItem(STORAGE_KEYS.game), "broken");
});
test("storage-property access and quota exceptions do not crash the app", () => {
   const warnings = [];
   setStorageReporter(key => warnings.push(key));
   const log = console.error;
   console.error = () => {};
   try {
      globalThis.window = Object.defineProperty({}, "localStorage", { get() { throw new Error("denied"); } });
      assert.equal(readGameState(), null);
      started();
      assert.equal(saveGameState(), false);
      globalThis.window = { localStorage : { setItem() { throw new Error("quota"); } } };
      assert.equal(saveSettings(), false);
   } finally { console.error = log; }
   assert.ok(warnings.includes("storage.unavailable"));
   assert.ok(warnings.includes("storage.failed"));
});
