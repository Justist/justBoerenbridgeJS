import { captureRules, defaultSettings, freshGameState } from "../../assets/js/core-state.js";
import { maxCardsForPlayers, roundCount } from "../../assets/js/core-utils.js";

/** Build independent test data without touching GameState, Session, or storage. */
export function makeSnapshot({ rules = captureRules(defaultSettings()), state = {}, version = 3 } = {}) {
   const players = state.players || ["Alice", "Bob"];
   const maximum = maxCardsForPlayers(players.length, rules.maxCardsPossible);
   return structuredClone({
      version, phase : Object.hasOwn(state, "phase") ? state.phase : "bid", settings : { ...rules }, state : {
         ...freshGameState(), phase : "bid", players, rules : { ...rules },
         currentDealerIndex : 0, currentRound : 1,
         maxCardsThisGame : maximum, maxRounds : roundCount(maximum, rules.roundWithoutTrump),
         bids : {}, takes : {}, scores : {}, createdAt : "2026-01-01T00:00:00Z",
         ...state
      }
   });
}
