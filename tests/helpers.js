import { expect } from "@playwright/test";

export async function preparePage(page) {
   await page.addInitScript(() => {
      Object.defineProperty(navigator, "locks", {
         configurable : true,
         value : undefined
      });
   });
}

export async function waitForApp(page) {
   await expect(page.locator("#loading")).toBeHidden();
   await expect(page.locator("#app")).toBeVisible();
}

export async function fresh(page) {
   await page.addInitScript(() => {
      // Gebruik tijdens de gewone UI-tests de IndexedDB-coördinatiefallback.
      // Dit voorkomt dat parallelle WebKit-tests op navigator.locks blijven wachten.
      Object.defineProperty(navigator, "locks", {
         configurable : true,
         value : undefined
      });

      if (! sessionStorage.getItem("__playwright_storage_cleared")) {
         localStorage.clear();
         sessionStorage.setItem("__playwright_storage_cleared", "true");
      }
   });

   await page.goto("/", { waitUntil : "domcontentloaded" });
   await waitForApp(page);
   await expect(page.locator("#overviewScreen")).toBeVisible();
}

export async function clickButton(page, id) {
   const button = page.locator(`#${ id }`);
   await expect(button).toBeVisible();
   await expect(button).toBeEnabled();
   await button.click();
}

export async function clickAction(page, action, scope = page.locator("body")) {
   const button = scope.locator(`[data-action="${ action }"]`).first();
   await expect(button).toBeVisible();
   await expect(button).toBeEnabled();
   await button.click();
}

export async function start(page, names = ["Alice", "Bob"], dealer = 0) {
   await clickButton(page, "newGameButton");
   await expect(page.locator("#newGameScreen")).toBeVisible();

   for (let i = 0; i < names.length; i++) {
      const input = page.locator(`#nameChoice-${ i }`);
      await expect(input).toBeVisible();
      await input.fill(names[i]);
   }

   const dealerInput = page.locator(`#radioDealer-${ dealer }`);
   await expect(dealerInput).toBeVisible();
   await dealerInput.check();

   const startButton = page.locator("#newGameScreen [data-action=\"storePlayers\"]");
   await expect(startButton).toBeVisible();
   await expect(startButton).toBeEnabled();
   await startButton.click();

   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#bidInputTable tbody tr")).toHaveCount(names.length);
}

export async function chooseTrump(page, spades = false) {
   const trumpOptions = page.locator("#spadeRadioButtonsP");

   if (await trumpOptions.isVisible()) {
      const trump = page.locator(spades ? "#spadeRadioButton" : "#otherTrumpRadioButton");
      await expect(trump).toBeVisible();
      await trump.check();
      await expect(trump).toBeChecked();
   }
}

export async function bid(page, spades = false) {
   await expect(page.locator("#bidScreen")).toBeVisible();
   await chooseTrump(page, spades);

   // A total bid equal to the number of cards is invalid.
   // Zero plus zero is valid for every round with at least one card.
   const firstBid = page.locator(
      "#bidInputTable button[data-player=\"0\"][data-value=\"0\"]"
   );
   const secondBid = page.locator(
      "#bidInputTable button[data-player=\"1\"][data-value=\"0\"]"
   );

   await firstBid.click();
   await expect(firstBid).toHaveAttribute("aria-pressed", "true");

   await secondBid.click();
   await expect(secondBid).toHaveAttribute("aria-pressed", "true");

   await clickButton(page, "bidScreenToTakeButton");
   await expect(page.locator("#takeScreen")).toBeVisible();
}

export async function completeRound(page, cards, last = false, spades = false) {
   await bid(page, spades);

   // The two takes must add up exactly to the number of cards.
   const firstTake = page.locator(
      `#takeInputTable button[data-player="0"][data-value="${ cards }"]`
   );
   const secondTake = page.locator(
      "#takeInputTable button[data-player=\"1\"][data-value=\"0\"]"
   );

   await firstTake.click();
   await expect(firstTake).toHaveAttribute("aria-pressed", "true");

   await secondTake.click();
   await expect(secondTake).toHaveAttribute("aria-pressed", "true");

   await clickButton(page, last ? "takeScreenToScoreButton" : "takeScreenToBidsButton");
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
   const visibleScreen = page.locator(
      "#newGameScreen:visible, #bidScreen:visible, #takeScreen:visible, " +
      "#scoreboardScreen:visible, #settingsScreen:visible, #gameRulesScreen:visible"
   );

   await expect(visibleScreen).toHaveCount(1);

   const overviewButton = visibleScreen.locator("[data-action=\"overview\"]");
   await expect(overviewButton).toBeVisible();
   await expect(overviewButton).toBeEnabled();
   await overviewButton.click();

   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(visibleScreen).toBeHidden();
}

export async function resume(page) {
   await expect(page.locator("#overviewScreen")).toBeVisible();

   const currentGame = page.locator("#currentGames article").first();
   await expect(currentGame).toBeVisible();

   const resumeButton = currentGame.locator("[data-action=\"resume\"]");
   await expect(resumeButton).toBeVisible();
   await resumeButton.click();

   const visibleScreens = page.locator(
      "#bidScreen:visible, #takeScreen:visible, #scoreboardScreen:visible, #newGameScreen:visible"
   );
   await expect(visibleScreens).toHaveCount(1);
}

export async function saveSettings(page) {
   const saveButton = page.locator("#saveSettingsButton");

   await expect(saveButton).toBeVisible();
   await expect(saveButton).toBeEnabled();

   await saveButton.click({ noWaitAfter : true });
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator("#settingsScreen")).toBeHidden();
}
