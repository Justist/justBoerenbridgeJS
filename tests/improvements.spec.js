import { expect, test } from "@playwright/test";
import {
   bid, clickButton, completeRound, fresh, overview, preparePage, resume, saveSettings, start, state
} from "./helpers.js";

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
   await clickButton(page, "settingsButton");

   const before = await page.evaluate(() => localStorage.getItem("justBoerenbridge.settings"));

   await page.locator("#rwtradioId1").check();
   await page.locator("#maxpnumberId").fill("0");

   const dialogPromise = page.waitForEvent("dialog");
   await clickButton(page, "saveSettingsButton");
   const dialog = await dialogPromise;
   expect(dialog.type()).toBe("alert");
   await dialog.accept();

   await expect(page.locator("#settingsScreen")).toBeVisible();

   const result = await page.evaluate(async () => {
      const { preferences } = await import("/assets/js/core-state.js");
      return {
         preferences : { ...preferences },
         stored : localStorage.getItem("justBoerenbridge.settings")
      };
   });

   expect(result.preferences.roundWithoutTrump).toBe(true);
   expect(result.preferences.maxPlayers).toBe(8);
   expect(result.stored).toBe(before);
});
test("canceling the settings reset preserves the changed setting", async ({ page }) => {
   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("3");
   await saveSettings(page);

   await clickButton(page, "settingsButton");

   const dialogPromise = page.waitForEvent("dialog");
   await clickButton(page, "clearSettingsButton");

   const dialog = await dialogPromise;
   expect(dialog.type()).toBe("confirm");
   await dialog.dismiss();

   await expect(page.locator("#settingsScreen")).toBeVisible();

   const result = await page.evaluate(async () => {
      const { preferences } = await import("/assets/js/core-state.js");
      return {
         value : preferences.maxCardsPossible,
         stored : JSON.parse(localStorage.getItem("justBoerenbridge.settings")).values.maxCardsPossible
      };
   });

   expect(result.value).toBe(3);
   expect(result.stored).toBe(3);
});

