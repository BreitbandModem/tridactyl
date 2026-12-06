const base = require("./jest.config");

module.exports = {
  ...base,
  // Unit tests only. Browser-boundary tests live in jest.config.e2e.js.
  testRegex: "/(src|scripts)/.*\\.(test|spec)\\.(jsx?|tsx?)$",
};
