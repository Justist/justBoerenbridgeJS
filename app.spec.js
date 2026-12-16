import { expect, test } from "./tests/fixtures.js";
import {
   clickButton, completeRound, fillSettings, fresh, openSettings, resume, saveSettings, start, state
} from "./tests/helpers.js";

test.beforeEach(async ({ page }) => fresh(page));
test("loads overview on first visit", async ({ page }) => {
   await expect(page.getByRole("heading", { name : "Welkom bij Boerenbridge!" })).toBeVisible();
});
test("supports exact minimum players and reaches bid screen", async ({ page }) => {
   await start(page);
   await expect(page.locator("#bidInputTable")).toContainText("Alice");
   await expect(page.locator("#bidInputTable")).toContainText("Bob");
});
test("persists active game across refresh via the library", async ({ page }) => {
   await start(page);
   await page.reload();
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await resume(page);
   await expect(page.locator("#bidScreen")).toBeVisible();
   await expect(page.locator("#bidInputTable")).toContainText("Alice");
});
test("back from later-round bidding views scores without changing phase", async ({ page }) => {
   await start(page);
   await completeRound(page, 1);
   await clickButton(page, "bidScreenBackButton");
   await expect(page.locator("#scoreboardScreen")).toBeVisible();
   expect((await state(page)).phase).toBe("bid");
   await expect(page.locator("#scoreDataTable")).toContainText("-3");
   await expect(page.locator("#scoreDataTable")).toContainText("10");
});
test("rules and settings have overview navigation without header back", async ({ page }) => {
   await clickButton(page, "rulesButton");
   await expect(page.locator("#gameRulesScreen .btn-outline-secondary")).toHaveCount(0);
   await clickButton(page, "gameRulesScreenOverviewButton");
   await openSettings(page);
   await expect(page.locator("#settingsScreen .btn-outline-secondary")).toHaveCount(0);
});
test("roundWithoutTrump false removes middle round", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { roundWithoutTrump : false });
   await saveSettings(page);
   await start(page);
   expect((await state(page)).maxRounds).toBe(19);
});
test("spadeDouble false hides irrelevant selector", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { spadeDouble : false });
   await saveSettings(page);
   await start(page);
   await expect(page.locator("#spadeRadioButtonsP")).toBeHidden();
});
test("dealerLast orders dealer last", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { dealerLast : true });
   await saveSettings(page);
   await start(page, ["Alice", "Bob", "Carol"], 1);
   expect(await page.locator("#bidInputTable tbody tr").evaluateAll(rows => rows.map(row => row.id))).toEqual(
      ["bidPlayer2", "bidPlayer0", "bidPlayer1"]);
});
test("minimum players is enforced", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { minPlayers : 3 });
   await saveSettings(page);
   await clickButton(page, "newGameButton");
   await page.locator("#nameChoice-0").fill("Alice");
   await page.locator("#nameChoice-1").fill("Bob");
   await page.locator("#radioDealer-0").check();
   await expect(page.locator("#newGameButtonTable")).toBeHidden();
});
test("clearing selected dealer name blocks start", async ({ page }) => {
   await start(page);
   await clickButton(page, "bidScreenBackButton");
   await page.locator("#nameChoice-0").fill("");
   await expect(page.locator("#noValidDealerAlert")).toBeVisible();
   await expect(page.locator("#newGameButtonTable")).toBeHidden();
});
test("maxPlayers limits setup rows", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { maxPlayers : 3 });
   await saveSettings(page);
   await clickButton(page, "newGameButton");
   await expect(page.locator("#newGameInputTable tbody tr")).toHaveCount(3);
});
test("maximum cards caps round count", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { maxCardsPossible : 5 });
   await saveSettings(page);
   await start(page);
   expect((await state(page)).maxCardsThisGame).toBe(5);
   expect((await state(page)).maxRounds).toBe(11);
});
test("combined settings apply together", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, {
      roundWithoutTrump : false, spadeDouble : false, dealerLast : true,
      minPlayers : 3, maxPlayers : 4, maxCardsPossible : 5
   });
   await saveSettings(page);
   await start(page, ["Alice", "Bob", "Carol"], 1);
   expect((await state(page)).maxRounds).toBe(9);
});
const pointerRounds = new Set([1, 10, 11, 12, 21]);

for (const spades of [false, true]) {
   test(
      `full game scoring ${ spades ? "with spade double" : "normally" }`,
      async ({ page }) => {
         await start(page);

         let alice = 0;
         let bob = 0;

         for (let round = 1; round <= 21; round++) {
            const cards = round <= 10
               ? round
               : round === 11
                  ? 10
                  : 22 - round;

            const keyboard = ! pointerRounds.has(round);

            await test.step(
               `Round ${ round }: ${ cards } cards; ` +
               `${ keyboard ? "keyboard" : "pointer" } entry`,
               async () => {
                  await completeRound(
                     page,
                     cards,
                     round === 21,
                     spades,
                     { keyboard }
                  );
               }
            );

            const multiplier = spades && round !== 11 ? 2 : 1;

            alice -= cards * 3 * multiplier;
            bob += 10 * multiplier;
         }

         const cells = await page
            .locator("#scoreDataTable tbody tr")
            .first()
            .locator("td")
            .allTextContents();

         expect(cells.slice(-2)).toEqual([
            String(alice),
            String(bob)
         ]);
      }
   );
}