test("clear resets changed settings without removing unrelated origin data", async ({ page }) => {
   await page.evaluate(() => localStorage.setItem("other-app", "keep"));

   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("3");
   await saveSettings(page);

   await expect(page.locator("#settingsScreen")).toBeHidden();
   expect(await page.evaluate(async () => (await import("/assets/js/core-state.js")).preferences.maxCardsPossible))
      .toBe(3);

   await clickButton(page, "settingsButton");

   const dialogPromise = page.waitForEvent("dialog");
   await clickButton(page, "clearSettingsButton");
   const dialog = await dialogPromise;
   expect(dialog.type()).toBe("confirm");
   await dialog.accept();

   await expect(page.locator("#notification")).toContainText("teruggezet");

   const result = await page.evaluate(async () => {
      const { preferences } = await import("/assets/js/core-state.js");
      const stored = localStorage.getItem("justBoerenbridge.settings");

      return {
         preference : preferences.maxCardsPossible,
         stored : stored ? JSON.parse(stored) : null,
         unrelated : localStorage.getItem("other-app")
      };
   });

   expect(result.preference).toBe(10);
   expect(result.stored).toBeNull();
   expect(result.unrelated).toBe("keep");
});
test("live UI changes and new-game-only rules survive resume", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await page.locator("#bidnumber01").click();
   await page.locator("#spadeRadioButton").check();
   await overview(page);
   await clickButton(page, "settingsButton");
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
test("player setup requires non-empty trimmed names", async ({ page }) => {
   await clickButton(page, "newGameButton");

   await page.locator("#nameChoice-0").fill("Alice");
   await page.locator("#nameChoice-1").fill("   ");
   await page.locator("#radioDealer-0").check();

   await expect(page.locator("#newGameButtonTable")).toBeHidden();
   await expect(page.locator("#notEnoughPlayersAlert")).toBeVisible();

   await page.locator("#nameChoice-1").fill("Bob");
   await expect(page.locator("#newGameButtonTable")).toBeVisible();
});

test("new game validation prevents invalid player setups", async ({ page }) => {
   await clickButton(page, "newGameButton");

   await page.locator("#nameChoice-0").fill("Alice");
   await page.locator("#nameChoice-1").fill("Alice");
   await page.locator("#radioDealer-0").check();

   await expect(page.locator("#doublePlayerNamesAlert")).toBeVisible();
   await expect(page.locator("#newGameButtonTable")).toBeHidden();

   await page.locator("#nameChoice-1").fill("Bob");
   await expect(page.locator("#doublePlayerNamesAlert")).toBeHidden();
   await expect(page.locator("#newGameButtonTable")).toBeVisible();
});

test("new-game settings are copied into the game but later changes do not alter it", async ({ page }) => {
   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("3");
   await saveSettings(page);

   await start(page);
   expect((await state(page)).maxCardsThisGame).toBe(3);

   await overview(page);
   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("5");
   await saveSettings(page);

   await page.reload();
   await resume(page);
   expect((await state(page)).maxCardsThisGame).toBe(3);
});

test("invalid imported files are rejected without replacing the current game", async ({ page }) => {
   await start(page);
   const before = await state(page);

   await overview(page);
   await page.locator("#importGame").setInputFiles({
      name : "invalid.json",
      mimeType : "application/json",
      buffer : Buffer.from(JSON.stringify({
         version : 3,
         phase : "bid",
         state : { players : [] }
      }))
   });

   await expect(page.locator("#notification")).toBeVisible();
   await expect(page.locator("#notification")).toHaveAttribute("role", "alert");
   await expect(page.locator("#currentGames article")).toHaveCount(1);

   await resume(page);
   expect((await state(page)).players).toEqual(before.players);
});

test("multiple unfinished games coexist", async ({ page }) => {
   await start(page);
   await overview(page);
   await start(page, ["Carol", "Dave"]);
   await overview(page);
   await expect(page.locator("#currentGames article")).toHaveCount(2);
});
test("middle round hides trump selection and does not persist a trump", async ({ page }) => {
   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("1");
   await page.locator("#rwtradioId2").check();
   await saveSettings(page);

   await start(page);

   // Round 1: bid and take 1, then start the middle round.
   await completeRound(page, 1);
   await expect(page.locator("#bidScreen")).toBeVisible();

   await expect(page.locator("#middleRoundText")).toBeVisible();
   await expect(page.locator("#spadeRadioButtonsP")).toBeHidden();
   await expect(page.locator("#spadeTrumpSelectAlert")).toBeHidden();

   const current = await state(page);
   expect(current.currentRound).toBe(2);
   expect(current.spadeTrump[2]).toBeUndefined();
});

test("partial bids and trump survive scoreboard viewing", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await page.locator("#bidnumber01").click();
   await page.locator("#spadeRadioButton").check();
   await clickButton(page, "bidScreenBackButton");
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   await clickButton(page, "scoreboardContinueButton");
   await expect(page.locator("#bidnumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#spadeRadioButton")).toBeChecked();
});
test("returning from the scoreboard restores the previous take phase", async ({ page }) => {
   await start(page);
   await completeRound(page, 1, true);

   await clickButton(page, "scoreboardScreenBackButton");
   await expect(page.locator("#takeScreen")).toBeVisible();

   const current = await state(page);
   expect(current.phase).toBe("take");
   expect(current.currentRound).toBe(1);
   await expect(page.locator("#takenumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#takenumber00")).toHaveAttribute("aria-pressed", "false");
});

test("going back from the first bidding round restores the setup", async ({ page }) => {
   await start(page);

   await clickButton(page, "bidScreenBackButton");

   await expect(page.locator("#newGameScreen")).toBeVisible();
   await expect(page.locator("#nameChoice-0")).toHaveValue("Alice");
   await expect(page.locator("#nameChoice-1")).toHaveValue("Bob");

   expect((await state(page)).phase).toBe("newGame");
});

test("trump choice must be explicit on applicable rounds", async ({ page }) => {
   await start(page);
   await page.locator("#bidnumber00").click();
   await page.locator("#bidnumber10").click();
   await expect(page.locator("#bidScreenButtonsTable")).toBeHidden();
   await page.locator("#otherTrumpRadioButton").check();
   await expect(page.locator("#bidScreenButtonsTable")).toBeVisible();
});
test("leaving a game with an unsaved change requires confirmation", async ({ page }) => {
   await start(page);

   await page.evaluate(() => {
      window.__originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
         if (key.startsWith("justBoerenbridge.game.")) {
            throw new DOMException("quota", "QuotaExceededError");
         }
         return window.__originalSetItem.call(this, key, value);
      };
   });

   await page.locator("#bidnumber00").click();
   await expect(page.locator("#saveStatus")).toBeVisible();

   const overviewButton = page.locator("#bidScreenOverviewButton");
   await expect(overviewButton).toBeVisible();

   let firstDialogMessage = "";
   const firstDialogPromise = page.waitForEvent("dialog", async dialog => {
      expect(dialog.type()).toBe("confirm");
      firstDialogMessage = dialog.message();
      await dialog.dismiss();
   });

   await overviewButton.click();
   await firstDialogPromise;
   expect(firstDialogMessage).toContain("Niet-opgeslagen");

   await expect(page.locator("#bidScreen")).toBeVisible();

   await page.evaluate(() => {
      Storage.prototype.setItem = window.__originalSetItem;
   });

   const secondDialogPromise = page.waitForEvent("dialog", dialog => dialog.accept());
   await overviewButton.click();
   await secondDialogPromise;

   await expect(page.locator("#overviewScreen")).toBeVisible();
});

