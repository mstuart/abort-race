import { getEventListeners } from "node:events";
import test from "ava";
import abortRace from "./index.js";

for (const preAborted of [true, false]) {
  test(`preserves a null parent reason (pre-aborted: ${preAborted})`, async (t) => {
    const parent = new AbortController();
    if (preAborted) {
      parent.abort(null);
    }
    const result = abortRace(
      [
        () =>
          new Promise(() => {
            // Intentionally ignores cancellation to test the parent signal path.
          }),
      ],
      { signal: parent.signal }
    );
    if (!preAborted) {
      parent.abort(null);
    }
    const outcome = await result.then(
      () => ({ resolved: true }),
      (reason) => ({ reason })
    );
    t.deepEqual(outcome, { reason: null });
  });
}

test("parent cancellation rejects even when tasks ignore their signal", async (t) => {
  t.timeout(500);
  const parent = new AbortController();
  const reason = new Error("Cancelled");
  const result = abortRace(
    [
      () =>
        new Promise(() => {
          /* Deliberately never settles. */
        }),
    ],
    {
      signal: parent.signal,
    }
  );
  parent.abort(reason);
  const error = await t.throwsAsync(result);
  t.is(error, reason);
});

test("parent cancellation during task startup rejects the race", async (t) => {
  t.timeout(500);
  const parent = new AbortController();
  const reason = new Error("Cancelled during startup");
  let laterTaskStarted = false;
  const result = abortRace(
    [
      () => {
        parent.abort(reason);
        return new Promise(() => {
          /* Deliberately never settles. */
        });
      },
      () => {
        laterTaskStarted = true;
        return Promise.resolve();
      },
    ],
    { signal: parent.signal }
  );
  t.is(await t.throwsAsync(result), reason);
  t.false(laterTaskStarted);
});

test("removes the parent abort listener after winning or failing", async (t) => {
  const parent = new AbortController();
  const initial = getEventListeners(parent.signal, "abort").length;
  const options = { signal: parent.signal };
  t.is(await abortRace([async () => "success"], options), "success");
  t.is(getEventListeners(parent.signal, "abort").length, initial);
  const reason = new Error("task error");
  t.is(
    await t.throwsAsync(abortRace([() => Promise.reject(reason)], options)),
    reason
  );
  t.is(getEventListeners(parent.signal, "abort").length, initial);
});

const delay = (ms, value, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve(value);
    }, ms);

    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true }
      );
    }
  });

// Winner result tests

test("returns the result of the winning task", async (t) => {
  const result = await abortRace([
    async () => delay(10, "fast"),
    async () => delay(200, "slow"),
  ]);

  t.is(result, "fast");
});

test("returns the result of the only task", async (t) => {
  const result = await abortRace([async () => "only"]);

  t.is(result, "only");
});

test("resolves a promise-like task result", async (t) => {
  // biome-ignore lint/suspicious/noThenProperty: This fixture intentionally implements the PromiseLike contract.
  const thenable = { then: (resolve) => resolve(42) };
  t.is(await abortRace([() => thenable]), 42);
});

test("winner is determined by fastest resolution", async (t) => {
  const result = await abortRace([
    async () => delay(200, "first"),
    async () => delay(10, "second"),
    async () => delay(100, "third"),
  ]);

  t.is(result, "second");
});

// Abort signal tests

test("loser signals are aborted", async (t) => {
  const signals = [];

  await abortRace([
    (signal) => {
      signals.push(signal);
      return Promise.resolve("winner");
    },
    (signal) => {
      signals.push(signal);
      return delay(200, "loser", signal);
    },
  ]);

  // Give a tick for abort to propagate
  await delay(10);

  t.false(signals[0].aborted);
  t.true(signals[1].aborted);
});

test('loser abort reason is "Race lost"', async (t) => {
  let loserSignal;

  await abortRace([
    async () => "winner",
    (signal) => {
      loserSignal = signal;
      return delay(200, "loser", signal);
    },
  ]);

  await delay(10);

  t.true(loserSignal.aborted);
  t.is(loserSignal.reason.message, "Race lost");
});

// External signal tests

test("external signal aborts all tasks", async (t) => {
  const controller = new AbortController();
  const signals = [];

  const racePromise = abortRace(
    [
      (signal) => {
        signals.push(signal);
        return delay(500, "a", signal);
      },
      (signal) => {
        signals.push(signal);
        return delay(500, "b", signal);
      },
    ],
    { signal: controller.signal }
  );

  setTimeout(() => {
    controller.abort(new Error("External abort"));
  }, 10);

  await t.throwsAsync(racePromise, { message: "External abort" });
});

