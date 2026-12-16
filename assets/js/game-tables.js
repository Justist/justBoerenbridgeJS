import { GameState, preferences, SETTING_DEFINITIONS } from "./core-state.js";
import { cardsInRound, isMiddleRound, playerOrder, totalScores } from "./core-utils.js";
import { t } from "./i18n.js";
import { formatDateTime } from "./ui-format.js";
import { byId, createNode, show } from "./ui-render.js";

/**
 * Clear a table and create its header and body sections.
 *
 * @param {string} id
 * @param {string[]} headings
 * @returns {{header: HTMLTableRowElement, body: HTMLTableSectionElement}}
 */
function tableParts(id, headings) {
   const table = byId(id);
   table.textContent = "";
   const row = table.createTHead().insertRow();
   for (const heading of headings) {
      row.appendChild(createNode("th", { text : heading, attrs : { scope : "col" } }));
   }
   return { header : row, body : table.createTBody() };
}

/**
 * Render the player and first-dealer setup table.
 *
 * @returns {void}
 */
export function renderPlayers() {
   const { body } = tableParts("newGameInputTable", [t("players.firstDealer"), t("players.names")]);
   const maximum = GameState.setupRules.maxPlayers;
   for (let i = 0; i < maximum; i++) {
      const row = body.insertRow();
      row.id = `playerRow${ i }`;
      show(row, i < Math.max(2, GameState.players.length + 1));
      const radio = createNode("input", {
         id : `radioDealer-${ i }`, attrs : {
            type : "radio", name : "firstDealer", value : i, "data-dealer" : i,
            "aria-label" : t("accessibility.dealer",
               { name : GameState.players[i] || t("players.default", { number : i + 1 }) })
         }
      });
      radio.checked = i === GameState.currentDealerIndex;
      row.insertCell().appendChild(radio);
      const input = createNode("input", {
         id : `nameChoice-${ i }`, className : "form-control nameInput", attrs : {
            list : "nameList", "data-player-input" : i,
            autocomplete : "off", maxlength : 256, placeholder : t("players.placeholder"),
            "aria-label" : t("accessibility.player", { number : i + 1 })
         }
      });
      input.value = GameState.players[i] || "";
      row.insertCell().appendChild(input);
   }
   const list = byId("nameList");
   list.textContent = "";
   for (let i = 1; i <= 8; i++) {
      list.appendChild(
         createNode("option", { attrs : { value : t("players.default", { number : i }) } }));
   }
}

/**
 * Read one setting control; shared by indicators and form submission.
 *
 * @param {{type: string, id: string}} definition
 * @returns {boolean|number}
 */
export function readSettingValue(definition) {
   return definition.type === "boolean"
      ? byId(`${ definition.id }radioId2`).checked
      : byId(`${ definition.id }numberId`).valueAsNumber;
}

/**
 * Render a setting description with its default value and change indicator.
 *
 * @param {HTMLElement} label
 * @param {string} key
 * @param {Object} definition
 * @param {boolean} changed
 * @returns {void}
 */
function renderSettingLabel(label, key, definition, changed) {
   label.textContent = "";
   label.appendChild(document.createTextNode(`${ t(`settings.${ key }`) } (`));
   label.appendChild(createNode("em", {
      text : definition.type === "boolean"
         ? t(definition.default ? "common.on" : "common.off")
         : String(definition.default)
   }));
   label.appendChild(document.createTextNode(`)${ changed ? " *" : "" }`));
}

/**
 * Mark settings whose form value differs from the saved preference.
 *
 * @returns {void}
 */
export function updateSettingsIndicators() {
   for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
      const label = byId(`settingLabel-${ definition.id }`);
      if (! label) {
         continue;
      }
      const changed = readSettingValue(definition) !== preferences[key];
      renderSettingLabel(label, key, definition, changed);
   }
}

/**
 * Render the settings form table.
 *
 * @returns {void}
 */
