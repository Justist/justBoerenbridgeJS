import { expect } from "@playwright/test";

export async function waitForApp(page) {
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator("#loading")).toBeHidden();
   await expect(page.locator("#startupError")).toBeHidden();
}

export async function fresh(page) {
   // Playwright's built-in page fixture already has a fresh browser context.
   // Do not clear storage on reload or change production browser capabilities here.
   await page.goto("./", { waitUntil : "domcontentloaded" });
   await waitForApp(page);
}

export async function clickButton(page, id) {
   await page.locator(`[id="${ id }"]`).click();
}

export async function clickAction(page, action, scope = page.locator("body")) {
   // Ambiguity is a test error, not a reason to silently click an arbitrary first match.
   await scope.locator(`[data-action="${ action }"]`).click();
}

// Dialogs are handled WHILE the action is running. Assertions happen after handling
// so a failing assertion cannot leave a modal open and obscure the real failure.
export async function withDialog(page, action, { type = "confirm", accept = true, message } = {}) {
   let handling;
   const handler = dialog => { handling = accept ? dialog.accept() : dialog.dismiss(); };
   page.once("dialog", handler);
   const appeared = page.waitForEvent("dialog");
   try {
      const [dialog] = await Promise.all([appeared, action()]);
      await handling;
      expect(dialog.type()).toBe(type);
      if (message !== undefined) {
         expect(dialog.message()).toContain(message);
      }
      return { type : dialog.type(), message : dialog.message() };
   } finally { page.off("dialog", handler); }
}

export async function start(page, names = ["Alice", "Bob"], dealer = 0) {
   await clickButton(page, "newGameButton");
   await expect(page.locator("#newGameScreen")).toBeVisible();
   for (let i = 0; i < names.length; i++) {
      await page.locator(`#nameChoice-${ i }`).fill(names[i]);
   }
   await page.locator(`#radioDealer-${ dealer }`).check();
   await clickButton(page, "startGameButton");
   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#bidInputTable tbody tr")).toHaveCount(names.length);
}

export async function chooseTrump(page, spades = false) {
   if (await page.locator("#spadeRadioButtonsP").isVisible()) {
      const radio = page.locator(spades ? "#spadeRadioButton" : "#otherTrumpRadioButton");
      await radio.check();
      await expect(radio).toBeChecked();
   }
}

export async function bid(page, spades = false) {
   await expect(page.locator("#bidScreen")).toBeVisible();
   await chooseTrump(page, spades);
   for (const player of [0, 1]) {
      const selection = page.locator(`#bidInputTable button[data-player="${ player }"][data-value="0"]`);
      await selection.click();
      await expect(selection).toHaveAttribute("aria-pressed", "true");
   }
   await clickButton(page, "bidScreenToTakeButton");
   await expect(page.locator("#takeScreen")).toBeVisible();
}

export async function completeRound(page, cards, last = false, spades = false) {
   await bid(page, spades);
   const maxCards = await page.evaluate(() =>
      document.querySelectorAll("#takeInputTable button[data-player='0']")
         .length - 1
   );

   if (cards < 0 || cards > maxCards) {
      throw new Error(
         `Invalid take count ${ cards }; maximum is ${ maxCards }`
      );
   }
   for (const [player, value] of [[0, cards], [1, 0]]) {
      const selection = page.locator(`#takeInputTable button[data-player="${ player }"][data-value="${ value }"]`);
      await selection.click();
      await expect(selection).toHaveAttribute("aria-pressed", "true");
   }
   await clickButton(page, last ? "takeScreenToScoreButton" : "takeScreenToBidsButton");
   await expect(page.locator(last ? "#scoreboardScreen" : "#bidScreen")).toBeVisible();
}

// Use only for deliberate state/persistence integration assertions. No app test hook.
export async function state(page) {
   return page.evaluate(async () => JSON.parse(JSON.stringify(
      (await import(new URL("assets/js/core-state.js", document.baseURI).href)).GameState
   )));
}

export async function overview(page) {
   const visible = page.locator("#app > section:not(.hidden)");
   await expect(visible).toHaveCount(1);
   const id = await visible.getAttribute("id");
   await visible.getByRole("button", { name : "Overzicht", exact : true }).click();
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator(`[id="${ id }"]`)).toBeHidden();
}

export async function resume(page, players) {
   await expect(page.locator("#overviewScreen")).toBeVisible();
   let card = page.locator("#currentGames article");
   if (players) {
      card = card.filter({ has : page.getByRole("heading", { name : players, exact : true }) });
   }
   await expect(card).toHaveCount(1);
   await card.getByRole("button", { name : "Hervatten", exact : true }).click();
   await expect(page.locator("#app > section:not(.hidden)")).toHaveCount(1);
   await expect(page.locator("#overviewScreen")).toBeHidden();
}

export async function saveSettings(page) {
   await clickButton(page, "saveSettingsButton");
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator("#settingsScreen")).toBeHidden();
}

export async function closePage(page, options = {}) {
   const unloadDialog = page.waitForEvent("dialog", {
      predicate : dialog => dialog.type() === "beforeunload"
   }).then(
      dialog => dialog.dismiss(),
      () => undefined
   );

   await page.close(options);
   await unloadDialog;
}
