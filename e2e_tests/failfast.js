// Borrowed from https://github.com/facebook/jest/issues/2867#issuecomment-546592968-permalink
const failFast = require("jasmine-fail-fast");

if (process.argv.includes("--bail")) {
  const jasmineEnv = jasmine.getEnv();
  jasmineEnv.addReporter(failFast.init());
}

// E2E suites share one browser per test file. Suites still call
// quitDrivers() from afterEach/finally, which is now a no-op; this hook
// performs the real quit once, after every test in the file.
afterAll(async () => {
  const testPath = (expect.getState().testPath || "").replace(/\\/g, "/");
  if (!testPath.includes("/e2e_tests/")) return;
  const { quitAllDrivers } = require("./utils");
  await quitAllDrivers();
});
