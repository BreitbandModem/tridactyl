const base = require("./jest.config");

module.exports = {
  ...base,
  // E2E tests drive a real Firefox; they do not need jsdom or the
  // webextension mock, and sharing a browser per file makes a small worker
  // pool more useful than runInBand.
  testEnvironment: "node",
  testRegex: "/e2e_tests/.*\\.test\\.ts$",
  setupFiles: [],
  setupFilesAfterEnv: ["./e2e_tests/failfast.js"],
  // Three browsers is comfortable locally; CI runners have fewer spare
  // cores and the shared session already removes most of the launch cost.
  maxWorkers: process.env.CI ? 2 : 3,
  testTimeout: 40000,
};