test("older Safari path serialises writes without Web Locks", async ({ page }) => {
   await expect(page.locator("#overviewScreen")).toBeVisible();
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
   try {
      await preparePage(other);
      await other.goto("/", { waitUntil : "domcontentloaded" });

      await expect(other.locator("#overviewScreen")).toBeVisible();
      await expect(other.locator("#currentGames article")).toHaveCount(1);

      await resume(other);
      await expect(other.locator("#bidScreen")).toBeVisible();

      const otherBid = other.locator(
         "#bidInputTable button[data-player=\"1\"][data-value=\"1\"]"
      );
      await expect(otherBid).toBeVisible();
      await expect(otherBid).toBeEnabled();

      await otherBid.click();
      await expect(otherBid).toHaveAttribute("aria-pressed", "true");

      await expect(page.locator("#saveStatusText"))
         .toContainText("ander tabblad");
      await expect(page.locator("#bidnumber00")).toBeDisabled();
   } finally {
      await other.close();
   }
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
   await clickButton(page, "settingsButton");
   await page.locator("#maxcnumberId").fill("1");
   await page.locator("#rwtradioId2").check();
   await saveSettings(page);

   await start(page);

   // With one card and a middle round, the game has three rounds.
   await completeRound(page, 1);
   await completeRound(page, 1);
   await completeRound(page, 1, true);

   await overview(page);

   const completedGame = page.locator("#pastGames article");
   await expect(completedGame).toHaveCount(1);
   await expect(completedGame).toContainText("Afgerond");

   // A completed game can be viewed, but not continued or edited.
   await completedGame.locator("[data-action=\"resume\"]").click();
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   await expect(page.locator("#scoreboardToBidButton")).toBeHidden();
   await expect(page.locator("#scoreboardToOtherButtons")).toBeVisible();
   await expect(page.getByRole("button", { name : "Verder spelen", exact : true })).toHaveCount(0);

   // Starting a new game must not move or modify the completed history.
   await clickButton(page, "scoreboardNewGameButton");
   await expect(page.locator("#newGameScreen")).toBeVisible();

   await page.locator("#nameChoice-0").fill("Carol");
   await page.locator("#nameChoice-1").fill("Dave");
   await page.locator("#radioDealer-0").check();
   await clickButton(page, "newGameScreen [data-action=\"storePlayers\"]");
   await overview(page);

   await expect(page.locator("#pastGames article")).toHaveCount(1);
   await expect(page.locator("#currentGames article")).toHaveCount(1);
});
test("deleting in another tab prevents resurrection", async ({ page, context }) => {
   await start(page);

   const other = await context.newPage();
   try {
      await other.goto("/");
      await expect(other.locator("#currentGames article")).toHaveCount(1);

      const deleteButton = other.locator("#currentGames article").first()
         .locator("[data-action=\"delete\"]");
      await expect(deleteButton).toBeVisible();

      let dialogMessage = "";
      other.once("dialog", async dialog => {
         expect(dialog.type()).toBe("confirm");
         dialogMessage = dialog.message();
         await dialog.accept();
      });

      await deleteButton.click();

      expect(dialogMessage).toContain("definitief verwijderen");

      await expect(page.locator("#saveStatusText")).toContainText("ander tabblad");
      await expect(page.locator("#bidnumber00")).toBeDisabled();

      await page.locator("#reloadSaved").click();
      await expect(page.locator("#currentGames article")).toHaveCount(0);
      await expect(page.locator("#currentGames")).toContainText("Geen spellen opgeslagen.");
   } finally {
      await other.close();
   }
});
