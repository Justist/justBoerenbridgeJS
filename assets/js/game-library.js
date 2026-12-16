import { GameState, Session } from "./core-state.js";
import { captureGameState, listGames } from "./core-storage.js";
import { totalScores } from "./core-utils.js";
import { t } from "./i18n.js";
import { formatDateTime } from "./ui-format.js";
import { button, buttonGroup, byId, createNode } from "./ui-render.js";

export function renderLibrary() {
   const records = listGames();
   if (Session.id && Session.dirty) {
      const index = records.findIndex(record => record.id === Session.id);
      const unsaved = {
         id : Session.id, revision : Session.revision, status : Session.status, state : GameState,
         createdAt : GameState.createdAt, updatedAt : new Date().toISOString(), unsaved : true
      };
      if (index >= 0) {
         records[index] = unsaved;
      } else {
         records.unshift(unsaved);
      }
   }
   byId("currentGames").textContent = "";
   byId("pastGames").textContent = "";
   for (const record of records) {
      const state = record.state, active = record.status === "active";
      const description = state.phase === "newGame" ? t("library.draft") : t("library.progress", {
         round : Math.min(state.currentRound, state.maxRounds), maximum : state.maxRounds,
         phase : t(`library.phase.${ state.phase }`)
      });
      const locale = t("meta.language");
      const totals = state.phase === "newGame" ? [] : totalScores(state);
      const dates = active
         ? [
            t("library.created", { date : formatDateTime(record.createdAt, locale) }),
            t("library.lastPlayed", { date : formatDateTime(record.updatedAt, locale) })
         ]
         : [t("library.completed", {
            date : formatDateTime(record.completedAt || record.updatedAt, locale)
         })];
      const card = createNode("article", { className : "card game-entry", attrs : { "data-game-id" : record.id } }, [
         createNode("h4", { text : state.players.filter(Boolean).join(", ") || t("library.unnamed") }),
         createNode("p", { text : description }),
         ...dates.map(date => createNode("p", { text : date })),
         ...(record.unsaved ? [createNode("p", { text : t("storage.unsaved") })] : []),
         ...(state.phase !== "newGame" ? [createNode("p", {
            text : state.players.map((name, i) => t("library.score", {
               name, score : totals[i]
            })).join("; ")
         })] : []),
         buttonGroup(undefined,
            [button(active ? "library.resume" : "library.view", "resume", undefined, { "data-id" : record.id }),
               button("library.export", "export", undefined, { "data-id" : record.id }),
               button("library.delete", "delete", undefined,
                  { "data-id" : record.id, "data-revision" : record.revision })])
      ]);
      byId(active ? "currentGames" : "pastGames").appendChild(card);
   }
   for (const id of ["currentGames", "pastGames"]) {
      if (! byId(id).children.length) {
         byId(id).appendChild(
            createNode("p", { text : t("library.empty") }));
      }
   }
}

export function downloadSnapshot(snapshot = captureGameState(), name = "boerenbridge-game.json") {
   const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type : "application/json" }));
   const anchor = document.createElement("a");
   anchor.href = url;
   anchor.download = name;
   document.body.appendChild(anchor);
   anchor.click();
   anchor.remove();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
}
