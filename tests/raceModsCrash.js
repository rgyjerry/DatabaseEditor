// Run by raceMods.test.js in a process of its own: starts an apply and kills the process at the
// given step, as if the Mac had lost power or the app had been force-quit.

const { createRaceMods } = require("../electron/raceMods.js");
const { countingFs } = require("./raceModsFaults.js");

const { setDir, dataDir, bottlesDir, switches, step } = JSON.parse(process.argv[2]);
const fs = countingFs((count) => {
  if (count === step) process.kill(process.pid, "SIGKILL");
});

createRaceMods({ setDir, dataDir, bottlesDir, isGameRunning: async () => false, fs })
  .apply({ switches })
  .then((result) => process.exit(result.ok ? 0 : 1));
