# @agents/host

What a harness gives the code both halves of a plugin share: running a program, reading, writing,
removing, listing and looking at files, a few environment variables and the platform. A lib takes
the contract and is handed a host; each half hands over its own adapter.

```ts
import { openConfig, ABSENT, type Host } from "@agents/host/contract.ts"; // a lib, anywhere
import { nodeHost } from "@agents/host/node.ts"; // a pi half only
import { oneShot } from "@agents/host/pi.ts"; // a pi half only: one model call, never throws
import { engineHost } from "@agents/host/engine.ts"; // a mod only: engineHost($) in its hook
```

| Module        | What it holds                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `contract.ts` | `Host`, pure. `run` answers nothing for a program that could not start or ran out of time, else its exit status with both streams. `openConfig(host)` reads `open.json` through `@agents/launch`. `platformOfUname` reads `uname -s`.                                                                                          |
| `node.ts`     | `nodeHost(env?)`, on Node's processes and files. A file's version is its SHA-256 up to 4 MiB, so a rewrite of as many bytes within one tick of the clock is a change; past that, its device, inode, size and nanosecond times.                                                                                                 |
| `pi.ts`       | `oneShot(registry, model, { system, prompt, options })`: one user message to pi's `registry.streamSimple`, answering `{ text, cost }` or `{ error, cost }`. An `error` or `aborted` stop reason, a refused call and a throw are all an `error` (the message, else the stop reason); `options` go on as given. It never throws. |
| `engine.ts`   | `engineHost($)`, over Claude Code's `$.process`, `$.fs` and `$.env`. A version is the engine's own, read from the file's size and times: a rewrite of as many bytes within one tick of the volume's clock can keep it. The platform is kept once known.                                                                        |

A `read`, `write` or `remove` given a version refuses when the file no longer stands at it: `read`
answers nothing, the others `false`, and nothing is written. `ABSENT` writes only while there is no
file. A version is opaque and belongs to the host that gave it, and `stat(path, { version: true })`
gives it (Node hashes the file for it, so ask only to guard a write; the engine always gives it).
To refuse a write over a stale file: `stat` with the version, `read` with it (nothing back means it
changed), then `write` or `remove` with it; on Node those are two steps, so a writer between them is
not caught. Removing a name that is not there is done: `true`. `run` kills a program with SIGKILL
when its time is up. `stat` answers where a path lands (`realPath`), for a caller that keeps a path
inside a folder, and `other` for a link that leads nowhere. The lint rule keeps each adapter in its
half: see [import boundaries](../../../docs/authoring.md#import-boundaries).
