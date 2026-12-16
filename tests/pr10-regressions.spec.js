import { expect, test } from "./fixtures.js";
import {
   clickButton, completeRound, fillSettings, fresh, openSettings, overview, resume, saveSettings, selectNumber, start,
   state, withDialog
} from "./helpers.js";
import { withGameWriteFailure } from "./support/storage-faults.js";

// Read raw records so listGames() cannot hide an unintended write or deletion.
async function records(page) {
   return page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("justBoerenbridge.game."))
      .sort().map(key => ({ key, text : localStorage.getItem(key) })));
}

const activeRecords = saved => saved.filter(record => ! JSON.parse(record.text).deleted);

test.beforeEach(async ({ page }) => fresh(page));

test("Back from score to takes and bids does not overwrite the saved result", async ({ page }) => {
   await start(page);
   await completeRound(page, 1, true);
   const saved = await records(page);
   expect(JSON.parse(saved[0].text).state.scores[1]).toEqual([-3, 10]);

   await clickButton(page, "scoreboardScreenBackButton");
   await expect(page.locator("#takeScreen")).toBeVisible();
   expect((await state(page)).currentRound).toBe(1);
   await expect(page.locator("#takenumber01")).toHaveAttribute("aria-pressed", "true");
   expect(await records(page)).toEqual(saved);

   await clickButton(page, "takeScreenBackButton");
   await expect(page.locator("#bidScreen")).toBeVisible();
   expect((await state(page)).currentRound).toBe(1);
   expect(await records(page)).toEqual(saved);

   await page.reload();
   await resume(page);
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   await expect(page.locator("#scoreDataTable")).toContainText("-3");
   expect(await records(page)).toEqual(saved);
});

test("canceling a backward rewind preserves the next round bids and trump", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await selectNumber(page, "bid", 0, 1);
   await page.locator("#spadeRadioButton").check();
   await clickButton(page, "bidScreenBackButton");
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   const before = await state(page), saved = await records(page);

   await withDialog(page, () => clickButton(page, "scoreboardScreenBackButton"), { accept : false });
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   expect(await state(page)).toEqual(before);
   expect(await records(page)).toEqual(saved);

   // Continuing is explicitly forward; Terug must not perform this navigation.
   await clickButton(page, "scoreboardContinueButton");
   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#bidnumber01")).toHaveAttribute("aria-pressed", "true");
   await expect(page.locator("#spadeRadioButton")).toBeChecked();
});

test("confirmed rewind goes backward and saves only after an explicit edit", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   // Zero is an entered bid too, and must not bypass the confirmation.
   await selectNumber(page, "bid", 0, 0);
   await clickButton(page, "bidScreenBackButton");
   const saved = await records(page);

   await withDialog(page, () => clickButton(page, "scoreboardScreenBackButton"));
   await expect(page.locator("#takeScreen")).toBeVisible();
   expect((await state(page)).currentRound).toBe(1);
   expect(await records(page)).toEqual(saved);

   await selectNumber(page, "take", 0, 0);
   await selectNumber(page, "take", 1, 1);
   await clickButton(page, "takeScreenToScoreButton");
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   const edited = activeRecords(await records(page));
   expect(edited).toHaveLength(1);
   expect(JSON.parse(edited[0].text).state.scores[1]).toEqual([10, -3]);
});

test("Back to setup removes the saved first round and restart uses a fresh id", async ({ page }) => {
   await start(page);
   const old = activeRecords(await records(page))[0];
   await clickButton(page, "bidScreenBackButton");
   await expect(page.locator("#newGameScreen")).toBeVisible();
   await expect(page.locator("#nameChoice-0")).toHaveValue("Alice");
   expect(activeRecords(await records(page))).toHaveLength(0);

   await page.locator("#nameChoice-0").fill("Carol");
   await clickButton(page, "startGameButton");
   await expect(page.locator("#bidScreen")).toBeVisible();
   const current = activeRecords(await records(page));
   expect(current).toHaveLength(1);
   expect(current[0].key).not.toBe(old.key);
   expect(JSON.parse(current[0].text).state.players).toEqual(["Carol", "Bob"]);
   await page.reload();
   await resume(page);
   await expect(page.locator("#bidInputTable")).toContainText("Carol");
});

