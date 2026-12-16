// Failures and crashes: every step of a change is made to fail, or the app is killed there.

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { countingFs } = require("./raceModsFaults.js");
const { applyOk, asOnOff, expectedFiles, inParallel, makeWorld, stateList, states } = require("./raceModsFixture.js");

const NONE = states();
const upTo = (steps) => Array.from({ length: steps }, (_, index) => index + 1);

const FROM = states("following", "tyres", "ers");
const TO = states("ers", "consistent");

function startWorld(t, modsMissing) {
  const world = makeWorld(t);
  if (!modsMissing) world.install(FROM);
  if (!modsMissing) world.writeMod("SomeoneElse_P.pak", "theirs");
  return { world, before: world.mods(), after: { ...expectedFiles(TO), ...(modsMissing ? {} : { "SomeoneElse_P.pak": "theirs" }) } };
}

async function countSteps(t, modsMissing) {
  const { world } = startWorld(t, modsMissing);
  let steps = 0;
  let last = 0;
  const service = world.service({ fs: countingFs((count) => { steps = count; }) });
  // The apply ends by reading the status, so stop counting when the lock is released.
  const counting = countingFs((count, name, [target]) => {
    steps = count;
    if (name === "rm" && String(target).endsWith("apply.lock")) last = count;
  });
  await service.status();
  await applyOk(world.service({ fs: counting }), TO);
  assert.ok(last > 50);
  return last;
}

for (const modsMissing of [false, true]) {
  const where = modsMissing ? "a missing ~mods" : "an existing ~mods";

  test(`one failure at any step leaves the old files or the new ones, never a mixture (${where})`, async (t) => {
    const steps = await countSteps(t, modsMissing);
    const codes = new Set();
    await inParallel(upTo(steps), async (step) => {
      const { world, before, after } = startWorld(t, modsMissing);
      const failing = countingFs((count) => {
        if (count === step) throw Object.assign(new Error("made-up failure"), { code: "EIO" });
      });
      const result = await world.service({ fs: failing }).apply({ switches: TO });
      codes.add(result.ok ? "ok" : result.code);

      if (result.ok) assert.deepEqual(world.mods(), after, `step ${step}`);
      else if (result.code !== "failed-not-put-back") assert.deepEqual(world.mods(), before, `step ${step}: ${result.code}`);
      if (!result.ok && modsMissing && result.code !== "failed-not-put-back") {
        assert.equal(fs.existsSync(world.modsDir), false, `step ${step}`);
      }
      // Whatever failed, the next try works.
      const next = world.service();
      if ((await next.status()).interrupted) assert.equal((await next.resolveInterrupted({ putBack: true })).ok, true);
      await applyOk(next, TO);
      assert.deepEqual(world.mods(), after, `step ${step}`);
    });
    assert.ok(codes.has("ok") && codes.has("failed-nothing-changed") && codes.has("failed-put-back"), [...codes].join(" "));
    assert.equal(codes.has("failed-not-put-back"), false);
  });

  test(`a disk that stays broken leaves a way back for the next start (${where})`, async (t) => {
    const steps = await countSteps(t, modsMissing);
    let interrupted = 0;
    await inParallel(upTo(steps), async (step) => {
      const { world, before, after } = startWorld(t, modsMissing);
      const broken = countingFs((count) => {
        if (count >= step) throw Object.assign(new Error("made-up failure"), { code: "EIO" });
      });
      const result = await world.service({ fs: broken }).apply({ switches: TO });

      const next = world.service();
      const status = await next.status();
      if (status.interrupted) {
        interrupted += 1;
        assert.equal((await next.apply({ switches: TO })).code, "interrupted");
        assert.equal((await next.resolveInterrupted({ putBack: true })).ok, true, `step ${step}`);
        assert.deepEqual(world.mods(), before, `step ${step}`);
        assert.equal(fs.existsSync(world.modsDir), !modsMissing);
      } else {
        assert.deepEqual(world.mods(), result.ok ? after : world.mods()["zzz_Realism_Accuracy_P.pak"] ? after : before, `step ${step}`);
      }
      assert.equal((await next.status()).interrupted, false);
    });
    assert.ok(interrupted > 5);
  });

  test(`the app dying at any step leaves the true state and a way back (${where})`, async (t) => {
    const steps = await countSteps(t, modsMissing);
    let mixtures = 0;
    await inParallel(upTo(steps), async (step) => {
      const { world, before, after } = startWorld(t, modsMissing);
      const { setDir, dataDir, bottlesDir } = world;
      const child = spawn(process.execPath, [path.join(__dirname, "raceModsCrash.js"),
        JSON.stringify({ setDir, dataDir, bottlesDir, switches: TO, step })], { stdio: "inherit" });
      const [, signal] = await once(child, "exit");
      assert.equal(signal, "SIGKILL", `step ${step}`);

      const next = world.service();
      const status = await next.status();
      const found = Object.fromEntries(Object.entries(world.mods()).filter(([name]) => !name.startsWith(".")));
      const isOld = JSON.stringify(Object.entries(found).sort()) === JSON.stringify(Object.entries(before).sort());
      const isNew = JSON.stringify(Object.entries(found).sort()) === JSON.stringify(Object.entries(after).sort());
      if (isOld) assert.deepEqual(stateList(status), asOnOff(modsMissing ? NONE : FROM), `step ${step}`);
      if (isNew) assert.deepEqual(stateList(status), asOnOff(TO), `step ${step}`);
      if (!isOld && !isNew) {
        mixtures += 1;
        assert.equal(status.interrupted, true, `step ${step}`);
      }

      if (status.interrupted) {
        // Either answer must work from here; take them in turn.
        const putBack = step % 2 === 0;
        assert.equal((await next.resolveInterrupted({ putBack })).ok, true, `step ${step}`);
        assert.deepEqual(world.mods(), putBack ? before : found, `step ${step}`);
      }
      await applyOk(next, TO);
      assert.deepEqual(world.mods(), after, `step ${step}`);
    });
    assert.ok(mixtures > 3, "the sweep must include half-finished changes");
  });
}

