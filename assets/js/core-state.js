export const SETTING_DEFINITIONS = Object.freeze({
   roundWithoutTrump : Object.freeze({
      id : "rwt", type : "boolean", default : true
   }), spadeDouble : Object.freeze({
      id : "sd", type : "boolean", default : true
   }), dealerLast : Object.freeze({
      id : "dl", type : "boolean", default : false
   }), minPlayers : Object.freeze({
      id : "minp", type : "number", default : 2, min : 1, max : 51
   }), maxPlayers : Object.freeze({
      id : "maxp", type : "number", default : 8, min : 1, max : 51
   }), maxCardsPossible : Object.freeze({
      id : "maxc", type : "number", default : 10, min : 1, max : 51
   })
});

export function defaultSettings() {
   return Object.fromEntries(Object.entries(SETTING_DEFINITIONS)
      .map(([key, definition]) => [key, definition.default]));
}

// Returns message descriptors, not display text. No partial mutation on failure.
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
         return {
            key : "validation.range", setting : key, min : definition.min, max : definition.max
         };
      }
   }
   return values.maxPlayers < values.minPlayers ? { key : "validation.playerRange" } : null;
}

export const preferences = defaultSettings();
export const GameState = {};

export function freshGameState() {
   return {
      phase : "overview", players : [], rules : null, currentRound : 1, currentDealerIndex : -1, maxCardsThisGame : -1,
      maxRounds : -1, currentBids : [], currentTakes : [], bids : { 0 : [] }, takes : { 0 : [] }, scores : { 0 : [] },
      spadeTrump : { 0 : false }, createdAt : null, jsonFileName : ""
   };
}

export function resetGameState(preservePlayers = false) {
   const players = preservePlayers ? [...GameState.players] : [];
   const dealer = preservePlayers ? GameState.currentDealerIndex : -1;
   Object.assign(GameState, freshGameState(), { players, currentDealerIndex : dealer });
}

resetGameState();
