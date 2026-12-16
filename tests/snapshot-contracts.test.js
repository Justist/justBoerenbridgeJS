import assert from "node:assert/strict";
import test from "node:test";
import { captureRules, defaultSettings } from "../assets/js/core-state.js";
import { validateSnapshot } from "../assets/js/core-storage.js";
import { makeSnapshot as snapshot } from "./support/snapshots.js";

test("unsupported snapshot versions are rejected", () => {
   for (const version of [null, undefined, 0, -1, 4, "3", 3.5]) {
      assert.throws(
         () => validateSnapshot({ ...snapshot(), version }));
   }
});
test("missing game rules are not silently supplied by current preferences", () => {
   for (const key of Object.keys(captureRules(defaultSettings()))) {
      const saved = snapshot();
      delete saved.state.rules[key];
      assert.throws(() => validateSnapshot(saved));
   }
});
test("snapshot round and player limits reject invalid active-game data", () => {
   for (const patch of
      [{ currentRound : 22 }, { currentDealerIndex : -1 }, { maxCardsThisGame : 11 }, { currentTakes : [999] },
         { players : [" Alice", "Bob"] }]) {
      const saved = snapshot();
      Object.assign(saved.state, patch);
      // Pending takes are intentionally ignored on a BID snapshot; check that case separately.
      if (patch.currentTakes) {
         assert.deepEqual(validateSnapshot(saved).currentTakes, []);
      } else {
         assert.throws(() => validateSnapshot(saved));
      }
   }
});
