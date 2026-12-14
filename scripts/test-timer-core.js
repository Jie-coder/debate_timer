const assert = require('node:assert/strict');
const timer = require('../timer-core.js');

assert.equal(timer.countdown(0.001), 1);
assert.equal(timer.countdown(0), 0);
assert.equal(timer.countdown(60.01), 61);
assert.deepEqual(timer.single(32, 3), { clock: 29, cue: 'warning', stopped: false });
assert.equal(timer.single(30, 1).cue, null);
assert.equal(timer.single(12, 4).cue, 'tick');
// If multiple thresholds were crossed, only announce the most urgent one.
assert.equal(timer.single(32, 23).cue, 'tick');
assert.equal(timer.single(8.5, 0.3).cue, null);
assert.deepEqual(timer.single(32, 80), { clock: 0, cue: 'end', stopped: true });
assert.equal(timer.single(0, 1).cue, null);
let clock = 10;
for (let i = 0; i < 600; i++) clock = timer.single(clock, 1 / 60).clock;
assert.equal(clock, 0);

const duel = Object.freeze({ pro: 2, con: 9, active: 'pro' });
assert.deepEqual(timer.duel(duel, 4, false), {
  clock: { pro: 0, con: 9, active: 'pro' }, cue: 'end', stopped: true,
});
assert.deepEqual(timer.duel(duel, 4, true), {
  clock: { pro: 0, con: 7, active: 'con' }, cue: 'end', stopped: false,
});
assert.deepEqual(timer.duel(duel, 12, true), {
  clock: { pro: 0, con: 0, active: 'con' }, cue: 'end', stopped: true,
});

const pool = Object.freeze({ active: 'pro', left: 100, turn: 10 });
assert.deepEqual(timer.pool(pool, 10, 25), {
  clock: { active: 'con', left: 90, turn: 25 }, cue: 'warning', stopped: false,
});
assert.deepEqual(timer.pool(pool, 40, 25), {
  clock: { active: 'pro', left: 60, turn: 20 }, cue: 'warning', stopped: false,
});
assert.equal(timer.pool(pool, 5.2, 25).cue, 'tick');
assert.equal(timer.pool(pool, 90, 25).clock.turn, 10);
assert.deepEqual(timer.pool(pool, 105, 25), {
  clock: { active: 'pro', left: 0, turn: 0 }, cue: 'end', stopped: true,
});

const queue = [];
let runs = 0;
const auto = timer.createAutoAdvance(fn => queue.push(fn), () => {});
auto.arm(() => true, () => runs++);
auto.arm(() => true, () => runs++);
queue[0]();
assert.equal(runs, 0);
queue[1]();
queue[1]();
assert.equal(runs, 1);
auto.arm(() => false, () => runs++);
queue[2]();
assert.equal(runs, 1);

console.log('timer-core tests passed');
