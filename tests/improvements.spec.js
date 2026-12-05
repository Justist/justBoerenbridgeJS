import { expect, test } from "@playwright/test";

async function state(page) {
   return page.evaluate(async () => {
      const { GameState } = await import("./assets/js/core-state.js");
      return JSON.parse(JSON.stringify(GameState));
   });
}

async function start(page) {
   await page.getByRole("button", { name : "Nieuw spel", exact : true }).click();
   await page.locator("#nameChoice-0").fill("Alice");
   await page.locator("#nameChoice-1").fill("Bob");
   await page.locator("#radioDealer-0").check();
   await page.getByRole("button", { name : "Start 1e ronde", exact : true }).click();
}

async function bid(page) {
   await page.locator("#bidnumber00").click();
   await page.locator("#bidnumber10").click();
   await page.getByRole("button", { name : "Naar Halen", exact : true }).click();
}

async function finishFirstRound(page) {
   await bid(page);
   await page.locator("#takenumber01").click();
   await page.locator("#takenumber10").click();
   await page.getByRole("button", { name : "Naar Bieden", exact : true }).click();
}

test.beforeEach(async ({ page }) => {
   await page.goto("/");
   await page.evaluate(() => localStorage.clear());
   await page.reload();
   await expect(page.getByRole("heading", { name : "Welkom bij Boerenbridge!" })).toBeVisible();
});
test("next-round snapshots never contain previous-round bids or takes", async ({ page }) => {
   await start(page);
   await finishFirstRound(page);
   const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("justBoerenbridge.currentGame")));
   expect(saved.state.currentBids).toEqual([]);
   expect(saved.state.currentTakes).toEqual([]);
   await page.reload();
   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#bidInputTable [aria-pressed=true]")).toHaveCount(0);
   expect((await state(page)).currentRound).toBe(2);
});
test("new take phases do not restore previous-round takes", async ({ page }) => {
   await start(page);
   await finishFirstRound(page);
   await bid(page);
   await page.reload();
   await expect(page.locator("#takeScreen")).toBeVisible();
   await expect(page.locator("#takeInputTable [aria-pressed=true]")).toHaveCount(0);
});
test("restoring selected values causes no storage writes", async ({ page }) => {
   await start(page);
   await page.locator("#bidnumber00").click();
   await page.addInitScript(() => {
      window.__storageWrites = 0;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(...args) {
         window.__storageWrites++;
         return original.apply(this, args);
      };
   });
   await page.reload();
   await expect(page.locator("#bidnumber00")).toHaveAttribute("aria-pressed", "true");
   expect(await page.evaluate(() => window.__storageWrites)).toBe(0);
});
test("invalid settings do not partially change preferences", async ({ page }) => {
   await page.getByRole("button", { name : "Instellingen", exact : true }).click();
   await page.locator("#rwtradioId1").check();
   await page.locator("#maxpnumberId").fill("0");
   page.once("dialog", dialog => dialog.accept());
   await page.getByRole("button", { name : "Opslaan en terug naar overzicht", exact : true }).click();
   expect(await page.evaluate(async () => (await import("./assets/js/core-state.js")).preferences.roundWithoutTrump))
      .toBe(true);
   await expect(page.locator("#settingsScreen")).toBeVisible();
});
test("clearing data preserves unrelated localStorage", async ({ page }) => {
   await page.evaluate(() => localStorage.setItem("other-app", "preserve"));
   await page.getByRole("button", { name : "Instellingen", exact : true }).click();
   await page.getByRole("button", { name : "Verwijder opgeslagen gegevens", exact : true }).click();
   expect(await page.evaluate(() => localStorage.getItem("other-app"))).toBe("preserve");
});
test("saved game rules do not change with application defaults", async ({ page }) => {
   await start(page);
   await finishFirstRound(page);
   await page.evaluate(async () => {
      const { preferences } = await import("./assets/js/core-state.js");
      preferences.maxCardsPossible = 3;
      (await import("./assets/js/core-storage.js")).saveSettings();
   });
   await page.reload();
   await expect(page.locator("#bidScreen")).toBeVisible();
   const restored = await state(page);
   expect(restored.rules.maxCardsPossible).toBe(10);
   expect(restored.maxRounds).toBe(21);
});
test("a modified YAML catalogue changes the interface without changing JS", async ({ page }) => {
   await page.route("**/assets/locales/nl-NL.yaml", async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace("overview.title: \"Welkom bij Boerenbridge!\"",
         "overview.title: \"Andere titel\"");
      await route.fulfill({ response, body });
   });
   await page.reload();
   await expect(page.getByRole("heading", { name : "Andere titel", exact : true })).toBeVisible();
});
test("storage-property exceptions show a localised warning but keep the app usable", async ({ page }) => {
   await page.addInitScript(() => Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("denied", "SecurityError"); }
   }));
   await page.reload();
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator("#notification")).toContainText("Lokale opslag is niet beschikbaar");
   await start(page);
   await expect(page.locator("#bidScreen")).toBeVisible();
});
