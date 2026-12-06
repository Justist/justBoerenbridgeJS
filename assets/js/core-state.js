export const SETTING_DEFINITIONS = Object.freeze({
   roundWithoutTrump : Object.freeze({ id : "rwt", type : "boolean", default : true, scope : "game" }),
   spadeDouble : Object.freeze({ id : "sd", type : "boolean", default : true, scope : "game" }),
   dealerLast : Object.freeze({ id : "dl", type : "boolean", default : false, scope : "ui" }),
   minPlayers : Object.freeze({ id : "minp", type : "number", default : 2, min : 1, max : 51, scope : "game" }),
   maxPlayers : Object.freeze({ id : "maxp", type : "number", default : 8, min : 1, max : 51, scope : "game" }),
   maxCardsPossible : Object.freeze({ id : "maxc", type : "number", default : 10, min : 1, max : 51, scope : "game" })
});

/**
 * Create a new settings object populated with all default values.
 *
 * @returns {Object<string, boolean|number>}
 */
export function defaultSettings() {
   return Object.fromEntries(Object.entries(SETTING_DEFINITIONS).map(([key, definition]) => [key, definition.default]));
}

/**
 * Validate application settings.
 *
 * @param {Object<string, boolean|number>} values
 * @returns {null|{key: string, setting?: string, min?: number, max?: number}}
 */
export function validateSettings(values) {
   if (! values || typeof values !== "object") {
      return { key : "errors.unexpected" };
   }
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      const value = values[key];
      if (definition.type === "boolean") {
         if (typeof value !== "boolean") {
            return { key : "errors.unexpected" };
         }
      } else if (! Number.isInteger(value) || value < definition.min || value > definition.max) {
         return { key : "validation.range", setting : key, min : definition.min, max : definition.max };
      }
   }
   return values.maxPlayers < values.minPlayers ? { key : "validation.playerRange" } : null;
}

/**
 * Extract settings that belong to an individual game.
 *
 * @param {Object<string, boolean|number>} values
 * @returns {Object<string, boolean|number>}
 */
export function captureRules(values = preferences) {
   return Object.fromEntries(Object.entries(SETTING_DEFINITIONS)
      .filter(([, definition]) => definition.scope === "game").map(([key]) => [key, values[key]]));
}

export const preferences = defaultSettings();
export const GameState = {};
export const Session = {
   id : null, revision : 0, generation : null, dirty : false, conflict : false, status : "active", changeId : 0
};

/**
 * Create an empty game state with the default game structure.
 *
 * @returns {Object}
 */
export function freshGameState() {
   return {
      phase : "overview", players : [], rules : null, setupRules : null, currentRound : 1, currentDealerIndex : -1,
      maxCardsThisGame : -1, maxRounds : -1, currentBids : [], currentTakes : [], bids : { 0 : [] }, takes : { 0 : [] },
      scores : { 0 : [] }, spadeTrump : { 0 : false }, createdAt : null, jsonFileName : ""
   };
}

/**
 * Reset the shared game state.
 *
 * @param {boolean} preservePlayers Whether to retain the current players and dealer.
 * @returns {void}
 */
export function resetGameState(preservePlayers = false) {
   const players = preservePlayers ? [...GameState.players] : [];
   const dealer = preservePlayers ? GameState.currentDealerIndex : -1;
   Object.assign(GameState, freshGameState(), { players, currentDealerIndex : dealer });
}

resetGameState();
