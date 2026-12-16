import { t } from "./i18n.js";

/**
 * @typedef {Node|string|null|undefined} Child
 */

/**
 * Create an element without interpreting any supplied value as HTML.
 *
 * @param {string} tag
 * @param {{attrs?: Object<string, string|number|boolean|null|undefined>, className?: string,
 *    id?: string, text?: string}} options
 * @param {Child|Child[]} children
 * @returns {HTMLElement}
 */
export function createNode(tag, options = {}, children = []) {
   const node = document.createElement(tag);
   const { attrs = {}, className, id, text } = options;
   if (id) {
      node.id = id;
   }
   if (className) {
      node.className = className;
   }
   if (text !== undefined) {
      node.textContent = text;
   }
   for (const [key, value] of Object.entries(attrs)) {
      if (value != null) {
         node.setAttribute(key, String(value));
      }
   }
   const childList = Array.isArray(children) ? children : [children];
   for (const child of childList) {
      if (child == null) {
         continue;
      }
      node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
   }
   return node;
}

/**
 * Find an element by its ID.
 *
 * @param {string} id
 * @returns {HTMLElement|null}
 */
export const byId = id => document.getElementById(id);

/**
 * Toggle an element's visibility.
 *
 * @param {Element|null} element
 * @param {boolean} visible
 * @returns {boolean} whether an element was updated
 */
export function show(element, visible) {
   if (! element) {
      return false;
   }
   element.classList.toggle("hidden", ! visible);
   element.setAttribute("aria-hidden", String(! visible));
   return true;
}

/**
 * Create a translated action button.
 *
 * @param {string} key Translation key for the button label.
 * @param {string} action Action name stored in `data-action`.
 * @param {string|undefined} id Optional element ID.
 * @param {Object<string, string|number|boolean|null|undefined>} extra Additional attributes.
 * @returns {HTMLButtonElement}
 */
export function button(key, action, id = undefined, extra = {}) {
   return createNode("button", {
      id, text : t(key),
      className : key === "common.back" ? "btn btn-outline-secondary btn-sm btn--outline"
         : "btn btn-primary btn--primary",
      attrs : { ...extra, type : "button", "data-action" : action }
   });
}

/**
 * Group action buttons in a container.
 *
 * @param {string|undefined} id
 * @param {Child|Child[]} buttons
 * @returns {HTMLDivElement}
 */
export function buttonGroup(id, buttons) { return createNode("div", { id, className : "button-group" }, buttons); }

/**
 * Create a translated alert message.
 *
 * @param {string} id
 * @param {string} key Translation key for the alert message.
 * @param {boolean} hidden Whether the alert starts hidden.
 * @returns {HTMLParagraphElement}
 */
export function alertBox(id, key, hidden = true) {
   return createNode("p",
      { id, text : t(key), className : `alert alert-warning${ hidden ? " hidden" : "" }`, attrs : { role : "alert" } });
}

/**
 * Create a responsive table wrapper.
 *
 * @param {string} id
 * @returns {HTMLDivElement}
 */
export function responsiveTable(id) {
   return createNode("div", { className : "table-responsive" },
      createNode("table", { id, className : "table alignCenter" }));
}

/**
 * Create a complete application screen.
 *
 * @param {string} id
 * @param {string} title Translation key for the screen heading.
 * @param {Child[]} children
 * @param {boolean} back Whether to include a back button.
 * @returns {HTMLElement}
 */
function screen(id, title, children, back = true) {
   const heading = createNode("h2", { id : `${ id }Heading`, text : t(title), className : "text-center" });
   const navigation = [];
   if (back) {
      navigation.push(button("common.back", "back", `${ id }BackButton`));
   }
   if (id !== "overviewScreen") {
      navigation.push(button("common.overview", "overview", `${ id }OverviewButton`));
   }
   return createNode("section",
      { id, className : "contact-clean hidden", attrs : { "aria-labelledby" : heading.id, tabindex : "-1" } },
      createNode("div", { className : "screen-content" }, [buttonGroup(undefined, navigation), heading, ...children]));
}

/**
 * Render the rules and scoring screen.
 *
 * @returns {HTMLElement}
 */
function renderRules() {
   return screen("gameRulesScreen", "rules.title", [
      createNode("h3", { text : t("rules.introTitle") }),
      ...Array.from({ length : 6 }, (_, i) => createNode("p", { text : t(`rules.paragraph${ i + 1 }`) })),
      createNode("h3", { text : t("rules.scoreTitle") }), createNode("h4", { text : t("rules.goodTitle") }),
      createNode("p", { text : t("rules.good") }), createNode("h4", { text : t("rules.badTitle") }),
      createNode("p", { text : t("rules.bad") }), createNode("h3", { text : t("rules.spadeTitle") }),
      createNode("p", { text : t("rules.spade") }), button("actions.toOverview", "overview")
   ], false);
}

