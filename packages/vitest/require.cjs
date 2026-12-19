const { default: burstci } = require("./dist/index.js");

module.exports = Object.defineProperty((options) => burstci(options), "default", {
  value: burstci,
  enumerable: true,
});
