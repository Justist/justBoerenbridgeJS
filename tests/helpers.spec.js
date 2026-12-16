import { expect, test } from "./fixtures.js";
import { fillSettings, fresh, openSettings, selectNumber, start } from "./helpers.js";
import { withGameWriteFailure } from "./support/storage-faults.js";

test.beforeEach(async ({ page }) => fresh(page));

for (const keyboard of [false, true]) {
   test(`number helper selects the requested player using ${ keyboard ? "keyboard" : "pointer" }`, async ({ page }) => {
      await start(page);
      await selectNumber(page, "bid", 1, 0, { keyboard });
      await expect(page.locator("#bidnumber10")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#bidnumber00")).toHaveAttribute("aria-pressed", "false");
   });
}

test("settings helper fills the form without saving preferences", async ({ page }) => {
   await openSettings(page);
   await fillSettings(page, { maxCardsPossible : 3, spadeDouble : false });
   await expect(page.locator("#maxcnumberId")).toHaveValue("3");
   await expect(page.locator("#sdradioId1")).toBeChecked();
   const saved = await page.evaluate(async () => {
      const { preferences } = await import(new URL("assets/js/core-state.js", document.baseURI).href);
      return { maxCardsPossible : preferences.maxCardsPossible, spadeDouble : preferences.spadeDouble };
   });
   expect(saved).toEqual({ maxCardsPossible : 10, spadeDouble : true });
});

test("game-write fault passes unrelated writes and restores after a failing scenario", async ({ page }) => {
   await expect(withGameWriteFailure(page, async () => {
      const result = await page.evaluate(() => {
         localStorage.setItem("other-app", "keep");
         try {
            localStorage.setItem("justBoerenbridge.game.helper-test", "{}");
            return "unexpected success";
         } catch (error) {
            return error.name;
         }
      });
      expect(result).toBe("QuotaExceededError");
      throw new Error("deliberate scenario failure");
   })).rejects.toThrow("deliberate scenario failure");

   const result = await page.evaluate(() => {
      localStorage.setItem("justBoerenbridge.game.helper-test", "{}");
      const saved = localStorage.getItem("justBoerenbridge.game.helper-test");
      localStorage.removeItem("justBoerenbridge.game.helper-test");
      return { saved, other : localStorage.getItem("other-app") };
   });
   expect(result).toEqual({ saved : "{}", other : "keep" });
});

test("game-write fault can be restored early and repeatedly", async ({ page }) => {
   await withGameWriteFailure(page, async restore => {
      await restore();
      await restore();
      const result = await page.evaluate(() => {
         localStorage.setItem("justBoerenbridge.game.helper-test", "restored");
         const saved = localStorage.getItem("justBoerenbridge.game.helper-test");
         localStorage.removeItem("justBoerenbridge.game.helper-test");
         return saved;
      });
      expect(result).toBe("restored");
   });
});
