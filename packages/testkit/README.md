# @agents/testkit

What a scenario file needs to say what it plays: the scenario, its steps, its fixture and what it expects to see. A package's `src/e2e/*.scenarios.ts` (a kit component's `e2e/`) and its helpers import it; [the driver](../../tools/drive/README.md) imports it too, and runs what it defines. It imports nothing of the driver, so a plugin's scenarios never reach the runner's sessions, terminal daemon or recorder, and a plugin's build is not keyed on them.

```ts
import { scenarios, slashCommand, type Step } from "@agents/testkit/scenario.ts";
import { region, gridLines, type Region } from "@agents/testkit/screen.ts";
import type { Turn } from "@agents/testkit/harness.ts";
```

- `scenario.ts`: `scenarios({...})` for a `claude.scenarios.ts` or `pi.scenarios.ts`, `Scenario`, `Step`, and the steps several packages share (`slashCommand`, `logged`, `barOn`).
- `session.ts`: the `Session` a `run` step gets, the `Term` under it, sizes (`SIZE`, `NARROW`) and `sleep`.
- `screen.ts`: patterns, regions (`region.*`), masks, and reading a grid (`gridLines`, `findText`, `rowText`).
- `harness.ts`: `StartOptions` and the `Turn`s the model stub replays.
- `setup.ts`: the `SetupContext` a scenario's `setup` fills, and the fixture's isolation (`setupContext`, `runEnv`, `FIXTURE_GIT_ENV`, `configHome`, `RUN_DIR`).

The fixtures and snapshots themselves stay with the package that owns them.
