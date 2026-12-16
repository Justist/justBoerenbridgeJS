import assert from "node:assert/strict";
import test from "node:test";
import { isCompletedState } from "../assets/js/core-utils.js";
import { readSettingValue, updateSettingsIndicators } from "../assets/js/game-tables.js";
import { formatDateTime } from "../assets/js/ui-format.js";
import { makeSnapshot } from "./support/snapshots.js";

for (const [phase, currentRound, expected] of [
   ["score", 21, false], ["score", 22, true], ["bid", 22, false], ["take", 22, false]
]) {
   test(`completion predicate: ${ phase } round ${ currentRound }`, () => {
      assert.equal(isCompletedState({ phase, currentRound, maxRounds : 21 }), expected);
   });
}

test("snapshot fixtures own nested arrays and separate settings from rules", () => {
   const state = { bids : { 1 : [0, 0] } };
   const first = makeSnapshot({ state }), second = makeSnapshot({ state });
   first.state.bids[1][0] = 9;
   first.settings.spadeDouble = false;
   assert.deepEqual(second.state.bids[1], [0, 0]);
   assert.deepEqual(state.bids[1], [0, 0]);
   assert.equal(first.state.rules.spadeDouble, true);
});

test("snapshot fixture preserves deliberate invalid inputs", () => {
   const saved = makeSnapshot({ version : 99, state : { maxRounds : -1, currentBids : [999] } });
   assert.equal(saved.version, 99);
   assert.equal(saved.state.maxRounds, -1);
   assert.deepEqual(saved.state.currentBids, [999]);
});

test("snapshot fixture derives the configured schedule", () => {
   const rules = { ...makeSnapshot().state.rules, maxCardsPossible : 3, roundWithoutTrump : false };
   const saved = makeSnapshot({ rules });
   assert.equal(saved.state.maxCardsThisGame, 3);
   assert.equal(saved.state.maxRounds, 5);
});

test("date formatting preserves locale and invalid-date behaviour", () => {
   for (const value of ["2026-01-01T00:00:00Z", "invalid", null]) {
      assert.equal(formatDateTime(value, "nl-NL"), new Date(value).toLocaleString("nl-NL"));
   }
});

test("shared form reader preserves booleans, numbers, zero and NaN", () => {
   const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
   const controls = {
      boolradioId2 : { checked : false }, numbernumberId : { valueAsNumber : 0 },
      invalidnumberId : { valueAsNumber : NaN }
   };
   Object.defineProperty(globalThis, "document", {
      configurable : true, value : { getElementById : id => controls[id] || null }
   });
   try {
      assert.equal(readSettingValue({ type : "boolean", id : "bool" }), false);
      controls.boolradioId2.checked = true;
      assert.equal(readSettingValue({ type : "boolean", id : "bool" }), true);
      assert.equal(readSettingValue({ type : "number", id : "number" }), 0);
      assert.ok(Number.isNaN(readSettingValue({ type : "number", id : "invalid" })));
      assert.doesNotThrow(() => updateSettingsIndicators());
   } finally {
      if (previous) {
         Object.defineProperty(globalThis, "document", previous);
      } else {
         delete globalThis.document;
      }
   }
});

test("snapshot fixture does not replace an explicitly invalid phase", () => {
   assert.equal(makeSnapshot({ state : { phase : "" } }).phase, "");
});
