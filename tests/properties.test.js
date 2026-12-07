import assert from "node:assert/strict";
import test from "node:test";
import { captureRules, defaultSettings, validateSettings } from "../assets/js/core-state.js";
import {
   cardsInRound, maxCardsForPlayers, playerOrder, roundCount, scoreRound, selectionStatus
} from "../assets/js/core-utils.js";

test("every supported player/cap combination has a bounded symmetric schedule", () => {
   for (let players = 1; players <= 51; players++) {
      for (let cap = 1; cap <= 51; cap++) {
         const maximum = maxCardsForPlayers(players, cap);
         assert.ok(maximum >= 1 && maximum <= cap && players * maximum <= 51);
         for (const middle of [false, true]) {
            const rounds = roundCount(maximum, middle);
            const cards = Array.from({ length : rounds }, (_, i) => cardsInRound(i + 1, maximum, middle));
            assert.equal(cards[0], 1);
            assert.equal(cards[cards.length - 1], 1);
            assert.deepEqual(cards, [...cards].reverse());
            assert.ok(cards.every(value => Number.isInteger(value) && value >= 1 && value <= maximum));
            assert.equal(cards.filter(value => value === maximum).length, middle ? 3 : 1);
         }
      }
   }
});
test("dealer ordering is a permutation for every supported dealer", () => {
   for (let count = 1; count <= 51; count++) {
      for (let dealer = 0; dealer < count; dealer++) {
         const order = playerOrder(count, dealer, true);
         assert.equal(order[order.length - 1], dealer);
         assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length : count }, (_, i) => i));
      }
   }
});
test("all legal single-player score pairs obey exact/miss and doubling properties", () => {
   for (let bid = 0; bid <= 51; bid++) {
      for (let take = 0; take <= 51; take++) {
         const normal = scoreRound([bid], [take])[0];
         assert.equal(scoreRound([bid], [take], true)[0], normal * 2);
         if (bid === take) {
            assert.equal(normal, 10 + bid * 3);
         } else {
            assert.ok(normal < 0);
            assert.equal(Math.abs(normal) % 3, 0);
         }
      }
   }
});
test("partial and malformed selections cannot become complete by counting slots", () => {
   for (const value of [null, undefined, NaN, Infinity, -1, 1.5, "0", true]) {
      assert.equal(selectionStatus([0, value], 2, 1, "bid").valid, false);
      assert.equal(selectionStatus([0, value], 2, 1, "take").valid, false);
   }
});
test("all boolean preference combinations validate without changing game/UI scope", () => {
   for (const middle of [false, true]) {
      for (const spade of [false, true]) {
         for (const dealer of [false, true]) {
            const preferences = {
               ...defaultSettings(), roundWithoutTrump : middle, spadeDouble : spade, dealerLast : dealer
            };
            assert.equal(validateSettings(preferences), null);
            assert.equal(captureRules(preferences).dealerLast, undefined);
         }
      }
   }
});
