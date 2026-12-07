import { expect, test } from "@playwright/test";
import { bid, click, completeRound, fresh, overview, resume, saveSettings, start, state } from "./helpers.js";

test.beforeEach(async ({ page }) => fresh(page));
test("next-round snapshots never contain previous selections", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   expect((await state(page)).currentBids).toEqual([]);
   await page.reload();
   await resume(page);
   await expect(page.locator("#bidInputTable [aria-pressed=true]")).toHaveCount(0);
});
test("new take phases do not restore previous takes", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await bid(page);
   await page.reload();
   await resume(page);
   await expect(page.locator("#takeInputTable [aria-pressed=true]")).toHaveCount(0);
});
test("restore has no storage-write side effects", async ({ page }) => {
   await start(page);
   await page.locator("#bidnumber00").click();
   await expect(page.locator("#bidnumber00")).toHaveAttribute("aria-pressed", "true");
   await page.addInitScript(() => {
      window.__writes = 0;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(...args) {
         window.__writes++;
         return original.apply(this, args);
      };
   });
   await page.reload();
   await resume(page);
   await expect(page.locator("#bidnumber00")).toHaveAttribute("aria-pressed", "true");
   expect(await page.evaluate(() => window.__writes)).toBe(0);
});
test("invalid settings are atomic", async ({ page }) => {
   await click(page, "Instellingen");
   await page.locator("#rwtradioId1").check();
   await page.locator("#maxpnumberId").fill("0");
   page.once("dialog", dialog => dialog.accept());
   await click(page, "Opslaan en terug naar overzicht");
   expect(await page.evaluate(async () => (await import("/assets/js/core-state.js")).preferences.roundWithoutTrump))
      .toBe(true);
});
test("clear preserves unrelated origin data", async ({ page }) => {
   await page.evaluate(() => localStorage.setItem("other-app", "keep"));
   await click(page, "Instellingen");
   page.once("dialog", dialog => dialog.accept());
   await click(page, "Zet instellingen terug naar standaard");
   await expect(page.locator("#overviewScreen")).toBeVisible();
   expect(await page.evaluate(() => localStorage.getItem("other-app"))).toBe("keep");
});
test("live UI changes and new-game-only rules survive resume", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await page.locator("#bidnumber01").click();
   await page.locator("#spadeRadioButton").check();
   await overview(page);
   await click(page, "Instellingen");
   await page.locator("#dlradioId2").check();
   await page.locator("#maxcnumberId").fill("3");
   await saveSettings(page);
   await page.reload();
   await resume(page);
   await expect(page.locator("#bidnumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#spadeRadioButton")).toBeChecked();
   expect((await state(page)).maxRounds).toBe(21);
   expect(await page.locator("#bidInputTable tbody tr").last().getAttribute("id")).toBe("bidPlayer1");
});
test("changing YAML changes visible wording", async ({ page }) => {
   await page.route("**/assets/locales/nl-NL.yaml", async route => {
      const response = await route.fetch();
      await route.fulfill({
         response, body : (await response.text()).replace("overview.title: \"Welkom bij Boerenbridge!\"",
            "overview.title: \"Andere titel\"")
      });
   });
   await page.reload();
   await expect(page.getByRole("heading", { name : "Andere titel" })).toBeVisible();
});
test("denied storage leaves an explicitly unsaved playable game", async ({ page }) => {
   await page.addInitScript(() => Object.defineProperty(window, "localStorage",
      { get() { throw new DOMException("denied", "SecurityError"); } }));
   await page.reload();
   await start(page);
   await expect(page.locator("#saveStatus")).toBeVisible();
   await expect(page.locator("#bidScreen")).toBeVisible();
});
test("locale HTTP failure has an accessible independent recovery panel", async ({ page }) => {
   await page.route("**/assets/locales/nl-NL.yaml", route => route.fulfill({ status : 404, body : "missing" }));
   await page.reload();
   await expect(page.locator("#startupError")).toBeVisible();
   await expect(page.getByRole("link", { name : "Opnieuw proberen" })).toBeVisible();
});
test("malformed locale has the same recovery path", async ({ page }) => {
   await page.route("**/assets/locales/nl-NL.yaml", route => route.fulfill({ body : "a: \"x\"\na: \"y\"" }));
   await page.reload();
   await expect(page.locator("#startupError")).toBeVisible();
});
test("a hung locale request eventually times out", async ({ page }) => {
   await page.route("**/assets/locales/nl-NL.yaml", () => {});
   await page.reload({ waitUntil : "domcontentloaded" });
   await expect(page.locator("#startupError")).toBeVisible({ timeout : 12000 });
});
test("multiple unfinished games coexist", async ({ page }) => {
   await start(page);
   await overview(page);
   await start(page, ["Carol", "Dave"]);
   await overview(page);
   await expect(page.locator("#currentGames article")).toHaveCount(2);
});
test("partial bids and trump survive scoreboard viewing", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await page.locator("#bidnumber01").click();
   await page.locator("#spadeRadioButton").check();
   await click(page, "Terug");
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   await click(page, "Verder spelen");
   await expect(page.locator("#bidnumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#spadeRadioButton")).toBeChecked();
});
test("trump choice must be explicit on applicable rounds", async ({ page }) => {
   await start(page);
   await page.locator("#bidnumber00").click();
   await page.locator("#bidnumber10").click();
   await expect(page.locator("#bidScreenButtonsTable")).toBeHidden();
   await page.locator("#otherTrumpRadioButton").check();
   await expect(page.locator("#bidScreenButtonsTable")).toBeVisible();
});
test("older Safari path serialises writes without Web Locks", async ({ page }) => {
   await page.addInitScript(() => Object.defineProperty(navigator, "locks", { value : undefined }));
   await page.reload();
   await start(page);
   await overview(page);
   await page.reload();
   await resume(page);
   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#saveStatus")).toBeHidden();
});
test("a newer tab makes an old editor stale instead of overwriting", async ({ page, context }) => {
   await start(page);
   const other = await context.newPage();
   await other.goto("/");
   await resume(other);
   await other.locator("#bidnumber01").click();
   await expect(other.locator("#bidnumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#saveStatusText")).toContainText("ander tabblad");
   await expect(page.locator("#bidnumber00")).toBeDisabled();
});
test("export and import create another independent game", async ({ page }) => {
   await start(page);
   await overview(page);
   const downloadPromise = page.waitForEvent("download");
   await page.locator("#currentGames [data-action=\"export\"]").click();
   const download = await downloadPromise;
   await page.locator("#importGame").setInputFiles(await download.path());
   await expect(page.locator("#currentGames article")).toHaveCount(2);
});