test("putting files back after a crash asks before replacing newer ones, and needs the game closed", async (t) => {
  const { world, before } = startWorld(t, false);
  let renames = 0;
  const broken = countingFs((_count, name, [target]) => {
    if (name === "rename" && String(target).endsWith(".tmp")) renames += 1;
    if (renames >= 3) throw new Error("made-up failure");
  });
  const failed = await world.service({ fs: broken }).apply({ switches: TO });
  assert.equal(failed.code, "failed-not-put-back");

  const next = world.service();
  world.running.value = true;
  assert.equal((await next.resolveInterrupted({ putBack: true })).code, "game-running");
  assert.equal((await next.resolveInterrupted({ putBack: false })).code, "game-running");
  world.running.value = false;

  world.writeMod("zzz_Realism_Slipstream_P.ucas", "newer version");
  const asked = await next.resolveInterrupted({ putBack: true });
  assert.equal(asked.code, "confirm-unrecognised");
  assert.deepEqual(asked.files, [{ name: "zzz_Realism_Slipstream_P.ucas", action: "replace" }]);
  assert.equal(world.mods()["zzz_Realism_Slipstream_P.ucas"], "newer version");
  assert.equal((await next.resolveInterrupted({ putBack: true, replaceUnrecognised: true })).ok, true);
  assert.deepEqual(world.mods(), before);
});

test("an interrupted change can be undone even if the mod set has gone", async (t) => {
  const { world, before } = startWorld(t, false);
  let renames = 0;
  const broken = countingFs((_count, name, [target]) => {
    if (name === "rename" && String(target).endsWith(".tmp")) renames += 1;
    if (renames >= 2) throw new Error("made-up failure");
  });
  await world.service({ fs: broken }).apply({ switches: TO });
  fs.rmSync(world.setDir, { recursive: true });
  const next = world.service();
  assert.equal((await next.status()).interrupted, true);
  assert.equal((await next.resolveInterrupted({ putBack: true })).ok, true);
  assert.deepEqual(world.mods(), before);
});
