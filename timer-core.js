/* Pure clock transitions, in seconds. No DOM, audio or animation-frame state. */
(() => {
  'use strict';

  const opposite = side => side === 'pro' ? 'con' : 'pro';
  // Snap accumulated floating-point noise at exact second boundaries only.
  function remaining(seconds, delta) {
    const value = Math.max(0, seconds - Math.max(0, delta));
    const whole = Math.round(value);
    return Math.abs(value - whole) < 1e-8 ? whole : value;
  }

  function countdown(seconds) {
    return Math.ceil(Math.max(0, seconds));
  }

  // One sound per frame: do not replay a backlog after a background tab resumes.
  function single(before, delta) {
    const clock = remaining(before, delta);
    let cue = null;
    if (before > 0 && !clock) cue = 'end';
    else if (clock > 0 && clock <= 10 && countdown(before) !== countdown(clock)) cue = 'tick';
    else if (before > 30 && clock <= 30) cue = 'warning';
    return { clock, cue, stopped: clock === 0 };
  }

  function duel(before, delta, relay) {
    const side = before.active;
    const other = opposite(side);
    const step = single(before[side], delta);
    const clock = { ...before, [side]: step.clock };
    if (step.stopped && relay && before[other] > 0) {
      clock.active = other;
      // The frame may span the handoff, or even exhaust both sides.
      clock[other] = remaining(before[other], delta - before[side]);
      if (!clock[other]) step.cue = 'end';
    }
    return { clock, cue: step.cue, stopped: !clock[clock.active] };
  }

  function pool(before, delta, cap) {
    const left = remaining(before.left, delta);
    let active = before.active;
    let turn = Math.min(left, remaining(before.turn, delta));
    let cue = null;
    if (!left) {
      if (before.left > 0) cue = 'end';
    } else if (!turn) {
      // Directly compute the new turn; never loop through all missed turns.
      const overflow = remaining(delta, before.turn);
      const turns = 1 + Math.floor(overflow / cap);
      if (turns % 2) active = opposite(active);
      turn = Math.min(left, cap - (overflow % cap));
      cue = 'warning';
    } else if (turn <= 5 && countdown(turn) !== countdown(before.turn)) {
      cue = 'tick';
    }
    return { clock: { active, left, turn }, cue, stopped: !left };
  }

  // clearTimeout alone is not enough for a callback that is already queued.
  function createAutoAdvance(schedule = setTimeout, clear = clearTimeout) {
    let pending = null;
    function cancel() {
      if (!pending) return;
      clear(pending.id);
      pending = null;
    }
    function arm(eligible, advance) {
      cancel();
      const ticket = {};
      pending = ticket;
      ticket.id = schedule(() => {
        if (ticket !== pending) return;
        pending = null;
        if (eligible()) advance();
      }, 1200);
    }
    return { arm, cancel };
  }

  const api = { countdown, single, duel, pool, createAutoAdvance };
  if (typeof window !== 'undefined') window.TimerCore = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
