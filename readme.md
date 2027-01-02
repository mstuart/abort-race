<div align="center">
  <img
    src="docs/assets/logo.svg"
    alt="abort-race — Race multiple async operations with automatic AbortSignal cleanup for losers"
    width="720"
  >
</div>

<p align="center">
  <strong
    >Race multiple async operations with automatic AbortSignal cleanup for
    losers</strong
  >
</p>

<p align="center">
  <a href="https://github.com/mstuart/abort-race/actions/workflows/main.yml"
    ><img
      src="https://github.com/mstuart/abort-race/actions/workflows/main.yml/badge.svg"
      alt="CI"
    ></a
  >
  <a href="LICENSE"
    ><img
      src="https://img.shields.io/badge/license-MIT-blue.svg"
      alt="License: MIT"
    ></a
  >
  <a href="https://www.npmjs.com/package/abort-race"
    ><img src="https://img.shields.io/npm/v/abort-race?label=npm" alt="npm"></a
  >
  <a href="https://deepwiki.com/mstuart/abort-race"
    ><img src="https://deepwiki.com/badge.svg" alt="Ask DeepWiki"></a
  >
  <a href="https://socket.dev/npm/package/abort-race"
    ><img
      src="https://socket.dev/api/badge/npm/package/abort-race"
      alt="Socket"
    ></a
  >
  <img
    src="https://img.shields.io/badge/node-%E2%89%A520-339933.svg"
    alt="Node 20+"
  >
</p>

---

## Install

```sh
npm install abort-race
```

## Usage

```js
import abortRace from "abort-race";

const result = await abortRace([
  async (signal) => {
    const response = await fetch("https://api1.example.com", { signal });
    return response.json();
  },
  async (signal) => {
    const response = await fetch("https://api2.example.com", { signal });
    return response.json();
  },
]);

console.log(result);
// The response from whichever API responded first.
// The other request was automatically aborted.
```

## API

### abortRace(tasks, options?)

Race multiple async operations. The first task to resolve wins, and all other tasks are automatically aborted via their `AbortSignal`. If a task throws, all others are aborted and the error is re-thrown.

Returns a `Promise` that resolves with the winning task's result.

#### tasks

Type: `ReadonlyArray<(signal: AbortSignal) => PromiseLike<T>>`

An array of functions that each receive an `AbortSignal` and return a promise or a compatible thenable.
The race copies and validates the task list before starting any task.

#### options

Type: `object`

##### signal

Type: `AbortSignal`

An external `AbortSignal` for cancelling all tasks. When this signal aborts, all tasks are aborted.

Parent cancellation also rejects the returned promise, even if a task ignores its signal. If cancellation happens during startup, callbacks that have yet to run are skipped. Tasks that have already started must cooperate with their signals to stop their underlying work.

The race removes its parent abort listener when it settles, including after failure, so a parent signal can be reused across multiple races.

## Related

- [p-race](https://github.com/sindresorhus/p-race) - Race promises
- [signal-compose](https://github.com/mstuart/signal-compose) - Compose multiple AbortSignals

## License

MIT