test("failed deletion on Back to setup preserves the current game", async ({ page }) => {
   await start(page);
   const saved = await records(page), before = await state(page);
   await withGameWriteFailure(page, async () => {
      await clickButton(page, "bidScreenBackButton");
      await expect(page.locator("#notification")).toBeVisible();
      await expect(page.locator("#bidScreen")).toBeVisible();
      expect(await state(page)).toEqual(before);
      expect(await records(page)).toEqual(saved);
   });
});

test("a save warning remains visible when navigating backward", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await withGameWriteFailure(page, async () => {
      await selectNumber(page, "bid", 0, 0);
      await expect(page.locator("#saveStatus")).toBeVisible();
      await clickButton(page, "bidScreenBackButton");
      await withDialog(page, () => clickButton(page, "scoreboardScreenBackButton"));
      await expect(page.locator("#takeScreen")).toBeVisible();
      await expect(page.locator("#saveStatus")).toBeVisible();
   });
});

test("an unfinished setup writes no hidden game record", async ({ page }) => {
   await clickButton(page, "newGameButton");
   await page.locator("#nameChoice-0").fill("Alice");
   await page.locator("#nameChoice-1").fill("Bob");
   await page.locator("#radioDealer-0").check();
   await expect(page.locator("#startGameButton")).toBeVisible();
   await expect.poll(() => page.evaluate(async () =>
      (await import(new URL("assets/js/core-state.js", document.baseURI).href)).Session.dirty)).toBe(false);
   expect(await records(page)).toEqual([]);
});

test("a valid but unsupported setup import leaves the existing game untouched", async ({ page }) => {
   await start(page);
   const before = await state(page), saved = await records(page);
   const draft = { version : 3, phase : "newGame", settings : before.rules, state : before };
   await overview(page);
   await page.locator("#importGame").setInputFiles({
      name : "setup.json", mimeType : "application/json", buffer : Buffer.from(JSON.stringify(draft))
   });
   await expect(page.locator("#notification")).toContainText("geen geldig spel");
   expect(await state(page)).toEqual(before);
   expect(await records(page)).toEqual(saved);
   await expect(page.locator("#currentGames article")).toHaveCount(1);
});

test("malformed library locale fails startup without touching saved games", async ({ page }) => {
   await start(page);
   const saved = await records(page);
   await page.route("**/assets/locales/library.nl-NL.yaml",
      route => route.fulfill({ body : "a: \"one\"\na: \"two\"" }));
   await page.reload();
   await expect(page.locator("#startupError")).toBeVisible();
   await expect(page.getByRole("link", { name : "Opnieuw proberen" })).toBeVisible();
   expect(await records(page)).toEqual(saved);
});

for (const spades of [false, true]) {
   test(`bieden-halen-score progression completes a short game (${ spades ? "spades" : "normal" })`,
      async ({ page }) => {
         await openSettings(page);
         await fillSettings(page, { maxCardsPossible : 1 });
         await saveSettings(page);
         await start(page);
         let alice = 0, bob = 0;
         for (let round = 1; round <= 3; round++) {
            await test.step(`round ${ round }: bieden -> halen -> score`, async () => {
               await completeRound(page, 1, true, spades);
               alice -= 3 * (spades && round !== 2 ? 2 : 1);
               bob += 10 * (spades && round !== 2 ? 2 : 1);
               const cells = await page.locator("#scoreDataTable tbody tr").first().locator("td").allTextContents();
               expect(cells.slice(-2)).toEqual([String(alice), String(bob)]);
               if (round < 3) {
                  await clickButton(page, "scoreboardContinueButton");
                  await expect(page.locator("#bidScreen")).toBeVisible();
               }
            });
         }
         await expect(page.locator("#scoreboardContinueButton")).toBeHidden();
         await overview(page);
         await expect(page.locator("#pastGames article")).toHaveCount(1);
      });
}

test("returning all the way to setup cannot silently delete played rounds", async ({ page }) => {
   await start(page);
   await completeRound(page, 1, true);
   const saved = await records(page);
   await clickButton(page, "scoreboardScreenBackButton");
   await clickButton(page, "takeScreenBackButton");
   await withDialog(page, () => clickButton(page, "bidScreenBackButton"), { accept : false });
   await expect(page.locator("#bidScreen")).toBeVisible();
   expect(await records(page)).toEqual(saved);
   await withDialog(page, () => clickButton(page, "bidScreenBackButton"));
   await expect(page.locator("#newGameScreen")).toBeVisible();
   expect(activeRecords(await records(page))).toHaveLength(0);
});
