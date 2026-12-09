import { expect, test } from "./fixtures.js";
import { clickButton, fresh, overview, resume, start, withDialog } from "./helpers.js";

// Test the harness against synchronous browser dialogs. No app timers are involved.
for (const accept of [false, true]) {
   test(`dialog helper handles synchronous confirm: ${ accept }`, async ({ page }) => {
      await page.setContent(
         "<button onclick=\"document.querySelector('output').textContent = confirm('Proceed?')\">Confirm</button><output></output>");
      await withDialog(page, () => page.getByRole("button", { name : "Confirm" }).click(),
         { accept, message : "Proceed?" });
      await expect(page.locator("output")).toHaveText(String(accept));
   });
}
test("dialog helper handles a synchronous alert without app accommodation", async ({ page }) => {
   await page.setContent("<button onclick=\"alert('Invalid input')\">Alert</button>");
   await withDialog(page, () => page.getByRole("button", { name : "Alert" }).click(),
      { type : "alert", message : "Invalid input" });
});

test("production capabilities are consistent across tabs", async ({ page, context, storageBackend }) => {
   await fresh(page);
   const other = await context.newPage();
   try {
      await other.goto("./");
      await expect(other.locator("#overviewScreen")).toBeVisible();
      const available = p => p.evaluate(() => typeof navigator.locks?.request === "function");
      const first = await available(page), second = await available(other);
      expect(first).toBe(second);
      if (storageBackend === "indexeddb") {
         expect(first).toBe(false);
      }
   } finally { await other.close(); }
});

test("player-supplied markup is displayed literally", async ({ page }) => {
   await fresh(page);
   const name = "<img src=x onerror=\"window.__xss=true\">";
   await start(page, [name, "Bob"]);
   await expect(page.locator("#bidInputTable")).toContainText(name);
   await expect(page.locator("#app img")).toHaveCount(0);
   expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test("resetting settings preserves a saved game", async ({ page }) => {
   await fresh(page);
   await start(page);
   await overview(page);
   const id = await page.locator("#currentGames article").getAttribute("data-game-id");
   await clickButton(page, "settingsButton");
   await withDialog(page, () => clickButton(page, "clearSettingsButton"));
   await expect(page.locator("#notification")).toContainText("teruggezet");
   await overview(page);
   await expect(page.locator("#currentGames article")).toHaveAttribute("data-game-id", id);
   await resume(page);
   await expect(page.locator("#bidScreen")).toBeVisible();
});

test("simultaneous same-revision writes have exactly one winner", async ({ page, context }) => {
   await fresh(page);
   await start(page);

   const other = await context.newPage();

   try {
      await other.goto("./");
      await resume(other);

      const attempt = await page.evaluate(async () => {
         const state = await import(
            new URL("assets/js/core-state.js", document.baseURI).href
            );
         const storage = await import(
            new URL("assets/js/core-storage.js", document.baseURI).href
            );

         return {
            snapshot : storage.captureGameState(),
            expected : { ...state.Session }
         };
      });

      const results = await Promise.all(
         [page, other].map(current =>
            current.evaluate(async attempt => {
               const storage = await import(
                  new URL("assets/js/core-storage.js", document.baseURI).href
                  );

               return storage.saveSnapshot(
                  attempt.snapshot,
                  attempt.expected
               );
            }, attempt)
         )
      );

      expect(results.filter(result => result.record)).toHaveLength(1);
      expect(results.filter(result => result.conflict)).toHaveLength(1);
   } finally {
      await other.close();
   }
});

test("a persistence failure never disappears merely because a view is redrawn", async ({ page }) => {
   await fresh(page);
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
   // Preserve the branch's current confirmation policy; do not change app behaviour
   // merely to make navigation easier for this test.
   await withDialog(page, () => clickButton(page, "bidScreenOverviewButton"));
   await expect(page.locator("#overviewScreen")).toBeVisible();
   await expect(page.locator("#saveStatus")).toBeVisible();
   await expect(page.locator("#currentGames article")).toContainText("Gemaakt:");
   await expect(page.locator("#currentGames article")).not.toContainText("Invalid Date");
   await resume(page);
   await expect(page.locator("#bidnumber00")).toHaveAttribute("aria-pressed", "true");
   await page.evaluate(() => {
      Storage.prototype.setItem = window.__originalSetItem;
   });
});

test("missing supplemental translations also give accessible recovery", async ({ page }) => {
   await fresh(page);
   await page.route("**/assets/locales/library.nl-NL.yaml", route => route.fulfill({ status : 404, body : "missing" }));
   await page.reload();
   await expect(page.locator("#startupError")).toBeVisible();
   await expect(page.getByRole("link", { name : "Opnieuw proberen" })).toBeVisible();
});

test("settings reset retains its danger colour after a button-ID rename", async ({ page }) => {
   await fresh(page);
   await clickButton(page, "settingsButton");
   const colors = await page.locator("#clearSettingsButton").evaluate(button => {
      const sample = document.createElement("span");
      sample.style.backgroundColor = "var(--color-error)";
      document.body.appendChild(sample);
      const expected = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return { actual : getComputedStyle(button).backgroundColor, expected };
   });
   expect(colors.actual).toBe(colors.expected);
});
