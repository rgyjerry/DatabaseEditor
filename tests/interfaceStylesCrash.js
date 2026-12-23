// Run by interfaceStylesFailures.test.js in a process of its own: starts an apply and kills the process
// at the given step, as if the Mac had lost power or the app had been force-quit.

const { createInterfaceStyles } = require("../electron/interfaceStyles.js");
const { countingFs } = require("./raceModsFaults.js");

const { options, look, step } = JSON.parse(process.argv[2]);
const fs = countingFs((count) => {
  if (count === step) process.kill(process.pid, "SIGKILL");
});

createInterfaceStyles({ ...options, isGameRunning: async () => false, fs })
  .apply({ look })
  .then((result) => process.exit(result.ok ? 0 : 1));