test("pre-aborted external signal throws immediately", async (t) => {
  const controller = new AbortController();
  controller.abort(new Error("Already aborted"));

  await t.throwsAsync(
    abortRace([async () => "never"], { signal: controller.signal }),
    { message: "Already aborted" }
  );
});

// Error handling tests

test("error in one task aborts all others", async (t) => {
  let otherSignal;

  await t.throwsAsync(
    abortRace([
      () => Promise.reject(new Error("Task failed")),
      (signal) => {
        otherSignal = signal;
        return delay(200, "other", signal);
      },
    ]),
    { message: "Task failed" }
  );

  await delay(10);
  t.true(otherSignal.aborted);
});

test("a winning rejection supplies the abort reason to every task", async (t) => {
  const reason = new Error("Task failed during startup");
  const signals = [];

  const result = abortRace([
    (signal) => {
      signals.push(signal);
      throw reason;
    },
    (signal) => {
      signals.push(signal);
      return Promise.resolve("success");
    },
  ]);

  t.is(await t.throwsAsync(result), reason);
  t.is(signals.length, 2);
  for (const signal of signals) {
    t.is(signal.reason, reason);
  }
});

test("first error wins", async (t) => {
  await t.throwsAsync(
    abortRace([
      () => Promise.reject(new Error("First error")),
      async () => {
        await delay(10);
        throw new Error("Second error");
      },
    ]),
    { message: "First error" }
  );
});

// Multiple tasks tests

test("works with 3 tasks", async (t) => {
  const result = await abortRace([
    async () => delay(100, "a"),
    async () => delay(10, "b"),
    async () => delay(50, "c"),
  ]);

  t.is(result, "b");
});

test("works with 5 tasks", async (t) => {
  const result = await abortRace([
    async () => delay(100, "a"),
    async () => delay(200, "b"),
    async () => delay(10, "c"),
    async () => delay(150, "d"),
    async () => delay(50, "e"),
  ]);

  t.is(result, "c");
});

// Edge cases

test("rejects an empty task list", async (t) => {
  t.timeout(500);
  await t.throwsAsync(abortRace([]), {
    instanceOf: TypeError,
    message: "Expected at least one task",
  });
});

test("rejects a non-array task list with a clear error", async (t) => {
  await t.throwsAsync(abortRace(null), {
    instanceOf: TypeError,
    message: "Expected `tasks` to be an array",
  });
});

test("rejects non-function tasks before starting the race", async (t) => {
  let started = false;

  await t.throwsAsync(
    abortRace([
      () => {
        started = true;
        return Promise.resolve();
      },
      undefined,
    ]),
    {
      instanceOf: TypeError,
      message: "Expected every task to be a function",
    }
  );

  t.false(started);
});

test("rejects sparse task arrays before starting the race", async (t) => {
  let started = false;
  const tasks = new Array(3);
  tasks[0] = () => {
    started = true;
    return Promise.resolve();
  };
  tasks[2] = async () => "never reached";

  await t.throwsAsync(abortRace(tasks), {
    instanceOf: TypeError,
    message: "Expected every task to be a function",
  });

  t.false(started);
});

test("task receives an AbortSignal", async (t) => {
  await abortRace([
    (signal) => {
      t.truthy(signal);
      t.true(signal instanceof AbortSignal);
      return Promise.resolve("done");
    },
  ]);
});

test("starts the validated tasks even if one mutates the input array", async (t) => {
  const first = Promise.withResolvers();
  const tasks = [
    () => {
      tasks.pop();
      return first.promise;
    },
    async () => "second",
  ];

  try {
    t.is(await abortRace(tasks), "second");
  } finally {
    first.resolve("first");
  }
});

test("runs the indexed tasks of an array with a custom iterator", async (t) => {
  const tasks = [async () => "indexed task"];
  tasks[Symbol.iterator] = () => [][Symbol.iterator]();

  t.is(await abortRace(tasks), "indexed task");
});

test("resolved values are preserved", async (t) => {
  const complexValue = { a: 1, b: [2, 3], c: { d: 4 } };
  const result = await abortRace([async () => complexValue]);

  t.deepEqual(result, complexValue);
});

test("undefined result is returned correctly", async (t) => {
  const result = await abortRace([async () => undefined]);

  t.is(result, undefined);
});