export function renderSettings() {
   const { body } = tableParts("settingsTable", [t("settings.heading"), t("common.off"), t("common.on")]);
   for (const scope of ["ui", "game"]) {
      const heading = body.insertRow().insertCell();
      heading.colSpan = 3;
      heading.textContent = t(`settings.scope.${ scope }`);
      for (const [key, definition] of Object.entries(SETTING_DEFINITIONS)) {
         if (definition.scope !== scope) {
            continue;
         }
         const row = body.insertRow(), label = t(`settings.${ key }`);
         const labelCell = row.insertCell();
         labelCell.id = `settingLabel-${ definition.id }`;
         renderSettingLabel(labelCell, key, definition, false);
         if (definition.type === "boolean") {
            for (const [index, value] of [false, true].entries()) {
               const input = createNode("input", {
                  id : `${ definition.id }radioId${ index + 1 }`, attrs : {
                     type : "radio", name : `${ definition.id }radio`,
                     "aria-label" : t("settings.optionLabel",
                        { setting : label, value : t(value ? "common.on" : "common.off") })
                  }
               });
               input.checked = preferences[key] === value;
               row.insertCell().appendChild(input);
            }
         } else {
            const cell = row.insertCell();
            cell.colSpan = 2;
            const input = createNode("input", {
               id : `${ definition.id }numberId`,
               attrs : { type : "number", min : definition.min, max : definition.max, step : 1, "aria-label" : label }
            });
            input.value = preferences[key];
            cell.appendChild(input);
         }
      }
   }
   updateSettingsIndicators();
}

/**
 * Render the bidding or taking selection table.
 *
 * @param {"bid"|"take"} phase
 * @returns {void}
 */
export function renderSelectionTable(phase) {
   const state = GameState,
      cards = cardsInRound(state.currentRound, state.maxCardsThisGame, state.rules.roundWithoutTrump),
      bid = phase === "bid";
   const { header, body } = tableParts(`${ phase }InputTable`,
      [t("table.players"), t("table.scores"), ...(bid ? [] : [t("table.bidPast")]),
         t(bid ? "table.bid" : "table.take")]);
   header.lastElementChild.colSpan = cards + 1;
   const totals = totalScores(state);
   for (const i of playerOrder(state.players.length, state.currentDealerIndex, preferences.dealerLast)) {
      const row = body.insertRow();
      row.id = `${ phase }Player${ i }`;
      row.appendChild(createNode("th", {
         text : i === state.currentDealerIndex ? t("table.dealer", { name : state.players[i] }) : state.players[i],
         attrs : { scope : "row" }
      }));
      row.insertCell().textContent = totals[i];
      if (! bid) {
         row.insertCell().textContent = state.bids[state.currentRound][i];
      }
      for (let number = 0; number <= cards; number++) {
         row.insertCell().appendChild(createNode("button", {
            id : `${ phase }number${ i }${ number }`, text : String(number), className : "number-choice",
            attrs : {
               type : "button", "data-action" : "selection", "data-phase" : phase, "data-player" : i,
               "data-value" : number, "aria-pressed" : "false",
               "aria-label" : t(`accessibility.${ phase }`, { name : state.players[i], number })
            }
         }));
      }
   }
}

/**
 * Render the completed and cumulative round scores.
 *
 * @returns {void}
 */
export function renderScoreboard() {
   const state = GameState, spades = state.rules.spadeDouble;
   const { body } = tableParts("scoreDataTable",
      [t("table.round"), t("table.cards"), ...(spades ? [t("common.spade")] : []), ...state.players]);
   const totals = totalScores(state);
   for (let round = 0; round < state.currentRound; round++) {
      const row = body.insertRow();
      row.insertCell().textContent = round || "";
      row.insertCell().textContent =
         round ? cardsInRound(round, state.maxCardsThisGame, state.rules.roundWithoutTrump) : "";
      if (spades) {
         row.insertCell().textContent =
            round && isMiddleRound(state, round) ? t("common.notApplicable") : (state.spadeTrump[round] ? t(
                  "common.spade")
               : "");
      }
      state.players.forEach((name, i) => {
         const cell = row.insertCell();
         if (! round) {
            cell.textContent = totals[i];
         } else {
            cell.appendChild(createNode("button", {
               text : String(state.scores[round][i]), className : "score-choice", attrs : {
                  type : "button", "data-action" : "toggleScore",
                  "data-round" : round, "data-player" : i, "aria-pressed" : "false",
                  "aria-label" : t("accessibility.score", { round, name })
               }
            }));
         }
      });
   }
   byId("dateTimeScoreBoard").textContent =
      t("scores.date", { date : formatDateTime(state.createdAt) });
}
