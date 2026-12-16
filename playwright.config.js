import { defineConfig, devices } from "@playwright/test";

const browsers = [
   ["chromium", "Desktop Chrome"], ["firefox", "Desktop Firefox"], ["webkit", "iPad (gen 7)"]
];
export default defineConfig({
   testDir : ".",
   testMatch : ["app.spec.js", "tests/**/*.spec.js"],
   fullyParallel : true,
   workers : process.env.CI ? "50%" : undefined,
   forbidOnly : Boolean(process.env.CI),
   retries : 0, // A flaky failure must remain visible.
   timeout : 60_000,
   expect : { timeout : 10_000 },
   reporter : [["list"], ["html", { open : "never" }]],
   use : {
      baseURL : "http://127.0.0.1:8000",
      trace : "retain-on-failure",
      screenshot : "only-on-failure"
   },
   webServer : {
      command : "node node_modules/http-server/bin/http-server . -a 127.0.0.1 -p 8000 -c-1 --silent",
      url : "http://127.0.0.1:8000/index.html",
      reuseExistingServer : false
   },
   projects : browsers.flatMap(([name, device]) => [
      { name, use : { ...devices[device], storageBackend : "native" } },
      { name : `${ name }-idb`, use : { ...devices[device], storageBackend : "indexeddb" } }
   ])
});
