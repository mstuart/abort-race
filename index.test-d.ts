import { expectError, expectType } from "tsd";
import abortRace from "./index.js";

// Valid usage with typed tasks
expectType<Promise<string>>(
  abortRace([async (_signal) => "hello", async (_signal) => "world"])
);

// Valid usage with options
expectType<Promise<number>>(
  abortRace([async (_signal) => 42], { signal: new AbortController().signal })
);

// Signal parameter is AbortSignal
expectType<Promise<string>>(
  abortRace([
    (signal) => {
      expectType<AbortSignal>(signal);
      return Promise.resolve("ok");
    },
  ])
);

// Invalid usage: not an array of functions
expectError(abortRace("not an array"));
expectError(abortRace([123]));

// Invalid usage: tasks don't return promises
expectError(abortRace([(_signal: AbortSignal) => "sync"]));

expectType<Promise<string | number>>(
  abortRace([async () => 42, async () => "ready"])
);

declare const thenable: PromiseLike<number>;
expectType<Promise<number>>(abortRace([() => thenable]));
expectType<Promise<string | number>>(
  abortRace([() => thenable, async () => "ready"])
);
