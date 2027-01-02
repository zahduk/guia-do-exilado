'use strict';
// → run(job): at most `limit` jobs at a time, in the order they were asked. When a job fails and stops(err, ms) says so, the
// ones still waiting fail with the same error instead of starting.
function takeTurns(limit, stops) {
  const waiting = [];
  let open = 0;
  return async (job) => {
    if (open < limit) open++;
    else await new Promise((go, fail) => waiting.push({ go, fail }));
    const start = Date.now();
    try {
      return await job();
    } catch (err) {
      if (stops(err, Date.now() - start)) for (const w of waiting.splice(0)) w.fail(err);
      throw err;
    } finally {
      const next = waiting.shift();
      if (next) next.go();
      else open--;
    }
  };
}

module.exports = { takeTurns };
