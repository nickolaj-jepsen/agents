# Deepening

How to deepen a cluster of shallow modules safely, given its dependencies. Assumes the vocabulary in [codebase-design](SKILL.md): **module**, **interface**, **seam**, **adapter**.

## Dependency categories

When assessing a candidate for deepening, classify its dependencies. The category determines how the deepened module is tested across its seam.

### 1. In-process

Pure computation, in-memory state, no I/O. Always deepenable: merge the modules and test through the new interface directly. No adapter needed.

### 2. Local-substitutable

Dependencies that have local test stand-ins (PGLite for Postgres, in-memory filesystem). Deepenable if the stand-in exists. The deepened module is tested with the stand-in running in the test suite. The seam is internal; no port at the module's external interface.

### 3. Remote but owned (Ports & Adapters)

Your own services across a network boundary (microservices, internal APIs). Define a **port** (interface) at the seam. The deep module owns the logic; the transport is injected as an **adapter**. Tests use an in-memory adapter. Production uses an HTTP/gRPC/queue adapter.

Recommendation shape: _"Define a port at the seam, implement an HTTP adapter for production and an in-memory adapter for testing, so the logic sits in one deep module even though it's deployed across a network."_

### 4. True external (Mock)

Third-party services (Stripe, Twilio, etc.) you don't control. The deepened module takes the external dependency as an injected port; tests provide a mock adapter.

## Seam discipline

Apply the seam principles in [codebase-design](SKILL.md#principles):

- Only introduce a port when at least two adapters are justified (typically production + test); a single-adapter port is just indirection.
- Keep internal seams private to the implementation rather than exposing them through the external interface just because tests use them.

## Testing strategy: replace, don't layer

Following [the interface-as-test-surface principle](SKILL.md#principles):

- Delete old unit tests on shallow modules once tests at the deepened module's interface exist; keeping them adds waste.
- Assert on observable outcomes through the deepened interface, not internal state, so tests survive internal refactors. If a test breaks when only the implementation changes, it is testing past the interface.
