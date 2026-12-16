import { expect, test as base } from "@playwright/test";

// Native is the default. Fault/capability injection is scoped to an explicit project
// and applies to EVERY page in its context, including second tabs.
export const test = base.extend({
   storageBackend : ["native", { option : true }],
   _storageBackend : [async ({ context, storageBackend }, use) => {
      if (storageBackend === "indexeddb") {
         await context.addInitScript(() => Object.defineProperty(navigator, "locks", {
            configurable : true, value : undefined
         }));
      }
      await use();
   }, { auto : true }],
   _pageErrors : [async ({ context }, use, testInfo) => {
      const errors = [];
      const watch = page => page.on("pageerror", error => errors.push(error.stack || String(error)));
      context.on("page", watch);
      context.pages().forEach(watch);
      await use();
      context.off("page", watch);
      if (errors.length) {
         await testInfo.attach("uncaught-page-errors", { body : errors.join("\n\n"), contentType : "text/plain" });
         expect(errors, "Unexpected uncaught errors in the browser").toEqual([]);
      }
   }, { auto : true }]
});
export { expect };
