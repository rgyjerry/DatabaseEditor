// Failures and crashes: every step of a change is made to fail, or the app is killed there.

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { countingFs } = require("./raceModsFaults.js");
const { inParallel } = require("./raceModsFixture.js");
const { fileName, makeStyleWorld } = require("./interfaceStylesFixture.js");

const OTHERS = { "SomeoneElse_P.pak": "theirs" };
const fails = () => { throw Object.assign(new Error("made-up failure"), { code: "EIO" }); };

// Small styles, because every step of each change is tried.
const CHANGES = [
  ["paper", "pitwall"],
  ["pitwall", "game"],
  ["no folder", "paper"],
];

function startWorld(t, from, to) {
  const world = makeStyleWorld(t, { paper: 2, pitwall: 3 });
  const others = from === "no folder" ? {} : OTHERS;
  if (from !== "no folder") world.install({ ...world.expected(from), ...others });
  return { world, before: world.installed(), after: { ...world.expected(to), ...others }, rest: world.rest() };
}

// How many file steps a change takes, up to the moment its lock is released
async function countSteps(t, from, to) {
  const { world } = startWorld(t, from, to);
  let last = 0;
  const counting = countingFs((count, name, [target]) => {
    if (name === "rm" && String(target).endsWith("apply.lock")) last = count;
  });
  assert.equal((await world.service({ fs: counting }).apply({ look: to })).ok, true);
  assert.ok(last > 50);
  return Array.from({ length: last }, (_, index) => index + 1);
}

for (const [from, to] of CHANGES) {
  const oldLook = from === "no folder" ? "game" : from;

  test(`one failure at any step leaves the old look or the new one, never a mixture (${from} to ${to})`, async (t) => {
    const codes = new Set();
    await inParallel(await countSteps(t, from, to), async (step) => {
      const { world, before, after, rest } = startWorld(t, from, to);
      const result = await world.service({ fs: countingFs((count) => { if (count === step) fails(); }) }).apply({ look: to });
      codes.add(result.ok ? "ok" : result.code);
      assert.deepEqual(world.installed(), result.ok ? after : before, `step ${step}: ${result.code}`);
      if (!result.ok) assert.equal(fs.existsSync(world.styleDir), from !== "no folder", `step ${step}`);
      assert.deepEqual(world.rest(), rest, `step ${step}`);

      // Whatever failed, the next try works.
      const next = world.service();
      if ((await next.status()).interrupted) assert.equal((await next.resolveInterrupted({ putBack: true })).ok, true);
      assert.equal((await next.apply({ look: to })).ok, true, `step ${step}`);
      assert.deepEqual(world.installed(), after, `step ${step}`);
    });
    assert.ok(codes.has("ok") && codes.has("failed-nothing-changed") && codes.has("failed-put-back"), [...codes].join(" "));
    assert.equal(codes.has("failed-not-put-back"), false);
  });

  test(`a disk that stays broken leaves a way back for the next start (${from} to ${to})`, async (t) => {
    let interrupted = 0;
    await inParallel(await countSteps(t, from, to), async (step) => {
      const { world, before, after, rest } = startWorld(t, from, to);
      await world.service({ fs: countingFs((count) => { if (count >= step) fails(); }) }).apply({ look: to });

      const next = world.service();
      const status = await next.status();
      if (status.interrupted) {
        interrupted += 1;
        assert.equal((await next.apply({ look: to })).code, "interrupted");
        assert.equal((await next.resolveInterrupted({ putBack: true })).ok, true, `step ${step}`);
        assert.deepEqual(world.installed(), before, `step ${step}`);
      } else {
        assert.deepEqual(world.installed(), status.look === to ? after : before, `step ${step}`);
      }
      assert.deepEqual(world.rest(), rest, `step ${step}`);
      assert.equal((await next.status()).interrupted, false);
    });
    assert.ok(interrupted > 3);
  });

  test(`the app dying at any step leaves the true state and a way back (${from} to ${to})`, async (t) => {
    let halfDone = 0;
    await inParallel(await countSteps(t, from, to), async (step) => {
      const { world, before, after, rest } = startWorld(t, from, to);
      const child = spawn(process.execPath, [path.join(__dirname, "interfaceStylesCrash.js"),
        JSON.stringify({ options: world.options, look: to, step })], { stdio: "inherit" });
      const [, signal] = await once(child, "exit");
      assert.equal(signal, "SIGKILL", `step ${step}`);

      const next = world.service();
      const status = await next.status();
      const found = Object.fromEntries(Object.entries(world.installed()).filter(([name]) => !name.startsWith(".")));
      const same = (files) => JSON.stringify(Object.entries(found).sort()) === JSON.stringify(Object.entries(files).sort());
      if (same(before)) assert.equal(status.look, oldLook, `step ${step}`);
      else if (same(after)) assert.equal(status.look, to, `step ${step}`);
      else {
        halfDone += 1;
        assert.equal(status.interrupted, true, `step ${step}`);
      }

      if (status.interrupted) {
        // Either answer must work from here; take them in turn.
        const putBack = step % 2 === 0;
        assert.equal((await next.resolveInterrupted({ putBack })).ok, true, `step ${step}`);
        assert.deepEqual(world.installed(), putBack ? before : found, `step ${step}`);
      }
      assert.equal((await next.apply({ look: to })).ok, true, `step ${step}`);
      assert.deepEqual(world.installed(), after, `step ${step}`);
      assert.deepEqual(world.rest(), rest, `step ${step}`);
    });
    assert.ok(halfDone > 0, "the sweep must include half-finished changes");
  });
}

test("putting files back after a crash asks before replacing newer ones, needs the game closed, and works without the set", async (t) => {
  const { world, before } = startWorld(t, "paper", "pitwall");
  let renames = 0;
  const broken = countingFs((_count, name, [target]) => {
    if (name === "rename" && String(target).endsWith(".tmp")) renames += 1;
    if (renames >= 3) throw new Error("made-up failure");
  });
  assert.equal((await world.service({ fs: broken }).apply({ look: "pitwall" })).code, "failed-not-put-back");
  fs.rmSync(world.setDir, { recursive: true });

  const next = world.service();
  world.running.value = true;
  assert.equal((await next.resolveInterrupted({ putBack: true })).code, "game-running");
  world.running.value = false;

  world.writeStyleFile(fileName("paper", 1), "newer version");
  const asked = await next.resolveInterrupted({ putBack: true });
  assert.equal(asked.code, "confirm-unrecognised");
  assert.deepEqual(asked.files, [{ name: fileName("paper", 1), action: "replace" }]);
  assert.equal((await next.resolveInterrupted({ putBack: true, replaceUnrecognised: true })).ok, true);
  assert.deepEqual(world.installed(), before);
});
