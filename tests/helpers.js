import { expect } from "@playwright/test";

/**
 * @param {import("@playwright/test").Locator} locator
 * @param {boolean} keyboard
 */
async function selectControl(locator, keyboard = false) {
   if (! keyboard) {
      await locator.click();
      return;
   }

   // press() does not perform click's actionability checks.
   await expect(locator).toBeVisible();
   await expect(locator).toBeEnabled();
   await locator.press("Space");
}

/**
 * Waits until the application is ready for interaction.
 * Confirms that the overview is visible and that loading or startup errors are hidden.
 * @param {import("@playwright/test").Page} page The page containing the application.
 * @returns {Promise<void>} Resolves when the application is ready.
 */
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

/** Select through the real UI and wait for the application's selected state. */
export async function selectNumber(page, phase, player, value, { keyboard = false } = {}) {
   const selection = page.locator(
      `#${ phase }InputTable button[data-player="${ player }"][data-value="${ value }"]`
   );
   await selectControl(selection, keyboard);
   await expect(selection).toHaveAttribute("aria-pressed", "true");
}

export async function chooseTrump(
   page,
   spades = false,
   keyboard = false
) {
   if (await page.locator("#spadeRadioButtonsP").isVisible()) {
      const radio = page.locator(
         spades ? "#spadeRadioButton" : "#otherTrumpRadioButton"
      );

      if (keyboard) {
         await selectControl(radio, true);
      } else {
         await radio.check();
      }

      await expect(radio).toBeChecked();
   }
}

export async function bid(
   page,
   spades = false,
   keyboard = false
) {
   await expect(page.locator("#bidScreen")).toBeVisible();
   await chooseTrump(page, spades, keyboard);

   for (const player of [0, 1]) {
      await selectNumber(page, "bid", player, 0, { keyboard });
   }

   // Navigation remains a real pointer interaction on EVERY round.
   await clickButton(page, "bidScreenToTakeButton");
   await expect(page.locator("#takeScreen")).toBeVisible();
}

export async function completeRound(
   page,
   cards,
   last = false,
   spades = false,
   { keyboard = false } = {}
) {
   await bid(page, spades, keyboard);

   const maxCards = await page
      .locator("#takeInputTable button[data-player=\"0\"]")
      .evaluateAll(buttons =>
         Math.max(
            -1,
            ...buttons.map(button => Number(button.dataset.value))
         )
      );

   if (! Number.isInteger(cards) || cards < 0 || cards > maxCards) {
      throw new Error(
         `Invalid take count ${ cards }; maximum is ${ maxCards }`
      );
   }

   for (const [player, value] of [[0, cards], [1, 0]]) {
      await selectNumber(page, "take", player, value, { keyboard });
   }

   // Keep pointer coverage for the round-completion button too.
   await clickButton(
      page,
      last ? "takeScreenToScoreButton" : "takeScreenToBidsButton"
   );

   await expect(
      page.locator(last ? "#scoreboardScreen" : "#bidScreen")
   ).toBeVisible();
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

// These selectors are test-owned rather than imported from the implementation.
const settingControls = Object.freeze({
   roundWithoutTrump : { id : "rwt", type : "boolean" },
   spadeDouble : { id : "sd", type : "boolean" },
   dealerLast : { id : "dl", type : "boolean" },
   minPlayers : { id : "minp", type : "number" },
   maxPlayers : { id : "maxp", type : "number" },
   maxCardsPossible : { id : "maxc", type : "number" }
});

export async function openSettings(page) {
   await clickButton(page, "settingsButton");
   await expect(page.locator("#settingsScreen")).toBeVisible();
}

/** Fill only: invalid-value tests must still choose how to submit the form. */
export async function fillSettings(page, values) {
   await expect(page.locator("#settingsScreen")).toBeVisible();
   for (const [key, value] of Object.entries(values)) {
      const definition = Object.hasOwn(settingControls, key) && settingControls[key];
      if (! definition || typeof value !== definition.type) {
         throw new Error(`Unknown setting or invalid test value: ${ key }`);
      }
      if (definition.type === "boolean") {
         await page.locator(`#${ definition.id }radioId${ value ? 2 : 1 }`).check();
      } else {
         await page.locator(`#${ definition.id }numberId`).fill(String(value));
      }
   }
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