/**
 * Render the bidding or taking screen.
 *
 * @param {"bid"|"take"} phase
 * @returns {HTMLElement}
 */
function renderSelection(phase) {
   const bid = phase === "bid";
   const trump = createNode("div", { id : "spadeRadioButtonsP", className : "trump-options" }, [
      createNode("label", {}, [createNode("input",
         { id : "spadeRadioButton", attrs : { type : "radio", name : "trump", "data-trump" : "true" } }),
         t("round.spadeLabel")]),
      createNode("label", {}, [createNode("input",
         { id : "otherTrumpRadioButton", attrs : { type : "radio", name : "trump", "data-trump" : "true" } }),
         t("round.otherTrump")])
   ]);
   return screen(`${ phase }Screen`, `${ phase }.title`, [
      createNode("p", { id : `${ phase }ScreenTopInfo`, className : "alignCenter" }),
      ...(bid ? [trump, createNode("p", { id : "middleRoundText", text : t("round.noTrump") })] : []),
      responsiveTable(`${ phase }InputTable`),
      ...(bid ? [] : [createNode("p", { id : "spadeTrumpTakeScreen", className : "alignCenter" })]),
      createNode("p", {}, [t(bid ? "round.totalBid" : "round.totalTake"), " ",
         createNode("span", { id : `${ phase }InfoRow`, attrs : { "aria-live" : "polite" } })]),
      ...(bid ? [alertBox("spadeTrumpSelectAlert", "validation.trump")] : []),
      alertBox(`${ phase }sEqualAlert`, bid ? "validation.bidSum" : "validation.takeSum"),
      alertBox(`${ phase }sFilledAlert`, bid ? "validation.bids" : "validation.takes"),
      buttonGroup(`${ phase }ScreenButtonsTable`, bid ? [
         button("actions.toTakes", "storeBids", "bidScreenToTakeButton")
      ] : [
         button("actions.toBids", "storeTakesToBids", "takeScreenToBidsButton"),
         button("actions.toScores", "storeTakesToScores", "takeScreenToScoreButton")
      ])
   ]);
}

/**
 * Render the static application screens into the app container.
 *
 * @returns {void}
 */
export function renderAppShell() {
   const app = byId("app");
   app.textContent = "";
   const overview = screen("overviewScreen", "overview.title", [
      createNode("p", { text : t("overview.paragraph1") }), createNode("p", { text : t("overview.paragraph2") }),
      buttonGroup("overviewButtonsTable", [
         button("actions.newGame", "newGame", "newGameButton"),
         button("actions.rules", "rules", "rulesButton"),
         button("actions.settings", "settings", "settingsButton"),
         button("library.import", "import", "importButton")
      ]),
      createNode("input", {
         id : "importGame", className : "hidden",
         attrs : { type : "file", accept : ".json,application/json", "aria-label" : t("library.import") }
      }),
      createNode("h3", { text : t("library.current") }), createNode("div", { id : "currentGames" }),
      createNode("h3", { text : t("library.past") }), createNode("div", { id : "pastGames" })
   ], false);
   const setup = screen("newGameScreen", "newGame.title",
      [createNode("form", { id : "newGameForm", attrs : { novalidate : "", "data-submit-action" : "storePlayers" } }, [
         responsiveTable("newGameInputTable"), createNode("datalist", { id : "nameList" }),
         alertBox("notEnoughPlayersAlert", "validation.players"),
         alertBox("doublePlayerNamesAlert", "validation.duplicates"),
         alertBox("noValidDealerAlert", "validation.dealer"),
         buttonGroup("newGameButtonTable", [button("actions.start", "storePlayers", "startGameButton")])])]);
   const scores = screen("scoreboardScreen", "scores.title", [
      createNode("p", { id : "dateTimeScoreBoard", className : "alignCenter" }), responsiveTable("scoreDataTable"),
      buttonGroup("scoreboardToBidButton", [
         button("actions.continue", "continue", "scoreboardContinueButton")
      ]),
      buttonGroup("scoreboardToOtherButtons", [
         button("actions.newGame", "newGame", "scoreboardNewGameButton")
      ])]);
   const settings = screen("settingsScreen", "settings.title", [
      createNode("p", { text : t("settings.scopeNote"), className : "settings-scope-note" }),
      createNode("form", { id : "settingsForm", attrs : { novalidate : "", "data-submit-action" : "applySettings" } }, [
         responsiveTable("settingsTable"),
         buttonGroup("settingsButtonsTable", [
            button("actions.saveSettings", "applySettings", "saveSettingsButton"),
            button("actions.clear", "clear", "clearSettingsButton")
         ])
      ])
   ], false);
   app.append(overview, setup, renderSelection("bid"), renderSelection("take"), scores, settings, renderRules(),
      screen("historyScreen", "library.archived", [createNode("p", { id : "historySummary" })], false));
}
