import { expect } from "@playwright/test";

export async function fresh(page) {
   await page.goto("/");
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await page.evaluate(() => localStorage.clear());
   await page.reload();
   await expect(page.locator("#overviewScreen")).toBeVisible();
}

export async function click(page, name) { await page.getByRole("button", { name, exact : true }).click(); }

export async function start(page, names = ["Alice", "Bob"], dealer = 0) {
   await click(page, "Nieuw spel");
   for (let i = 0; i < names.length; i++) {
      await page.locator(`#nameChoice-${ i }`).fill(names[i]);
   }
   await page.locator(`#radioDealer-${ dealer }`).check();
   await click(page, "Start 1e ronde");
   await expect(page.locator("#bidScreen")).toBeVisible();
}

export async function chooseTrump(page, spades = false) {
   if (await page.locator("#spadeRadioButtonsP").isVisible()) {
      await page.locator(
         spades ? "#spadeRadioButton" : "#otherTrumpRadioButton").check();
   }
}

export async function bid(page, spades = false) {
   await chooseTrump(page, spades);
   await page.locator("#bidnumber00").click();
   await page.locator("#bidnumber10").click();
   await click(page, "Naar Halen");
   await expect(page.locator("#takeScreen")).toBeVisible();
}

export async function completeRound(page, cards, last = false, spades = false) {
   await bid(page, spades);
   await page.locator(`#takenumber0${ cards }`).click();
   await page.locator("#takenumber10").click();
   await click(page, last ? "Naar Score" : "Naar Bieden");
   await expect(page.locator(last ? "#scoreboardScreen" : "#bidScreen")).toBeVisible();
}

/**
 * Read the current game state from the browser.
 *
 * @param {import("@playwright/test").Page} page
 * @returns {Promise<Object>}
 */
export async function state(page) {
   return page.evaluate(async () => JSON.parse(JSON.stringify(
      (await import("/assets/js/core-state.js")).GameState
   )));
}

export async function overview(page) {
   await click(page, "Overzicht");
   await expect(page.locator("#overviewScreen")).toBeVisible();
}

export async function resume(page) { await page.locator("#currentGames [data-action=\"resume\"]").first().click(); }

export async function saveSettings(page) {
   await click(page, "Opslaan en terug naar overzicht");
   await expect(page.locator("#overviewScreen")).toBeVisible();
}