test("quota failures remain visible until a successful retry", async ({ page }) => {
   await page.evaluate(() => {
      window.__originalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
         if (key.startsWith("justBoerenbridge.game.")) {
            throw new DOMException("quota", "QuotaExceededError");
         }
         return window.__originalSet.call(this, key, value);
      };
   });
   await start(page);
   await expect(page.locator("#saveStatus")).toBeVisible();
   await page.evaluate(() => { Storage.prototype.setItem = window.__originalSet; });
   await page.locator("#retrySave").click();
   await expect(page.locator("#saveStatus")).toBeHidden();
});
test("completed history is read only and survives starting another game", async ({ page }) => {
   await click(page, "Instellingen");
   await page.locator("#maxcnumberId").fill("1");
   await page.locator("#rwtradioId1").check();
   await saveSettings(page);
   await start(page);
   await completeRound(page, 1, true);
   await overview(page);
   await expect(page.locator("#pastGames article")).toHaveCount(1);
   await page.locator("#pastGames [data-action=\"resume\"]").click();
   await expect(page.locator("#editPreviousRound")).toBeHidden();
   await overview(page);
   await start(page, ["Carol", "Dave"]);
   await overview(page);
   await expect(page.locator("#pastGames article")).toHaveCount(1);
});
test("deleting in another tab prevents resurrection", async ({ page, context }) => {
   await start(page);
   const other = await context.newPage();
   await other.goto("/");
   other.once("dialog", dialog => dialog.accept());
   await other.locator("#currentGames [data-action=\"delete\"]").click();
   await expect(page.locator("#saveStatusText")).toContainText("ander tabblad");
   await expect(page.locator("#bidnumber00")).toBeDisabled();
   await page.locator("#reloadSaved").click();
   await expect(page.locator("#currentGames article")).toHaveCount(0);
});
