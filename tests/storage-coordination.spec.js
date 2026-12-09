import { expect, test } from "./fixtures.js";
import { fresh } from "./helpers.js";

for (const name of ["QuotaExceededError", "SecurityError"]) {
   test(`write-lock ${ name } is caught and does not break later writes`,
      async ({ page }) => {
         await fresh(page);

         const result = await page.evaluate(async errorName => {
            const { withWriteLock } = await import(
               new URL(
                  "assets/js/storage-coordination.js",
                  document.baseURI
               ).href
               );

            const injected = new DOMException("injected", errorName);
            let caught = null;

            try {
               await withWriteLock(() => {
                  throw injected;
               });
            } catch (error) {
               caught = {
                  name : error.name,
                  sameObject : error === injected
               };
            }

            const nextWrite = await withWriteLock(() => 42);

            return { caught, nextWrite };
         }, name);

         expect(result).toEqual({
            caught : {
               name,
               sameObject : true
            },
            nextWrite : 42
         });
      });
}
