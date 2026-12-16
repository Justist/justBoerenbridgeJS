/**
 * Calculate the number of cards dealt in a round.
 *
 * @param {number} round
 * @param {number} maximum
 * @param {boolean} roundWithoutTrump
 * @returns {number}
 */
export function cardsInRound(round, maximum, roundWithoutTrump) {
   if (round <= maximum) {
      return round;
   }
   if (roundWithoutTrump && round === maximum + 1) {
      return maximum;
   }
   return 2 * (maximum + (roundWithoutTrump ? 1 : 0)) - round;
}

/**
 * Calculate the maximum number of cards that can be dealt to each player.
 *
 * @param {number} playerCount
 * @param {number} cap
 * @returns {number}
 */
export function maxCardsForPlayers(playerCount, cap) {
   return Math.min(Math.floor(51 / playerCount), cap);
}

/**
 * Calculate the total number of rounds in a game.
 *
 * @param {number} maximum
 * @param {boolean} roundWithoutTrump
 * @returns {number}
 */
export function roundCount(maximum, roundWithoutTrump) {
   return maximum * 2 + (roundWithoutTrump ? 1 : -1);
}

/**
 * Calculate the scores for one completed round.
 *
 * @param {number[]} bids
 * @param {number[]} takes
 * @param {boolean} doublePoints
 * @returns {number[]}
 */
export function scoreRound(bids, takes, doublePoints = false) {
   return bids.map(
      (bid, i) => (bid === takes[i] ? 10 + bid * 3 : -Math.abs(bid - takes[i]) * 3) * (doublePoints ? 2 : 1));
}

/**
 * Calculate each player's cumulative score.
 *
 * @param {Object} state
 * @returns {number[]}
 */
export function totalScores(state) {
   return state.players.map((_, player) => {
      let total = 0;
      for (let round = 1; round < state.currentRound; round++) {
         total += state.scores[round][player];
      }
      return total;
   });
}

/**
 * Determine whether a round is the no-trump middle round.
 *
 * @param {Object} state
 * @param {number} round
 * @returns {boolean}
 */
export function isMiddleRound(state, round = state.currentRound) {
   return state.rules.roundWithoutTrump && round === state.maxCardsThisGame + 1;
}

/**
 * Validate the current bids or takes and calculate their total.
 *
 * @param {Array< number|null|undefined>} values
 * @param {number} players
 * @param {number} cards
 * @param {"bid"|"take"} phase
 * @returns {{sum: number, complete: boolean, valid: boolean}}
 */
export function selectionStatus(values, players, cards, phase) {
   let sum = 0;
   let complete = values.length === players;
   for (let i = 0; i < players; i++) {
      const value = values[i];
      if (! Number.isInteger(value) || value < 0 || value > cards) {
         complete = false;
      } else {
         sum += value;
      }
   }
   return { sum, complete, valid : complete && (phase === "bid" ? sum !== cards : sum === cards) };
}

/**
 * Return player indexes in the order in which they should act.
 *
 * @param {number} count
 * @param {number} dealer
 * @param {boolean} dealerLast
 * @returns {number[]}
 */
export function playerOrder(count, dealer, dealerLast) {
   return Array.from({ length : count }, (_, i) => dealerLast ? (dealer + 1 + i) % count : i);
}

/** Return whether a score-phase state has advanced beyond its final round. */
export function isCompletedState(state) {
   return state.phase === "score" && state.currentRound > state.maxRounds;
}
