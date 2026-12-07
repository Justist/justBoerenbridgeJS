import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
   fullyParallel : true,
   workers : process.env.CI ? "50%" : undefined,
   testDir : ".",
   testMatch : ["app.spec.js", "tests/improvements.spec.js"],
   timeout: 60_000,
   use : { baseURL : "http://127.0.0.1:8000" },
   webServer : {
      command : "python3 -m http.server 8000 --bind 127.0.0.1", port : 8000, reuseExistingServer : ! process.env.CI
   },
   projects : [
      { name : "chromium", use : { ...devices["Desktop Chrome"] } },
      { name : "firefox", use : { ...devices["Desktop Firefox"] } },
      { name : "webkit", use : { ...devices["iPad (gen 7)"] } }
   ]
});
