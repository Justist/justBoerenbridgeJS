import { GameState, preferences, SETTING_DEFINITIONS } from "./core-state.js";
import { cardsInRound, isMiddleRound, playerOrder, totalScores } from "./core-utils.js";
import { t } from "./i18n.js";
import { byId, createNode, show } from "./ui-render.js";

function tableParts(id, headings) {
   const table = byId(id);
   table.textContent = "";
   const row = table.createTHead().insertRow();
   for (const heading of headings) {
      row.appendChild(createNode("th", { text : heading, attrs : { scope : "col" } }));
   }
   return { table, header : row, body : table.createTBody() };
}

export function renderPlayers() {
   const { body } = tableParts("newGameInputTable", [t("players.firstDealer"), t("players.names")]);
   const visible = Math.max(2, GameState.players.length + 1);
   for (let i = 0; i < preferences.maxPlayers; i++) {
      const row = body.insertRow();
      row.id = `playerRow${ i }`;
      show(row, i < visible);
      row.insertCell().appendChild(createNode("input", {
         id : `radioDealer-${ i }`, attrs : {
            type : "radio", name : "firstDealer", value : i, "data-dealer" : i,
            "aria-label" : t("accessibility.dealer",
               {
                  name : GameState.players[i] || t("players.default",
                     { number : i + 1 })
               })
         }
      }));
      byId(`radioDealer-${ i }`).checked = i === GameState.currentDealerIndex;
      const input = createNode("input", {
         id : `nameChoice-${ i }`, className : "form-control nameInput", attrs : {
            list : "nameList",
            "data-player-input" : i,
            autocomplete : "off",
            placeholder : t("players.placeholder"),
            "aria-label" : t("accessibility.player", { number : i + 1 })
         }
      });
      input.value = GameState.players[i] || "";
      row.insertCell().appendChild(input);
   }
   const list = byId("nameList");
   list.textContent = "";
   for (let i = 1; i <= 8; i++) {
      list.appendChild(createNode("option", {
         attrs : {
            value : t("players.default", { number : i })
         }
      }));
   }
}

export function renderSettings() {
   const { body } = tableParts("settingsTable",
      [t("settings.heading"), t("common.off"), t("common.on")]);
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      const row = body.insertRow();
      const label = t(`settings.${ key }`);
      row.insertCell().textContent = label;
      if (definition.type === "boolean") {
         for (const [index, value] of [false, true].entries()) {
            const input = createNode("input", {
               id : `${ definition.id }radioId${ index + 1 }`, attrs : {
                  type : "radio", name : `${ definition.id }radio`,
                  "aria-label" : t("settings.optionLabel",
                     {
                        setting : label,
                        value : t(value ? "common.on" : "common.off")
                     })
               }
            });
            input.checked = preferences[key] === value;
            row.insertCell().appendChild(input);
         }
      } else {
         const cell = row.insertCell();
         cell.colSpan = 2;
         const input = createNode("input", {
            id : `${ definition.id }numberId`, attrs : {
               type : "number",
               min : definition.min,
               max : definition.max,
               step : 1,
               "aria-label" : label
            }
         });
         input.value = preferences[key];
         cell.appendChild(input);
      }
   }
}

export function renderSelectionTable(phase) {
   const state = GameState;
   const cards = cardsInRound(state.currentRound,
      state.maxCardsThisGame,
      state.rules.roundWithoutTrump);
   const bid = phase === "bid";
   const headings = [t("table.players"), t("table.scores"), ...(bid ? [] : [t("table.bidPast")]),
      t(bid ? "table.bid" : "table.take")];
   const { header, body } = tableParts(`${ phase }InputTable`, headings);
   header.lastElementChild.colSpan = cards + 1;
   const totals = totalScores(state);
   for (const i of
      playerOrder(state.players.length, state.currentDealerIndex, state.rules.dealerLast)) {
      const row = body.insertRow();
      row.id = `${ phase }Player${ i }`;
      const name = i === state.currentDealerIndex
         ? t("table.dealer", { name : state.players[i] })
         : state.players[i];
      row.appendChild(createNode("th", { text : name, attrs : { scope : "row" } }));
      row.insertCell().textContent = totals[i];
      if (! bid) {
         row.insertCell().textContent = state.bids[state.currentRound][i];
      }
      for (let number = 0; number <= cards; number++) {
         row.insertCell().appendChild(createNode("button", {
            id : `${ phase }number${ i }${ number }`,
            text : String(number),
            className : "number-choice",
            attrs : {
               type : "button", "data-action" : "selection", "data-phase" : phase,
               "data-player" : i, "data-value" : number, "aria-pressed" : "false",
               "aria-label" : t(`accessibility.${ phase }`, { name : state.players[i], number })
            }
         }));
      }
   }
}

export function renderScoreboard() {
   const state = GameState;
   const spades = state.rules.spadeDouble;
   const headings = [t("table.round"),
      t("table.cards"),
      ...(spades ? [t("common.spade")] : []),
      ...state.players];
   const { body } = tableParts("scoreDataTable", headings);
   const totals = totalScores(state);
   for (let round = 0; round < state.currentRound; round++) {
      const row = body.insertRow();
      row.insertCell().textContent = round || "";
      row.insertCell().textContent =
         round ? cardsInRound(round, state.maxCardsThisGame, state.rules.roundWithoutTrump) : "";
      if (spades) {
         row.insertCell().textContent = round && isMiddleRound(state, round)
            ? t("common.notApplicable")
            : (state.spadeTrump[round]
               ? t("common.spade")
               : "");
      }
      state.players.forEach((name, i) => {
         const cell = row.insertCell();
         if (! round) {
            cell.textContent = totals[i];
         } else {
            cell.appendChild(createNode("button", {
               text : String(state.scores[round][i]), className : "score-choice", attrs : {
                  type : "button",
                  "data-action" : "toggleScore",
                  "data-round" : round,
                  "data-player" : i,
                  "aria-pressed" : "false",
                  "aria-label" : t("accessibility.score", { round, name })
               }
            }));
         }
      });
   }
   const date = new Date(state.createdAt).toLocaleString(t("meta.language"), {
      day : "2-digit", month : "2-digit", year : "numeric", hour : "2-digit", minute : "2-digit"
   });
   byId("dateTimeScoreBoard").textContent = t("scores.date", { date });
   const finished = state.currentRound > state.maxRounds;
   show(byId("scoreboardToBidButton"), ! finished);
   show(byId("scoreboardToOtherButtons"), finished);
}
