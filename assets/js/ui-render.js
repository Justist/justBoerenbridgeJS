import { t } from "./i18n.js";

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
      if (value !== undefined && value !== null) {
         node.setAttribute(key, String(value));
      }
   }
   for (const child of Array.isArray(children) ? children : [children]) {
      if (child != null) {
         node.appendChild(child instanceof Node ? child : document.createTextNode(
            String(child)));
      }
   }
   return node;
}

export const byId = id => document.getElementById(id);

export function show(element, visible) { element.classList.toggle("hidden", ! visible); }

export function button(key, action, id = undefined, extra = {}) {
   return createNode("button", {
      id,
      text : t(key),
      className : key === "common.back"
         ? "btn btn-outline-secondary btn-sm btn--outline"
         : "btn btn-primary btn--primary",
      attrs : { type : "button", "data-action" : action, ...extra }
   });
}

export function buttonGroup(id, buttons) {
   return createNode("div", { id, className : "button-group" }, buttons);
}

export function alertBox(id, key, hidden = true) {
   return createNode("p", {
      id, text : t(key), className : `alert alert-warning${ hidden ? " hidden" : "" }`,
      attrs : { role : "alert" }
   });
}

export function responsiveTable(id) {
   return createNode("div", { className : "table-responsive" }, [
      createNode("table", { id, className : "table alignCenter" })
   ]);
}

function screen(id, titleKey, children, back = true) {
   const heading = createNode("h2",
      {
         id : `${ id }Heading`,
         text : t(titleKey),
         className : "text-center"
      });
   const content = createNode("div", { className : "screen-content" }, [
      ...(back ? [button("common.back", "back", undefined)] : []), heading, ...children
   ]);
   return createNode("section", {
      id, className : "contact-clean hidden", attrs : {
         "aria-labelledby" : heading.id, tabindex : "-1"
      }
   }, content);
}

function renderRules() {
   const paragraphs = [];
   for (let i = 1; i <= 6; i++) {
      paragraphs.push(createNode("p",
         { text : t(`rules.paragraph${ i }`) }));
   }
   return screen("gameRulesScreen", "rules.title", [
      createNode("h3", { text : t("rules.introTitle") }),
      ...paragraphs,
      createNode("h3", { text : t("rules.scoreTitle") }),
      createNode("h4", { text : t("rules.goodTitle") }),
      createNode("p", { text : t("rules.good") }),
      createNode("h4", { text : t("rules.badTitle") }),
      createNode("p", { text : t("rules.bad") }),
      createNode("h3", { text : t("rules.spadeTitle") }),
      createNode("p", { text : t("rules.spade") }),
      buttonGroup("gamerulesButtonTable", [button("actions.toOverview", "overview")])
   ], false);
}

function renderSelection(phase) {
   const bid = phase === "bid";
   const trump = createNode("div", { id : "spadeRadioButtonsP", className : "trump-options" }, [
      createNode("label", {}, [createNode("input", {
         id : "spadeRadioButton", attrs : {
            type : "radio", name : "trump", value : "spades", "data-trump" : "true"
         }
      }), t("round.spadeLabel")]),
      createNode("label", {}, [createNode("input", {
         id : "otherTrumpRadioButton", attrs : {
            type : "radio", name : "trump", value : "other", "data-trump" : "true"
         }
      }), t("round.otherTrump")])
   ]);
   return screen(`${ phase }Screen`, `${ phase }.title`, [
      createNode("p", { id : `${ phase }ScreenTopInfo`, className : "alignCenter" }),
      ...(bid
         ? [trump, createNode("p", { id : "middleRoundText", text : t("round.noTrump") })]
         : []),
      responsiveTable(`${ phase }InputTable`),
      ...(bid ? [] : [createNode("p", { id : "spadeTrumpTakeScreen", className : "alignCenter" })]),
      createNode("p",
         { className : "alignCenter" },
         [t(bid ? "round.totalBid" : "round.totalTake"), " ",
            createNode("span",
               { id : `${ phase }InfoRow`, attrs : { "aria-live" : "polite" } })]),
      ...(bid ? [alertBox("spadeTrumpSelectAlert", "validation.trump")] : []),
      alertBox(`${ phase }sEqualAlert`, bid ? "validation.bidSum" : "validation.takeSum"),
      alertBox(`${ phase }sFilledAlert`, bid ? "validation.bids" : "validation.takes"),
      buttonGroup(`${ phase }ScreenButtonsTable`, bid ? [button("actions.toTakes", "storeBids")] : [
         button("actions.toBids", "storeTakesToBids", "takeScreenToBidsButton"),
         button("actions.toScores", "storeTakesToScores")
      ])
   ]);
}

export function renderAppShell() {
   const app = byId("app");
   app.textContent = "";
   const overview = screen("overviewScreen", "overview.title", [
      createNode("p", { text : t("overview.paragraph1") }),
      createNode("p", { text : t("overview.paragraph2") }),
      buttonGroup("overviewButtonsTable", [button("actions.newGame", "newGame"),
         button("actions.rules", "rules"),
         button("actions.settings", "settings")])
   ], false);
   const newGame = screen("newGameScreen", "newGame.title", [
      createNode("form",
         {
            id : "newGameForm",
            attrs : { novalidate : "", "data-submit-action" : "storePlayers" }
         },
         [
            responsiveTable("newGameInputTable"),
            createNode("datalist", { id : "nameList" }),
            alertBox("notEnoughPlayersAlert", "validation.players"),
            alertBox("doublePlayerNamesAlert", "validation.duplicates"),
            alertBox("noValidDealerAlert", "validation.dealer"),
            buttonGroup("newGameButtonTable", [button("actions.start", "storePlayers")])
         ])
   ]);
   const scoreboard = screen("scoreboardScreen", "scores.title", [
      createNode("p", { id : "dateTimeScoreBoard", className : "alignCenter" }),
      responsiveTable("scoreDataTable"),
      buttonGroup("scoreboardToBidButton", [button("actions.continue", "continue")]),
      buttonGroup("scoreboardToOtherButtons", [button("actions.newGame", "newGame"),
         button("common.overview", "overview")])
   ]);
   const settings = screen("settingsScreen", "settings.title", [
      createNode("form",
         {
            id : "settingsForm",
            attrs : { novalidate : "", "data-submit-action" : "applySettings" }
         },
         [
            buttonGroup("clearCookiesTable",
               [button("actions.clear", "clear", "clearCookiesButton")]),
            responsiveTable("settingsTable"),
            buttonGroup("settingsButtonsTable",
               [button("actions.saveSettings",
                  "applySettings",
                  "saveSettingsButton")])
         ])
   ], false);
   app.append(overview,
      newGame,
      renderSelection("bid"),
      renderSelection("take"),
      scoreboard,
      settings,
      renderRules());
}
