export function cardsInRound(round, maximum, roundWithoutTrump) {
   if (round <= maximum) {
      return round;
   }
   if (roundWithoutTrump && round === maximum + 1) {
      return maximum;
   }
   return 2 * (maximum + (roundWithoutTrump ? 1 : 0)) - round;
}

export function maxCardsForPlayers(playerCount, cap) {
   return Math.min(Math.floor(51 / playerCount), cap);
}

export function roundCount(maximum, roundWithoutTrump) {
   return maximum * 2 + (roundWithoutTrump ? 1 : -1);
}

export function scoreRound(bids, takes, doublePoints = false) {
   return bids.map((bid, i) => (bid === takes[i] ? 10 + bid * 3 : -Math.abs(bid - takes[i]) * 3)
      * (doublePoints ? 2 : 1));
}

export function totalScores(state) {
   return state.players.map((_, player) => {
      let total = 0;
      for (let round = 1; round < state.currentRound; round++) {
         total += state.scores[round][player];
      }
      return total;
   });
}

export function isMiddleRound(state, round = state.currentRound) {
   return state.rules.roundWithoutTrump && round === state.maxCardsThisGame + 1;
}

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

export function playerOrder(count, dealer, dealerLast) {
   return Array.from({ length : count }, (_, i) => dealerLast ? (dealer + 1 + i) % count : i);
}
