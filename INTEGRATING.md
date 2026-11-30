# Integrating the SDK into Serene Pub Core

The ordered path from today's SP Core to a pipeline-backed one. Every step names the thing
that proves it, because "we wired it up" is not a result — a conformance requirement going
green is.

Read `08-BUILD-PLAN` for the units and their acceptance criteria; this document is the
sequence and the seams, not a second copy of the plan.

---

## 0. The decision that shapes everything else: core _uses_ the executor

Two ways to integrate, and they are not equally good.

**Core imports `@serene-pub/sdk` and runs its executor**, supplying the effectful parts —
bindings to real services, connection resolution, receipt persistence, the gate's parking
store, streaming transport, budget accounting. The laws have exactly one implementation.

The alternative — core writes its own scheduler and treats the SDK as a spec — produces
two implementations of F9, F25, F26, halt semantics, block scheduling and budget metering,
which will drift, and the drift will be discovered by a user whose run behaves differently
from the same run in the harness.

**Take the dependency.** The conformance kit exists so that a second implementation _can_
be proven equivalent later, if transport or performance ever forces one. That is a door
worth keeping open and a door not worth walking through in 0.6.

What core still owns, because none of it is pure:

| core owns                                    | why it cannot live in the SDK                         |
| -------------------------------------------- | ----------------------------------------------------- |
| bindings for every core type                 | they touch the database, the network, the file system |
| connection resolution and credential custody | F18 — material never leaves core, not even to the SDK |
| receipt persistence and retention            | rows, and a retention policy that is a system setting |
| the gate's parking store                     | a parked run outlives the process                     |
| streaming transport and sockets              | wire protocol, not pipeline semantics                 |
| real budget accounting                       | metered against actual provider usage                 |

And what core must **never** do, whatever the temptation: evaluate a plugin's authoring
JavaScript. F6 means core imports documents. `serene-pub build` runs on the author's
machine, and its output — a manifest plus documents, both plain data — is the only thing
core reads. `checkInstall` decides installability from that data alone (13 §10c).

---

## 1. Sequence

Each step is shippable. Nothing in steps 1–6 is user-visible: the pipeline path runs beside
the existing one until step 7 flips it.

### Step 1 — Schema and the document model (U1)

Tables from `02 §2`. Take `compile`, `exportDocument`, `importDocument` and the canonical
hash from the SDK rather than writing them: the identity law is the one place where a
subtly different implementation is indistinguishable from a correct one until an export
fails to import a year later.

**Proves it:** conformance **C1** — `import(export(doc))` is identity and the hash is
stable. Run it against real rows, not fixtures.

### Step 2 — Type registry and boot sync (U2)

`snapshotRegistry(allDefinitions(), { release })` projects descriptors into registry rows
(core: `pipeline_definition_registry`, one per slug, and `pipeline_definition_declarations`,
one per content hash). Sync on boot.

**Edit a declaration and it publishes under a new hash; there is nothing to version.**
A slug — `acme.dice:roll@1`, `acme.dice:spec/board@1.0.0` — is an *indirection* to a content
hash, and the rows are keyed by that hash. Boot compares what your package declares against
what the instance already holds: an unseen declaration is filed under its hash and the
slug's current pointer moves to it, while the declaration it moved off stays exactly where
it is, so every receipt that pinned the old hash still resolves. Nothing is rewritten,
nothing is deleted, and no migration is involved — correcting a range, declaring a port you
were always supplied, fixing a default, all reach an install by republishing. What still
calls for `@N+1` is a change that **breaks the documents pinning the old one**: a removed
port, a narrowed range, a withdrawn enum option. That is a judgement about your consumers,
not a technical constraint — the instance will publish either way.

**Proves it:** sync idempotence, republishing a changed declaration and finding the previous
one still resolvable by its hash, plus `checkInstall` returning clean for a document compiled
against this release and `E_SHAPE_DRIFT` for one compiled against another. The last is the one
worth having a fixture for — every id resolving while a shape has moved is the failure a
version number alone does not catch.

**A published definition is bound, provisional, or gone — the boot says which (plans/29 R-2).**
After the sync, `assertCoreDefinitionsBound` walks every `core:` definition the build publishes
against `coreBindings()`: one with no handler and no `provisional: true` refuses a dev boot with
the list, and is said once on `console.error` in production. `provisional` is the declaration's
own word for *a plan owns this, nothing runs it yet* — **policy, not contract** (plans/31 V6), so
binding it later moves no pin: the registry row's `policy` and `status: 'provisional'` are refreshed
in place on the next sync. No listing that offers definitions
shows it, `validate()` refuses a document placing it (law R-2, *bind it or remove the node*),
and the executor refuses the node with the same sentence. The sync is also a **reverse-diff**
when told it holds the owner's complete set (`complete: true`, which core's boot passes): a row
whose slug the build does not declare is marked `status: 'removed'` with `removed_at`, never
deleted — a stored spec may still pin it, and `reconcilePlacedNodes` turns each such pin into a
config notice of kind `unbound` rather than a refused boot. A host integrating the SDK keeps the
same three facts: which of its published definitions have handlers, which are provisional, and
which a stored document pins that the build no longer publishes.

### Step 3 — Executor and bindings for what already exists (U3, U5)

Bind the core types to the code that already does the work:

| type                             | binds to                                            |
| -------------------------------- | --------------------------------------------------- |
| `core:query/session-history@1`   | today's history loader                              |
| `core:query/lorebook-triggers@1` | today's World Info scan                             |
| `core:task/assemble@2`           | today's prompt builder, behind the allocation shape |
| `core:oracle/generate-text@1`    | today's connection adapters                         |
| `core:outlet/create-message@1`   | today's message insert                              |

Nothing is rewritten in this step. Each binding is a wrapper, and the wrapper is where the
old code keeps living. One addition at the message outlet: blocks with choices/forms are
stamped with the writing spec's identity via `stampBlockActions` — the seam U5d builds the
`blocks` port on.

**Proves it:** **C3** (halt is halt, not err), **C4** (seed recorded, replay identical),
**C6** (budgets meter consumption, waiting is free), **C7** (timeouts bound execution, not
waiting), **C8** (forced-sequential is identical to parallel).

**Status:** all five are bound in `src/lib/server/pipelines/runtime/bindings.ts`
(`session-history`, `lorebook-triggers`, `assemble@2`, `generate-text`, `create-message`),
and a reply pipeline runs end to end. The options below record why `assemble` and
`generate-text` were bound the way they were.

### Handler input types come from the contract

A handler's `input` is **derived from the type it is bound to** — its `ports.in`, its
declared slot names, and its `params` slot's schema. It is not hand-written and it is not
`any`:

```ts
import type { InputOf } from '@serene-pub/sdk'
import type * as C from '@serene-pub/contracts'

const semanticSearch = async (input: InputOf<typeof C.vectorSearch>, ctx) => {
	input.vectors // ✅ a declared in-port
	input.scope // ✅ likewise
	input.params?.topK // ✅ a declared parameter — typed `number`, from `type: 'integer'`
	input.topK // ❌ compile error: a parameter, not a port
	input.params?.minScore // ❌ compile error: not in the schema
}
```

Two things follow, and both are the point:

1. **A declared field nothing reads is visible.** It has a name in the type; if no handler
   touches it, that is a fact somebody can go and look at rather than a control that
   renders, validates, saves and does nothing.
2. **A read of an undeclared name does not compile.** That is the class of defect this
   replaced. `core:query/vector-search@1`'s binding read `input.topK` — a _parameter_, not
   a port — so every install searched at the literal behind the `??` while a rendered,
   validated, saved and scope-resolved value reached nothing at all.
   `core:query/session-history@1`'s `limit` was the same defect, and both were found by
   hand, after shipping.

Parameter _values_ are typed from the field language: `type: 'integer'` is a `number`,
`type: 'enum'` with `of: [...]` narrows to those choices. Port _values_ stay `any` on
purpose — a port declares a `ShapeId`, which is a string id in a runtime registry with no
TS payload behind it, so there is nothing to derive a value type from. The names are the
half that was broken.

#### One handler, several types

A handler is coupled to a **shape**, never to a type id. Bind one to several types and its
input is the **intersection** of what they supply — it may read only what _every_ one of
them declares:

```ts
// world lore, character lore and history are one scan filtered three ways
async function loreFor(
  source: string,
  input: SharedInput<[typeof C.worldLore, typeof C.characterLore, typeof C.historyEntries]>,
  ctx,
) { … }
```

That is what makes binding one function to three ids sound: whichever type the run
resolved, every name the handler touches is declared by it. Typing it against _one_ of
them and assuming the others match is only ever right by coincidence — the day one lane
declares a port the others lack, the handler reads `undefined` on two lanes out of three
with nothing failing anywhere.

#### The runtime check

Two consumers of this rule cannot typecheck anything: **a plugin binding another plugin's
public handler** (two separately compiled artefacts, neither `tsc` run saw the other), and
**the admin-side orchestrator**, where a person composes nodes in a form. For those the
same rule is checked as data:

```ts
structuralCompat(
	{ ports: ['vectors', 'scope'], params: ['topK'] }, // what the handler reads
	C.vectorSearch, // what the type supplies
)
// → { ok: true }
// → { ok: false, missingPorts, missingParams, typeMismatches, message }
```

A handler declares what it reads with `reads<typeof C.x>(hook, { ports, params })` — the
arrays are typed against the definition, so a misspelt name fails to compile — or with the
untyped `declaresReads(hook, { ports, params })`; a plugin declares it in its manifest, on
its binding entry (`{ hook: 'search', reads: { ports: [...], params: [...] } }`). That
binding is `hooks.nodeHandlers` — `{ '<definitionId>@<version>': 'search' }` — since D-6b,
where `nodeDefinitions` became the array of summaries the audit screen and the registry
projection read; the map spelling under `nodeDefinitions` is still read, for a manifest
written by hand. ⏳ `serene-pub build` writes the plain-string form (it has no way to
derive what a handler reads), so a packaged plugin declares no reads and is held to
nothing — the typed `reads<…>()` at the author's own call site is what holds it there.
**Every core handler carries one** (R-12, 2026-09-16), and the declaration is held in both
directions: `bindingCompat.ts` refuses a boot where a handler reads what its definition does
not supply, and `boot/declaredReads.ts` fails the suite where a definition declares an
in-port, slot or parameter that no handler reads — the shape `topK`, `minScore` and
`session-history.limit` shipped in. A declared name may go unread only on that file's
allow-list, with a reason naming what closes it; the list is printed on every run.
`requiresOf(...contracts)` stays as the runtime twin of `SharedInput`, for the *supplies*
direction of a shared handler's group.

The supplying side reads a pinned contract, a bare descriptor, **or a
`pipeline_definition_registry` row** — the last one is not a convenience. A `transport: 'process'`
plugin type has no in-process descriptor, and F6 says core reads a plugin's declaration
from what it stored at install rather than loading the plugin to ask. A check that only
worked on descriptors would be a check that did not work on plugins.

The verdict is a **report**, never a bare boolean: "incompatible" with nothing named is the
kind of refusal people work around rather than fix.

### ⚠ The seam this step actually hit: assembly and dispatch are one thing today

`BaseConnectionAdapter.generate()` **builds its own prompt**. It owns a `PromptBuilder`,
calls `compilePrompt()` internally, and returns the compiled prompt alongside the
completion. There is no way to hand an adapter a payload and ask it only to send.

The pipeline model splits those: a Task allocates, a Provider dispatches. That split is not
bookkeeping — it is what makes the preview possible at all, because a preview is the run
halting _after_ the payload is formed and _before_ it is sent (C13). An adapter that forms
the payload inside the send has nowhere to halt.

Three ways out, and they are not equal:

1. **Extract a dispatch-only entry point** — `generate()` keeps its current signature and
   grows a sibling that takes an already-compiled prompt. The seven adapters change
   mechanically; `generate()` becomes `compilePrompt()` followed by the new method, which
   keeps today's callers byte-identical by construction. **Recommended.** It is the only
   option that leaves one implementation of dispatch.
2. **Wrap the whole adapter as the Provider** and let `assemble` pass through. Fast, and it
   gives up the preview, the gate's view of the payload, and every token figure — which are
   the features the pipeline work exists to deliver. A shortcut that removes the destination.
3. **Reimplement dispatch behind the Provider** and leave the adapters for the old path.
   Two implementations of every provider protocol, diverging from the first bug fix onward.

Option 1 also decides the shape of `assemble`: PromptBuilder is already pure given its
inputs — the caller hydrates the session and passes it in — so `assemble` can wrap it directly
**provided a Query loads those inputs first**. A Task is handed no services (F11), so the
hydration cannot happen inside `assemble`; it belongs in a Query, and connection **metadata**
reaches it while material never does (F18).

**The embedding connection a core node reads.** A pipeline never chooses its embedding
connection: the host embeds through the install's one active embedding connection, so
`core:oracle/embed-text@1` and the sprite picker `core:oracle/pick-sprite@1` declare no
`connection` slot (2026-10-05). `core:task/query-windows@1` declares one — `requires:
['text->embedding']`, wired as its own `slot.connection()` in every shipped spec — and reads one
fact off it under `searchByMeaning: 'auto'`: whether it resolved to a connection at all.
Resolved, an embedding model is set up and Automatic searches; unresolved, it does not, and the
receipt says why. Nothing else about the connection is read — not where it runs, not whether it
bills: a local model and an embedding service search alike. One duty comes with it: **hold that
slot at the connection the host embeds through** — offer no pick for it and drop a stored one —
or Automatic decides about a connection the embed never uses. With nothing stored, the executor
resolves it to `world.activeConnection` under the slot's own `shape` (a Task has no shape of its
own), so publishing the active embedding connection there meets the duty.

### Node clocks — `wall` and `idle` (F36)

Every invocation is timed by its definition's `timeoutMs`, and `timeoutKind` says what that
measures. `'wall'` (the default) is start to finish. `'idle'` is the gap between signs of
progress: each **pulse** restarts it. The generating oracles (`generate-text`, `-json`,
`-with-tools`, `generate-image`, the summarize and graph steps) declare `'idle'` — a long reply
that streams steadily is not a stalled one. `RunOptions.timeoutCeilingMs` caps every
`timeoutMs` and is also the absolute bound on an `idle` invocation, however much it pulses. `RunOptions.stepTimeLimitsOff` makes the run apply neither (🚧, a pub's
diagnostic switch). A stuck step then waits for the host's stop: `cancelSignal` is checked between
nodes, so the stop must reach the requests the node waits on (core's does: every request listens to
the run's own signal). Limits the host enforces inside its own calls are the host's.

There is one pulse, reached two ways:

- **`ctx.pulse()`** on every kind's ctx — for a handler whose long work is its own.
- **`CallHandles.pulse`** — the fourth argument to `HostServices.call(payload, node, run,
  handles)`. The request an oracle's `ctx.call` asks for is performed by the host, and only
  the host sees it make progress, so the executor hands the host both ends of the node's
  clock: `handles.pulse` (the same function as `ctx.pulse`) and `handles.signal` (the node's
  own signal, which aborts when its clock runs out).

What core does with them (`src/lib/server/pipelines/runtime/callTether.ts`): the dispatch is
handed `AbortSignal.any([run's cancel, handles.signal])`, so a node that times out aborts its
request — KoboldCPP is told `/api/extra/abort` instead of generating into nothing with the next
request queued behind it. It pulses on every streamed chunk (body and reasoning), on every
queue status change, and on a steady beat while the request is in flight (queue wait, a
managed model loading, prompt processing, an unstreamed reply): a request that is out with its
connection open is alive. A stalled stream is the adapter's to judge (its own idle watchdog,
`idleTimeout.ts`); the node's idle window judges the host's stages around the request; core's
ceiling (`NODE_TIMEOUT_CEILING_MS`, an hour) ends what never ends. A host that wraps another
host's `call` must forward `handles`.

**Proves it:** `sdk-tests/idle-timeouts.test.ts` (idle restarts, wall ignores pulses, the
ceiling bounds, a timeout aborts the host's signal) · `serene-pub/src/lib/server/pipelines/
runtime/streamTimeouts.test.ts` (a 150 s body and 60 s silence + 60 s reasoning against the
reply node's own 120 s idle clock; a node timeout closes a KoboldCPP request and posts its
abort).

### Step 4 — Parity, before anything flips

The acceptance criterion for replacing the prompt builder is **byte-identical output**,
measured on the **preview payload** rather than on a second renderer written for the
occasion (`08 §5b`). `checkParity` and `parityGate` are in the SDK.

`parityGate` fails an empty corpus on purpose: "nothing was checked" is not "nothing was
wrong", and an integration that reports green over zero fixtures is the single most
expensive mistake available here. Build the corpus from real sessions — group sessions, sessions
with lorebooks, sessions at the context limit, sessions with custom prompt configs.

**Proves it:** every fixture byte-identical, over a corpus somebody looked at.

### Step 5 — Migrate user configuration (U16, `08 §5b`)

Existing prompt configs become values on registrations (2026-10-20: named pipeline
configurations are retired, R38; see [§1i](#1i-registrations--how-a-pipeline-is-mounted-2026-10-20)).
The 0.5.3 attic first writes them as it always did, then the app's `0108` data upgrade converts
them: a configuration a preset bound becomes that preset's changes, one a session selected
becomes that session's values, one selected for the whole pub on a registered pipeline becomes
an administrator's change to the genre's defaults, and an unselected one of an administrator's
becomes a disabled preset of its genre, named after it, carrying its values — so no tuning is
lost. `migratedSlug(table, id)` derives the slug so the job is **safely re-runnable** — a
migration that generates fresh ids on every run cannot be resumed after it half-finishes at 3am.

Two things must not happen: a config that lands nowhere without a report, and a config that
lands at the wrong scope. `MigrationReport` requires a reason on every non-migrated entry,
and `assertReportComplete` fails the job rather than the user's expectations.

If any legacy spec still pins `commit-message@1`, `splitCommitMessage` rewrites it —
converting where the document says what it meant, reporting `unmapped` where it does not
(13 §10b). The unmapped ones need a person; there will not be many.

### Step 6 — Review gate, receipts, events (U6, U8, U9)

The gate keys on **declared effects, not kind** (F14, ratified 13 §7a), so an effectful
Provider gates exactly like a Consumer. The substrate placement is what makes it
undetectable to plugin code — a gate a plugin can notice is a gate a plugin can route
around.

**Proves it:** **C5** (replay without calling the Provider), **C11** (an admin kill is
`cancelled` with an actor, not `err`), **C12** (an event-triggered halt before any effect
compacts; a click does not), **C14** (no receipt in the corpus contains a credential).

**Who portrays whom (R-21 (4), U5a).** Core resolves it — `runtime/portrayals.ts`, from the
session's members, cast and persona rows — **once, before `run()`**, and hands the map in as
`RunOptions.portrayals`; the executor stamps it on the receipt at construction and never
reads it. It rides `HostScope.portrayals` read-only for the host's own seams and is
deliberately not on any node's `ctx`: a definition that needs the answer declares an in-port
and the spec wires it. Resolved for every run with a session behind it except a pre-call
preview (`preview: true` — nobody speaks, so nobody is portrayed); a `{ atNode }` run is
answered. The inlet's `speaker` port is a participant reference (🚧 `seated-member:<id>` | ⏳
`character:<id>` | `envoy:<slug>`), the one form audiences use, and the speaker is the AI's unless a member's
presence portrays them.

**The built-in writes (R-15, U5b).** *Anything that alters message state is a built-in*: core
implements the write and it always emits what changed and what was lost. A venue's handler makes
the permission checks it alone can make and hands the request to `runBuiltIn`
(`runtime/builtins.ts`), which runs the built-in's own one-node spec — `core:spec/builtin-delete`
… (`BUILTIN_SPEC_IDS`), `core:inlet/built-in-request@1` straight into the write outlet
(`BUILTIN_OUTLET_IDS`) — through the same `runSpec` every turn takes, as an `action` run. Four
things follow from "it is a run":

- **It is receipted and gate-eligible.** An administrator may turn review on for a delete. An
  effectful definition declares what a reviewer may edit — `Descriptor.review.fields`, an
  allow-list of in-ports; the host builds the form through `reviewSchemaFor` and refuses a decision
  naming anything else (`undeclaredReviewFields`). The five built-ins never list `target`,
  `fromMessage` or `index`: identity is settled when the request is made. Absent a declaration the
  form is the whole payload, as before.
- **The host re-judges the actor at the commit.** `messages/permissions.ts` is the one item rule
  (`canActOnMessage`); the handler asks it before the run and `host.ts` asks it again, against
  `scope.userId`, on the id the write is about to use. A built-in outlet placed in any document but
  the built-in's own is refused by `validate()` (finding `R-15`) and by the host on `scope.specId`.
- **It records a session change.** Each commit writes a `session_changes` row
  (`messages/sessionChanges.ts`); `runTurn` reads the unconsumed rows before the run and publishes
  them on the turn inlets' **`sessionChanges`** port (was `changes`), marks them consumed after the
  run and only when it produced a reply, nulls the content they carried on the row once consumed,
  and ends the list with `core:event/session-changes-truncated@1` past the cap of fifty.
- **The event is declared with its payload.** `EventDef.payload` names the shape
  (`core:shape/session-change@1` for every built-in's event); the registry projection carries it to
  `pipeline_event_registry.payload_shape`, so a listener can be checked against what it will receive
  without loading anything.

**Forms and the effects line (R-15 *Forms* · *The line*, R-21 (5), U5d).** The message writes take
a **`blocks`** in-port — a `MessageBlock[]` — and the host's commit is where a block becomes a
**form**: `checkMessageBlocks` gates the tree; `undeclaredBlockFunctions` refuses a function the
running document declares no action for (`HostScope.contributes` is the document's
`contributes`, set by `runSpec`); a block naming another spec's identity on purpose is held to the
installed declaration (`foreignBlockActions` → `listGenreActions`); `worldBlockFunctions` and the
same lookup refuse a `world` action; `stampBlockActions` writes the identity and `assignBlockIds`
the id; one `core:blocks` part is appended (`messages/blocks.ts`). Then the **pinned** portrayals
(`HostScope.portrayals`, never re-resolved) answer for every block with an `addressee`: `ai` pushes
`{ payload, form }` onto `HostScope.addressed`, and `runSpec` dispatches each as
`core:event/form-addressed@1` **after `saveReceipt`** — through `dispatchSessionEvent`, with
`lineage: childLineage(this run)` and the parent's `io` and `signal` — and awaits the tree before
returning — in every genre. 🚧 2026-11-04: what a genre opts into is the AI's **answer**, never
the event (`shape.forms.modelAnswers === true`): without it, a dispatched run whose document
commits an answer (`core:outlet/answer-form`) halts at `runSpec`'s door before its first node — no
model call — on a halted receipt under that spec (`refusalReceipt`), reason *"The AI does not
answer forms in this genre: the genre does not opt in (forms.modelAnswers)."*; the event's other
registrations run as before. A person or nobody: the block waits. Four things a host wired by hand
should know:

- **Lineage is the executor's to stamp and the host's to enforce.** `RunOptions.lineage`
  (`RunLineage`: `parentRunId` · `rootRunId` · `depth`) lands on the receipt; `saveReceipt` writes
  the three `pipeline_runs` columns (migration 0140); `runtime/lineage.ts` holds the per-root caps
  (`MAX_RUN_DEPTH = 4`, `MAX_RUN_DESCENDANTS = 16`), asked once per dispatch — by
  `dispatchSessionEvent` at the event door and by the `answer-form` commit at the fire door; a
  refusal is **receipted** (`refusalReceipt`, `sessionEvents.ts`) — a halted run row naming the
  cap, lineage filled, the routed spec named — never dropped. The fire door's refusal is written
  by `dispatchFires` **after the answer run's own row** (U5d review, S-b): the commit only records
  `refused` on the `PendingFire`, so the tree's rows land in dispatch order. A root releases its
  count when it finishes.
- **`answer-form@1` is a click — made at the commit, run after the receipt** (U5d review, W1/W2).
  Its commit (`host.ts`) reads the block off the row, checks the answer against
  `formAnswerSchema` (`formFireOf` / `checkValues`), routes the spec, asks the caps, chooses the
  child's run id and pushes a `PendingFire` onto `HostScope.fires`; it publishes `firedAction` and
  `firedRunId`, and every failure to make the fire — an answer naming no option, a form already
  answered, a cap — is a **halt** of the answer run, never a throw. `runSpec` then dispatches each
  fire through `fireAction` (`runtime/fireAction.ts` — the road `sessions:fireAction` also
  takes) **after `saveReceipt`**, outside any node timeout, with
  `actor: { userId: run owner, as: addressee }`, `lineage: childLineage(this run)`, the parent's
  `io` / `signal` / `sink` / `onStatus` / `onParked`, and the answer run's **pinned** `portrayals`
  (W3). `fireAction` admits an `as` fire only for a block whose addressee is that reference and
  whose portrayal — pinned, for a dispatched fire; resolved now, for a click — is `ai`; a person's
  fire on the same block only when they portray the addressee, or when nobody does and they are
  the owner (W4); normalises a `choices` press to `{ choice }` and checks a `form` press's values
  (W5); refuses a `world` action either way, by the pressed declaration or by the routed spec's
  governing action on the legacy branch (W6); refuses a form already `answered` (W7); and, once
  the action's run lands, records `form-answered` in `session_changes` with `answeredBy`, stamps
  `answered` on the stored block (`markFormAnswered`) and announces the row with its parts. **Every
  fire leaves a row under `firedRunId`** (W-a): a refusal is a halt, a fire stopped before it
  started is `cancelled` with the stop's actor and reason, a fire that threw is a halt on the
  error's sentence — `dispatchFires` writes each through `refusalReceipt`, never only a log line.
  The outlet may be placed only under `core:inlet/form-addressed@1` — `validate()` refuses it
  elsewhere and the host checks `HostScope.inletDefinitionId`. Its `timeoutMs` is a write's order
  of magnitude (30 s, S-a: the commit does database work of its own, and under PGlite contention
  five seconds turned a halt into a timeout `err`).
- **The host stamps the channel head, and the door compares against it** (R-15 *Staleness and
  order*, U5f). `writeBlocks` reads `stalenessHead(db, sessionId, row.channel, row.id)` — the
  greatest `session_messages.id` on the row's exact channel string, lane-scoped, among rows that
  are not **answers to a form on that row** — and stamps it on every `choices` / `form` block as
  `head` (`assignBlockHead`; a head a spec wrote is replaced, and the validator names a malformed
  one as host-owned). An answer's row is known by `metadata.answersForm: { messageId, blockId }`,
  which the `create-message` commit stamps from `HostScope.answersForm` — set by `fireAction` on
  the run it starts for a press (`SpecRunRequest.answersForm`), never taken from a spec's or a
  client's `metadata` — so an answer does not move the conversation on from the row it answers
  and several questions on one row are each answerable. `channelHead` stays the newest-row read
  behind `itemValuesFor`'s `item.isNewest`. Staleness is never stored: `fireAction`, after the
  `answered` refusal and before the audience, reads the staleness head now and refuses a press where
  `isFormStale(block, headNow)` — `!answered && head != null && headNow > head` — with
  `FORM_OVERTAKEN` (*That question was overtaken — the conversation moved on before it was
  answered.*); a dispatched fire meets the same door and `dispatchFires` receipts it as a halt on
  that sentence. The first stale press records `core:event/form-superseded@1` `{ messageId,
  blockId }` in `session_changes` (`recordFormSuperseded`, once per block), so the next reply's
  inlet learns the question lapsed. Deleted rows do not count toward the head; hidden ones do; a
  block with no `head` (pre-U5f) is never stale; answered beats stale. The client mirrors the rule
  (`utils/formAnswer.ts` `staleOf` over the list it holds) and collapses the block.
- **A parked run releases its caller** (U5d review, R-b). `createReviewer` takes `onParked`, told
  once per gate after the card is pushed; `runSpec` relays it as `SpecRunRequest.onParked` and
  hands it to every child. `fireAction` races its run against its own park: the moment its gate
  parks it answers `{ kind: 'parked', runId, specId }`, the run keeps its handle (the gate is
  unchanged — stop, decide, resolve as before), and how it ends arrives on
  `FireActionRequest.onSettled` (`ran` / `stopped` / `failed`). A park in a descendant does not
  park the caller: the descendant's own `fireAction` returns, the tree unwinds, and the fact rides
  the `ran` outcome's `parked` list. `sessions:fireAction` answers `parked: true` either way
  and releases the session's generation lock with the ack; the settled run's terminal frame, relist
  and answer arrive later as pushes.
- **`validate()` runs at the instance's publish** (W9): `saveDocument` refuses a document with
  any error-severity finding (`assertValidates`), with the finding's sentence. The shipped catalog
  is clean; a host that wants a document past that door has no door to go through. One shipped
  spec that stopped validating would be a boot failure by design — the zero-error test over the
  catalog is the guard. A transcript wired as candidates (`messages@1` into a
  `context-candidates@1` port) is a **warning** naming the `band` port, never an error (R-a):
  `messages@1` is no longer assignable to `context-candidates@1`, because the host drops rows
  handed as candidates rather than ranking them. A reference wired into a *field* of a port is
  held to nothing where the port is one a spec assembles from parts (`json@1`,
  `template-context@1`) and to the port's shape everywhere else (S-c).
- **Display text is enforced at every publish door (R-20; U5i, ruled 2026-09-17).** Every
  author-facing string is `I18n = string | LocaleMap` — a bare string is `en` — and one check,
  `i18nFindings`, refuses a map without `en`, a blank `en` or bare string, and any other value,
  each with a sentence naming the field and the fix. The doors: `register()` (a definition's
  `i18n`, its slots' `description` / prompt `fields` / `schema`, script points, a shape's
  `fields` and `panels[].title`, an entry shape's `fields`), `genre()`, `envoyFindings`,
  `defineAttributeSlot*` / `defineAttributeSheet*`, `defineScriptKind`, the value toolkit,
  `config()` / `preset()` / `announce.build()`, `defineExtension` and the packager
  (`E_MANIFEST_DISPLAY_TEXT`), an action's label and an enabled-when's reason, `validate()`
  (`law: 'R-20'`: presets, the carried genre's name / description / envoys / shape) — and so the
  host's publish through `saveDocument` — and the host's plugin install
  (`manifestDisplayTextFindings`, `plugins/store.ts`). `ctx.status` drops a malformed status
  with a receipt note, never a halt. Readers resolve through `i18nText(v, language)` — the SDK's
  one resolver; the app's `i18nTextIn` wraps it, and widget titles are resolved at
  `$lib/shared/widgets/types`. Exempt: slash names, receipt notes, form-block content, message
  content, permission ids.
- **Review fields are the general rule.** `reviewFieldsFinding` is asked at `register()`: an
  effectful definition without `review.fields` still registers, but the omission is kept
  (`definitionFindings`) and `validate()` warns on every node bound to it; every core definition
  declares its fields. A host reading `definitionFindings()` at boot can say so once.
- **The line is enforced everywhere an author is.** `ActionDecl.effects` (`fiction` | `world`);
  `actionFindings` refuses a `world` action's venue outside `WORLD_ACTION_VENUES` or an `act`
  outside `WORLD_ACTION_ACTORS` — at construction, in `validate()`, in `announce.build()`, and at
  the host's publish (`saveDocument` runs `actionDocumentFindings`).
- **Enabled-when is the door's second verdict (R-15; U5e, 2026-09-17).** The host builds one
  **published values** document per listing and per fire (`entities/publishedValues.ts`:
  `session.generating`, `session.fields`, the resolver's `state`, and `item` for the message a
  press names — `shared/actions/itemValues.ts` is the shape the client builds per row) and
  evaluates each action's effective predicate set with the SDK's `evaluateEnabledWhen`: the
  declaration's `enabledWhen` (an explicit `[]` opts out of the genre's default), else the genre's
  default for that identity (`genreEnabledWhen`; plans/31 V2 — the identity `<spec slug>#<key>`
  is the one key) — and, ANDed with it, the `when` of the action's effective registration (the
  genre's defaults ⊕ the preset's change ⊕ the session's row, judged with `evaluateCondition`,
  2026-10-20; the session's row is what `sessions:bindFunction` on an action's identity writes —
  the ⏳ `pipeline_bindings.enabled_when` override it replaced is read by nothing). `fireAction`
  asks `enablementVerdict` after the audience and before routing — a form's answer and a
  hand-made `sessions:fireAction` alike — and refuses with the failing predicate's `reason`
  rendered in the actor's language; the core verb handlers ask the same through `verbRefusal`'s
  `door`, and the floors no genre can switch off (edit, branch) through `verbEnablementRefusal`
  (`messages/verbs.ts`). The listing (`listSessionActions`) answers `enabled` / `reason` for
  what it could judge and hands the `item.*` predicates to the client as `itemPredicates`; both
  read `enablementOf`, so a grey control and a refusal never disagree. When a root run starts
  and again when it ends the host pushes `sessions:actions` to the session's users
  (`sessions/actionsPush.ts`) — the server, never the client, decides when a verdict has moved. The junction clause reads the same `readPath` / `predicateHolds`
  (`predicates.ts`).

**Statuses (R-19, R-21, U5h).** Every kind's ctx carries `ctx.status({ i18n, vars })` — a query
says *{speaker} is thinking*, `assemble` says *{speaker} is composing*, the oracle says *{speaker}
is typing* before its call; a draft inside an `each` says *summarising part {n} of {total}* from
`ctx.iteration` (`{ index, count? }`, present only inside an `each` or `loop` body). The text is a
locale map with `{vars}`; the client resolves the locale. `{speaker}` is the ONE variable the host
fills (`HOST_FILLED_STATUS_VARS`) — handlers stay blind to who is speaking. Optional on the type
the way `reportCacheUsage` is, so a hand-built ctx in a test still compiles: a handler calls it as
`ctx.status?.(…)`, and the executor always supplies it. The executor hands each
*change* to the host (`RunOptions.onStatus(nodeKey, text)`; a repeat is not a change), keeps the
last one, and writes `Receipt.lastStatus` only when the run ends `halt`, `err` or `cancelled` —
never on `ok`, never on a preview's halt, never as a node row (F34). A status is not declared: no
definition moved. Core's half is `runtime/runStatus.ts` — the relay that fills `{speaker}` from the
run's speaker, writes the live row's `generation_status`, tells the run registry and the session's
users (`sessions:runStatus`), and feeds the caller's own frame (`SpecRunRequest.onStatus`); the LLM
queue's `queued` / `loading` are host statuses through the same relay, shown only once they last.
⏳ A process-transport plugin hook receives `{ input }` only today; `ctx.status` is core-handler
only until the sandbox ctx is projected (U6).

### Step 7 — Debug preview replaces the token estimator (U19d)

Chat debug mode already estimates the next request. Point it at `previewTarget` +
`renderPreview`: the run executes and halts at the first Provider **on the spine**, and
reports what would have been sent.

The property that makes this worth doing is that the preview _is_ the payload — same
allocation, same wire formatting, same measurement — so the estimate cannot drift from the
send.

A preview is a **dry run** (09-B B4, R-21 (1)): every outlet before the halt still runs — the
reply's placeholder outlet included — but `ctx.commit` returns a synthetic id and reaches no
host, the node row is marked `dry`, and the event the write would have caused is recorded
flagged rather than emitted. `RunOptions.dry` defaults to the preview flag
(`dry = opts.dry ?? !!opts.preview`); a host may pass it alone to run a document to the end
and write nothing.

⚠ This is a semantic of `preview` itself, not of the shipped specs: a `preview: { atNode }`
on ANY document performs none of the writes before `atNode`, and there is no per-outlet
exemption. For a plugin author that means an outlet placed before the node a preview halts at
runs — its binding is invoked, its payload is formed, the review gate sees it — and commits a
synthetic id (`dry:<nodeKey>`) that downstream nodes read as they would a real one. A spec
that needs a real row to exist during a preview is a design to reconsider, not a flag to flip;
`dry: false` on a preview is the host's decision, never the document's.

**Proves it:** **C13** — the previewed payload is byte-identical to the sent one — and the
app's `replyRoad.int.test.ts`, which adds that the estimate leaves zero rows.

### Step 8 — Plugins (U14, U10, U21)

Install reads the manifest and documents. `checkInstall` gates it; `cannotDo(manifest)`
generates the negative list for the consent screen — generated, so it cannot flatter.
Permissions are compiled from usage at build time and **re-checked at runtime** against the
admin's grants.

A pipeline no longer subscribes through its inlet (2026-10-20, §1i): it is **registered** on an
event, an action or a cadence by its genre's defaults or a preset, and its inlet only names the
events it **suits**. ⚠ The packager (`cli/src/compiler.ts`) still derives a package's `event:`
permissions from inlet locks alone (`event:<input.event>` for every pipeline with one, the R-4
fold of 2026-09-16), so a `suits` pipeline registered on an event lists none — the derivation
must move to the package's registrations (genre defaults and presets) before a plugin built on
registrations needs the permission. Preset changes name registrations by their derived **key**
(`message-respond→story-respond`); ⏳ a preset still declared with `bindings` keys them by event
**id** (`core:event/message-respond@1`), never by bare name — `announce.build()` refuses a bare
key, and `syncPluginPresets` skips and reports one it finds in an installed manifest. A preset
whose `requires` names a package that is missing, disabled or outside the range is withdrawn,
never deleted, and restored when it returns (A16).

A plugin's session widgets declare per-instance settings the same way core's do: a
`settings` schema on `WidgetDecl` (`sdk/src/layout.ts`), written in the SDK's one field
language — the `FieldDecl` a node's `params` use, so `SchemaForm` renders it with no UI work
by the author. Core adds `title` and `lane` to every widget and reserves those two keys; a
field declared in the `behaviour` group appears behind the settings card's advanced
disclosure, and a field declared nowhere is never shown. Values are stored as deviations from
the declared defaults, per widget instance, so a default changed in a later version reaches
every instance that has not overridden it. A field no longer declared has its stored values
pruned at boot (`db/widgetSettings.ts`) — ⏳ for core's widgets only; nothing yet calls the
prune for a plugin's on install or update. The effective settings reach the widget through the
data contract's `settings.v1` section — natively on `ctx`, and over the port as
`{ t: "settings" }` for a frame.

**What a hook's `ctx` carries is decided by the kind of hook (plans/29 R-3).** One table,
`plugins/hookCtx.ts`, read by both sandboxes, by the boot and by the install probe:

| kind                                       | `storage` | `fetch` |
| ------------------------------------------ | --------- | ------- |
| `task`, `chain-link`                       | —         | —       |
| `query`, `outlet`, `event`, `lifecycle`    | yes       | —       |
| `oracle`                                   | yes       | yes     |

A task is pure (F11) and a chain link is a script — the in-app script host hands one
`{ random, log }` and a plugin's link gets the same; the four storage kinds get an extension's
own namespaced files and nothing that reaches the network (F32); an oracle is the one kind that
calls out. Every `callHook` names its kind (`CallOptions.kind` → `InvokeOptions.kind`), a call
without one throws, and a member the kind is not granted is *absent* from `ctx` — never a stub
that refuses — so `Object.keys(ctx)` is the whole answer. The boot runs the SDK's
`assertHookSurface` over the event and lifecycle rows and holds the two pure rows to carrying
neither member; the install-time conformance probe runs each hook the manifest binds to a
`task` definition and fails the bundle, naming R-3/F11, when its failure changes once `storage`
and `fetch` appear. A host integrating the SDK owns this table, and the conformance kit reaches
it: **C25** asks the host for `hookCtxKeys(kind)` and holds each kind to `hookCtxKeysFor` from
`@serene-pub/sdk/testing`, with `read`/`call`/`commit` reaching no handler. The host's own
sandbox tests still prove the dispatch; the kit proves the table.

### Step 9 — Retire the old tables (0.7–0.8)

Retained means frozen (`08 §5a`): the old tables keep working and stop changing. Drop them
only when parity has held across a release and nothing references them. Two clocks, and the
slower one is the user's.

---

## 1b. Tool loops

A **tool** is a named, read-only function a model may ask for by name mid-run.
Canonically it is a plugin's sandboxed hook; core ships seven. The three nodes
around it are deliberately small, and two of the three are pure — what makes an
agentic turn expressible is the `loop` block, not a clever node.

### The reference

`core:spec/tool-loop` in `@serene-pub/core-catalog` (`toolLoopSpec()`, `src/shared/toolLoop.ts`)
is the worked example. Read it; this section is the argument, not the API. It is exported, not
seeded: since 2026-10-05 it is not in `CORE_SPECS`, so no install lists it as a pipeline, and a
package that wants one publishes its own.

```
input → history ─┐
      → tools ───┴→ advertise → loop( results → prompt → generate → parse → tool )
                                       ↑                                      │
                                       └────────── $.agent.values ────────────┘
                                                                    → answer → save
```

- **`core:query/available-tools@1`** — what this install can offer, `{ name,
  description, parameters }` each, `parameters` as JSON Schema. A Query and not
  a literal on the spec, because which extensions are enabled is not a property
  of a pipeline.
- **`core:task/advertise-tools@1`** — publishes **both doors**: `prompt` (the
  declarations written into the context, for models that never heard of tools)
  and `native` (the list an API's own tool field takes). `style` picks which one
  `main` carries.
- **`core:oracle/generate-text@1`** — the ordinary generate step. Swap it for
  **`core:oracle/generate-with-tools@1`** to take the native door: same node
  with a `tools` in-port and a `toolCall` out-port. A second pin rather than two
  more ports, because the first is published and frozen.
- **`core:task/parse-tool-call@1`** — reads the fenced convention back out of
  the reply as `{ tool, args } | null`, and hands on the prose with the block
  stripped. **Not used on the native door**: the API already parsed it, and
  parsing it again would be a second reading of one answer.
- **`core:oracle/run-tool@1`** — runs it. An oracle because a tool reads the
  session or reaches an extension's sandbox, which is `effects: 'external'`
  exactly.
- **`core:task/join-text@1`** — the reduce a repeated block has always needed:
  `map` and `loop` publish a **list**, and every write takes a scalar.

### The exit is a null call, not an error

`parse-tool-call` publishes `null` when the model answered instead of asking,
and that is the loop's predicate. A reply with no call is the model being done —
so an unparseable block, an unknown name and plain prose all read as "finished",
never as a failure. `run-tool` on a null call runs nothing and passes the prose
through on `answer`.

### Tool resolution order

1. **An enabled extension's tool hook.** `manifest.tools: { '<toolName>': {
   hook, description, parameters } }` — the sibling of `hookKinds` (a script
   link's hook) and `nodeDefinitions` (a node's), and read the same way: the stored
   manifest is the one source of truth, never a convention guessed from an id.
   The hook runs through the sandbox that already exists, so permissions, the
   deadline, the seeded RNG and the invocation log all apply.
2. **A core tool** (`runtime/tools/coreTools.ts`) — four reads, `search_entries`,
   `get_entry`, `grep_transcript`, `read_summary`, all reading the session through
   the host's own enumerated read, so the hidden-message convention and the
   character-lore privacy gate apply without a tool knowing they exist; and three
   that *ask*, `set_state`, `give_item`, `take_item` (`stateTools.ts`), which
   only ever file a proposal (§1c).
3. **Refused, by name.** Not "no result": a model told "unknown tool" with no
   name asks for the same one again.

Extensions come first deliberately. A plugin shipping `get_entry` has written a
better one for its own world model than core's, and core silently winning would
make it unreachable with nothing to report it.

An error is a **result**, never a throw: `main` is `{ tool, error }` and `text`
renders it, so the model reads what went wrong and tries something else. A throw
would end the run at the one moment the agent could have recovered. **A tool may
not write** — a write inside a repeating block is N writes, which the validator
refuses on the spine (F7) and which a writing tool would smuggle past it. The three
state tools do not break this: what they create is a request with no effect on any
value until a person accepts it.

### The carry

An iteration cannot reference a node declared after it — the scope makes a
back-edge unwritable (F9) — so the results of the passes before it arrive by the
one address declared *before* the body: the block's own accumulating output,
`$.agent.values`. Everything else stays private: each iteration runs in its own
child scope, so a loop and a parallel map remain the same construct.

That is why the prompt node is **inside** the loop. A loop whose prompt never
changed would ask the same question until it hit its ceiling.

### Receipts, ceilings and cancellation

Every pass is receipted as its own step with its `iteration` index — per-step
timings, per-step review, per-step budget. That is the whole argument for
putting the loop on the spine instead of inside one opaque provider hook.

The block records **why it stopped**, as a fact and not a sentence:

```ts
receipt.loops // [{ blockId: 'agent', iterations: 3, stopped: 'predicate' }]
```

`predicate` — the model stopped asking. `ceiling` — the declared `max` ended it,
so the work may be unfinished. `interrupted` — the body halted, errored or was
cancelled, and the run's own outcome says which. A truncated loop that returns
`ok` is otherwise indistinguishable from a finished one.

`max` is **mandatory** on a loop: an unbounded repeat is the likeliest source of
a surprise bill in the system, and for a loop it is also the only thing between
a bad predicate and a run that never ends. Cancellation is checked between
iterations, on the executor's ordinary one-source rule — a tool already in
flight finishes, and the loop stops before the next pass.

### The native door on the wire

`advertise-tools` with `style: 'native'`, wired into
`core:oracle/generate-with-tools@1`, reaches the request as the field each
service calls it: `tools` (functions) on OpenAI-chat, `tools` with
`input_schema` on Anthropic, `tools` on Ollama's `/api/chat`. The adapter reads
the call back off the structured field, so `toolCall` arrives as data.

Three rules the adapters share:

- **No tools means no `tools` key**, never `tools: []`. Servers differ on the
  empty array — some reject it, some switch tool mode on for it — so every
  pipeline that is not a tool loop would start paying for a feature it never
  asked for.
- **The first call only.** One tool per iteration, receipted as one step; a
  batch collapsed into one node would lose exactly the per-step accounting the
  loop exists to provide.
- **Refuse rather than strip.** A connection whose `tools` capability is off, or
  whose adapter has no tool code, refuses a request carrying declarations. A
  model that was never offered a tool and a model that declined one return the
  same empty answer, so a silently stripped request reads as the model choosing
  not to call.

KoboldCPP, llama.cpp and LM Studio stay on the prompt door — which is what
`tools: "emulated"` means in the adapter manifest: a thing this app supplies
over a backend that never heard of tools, needing no adapter code at all.

---

## 1c. Attribute slots — declaring a stat

A **stat** is a typed value about one owner that changes: health, mood, weather. Core owns the
six *types* — whole number with optional bounds, one-of-a-set, text, on/off, a list, and derived —
and nobody adds a seventh. What a genre or a plugin declares is a **definition** composed from those:

```ts
import { defineAttributeSlot, definePluginAttributeSlot, derivations } from '@serene-pub/sdk'

const hp = defineAttributeSlot('acme.crawl:slot/hp@1', {
  type: 'integer',
  label: { en: 'Health' },                       // what a person reads — free to copyedit
  description: { en: 'How much punishment they can take.' },
  descriptor: 'Current health out of the maximum; zero means down.',  // what the MODEL reads
  appliesTo: ['cast'],                           // 'cast' | 'world' | 'location'
  config: { min: 0, max: 20 },                   // what attaching decides, by default
  default: 20,                                   // what a read falls back to
})

genre('acme.crawl:genre/dungeon', { name: …, family: 'crawl', slots: [hp] })
```

`definePluginAttributeSlot(pluginId, id, props)` is the same door for an extension, minus the ability to
claim the `core:` namespace. Read the registry with `getAttributeSlot(id)` and `attributeSlots()`.

Three rules worth knowing before you write one:

- **`descriptor` is contract, `label` and `description` are not.** The first is what the model
  is told this slot means, so editing it changes every prompt the slot appears in: it is inside
  the declaration's content hash and changing it means `@N+1`. The other two are stripped from
  the hash, so renaming a slot in the UI is free.
- **A declaration says what the slot *is*; attaching says what it is *here*.** `config` is the
  base — "integer with a maximum" — and a card, a world or a session each store only the keys
  they *change*. A value is validated against the configuration in force for its own owner, so
  35 is refused on a 20-cap character and accepted on a 40-cap one.
- **Derived slots are never written.** `type: 'derived'` names one of core's derivations
  — `derivations.age` with the slot it reads (`config.from`), or `derivations.liquid` with a
  LiquidJS expression in the declaration's `derive`. There is nothing to store and nothing that
  can go stale.

An item is a lorebook entry (`core:entry/item@1`), so it keeps its prose, keywords and
retrieval; what somebody carries is the `inventory` list stat (`core:slot/inventory@1`), whose
items are references to those entries with a held count. Declaring an `items: text` slot is
the one modelling mistake this vocabulary exists to prevent.

On the pipeline side, `core:query/session-state@1` publishes the resolved state
(`{ world, cast }`) and `core:task/set-state@1` changes it. Set state defaults to
`mode: 'propose'`, which holds the change for a person to accept — the review gate a model's
writes always pass through. The three core tools (`set_state`, `give_item`, `take_item`)
likewise only ever propose.

**The state version and `base`** (plans/29 R-15 *Staleness and order*; plans/30 U5f). The host
keeps `sessions.state_version`, moved by one for every row `setValue` writes (items are inventory
list changes since attributes phase 3b) —
inside the write's transaction, under `pg_advisory_xact_lock(hashtext('stateVersion'),
sessionId)` — and stamped on the row (`attribute_values.state_version`). `session-state@1` publishes it as `version` (and inside
`state` as `state.version`); `resolve-state-changes@1` takes it on an optional **`base`** in-port
and passes it through onto every resolved change; `set-state@1` takes `base` too (a change's own
`base` wins over the node's). In `apply` mode a delta whose target's in-force row landed after
the base is put on the new **`refused`** out-port — *"<slot> changed since this run read it
(v<base> → v<now>); resolve-state-changes must rebase on the next turn"* — and the untouched
ones apply (`applyChange` → `movedSinceBase`, `state/write.ts`); a run never re-enters an
earlier node, the next turn re-resolves. In `propose` mode
the base lands in `state_proposals.base_version` (the caller's, else the version at propose
time), and the accept judges the same way: untouched since → applied (the rebase); moved →
`status: 'superseded'`, nothing applied, `movedSlots` on the `state:decide` reply;
`supersededProposals` lists them beside the pending rows. The Adventure keeper graphs wire `base: $.gather.state.read.version` into the resolver and both `set-state`
arms.

**🚧 Composer states (owner ruling 2026-10-15).** `core:outlet/set-composer-state@1` (_Open or close
the composer_) takes `{ channel, open, reason?, person? }`: `channel` a slug, a canonical lane
(`parley:2`; the bare slug is lane 1 alone) or `*`; `person` a `user:<id>`, absent for everyone (the
owner included). Core's commit is `writeComposerState` (`sessions/composerStates.ts`), one row-locked
update of `sessions.composer_states` (migration `0103_session_composer_states`) through the SDK's
`applyComposerState`; the document is channel → who → `{ open: false, reason? }`, absent = open, and
core opens and closes nothing on its own. The door is `offerMessage` (so `sessionMessages:sendPersonaMessage`
and `message-offered`'s offer both): `composerRefusal` → `composerClosedRefusal`, the reason in the
sentence, `Your text was kept.` after it; turn controls never ask. The page hands the composer the
viewer's closures as `ConversationComposerV1.closed` (`composerClosuresFor`, `*` kept as a key; read a
lane with `composerClosedOn`); the run's settings document carries `composerStates` when anything is
closed. Every member's page is pushed the session on a write (`pushSessionToParticipants`). The F7
live-row law counts only outlets causing `message-created` as message writes, so a `channel` port
alone is not one.

**🚧 `rerunnable` (ruled 2026-10-15).** `ConversationLineV1.rerunnable` carries the rerun verdict
(`canControlMessageAs(…, "rerun")`) beside `controllable` (`canActOnMessage`'s rule): the verb table
(`VerbContext.canRerun`) and the swipe arrows read it for swipe, retry and extend; edit, hide, delete
and item-gated actions read `controllable`. Absent reads as `controllable`.

**🚧 A stat configured by a pipeline (owner ruling 2026-10-15).** `core:outlet/set-stat-config@1`
(_Configure a stat_) writes one owner's **stat configuration** — the deviations from an attribute
slot's config that owner carries, `{ max: 26 }` on a seat's health — as an `attribute_configs` row
through `setStatConfig` → `configure()` (`state/write.ts`), the writer `state:configure` takes. Its
in-ports are one `StatConfigDocument` `{ owner, slot, config }` (SDK `attributes.ts`) — `owner` a
participant reference (`player-seat:<id>`, 🚧 `seated-member:<id>`, ⏳ `character:<id>`) or `world` — plus set-state's optional
`worldRow`. Only what the slot's stat shape bounds is taken (`statConfigKeys`: `min`/`max`, `of`,
`maxItems`/`maxLength`, `descriptor`); anything else, a bad value, a min above the max once merged,
an untracked slot or an owner not the session's halts the run with the sentence
(`statConfigRefusals`, `assertTracked`, `assertSessionOwner`). Anchored like a value, so a retake or
swipe takes it back. `main` is `{ configId, owner, slot, before, config }`. What is in force reads
back on `session-state@1` as `state.configs[<owner key>][<slot id>]` (`world`, or a `cast.byId`
key), the number the Stats bar is drawn to. A `cast.byId` key (here and in `resolved.cast`) is an
**opaque owner key** — `player_seat:<id>`, 🚧 `seated_member:<id>` from the flip, ⏳ the card id
before it: a reader finds an entry by its host-filled `ref` or `castMemberId` (or takes the owner's
`key`), never by building or parsing a key.

**🚧 The keeper's clock proposal (live scenes §6, ★3, 2026-10-13).** `resolve-state-changes@1`
takes the keeper's answer on an optional **`clock`** in-port (its `clock` list, `[{ by, unit }]`;
a bare `{ by, unit }` reads the same) and resolves the first entry — forward only, within
`CLOCK_STEP_MAX`, and only when the session's clock could move by it — onto `changes` as a
**clock line** `{ kind: 'clock', by, unit }` and onto a **`clock`** out-port; anything else is a
sentence on `refused`. `set-state@1` in `propose` mode holds a clock line as a
`state_proposals` row of kind `clock` (accept = `advanceSessionStoryClock` on the decision's
`tx`; never superseded; a time action once accepted); in `apply` mode it passes the line over,
because a task cannot announce a moved clock — a spec that applies the keeper's clock wires
`core:task/clock-step@1` on the `clock` out-port and *Advance story clock* behind a junction on
`moves`, as Adventure's trusted arm does.

**🚧 Lorebook stats and the stat trail (2026-09-27).** `core:query/lorebook-state@1` reads a
lorebook's durable stats — `{ lorebookId, branchId, slots, world, cast, locations }`, cast keyed
by cast member id — with no session needed (optional `owner` port, `slotIds` param).
`core:query/stat-trail@1` (the *stat trail*, its document on the `trail` port) lists one slot's values over time for one owner (`params.slotId`,
`mode: 'both' | 'messages' | 'timeline'`, `last`; `since: { messageId?, date? }` port): points
`{ value, layer: 'session' | 'timeline', anchor: { messageId } | { historyEntryId, date },
provenance: { updatedBy, sessionId, messageId, sceneId, note, createdAt } }`, the timeline ordered
by story date under the shared `compareDates`. Both are Queries over `ctx.read` (host tables
`lorebook_state`, `stat_trail`; core's `state/lorebookState.ts`, `state/statTrail.ts`); the host
answers only for the scope session's lorebook or one the run's scope grants
(`HostScope.lorebookId` — ⏳ nothing grants one yet), and refuses any other with
`HostScopeError` (`lorebookInScope`, `host.ts`). 🚧 They read the scope session's line and moment,
or with no session the book's most recently used line at the head; on a branch, main's dated
values count only up to the fork date. Optional in-ports override it: `branch` (`'main' |
'mostRecent' | 'session' | <branch id>`), `at` (`'head' | { year, month?, day? }`), `forkCut`
(`false` reads all of main); a branch of another book is refused. Both documents add `moment` and
`forkedAt`.

---

## 1d. Envoys — a speaker a genre (or an action) brings with it

An **envoy** (plans/29 R-18, R-21 (6); U5g) is a cast member that exists nowhere in the
library: the Guide genre's mascot, a dice plugin's "Dice Master". Two places declare one, and
there is no third — no API adds an envoy to another genre and no user authors one:

```ts
import { genre, slot } from '@serene-pub/sdk'

const guide = genre('acme:genre/guide', {
  name: { en: 'Guide' }, family: 'assistant',
  shape: { characters: { min: 0, max: 0 }, personas: { min: 0, max: 1 } },
  envoys: [{
    key: 'mascot',                          // the slug: `envoy:mascot`, config address `envoy:mascot`
    name: { en: 'Guide' },                  // a locale map with `en` — refused otherwise
    description: { en: '…' },
    image: 'data:image/svg+xml;utf8,…',     // ⏳ a URL or data: URI until a package can ship an asset
    prompts: { systemPrompt: '…' },         // the context builder's own prompt fields
    default: true,                          // seated on every new session, no choice (at most one)
    speaks: 'in-turn',                      // the default for a genre's; `on-action` never takes a turn
  }],
  events: { … },
})

// On a contributed action: `envoy:<plugin>.<key>`, `speaks: 'on-action'` by construction —
// the speaker the action's results post as. `in-turn` is refused at publish.
contributes: { actions: [{ key: 'roll', …, envoy: { key: 'master', name: { en: 'Dice Master' } } }] }
```

`genre()` refuses a duplicate key, two defaults, a name without `en`, a dotted key (a dot is
an action's namespace, so a genre's key and an action's slug can never collide), and an
`image` that is neither a `data:image/…` URI nor an `http(s)://` URL. The envoys are part of
the genre's declaration and of the create spec's `meta.genre`, so a changed envoy is a
changed hash. The host re-runs the same findings where a document lands as rows
(`boot/store.ts` `saveDocument`, which plugin install publishes through), so a plugin's
genre — which `genre()` never saw — is refused with the same sentences there, and a second
spec of one namespace claiming an action envoy's key is refused at the pointer move
(`assertActionEnvoyKeysFree`).

**Its data is configuration, not a schema.** A pipeline reads the envoy's instructions with
`prompts: slot.prompts({ envoy: 'mascot' })` on the context builder; the compiler checks the
spec's genre declares the key and resolves it to the address `envoy:mascot`, and the executor
resolves that address through the ordinary chain (`resolveConfig` is handed
`envoyConfigKeysOf(doc)` beside the nodes and clauses). The host's job is the projection:
`envoyPromptsSlotFor(envoy)` is the slot declaration — `parameters`, named `prompts`, the
genre's text as each field's default — which the app's `declarations()` emits at
`envoy:<key>` for every envoy a spec references, so the panel renders it as its own step
(**Envoy · Guide**), `world.ts` projects the declaration at `author`, and a deviation an
administrator writes lands at the same address the run resolves. `assemble`'s own
`slot.prompts({ node: 'context' })` is one hop — it reads the config stored at `context`'s
address, where an envoy-addressed builder keeps nothing — so the envoy's text reaches the
story string through `templateContext`, which the builder resolved and `assemble` spreads
over the raw slot.

**Seating and speaking.** A seat is a cast row with `envoy_slug` and no `character_id`
(`session_characters`, migration 0138; `seatDefaultEnvoys` on `sessions:create`,
`sessions:setEnvoySeat` from the Edit Session form, `PresetDefaults.envoys` to pre-seat). The
cast read carries `envoys` (declaration + `position`, `removedAt`), so the turn strategies
offer an `in-turn` envoy beside the characters and never an `on-action` one; the resolver
answers `ai` for a slug the session's genre or an installed action declares and `none`
otherwise (`declaredEnvoys` is the one reader). The inlet's `speaker` carries `envoy:<slug>`
with `characterId: null`; `create-message@1` takes `speaker` and stores it as
`metadata.speaker` — the row's only identity, since there is no row to name — and
`build-template-context@1` takes `speaker` and compiles the envoy's card (name, description
off the declaration) where a cast member's would be, through the `speakerName` /
`speakerCharacter` seam a side character already uses. A seated cast member's reference is
🚧 `seated-member:<castMemberId>` (⏳ `character:<cardId>` until S5); an envoy has no cast
member, so its `castMemberId` is null.

**Proves it:** SDK `envoys.test.ts`; the app's `envoyRoad.int.test.ts` (a guide session seats
the mascot, the reply runs as it end to end, the panel's deviation reaches the wire byte for
byte) and `envoySeatMigration.int.test.ts`.

---

## 1e. Who speaks — the turn order is state, written by events

**Nobody decides who speaks inside a reply** (PLAN-turn-order, built 2026-09-21→24; canon at
A9). A genre offers **turn order options**: pipelines registered on one core event, **Turn
order asked** (`core:event/turn-order-asked@1`, `coreEvents.turnOrderAsked`; programme 2.3,
owner 2026-11-18). An option runs on the session's event queue after the write that raised the
ask, **writes no message**, and writes the session's prepared turns with
`core:outlet/set-turn-order@1` into the session's stored turn order (`TurnOrderV1`, kept by the
host in the `turn_order` column of `sessions`, never in the annex; one writer,
`writeTurnOrder`; bookkeeping, so never recorded or taken back). An option's steps are **turn
pool** (who may be seated) → **turn orderer** (`turn-mentioned`: a mention moves a character
up) → one strategy step, the node `strategy` (a rule: `turn-round-robin`, `turn-user-split`,
`turn-random`, `turn-narrator`, `turn-scripted`) or the node `advise` (the **turn advise**
oracle, which asks a model) → the write. Each option pins its own strategy and keeps its own
pool and mention settings.

Everything else **reads** that state and never recomputes it:

- the `sessions:turnOrder` push (on write, and alongside `sessions:view`) feeds the composer's
  line and the turn picker; `who.next` and the previews read the stored head;
- **Continue** and the picker **fire a turn** (`sessions:fireTurn` → `fireTurnEntry`): the
  entry's subject is dispatched with its `ref` as the explicit pick, so the reply run is told
  its speaker and the placeholder is made for them; a person's entry is never fired;
- **auto-advance** is a core listener on `turn-order-changed` (never a pipeline): the genre
  field `autoAdvance` is an on / off switch (`AUTO_ADVANCE_FIELD`, a boolean every core genre
  declares), and `autoAdvanceRuns` says how far "on" runs: `next` (once per send) or `round`
  (continue while the event's cause is an automatic run's own — `runReply` → `runTurn` →
  `runSpec` forwards `auto`, so every write the run makes carries `cause.auto` — until a
  person's entry, an empty order or `MAX_AUTO_ADVANCE_PER_SEND`). Story declares
  `autoAdvanceRuns` as a field shown only while the switch is on (`showIf`); the other four pin
  `next`. Core supplies no default: a genre that never declared Auto-advance is off, and the
  session's owner is told (the turn line, `SessionDossierV1.turn.standstill`); one that
  declares the switch and states no extent fires nothing, and the owner is told that too. The
  package build and the install door warn the author, never refuse (`autoAdvanceWarnings`,
  carried by `genreWarnings`; the CLI's `W_AUTO_ADVANCE`);
- a run's own data events ride its tree on the **listener lane** (R65, `listenerLineage`):
  no depth, no descendant budget, their own echo cap, so a pipeline that answers its own write
  parks for the owner instead of looping.

🚧 **Options on Turn order asked** (turn controls, programme 2.3, owner 2026-11-18). Turn order
asked is an action, a declared root, carrying the session, flagged `EventDef.runsOne` — of the
registrations on it, exactly one runs: the session's choice, else the one marked default. A
genre registers **one registration per option, never one per event**:
`register(coreEvents.turnOrderAsked, doc, { label, when, default: true })`; the `label` names the
option, and the option's **causes** are its `when` — `{ on: 'event.asked', in: [...event ids] }`,
over the payload's `asked`. A session's choice is the column `sessions.turn_order_option`
(null = the default). Core raises the event after each event that can change whose turn it is
(the cause in the payload, `core:shape/turn-order-asked@1`,
`TurnOrderAskedPayload { sessionId, at, asked, cause? }`), and only where the session has a
registration on it.

Five builders make an option, one per core strategy, each
`(genre, { id, pool?, historyChannel?, scripts?, unprompted?, emptyCast?, sessionSettings?, version? })`
→ `SpecDocument`: `roundRobinTurnOrder`, `byUserTurnOrder`, `randomTurnOrder`,
`narratorTurnOrder` and `modelTurnOrder` (the strategy is `advise`, the oracle). The general
form is `turnOrderSpec({ …, strategy })`, whose `strategy` is a task pin or an oracle pin; a
plugin's own strategy is an option the same way. `sessionSettings: true` marks `pool` and
`mentioned` for session settings. `TurnOrderHandle` is
`{ genre, spec, build, options }` — `spec` and `build` are the default option's — and each
option is `{ spec, build, label, strategy, when, default? }`, the default first.

**A plugin's option on a genre it names** (TQ1, TQ2, TQ4, TQ5, TQ8, owner 2026-11-19; host: lane tq-2). `ExtensionDecl.turnOrderOptions: { genre: GenreDecl | string; option: RegistrationDecl }[]` adds an option to a genre the plugin does not own; the option is made with `register(coreEvents.turnOrderAsked, pipeline, { label })`, with no new builder. The manifest stores `turnOrderOptions: [{ genre: <id>, option }]`. `turnOrderOptionFindings` refuses, at build (inside `declarationFindings`, so `defineExtension` and the CLI) and again at the install door over the stored form: an option that does not register on Turn order asked; one that marks a `default` (the genre's own default stays its default); one with no label (the owner reads it, and no id is shown); one whose pipeline the package does not ship, or whose lock, if it names a genre, names another; one on the package's own genre (that is the genre's defaults); a step that uses a connection other than core's `core:oracle/turn-advise` (R53); a duplicate; and an unknown `core:` genre. Another package's genre that is not installed is accepted with no finding and is not a requirement. What the host does (`plugins/turnOrderOptions.ts`): both install doors judge the stored options with `turnOrderOptionFindings` before anything is written and refuse on its errors; the projection writes one `registrations` row per option at genre scope, origin `package:<pluginId>`, never default, while the plugin is installed and enabled, in a genre that is installed (core's, a package's, or one made on the pub); a named genre that is not installed lets the install succeed, warns the administrator, and offers the option once that genre arrives. Uninstalling or disabling the plugin sets each session's `sessions.turn_order_option` that holds one of its options to null through the column's one writer (`setTurnOrderOption`), tells an owner who is online (`session-updated` with the cause `system`, the settings form, the turn line), and removes the rows; the session runs the genre's default. With the plugin subsystem off, a disable takes effect at the next boot's projection. Re-enabling or reinstalling restores no choice; an administrator's preset rows that name the option stay and fall back to the default. The owner's Turn order list shows the genre's own options first under no heading, then each plugin's options in a group headed by the plugin's display name (one group per plugin, never its id), then the options made on the pub (an administrator's preset rows, and a genre made on the pub) under "Made on this pub"; the host reads who brought each option from the stored rows' origin (`turnOrderOptionBringerOf`). Conformance C42; `sdk-tests/turnOrderOptions.test.ts`.

```ts
turnOrderOptions: [
  { genre: 'acme.rp:genre/tavern', option: register(coreEvents.turnOrderAsked, byUser, { label: 'By player' }) },
],
```

**`event` in `when`.** A registration on an event reads that event's payload in its `when`,
under the reserved name `event`: `{ on: 'event.asked', in: [...] }` reads `asked` off Turn order
asked. The name exists only for event-family registrations: an action's or a routine's `when`
has no event to read, and `registrationFindings` warns (law `registration when`) when one
starts a path with `event.`. Everything else a `when` reads is the session's published values.

**Defaults and choices.** A preset marks its default with `change { default: true }`; core
stores the mark (`registrations.is_default`), and it replaces the earlier layers' mark
(`effectiveRegistrations`). `registrationFindings` refuses two defaults on such an event and
`default` on any other trigger, warns when none is marked, and warns (law `registration turn
order`) when a layer registers options on Turn order asked and a registration on another event
still runs a pipeline that writes the turn order — two writers of one order. `genreWarnings`
warns, never refuses, when a genre's defaults register nothing on Turn order asked;
conformance C41 holds a catalogue to one default per layer.

Core's five genres: **Story** offers *Round robin* (default, `core:spec/story-turn-order`),
*Round robin by user*, *Random*, *Narrator replies* and *Model decides who speaks* (the same id
with `-by-user`, `-random`, `-narrator`, `-model`), each on nine causes; **Chat**
(`core:spec/assistant-turn-order`) and **Guide** (`core:spec/guide-turn-order`) offer *Round
robin* on nine; the **Lair** (`core:spec/lair-turn-order`) offers *Narrator replies* on four;
the **Dungeon Crawler** (`core:spec/dungeon-crawler-turn-order`) offers *Round by round* (the
scripted strategy) on six. Scripted and Manual are not options of Story.

**With no option.** A genre that registers nothing on Turn order asked is playable: the ask is
not raised, no turn order is prepared, nothing starts by itself, and **Pick who speaks** and
**Continue** work. The session's owner is told on the turn line (`standstill` `no-turn-order`:
*This genre sets no turn order. Pick who speaks, or press Continue.*). The package build and the
install door warn the author (`genreWarnings`), never refuse.

A boot pass (`pipelines/boot/turnControlsPass.ts`) carries a session's old turn-order rebind,
`turnMode: model`, preset swap and stored Auto-advance string into the option column, a
`default` mark and the boolean; a session on an administrator's script on Scripted takes turns
in order (Round robin) and an upgrade note under Admin › History names it. A session the pass
cannot carry without changing how it reads is left and counted, and the host keeps reading its
old shape: an old Manual runs the default option with its Auto-advance read as off, and a stored
`off` · `next` · `round` reads as the switch and its extent.
`sdk-tests/turnOrderAsked.test.ts`; app `sessions/turnOrderAsked.int.test.ts`.

**Proves it:** `sessions.turnOrder.int.test.ts` and `turnOrder.write.int.test.ts` (the state
and its write rule), `fireTurn.int.test.ts` (firing, picks, the person rule),
`autoAdvance.int.test.ts` (on / off × next / round, the old stored strings, the cap), `turnAdvise.int.test.ts` (the model
path and rebinds), `lineage.test.ts` (the lane), `eventMapCheck.int.test.ts` (every loop has
a termination policy), `envoyRoad.int.test.ts`.

## 1f. Saving a person's message — the send is a pipeline too

🚧 **Owner ruling 2026-10-15: a person's message is always saved through the pipeline.** The
host never writes a person's message row itself.

```
Send ─► door (access · genre · persona · length · channel)
     ─► core:event/message-offered@1   (cause { kind: 'user' })
     ─► the bound spec ─► create-message@1 { role: 'user' }
     ─► message-created · message-completed (person's cause) ─► turn order ─► auto-advance
```

- **The door** stays core's: `sessionMessages:sendPersonaMessage` checks access, the genre's
  availability, persona ownership, `MAX_CHAT_MESSAGE_LENGTH`, `channelRefusal` and the tray ids'
  shape — then offers the message (`sessions/offerMessage.ts`) instead of inserting it.
  🚧 A send may name the seat it is written from (`seatRef`, the seat's participant reference
  `player-seat:<id>`; the composer's **Write as**, request `write-as`): then the seat decides the
  speaker and `personaId` is not read. One rule judges it at the door and again at the host,
  `maySpeakAsSeat` — the sender's own player seat in play in this session, a carded seat by
  `maySpeakAsCard`, a card-less one by `isOwnPlayerSeat`; anything else is refused in a sentence.
  Without `seatRef` the by-card send is unchanged.
- **The event** is an action and a declared root (like `message-respond`), payload
  `core:shape/message-offered@1` (`MessageOfferedPayload`: `person` `user:<id>`, `speaker`
  🚧 `seated-member:<id>` | ⏳ `character:<id>` | `player-seat:<id>` | null, canonical `channel`,
  `text`, `trayItemIds`, `replyTo?`), heard on `core:inlet/message-offered@1`, which publishes it port by port. Every
  genre has it, listed in `events` or not (`genreHasEvent`) — so no genre declaration moved.
- **The default save** is `core:spec/save-message` (`SAVE_MESSAGE_SPEC_ID`): no lock, every genre
  (the built-ins' footing), one `create-message@1` wired from the inlet with `role: 'user'` and
  `trayItems`; the saved row carries 🚧 `castMemberId` (the speaker's cast member). The host commit holds a person's row to the run's own person on a root run — their
  persona (`personaId`), any of their own card-less seats in play (stamped `player-seat:<id>`;
  `maySpeakAsSeat`) or themselves — commits the tray in one transaction with the row (`commitTraySend`), and fires the
  row's `message-completed` under `{ kind: 'user' }`, so turn order and auto-advance are unchanged.
- **The genre's defaults register it.** Every core genre's defaults hold
  `register(coreEvents.messageOffered, saveMessageSpec())`; a genre that wants to refuse, rewrite
  or route a message registers its own spec there instead, and a preset may change or replace it
  like any registration (2026-10-20). ⏳ A preset still declared with `bindings` gets
  `{ spec: 'core:spec/save-message' }` on `message-offered` written in when it binds nothing
  there, and the app writes the same into older rows at boot (`backfillDefaultSave`); a session
  on no preset falls to it as the event's one default (`defaultEventSpec`).
- **The answer, and never losing text.** The dispatch is waited on (the save calls no model):
  `{ accepted: true, runId, sessionMessage }` — the row, linked to its run through
  `pipeline_run_artifacts` — or `{ refused: sentence }` for a door refusal, a genre spec's halt,
  a spec error, nothing bound or a save past 8 s (stopped, then checked once so a late row is never
  refused). The composer holds the sent text (`pendingSend.ts`) until the row lands — on the
  answer or the push — and gives it back on a refusal, an error or 10 s of silence, saying the
  sentence once; the server's kept draft is cleared only when the row lands.
- **Verbs** read the row as before: swipe and retry stay off for `role: 'user'` rows, a retake's
  yield never holds one (`turnYield`), edit is unchanged.

**Proves it:** `sdk-tests/messageOffered.test.ts` (the event, the inlet, `preset()`'s default, a
genre's own save winning, the spec), the app's `src/lib/server/sessions/offerMessage.int.test.ts`
(row and run, refusals keep the text, attachments, one `message-completed`, auto-advance, a
Dungeon Crawler round, a send from a chosen seat), `sockets/sessions.writeAsSeat.int.test.ts` (each
refusal at the door), `pendingSend.test.ts` (the draft's life).

---

## 1g. Rulesets (2026-10-16)

🚧 The words are NOMENCLATURE §24's _Rulesets vocabulary_ (all provisional until 0.7). The
contract below is published; the app binds the handler (`src/lib/server/rulesets/`).

- **One handler, run by core.** A ruleset's mechanics are resolved by one premade task, 🚧
  `core:task/ruleset-resolve@1`, which the app binds like any other task. Core runs it; core never
  reimplements it, and no app path keys on a particular ruleset's id.
- **The two-call contract.** A genre's spec places the handler at two moments, chosen by its
  `mode` in-port:
  - **`resolve`** (read) — before the model is called. In: `scope` (the session — its ruleset,
    setting values and, when `owners` names none, its owners), `owners`, `rigour`, `actions`. Out:
    `blocks` (labelled variables `voice`, `sheet`, `pieces`, `ties`, `custom`) and `facts` (what a
    step may need: targets, what is equipped, what is allowed). No dice.
  - **`apply`** (write) — after the model has proposed. In: the same, plus `deltas` and optionally
    `elapsed`. Out: `outcomes` (rolls, degrees, totals, each with its origins), `explain` (for the
    receipt and the table channel, never a prompt) and `rejected` (refused deltas — the app turns
    them into pending proposals, never silent corrections). Dice are seeded from the run, so a
    retake with the same seed replays them.
  - **`advance`** — an `apply` with no deltas and an `elapsed` amount (a rest, a journey, a scene
    break).
  A ruleset never adds a model call.
- **A fixed phase order inside it.** Base values → piece effects → derived values → bridges →
  prose render, in one pass. A ruleset plugs scripts into declared points of that order
  (`effects`, `derived`, `pre-roll`, `post-roll`, `render`); it never reorders it.
- **Blocks are budgeted by `core:task/context-budget@1`.** Its optional `blocks` in-port takes the
  handler's labelled blocks — each `{ key, text, tokens, priority, depth, min, max, depths }` —
  and its `fittedBlocks` out-port returns them at the depth each landed on. The rule is **degrade
  depth before dropping** (full → summary → index; drop only at the shallowest depth, never below
  `min`). The blocks reach a prompt only as template variables named by an explicit spec step — no
  host folding (the "no magic in core" rule). `voice` and `sheet` sit first for prefix caching;
  **`outcomes` sits after the history** (`{{outcomes}}`, post-history).
- **The model proposes, the handler computes.** Valid changes are wired by the spec into
  `core:task/set-state@1`; refused ones become proposals for review.
- **Ruleset settings travel with the session.** `SessionV1.rulesetSettings`
  (`SessionRulesetSettingsV1 { rulesetId, values }`) carries the values a session chose; the host
  stores only those and `rulesetSettingValues` resolves the rest from the defaults.
- **Entry types derive from rulesets.** Each entryable repertoire yields a derived entry type,
  `<creator>:entry/<ruleset>.<repertoire>@1`, whose fields are the piece shape plus core's
  universal entry parts (`deriveRulesetEntryTypes`; core-catalog's `deriveEntryTypes` for a plugin
  ruleset at load). Core and rulesets are the authors of entry types; a hand-written plugin type is
  still refused.
- **Primers** (`definePrimer`, `core:primer/<name>@1`) are applied once at lorebook creation:
  their entries, places with exits, cast with sheets, relationships, calendar, clock and leads,
  plus — in `derived` compendium mode — every compendium row (`primerDerivedEntries`, each stamped
  `derivedFrom`). A primer names its ruleset; a ruleset names no primer (the back-reference was
  cut 2026-10-17).
- **Compendium rows are nested** (2026-10-17). A row is `{ id, version, source?, lang?, piece }`
  (`CompendiumRow`): the bookkeeping beside, the piece's fields inside `piece`, so a piece field
  may be called `source` (Vis Itineris's features). The host's one row lookup reads `row.piece`;
  a flat row is refused (`[bad-row]`).
- **Universal piece parts.** Every piece has `name`, `description`, `prose?`, `traits`, 🚧
  `equipped?` (worn, wielded, readied — what `on: equip` and passive gear read) and 🚧
  `duration?` (`PieceDuration { units, value?, expiry?, startedAt?, spent? }` — how long the piece
  lasts **on its holder**; units `round` · `minute` · `hour` · `day` · `turn` · `scene` ·
  `until-removed`). A unit the ruleset's time cannot count is refused at the write
  (`checkPiece`'s `timeUnit`, `pieceDurationProblem`): rounds need a round-keeping ruleset, clock
  units need a clock. A mechanic never says a duration of its own.
- **Mechanics** are `modify` · `set` (the owning ruleset's own stats) · `adjustDegree` · `rider`,
  firing `on` an event (`elapsed` with `every`, `at` with a story date) and holding under a
  `predicate`. `bestow`, `situational` and `promptPolicy` were cut 2026-10-17 (validated, never
  read). 🚧 **A piece used** (2026-10-18, owner ruling ★4: the handler executes a piece's effects —
  the model proposes `hit`/`use`, never a hand-written `spend hp`) adds five verbs that fire only
  `on: 'hit' | 'use'`: `rollWith` (the check rolls with the highest of `from` instead of its
  `base` — a finesse blade), `harm` / `heal` (roll the dice the piece field `dice` holds —
  `{ dice, die }`, `{ formula }` or `'2d4+2'` — add `plus` — `'check'`, the modifier the hit
  rolled with, or the highest of some selectors — and, for harm, the `tally` modifies; a critical
  doubles the dice), `cure` (pieces carrying one of `traits` leave, and none lands for the rest of
  the moment) and `consume` (one use spent, landed or not: `uses`, else the stack's `count`, the
  last leaves). The host:
  - takes a delta's 🚧 **`aimedAt`** (an owner's key, reference or name) as who it lands on: harm
    off the target's `stat` (never below 0), heal and cure on the target else the holder (heal
    never past the stat's `max`); a target that is no owner is **told**, never written; with no
    target a harm is only the roll line;
  - lands harm, heal and cure on a partial success or better, or when the check was against
    nothing; a **`use` naming no check** is an unchecked use — no die thrown, the effects land;
  - runs `harm`/`heal` only where dice count (`mechanics` and up); `cure` and `consume` at every
    rigour;
  - reads, within one moment, what its own earlier changes left (a second blow, drink or cast
    reads the value the first left; a stack spent out refuses the next use, in words);
  - says each on the outcomes in words, with an **`explainKey`** naming the explain line its
    roll is on, so a table line can show how it was rolled.
  A bridge never says one of them (`bridge-piece-verb`: it has no piece).
- **Selector families.** A dotted selector's parents cover it (`attack` → `attack.melee`), and a
  check may declare the generic check it counts `within` (`skill.stealth` within `check`). A
  `modify` / `adjustDegree` / `rider` may target a family; `set` may not. The host folds onto a
  check every modify on `rulesetSelectorFamily(ruleset, selector)` — one function for the engine
  and the authoring check. A `tally` selector (`damage`) collects modifies and is never rolled.
- **Who reads a repertoire.** `earshot` (`all` · `holder`, the slot word) and a separate
  `gmOnly` replace `audience` (2026-10-17).
- 🚧 **A derived value on the sheet** (2026-10-18): a `derived` selector may say `onSheet: true`
  and a `label`; the handler's `sheet` block lists its number beside the stats at `mechanics` and
  up (Vis Itineris: _Armour class_, and _Spell points at most_ where the derive script reports it).
  Worked out, never stored.
- 🚧 **A compendium row is looked up in the repertoire its field holds** (2026-10-18): row ids are
  unique within a repertoire only (Vis Itineris's spell _Shield_ and armour _Shield_). The host's
  readers — the handler's owner views, a held piece's props, the wire's `resolved` reading — pass
  the field's repertoire (`config.repertoire`), falling back to every repertoire for a piece kept
  where none is named.
- 🚧 **A repertoire the session does not play, kept in words** (2026-10-18, owner ruling ★10): a
  change naming a repertoire the session's ruleset lacks lands on the owner's field that holds it
  under another ruleset as a **word item** — `Mace — A heavy flanged club.`, the piece's name and
  description, a library row by its words, never its numbers (a list that lost its repertoire
  holds words and lore references, the SDK's list law); `remove`/`spend` take it away by name. A
  session at `prose` reads its ledger in words too: the ledger response says `words: true`, and a
  number's line is `Health falls`, never `Health 10 → 8`.
- **Bridges are registered.** A foreign field's additive effects (`modify`, `adjustDegree`,
  `rider` — never `set`; no `listing`/`seam`) are declared with `defineBridge` and registered
  where the field is (`registerBridge`); the handler applies `bridgesFor(session ruleset)` after
  the ruleset's own effects.
- **Conversions** are `{ from, to, idMap }`; what no row maps is carried as prose by the host and
  reviewed, never declared.
- **A genre's rulesets**: `{ only: [...] }` (was `strict`, renamed 2026-10-17 — in the interface
  _strict_ is rigour) or `{ recommended: [...], default }`.
- **Upgrades** (`rulesetUpgradeFindings`) refuse a dropped stat, repertoire or field, and — since
  2026-10-17 — a field whose field type changes (`changed-field-type`) or that becomes required
  with no default (`newly-required`).
- **Ruleset-owned slots.** A slot a ruleset lists under its `stats` is owned by it (2026-10-17:
  derived, `slotRulesetOwners`; a stat entry marked `borrowed: true` — core's health, level,
  class, mood — is not owned; `rulesetOwned` may still be spelled) and is pickable only in that
  ruleset's sessions (`slotPickableIn`, passed the declaration with its `id`). The host applies the same gate to a genre's **baseline** — its sheets and
  loose slots — not only to picks, and a piece slot whose `config.repertoire` names a ruleset the
  session does not play keeps the slot but loses the repertoire (words only; it degrades, never
  drops).
- **The session's ruleset is a turn's input** (2026-10-17). The turn inlet carries
  `ruleset: { id, rigour }` beside `channel`, always supplied, so a spec branches on it instead of
  assuming the genre's recommended ruleset.
- **Whose eyes.** `viewer` on the handler (a participant reference, or `gm`) decides what a
  repertoire's `earshot` (`all` · `holder`) and `gmOnly` let into `blocks`. Unwired: everyone's
  view, which carries nothing marked for a holder or the GM.
- **Vis Itineris's `casting` setting** (`slots` · `points`; _Classic_ is `slots`): spell points
  are our own rule. Under `points` the host, on a spell's `spend`, spends the spell's `level` from
  `core:slot/itineris-spell-points@1` (a cantrip nothing; refused when too few remain — a second
  cast in one moment reads what the first left) instead of a `spell-slots` piece's `used`, and on
  a long rest (an advance of eight hours or more) restores the pool to 🚧 the derive script's
  `spell-points-max` (by class and level, reported only at a points table — 2026-10-18), else a
  script's `spellPoints`, else the slot's per-owner `max`. Under `slots`, nothing changes. The
  Dungeon Crawler honours it (2026-10-18, ★7): its sheet fills the pool, its books spend the spell,
  its Rest refills it.
- 🚧 **The turn inlet's `ruleset` carries `settings`** (2026-10-18): `{ id, rigour, settings }`,
  every setting of the session's ruleset at its value or default — on a turn and on an action's
  run alike — so a genre's script reads a choice (`casting`, `dying`) without a handler call.
- **Locking a stat.** `set-stat-config@1`'s `config.lock` — `none` · `people` · `all` — is the one
  universal lock: the host refuses a hand edit on `people`, every write on `all`, with its own
  sentence; `SessionStateOwnerV1.editable` and the config reach widgets, which draw a locked slot
  without edit controls.
- 🚧 **Who changes what by hand** (2026-11-05): every hand edit is judged by the SDK's pure
  `sheetLatitudeAllows` (sheet latitude and item moves per role, `changedBy`, the lock, earshot);
  the host's one decider (`state/handEdits.ts`) quotes `HAND_EDIT_SENTENCES`, the default sentence
  per cause, and sends each refused slot's sentence as `SessionStateOwnerV1.handLocked`.
- 🚧 **A template-like name in a ruleset warns** (G7, 2026-11-18): an `options.fields` field keyed
  `template`, `templates` or `variables`, whatever its reach, is accepted, and
  `rulesetDocumentWarnings` (and `rulesetWarnings`) names it with its own sentence — a ruleset's
  option is a rules choice and never picks a template, so rename it — never `rulesetDocumentFindings`.
  The CLI prints it once as `W_TEMPLATE_EXPOSED` beside `E_RULESET_DOCUMENT`, and the app's install
  report carries it (`plugins/pluginRulesets.ts`). A ruleset's option is a rules choice: the app
  draws each enum option on _Rules options_ whatever its reach, and its value lays conventions,
  never a template, so nothing else changes there.

## 1h. Personal channel lanes and faces (2026-10-17)

- **Lanes by person, on the server.** A channel declared `lanes: 'personal'` (`ChannelDecl`) has one
  lane per person, which **core** allocates and files in the session's lane register
  (`channel_lanes`) on the first `core:query/channel-lane@1` for `{ channel, person }` or the first
  send; the host sends a lane's rows only to its person and the session's owner — history,
  pushes and the layout alike. A `shared` channel (the default) keeps the genre's own lanes and
  every member reads them all. A genre's user→lane map in its annex and a Messages copy's
  `channelLaneFrom` display claim are retired: the copy says `channelLane: 'mine'` and the host
  resolves the viewer's lane (`SessionV1.channels[].mine`). The register is the only record of
  whose lane is whose: the host reads no annex map for it, so a lane only a map names is nobody's
  and its person gets a fresh lane on their next send. An envoy's line on a person's own lane is
  theirs to rerun (swipe, retry, extend); editing, hiding and deleting it stay the owner's.
- **The table channel.** A channel declared `table: true` (`TABLE_CHANNEL_DECL`, slug
  `TABLE_CHANNEL`) is the session's table, where a ruleset's outcomes and a widget's `say` line are
  written; the host finds it with `tableChannelOf(shape)` and keeps no slug of its own. One per
  shape, `voice: 'none'`; `assertChannelDecls` refuses two, or a voiced one. ⏳ An unmarked `table`
  folio with voice `none` still counts.
- **Attention is the host's to derive.** `SessionV1.channels[]` carries, per lane the viewer may
  read, `waitingOnYou` (their turn, a question asked them) and `unseen` (lines since they last
  read it); widgets and the panel tabs draw dots from it and never recompute who speaks.
- **An owner's face.** `SessionStateOwnerV1.face` is the one picture every widget draws for an
  owner — a cast member's card art, a player seat's seat portrait
  (`session_personas.portrait_media_id`). `set-owner-face` (a core widget request) sets a seat's or
  member's by media ref; the request names its owner with `OwnerRefV1`, the one owner shape every
  owner-naming request uses. `show-hidden-stats` (core's, 🚧) switches the viewer showing the hidden
  stats of an AI character seat they seated; `SessionStateOwnerV1.showingHiddenStats` says
  whether it is on, and is present only on such a seat.

---

## 1i. Registrations — how a pipeline is mounted (2026-10-20)

A pipeline says what happens; a **registration** says when (PLAN-layering, rulings R1–R48). It
replaces four things a host used to keep: the inlet lock (`.inlet(k, node, { genre, event })`),
the pipeline binding (`pipeline_bindings`, session → preset → pub → companion rule), the named
pipeline configuration (`pipeline_configs` and the session's Configuration pick) and the genre's
background tasks (`TaskDecl`, `resolve-tasks@1`). Each is ⏳ read where old data still holds it
and written nowhere.

- **Three triggers, one door.** `register(trigger, pipeline, opts)` — an event (`coreEvents.…`),
  an action handle (`spec.actions.<key>`) or a cadence (`everyNTurns({ n: 5 })`). The key is
  derived (`message-respond→story-respond`); `opts` carry `when`, `values`, `order` and, for a
  routine, `mode`, `allowStacking`, `caps`. Every origin — a package build, an install, the preset
  editor, a session's settings, a future tool — calls ONE door: the SDK's `registrationFindings`
  (fit, cadence options, routine fields, values that never name a connection, exposed plumbing,
  duplicates warn, emitted-event cycles refuse), wrapped by the app's `registrationDoor`
  (`registrations/door.ts`) with the host's facts: published documents, the system cron caps,
  the story clock, the registering genre's envoys.
- **Layers.** `GenreDecl.defaults` (stated with `withGenreDefaults`, because pipelines import the
  genre) holds the genre's registrations and setting values, and its default preset is the one
  marked `default: true`. A preset is ONE set of changes on them (`register` · `drop` · `change`,
  `settings` as `SettingValue`s, `requires` with version ranges) — never on another preset. A
  session adds rows (switch an action or routine off, a mode, a `when`, cadence options).
  `effectiveRegistrations(genreDefaults, presetChanges, sessionRows)` is the one merge; the app
  stores every layer as `registrations` rows (scope `genre` · `preset` · `session`, origin, key,
  trigger, spec slug, values, mode, state) and projects core's and packages' declarations into
  them at boot (`registrations/project.ts`).
  A plugin's turn order options (`ExtensionDecl.turnOrderOptions`, §1e) are genre-scope rows
  of origin `package:<pluginId>` on a genre the plugin names, judged by the one door
  (`registrationFindings`) inside `turnOrderOptionFindings` and projected while the plugin is
  enabled (`plugins/turnOrderOptions.ts`).
- 🚧 **A registration that says the genre has a host feature (CF1, CF8).** The host calls such
  a feature only where the session's effective registrations hold its registration, found by
  what it does, never by a spec id typed in core: the summarizers (`registrations/summaryRegistration.ts`);
  the automatic read aloud, an `action` registration on `core:spec/speak-message#read-aloud-on-settle`
  (`form` venue, audience nobody; `registrations/readAloudRegistration.ts`, checked in
  `speech/onMessageSettled.ts` before the line is marked) together with the *Read aloud* verb's;
  and the open scene's per-line cast refresh (`followOpenSceneCast`, `scenes/boundaryWatcher.ts`),
  which runs where any layer registers `core:spec/scene-boundaries` or `core:spec/scene-summaries`
  whatever its mode (Scene keeping, `sessionSceneContext().sceneKeeping`); the *End scene here*
  binding runs wherever scenes are placed. No new SDK mechanism: the presence check reads the
  resolution the path already makes.
- **Fit (R4) is derived.** `entitiesRead(pipeline)` walks the inlet ports a pipeline's steps
  read; each event declares what it `carries`, an action carries `ACTION_CARRIES`, a cadence its
  moment's entities. `fitOf(pipeline, trigger)` answers in words. The host re-checks every
  registration naming a changed thing on install, update and publish (`registrations/fit.ts`);
  a broken one is set aside and the layer under it answers, with a notice.
- **Values, one cascade (R38).** A step's values: the pipeline's declared defaults (`.defaults()`)
  < the genre's defaults (and an administrator's saves on the pipeline page, kept as `admin:<key>`
  change rows) < the preset's changes < the session (what is exposed). Stored by registration,
  so two pipelines' `mode` never collide, and a dropped pipeline's session values stay dormant.
  The receipt's `configLayers` name `session` · `preset` · `genre` · `defaults` · `author`
  (⏳ `config` reads as `preset`). A session's step values live on its registration rows
  (2026-11-16): the app's settings form and Pipelines card write there, and a boot pass folds
  ⏳ older session-scope `pipeline_node_overrides` rows in (one it cannot move stays, read under
  the registration values).
- **Exposure (R1, R32, A10).** `FieldDecl.reach` (`admin` · `owner`), `fixedAtStart`, and each
  layer's `setting(value, { lock, askAtStart })`. Model plumbing never reaches an owner:
  `genre()`, `describe*Definition` and the door refuse a connection, sampling, loadout or prompt
  exposed to one. A **context or variable template** exposed to an owner (G7, 2026-11-16) is
  **ignored with a warning**, never refused: the declaration stays in the built document (hashes do
  not move), the setting stays administrator-only, and `templateExposureWarnings` names it —
  recorded on a definition at define time (`definitionFindings`) and said by the door's
  `validate()` as a warning (`exposed template`). A schema in a `template` or `variables` slot is
  matched by slot kind (any key); a genre's or ruleset's field, which has no slot, is matched by
  key (`isTemplateSetting`: `template`, `templates`, `variables`, not sourced from a connection).
  A genre or ruleset says nothing at define time; its warnings are `genreWarnings` (2026-11-18:
  a genre field's reach defaults to `owner`, so an unmarked one warns too; carried by
  `declarationFindings().warnings`; its remedy is `reach: 'admin'`, since dropping the reach leaves
  the default) and `rulesetDocumentWarnings` (§1g). The CLI prints each as
  `W_TEMPLATE_EXPOSED`; the app's install report carries both, and core's genre settings
  cascade (`sessions/exposure.ts` `resolveGenreSettings`) gives such a genre field `admin` reach
  by the same `isTemplateSetting`, so a session's owner never sees it.
  **Cannot be closed:** a plain `string` in a `parameters` slot on a step that calls no model.
  Conformance C36 counts only errors, so a template exposure is not a failure there. The app derives the session's settings
  form from what is registered (`sessions/settingsForm.ts`, `sessions:settingsForm` /
  `sessions:updateSetting`), and the start form's asks from the preset (`PresetRow.asks`).
- 🚧 **A prompt filed under a pipeline (PR3, 2026-11-18).** A prompt row is offered by the steps
  whose pool it is in; `pipeline_prompts.created_for_spec_id` files it under one pipeline, whose
  steps then offer it to the session's owner while every other pipeline stops offering it (null:
  administrators only — `promptsOffered`, `entities/prompts.ts`). A package says it with
  `PromptDecl.forPipeline` (a versionless spec id): `promptFindings` refuses one in the package's
  own namespace that the package does not declare and accepts another package's (never a
  requirement); the app resolves it to the local spec id in `writeTemplateSeed`
  (`boot/registrySync.ts`) on every sync, null when that pipeline is not installed. Core's own rows
  are filed by `boot/seedPrompts.ts` (`CorePromptSeed.createdForSpec`) every boot. A shipped row's
  pipeline is its source's; an administrator files the pub's own prompts (a copy, or one made in
  Admin › Prompts) through `pipelines:libraryUpdatePrompt` / `libraryClonePrompt`
  (`createdForSpecId`), refused for a pipeline with no step on the prompt's pool.
- **Routines.** A routine starts through `core:inlet/routine@1` (`session`, `routine`, `cause`,
  `ruleset`). The host emits the session moments `turn-ended`, `round-ended`, `scene-opened`,
  `scene-closed` and `story-clock-moved` (off the ledger), evaluates each routine's cadence only
  at the moments it wakes on (`cadenceDue`; a plugin's in the sandbox through
  `core:script:cadence/due@1`), and queues firings per session behind every action and event
  run (`pipelines/routines/`). A routine never wakes itself, and what it writes wakes other routines one level deep only, so a chain cannot run away; Allow stacking off
  refuses a firing while one waits; real-time routines pause on the idle timeout and the
  runs-in-a-row cap (system ≥ user ≥ routine) and after a restart until an interaction (R21).
  Runs record `pipeline_runs.trigger_family`, and the model queue serves interactive work, then
  events, then routines (A13). A routine acts as the session's owner (A14).
  Each story channel (`lore: 'story'`) keeps its own turns and rounds, and `round-ended` names its `lane`; `session.round` stays `main`'s and `session.rounds.<channel>` (`sessionOf(genre).rounds('<channel>')`) reads another story channel's round by name — absent for a channel that is not one.
  🚧 The scenes routine (`core:spec/scene-boundaries`) walks each story lane with that lane's own rounds, and each `SceneBoundary` names its `channel`; `propose-scene-cue@1` with no `channel` places the cue on the lane the line `at` is on. An opening scene (`scenes.first`), a time action's marker and the judged scene check stay on `main`; one place key serves the session, so a place change can begin a scene on every story lane. The round tick (`core:spec/round-tick`) moves the clock only when `main`'s round ends (`when: { on: 'event.lane', equals: 'main' }`, CP9); a genre's own routine or event on another channel may still move the clock.
  🚧 The scene summaries routine (`core:spec/scene-summaries`, `sceneSummariesSpec`, registered on
  `everyNRounds({ n: 2 })`, `minAge: 0`) names the one scene due a summary with the query
  `core:query/scene-summary-due@1` (a scene on `main` that ended `depth` rounds ago, default 6,
  and that nobody has decided about) and hands it to `core:outlet/summarize-finished-scene@1`, which
  starts the genre's own summarizer detached as a routine-family run. Under Full the result is saved
  with `summary_origin = 'routine'` and never settles; under Review it waits as a person's would.
  A step's `expose.purpose` is allowed on any step of a pipeline that calls no model at all, and
  only on a model call in one that does (checked in `build()` and by `validate()`).
- 🚧 **A routine-log line in the Runs widget: `SessionRunV1.routineKind` (RGN9, 2026-11-20).** A
  routine's skip, pause or note is stored as a halted routine run with no steps; the host answers it
  in `session-runs` with `routineKind` `skipped` · `paused` · `remarked` (the same words as
  `RoutineLogEntryV1.kind`) and its sentence in `haltReason`. Absent on a run, a routine's included.
  The widget reads such a row with the routine log's words (`routineLogOutcomeWords`,
  `@serene-pub/core-catalog/session-runs`), never as Stopped, with no steps and no duration.
- 🚧 **Writes in order across runs: `RunOptions.writeAfter` (2026-11-20).** The host hands a run
  promises; every write-class outlet of that run (`effects: 'write'`) waits, before it starts,
  until all have settled, resolved or rejected (an earlier run's failure is its own). Reads, prompts
  and model calls do not wait, and the wait is not execution: no timeout clock runs on it. Absent or
  empty, nothing changes. For a routine group run *Side by side*, the host starts every member at
  once and gives each the earlier members' "finished or parked" promises, so writes land in
  declared order while model calls overlap. Limits:
  - **Reads are not ordered.** Only write-class outlets wait, so a routine that reads what an
    earlier member writes needs *One after another*.
  - **A parked run releases the gate.** The host settles a member's promise when it parks at
    review, so a later member's writes land before the parked one's.
  - **A Stop takes effect when the gate opens.** The wait does not watch `cancelSignal`; a run
    stopped while waiting ends cancelled once released, with no write.
  - **A detached child run escapes the gate.** `core:outlet/summarize-finished-scene@1` is
    `effects: 'write'`, so the outlet itself waits at the gate; its host half
    (`startRoutineSceneSummary`, the app's `sockets/scenes.ts`) is to start the genre's summarizer
    as a run of its own root and return at once. That run carries no `writeAfter`, and the
    member's promise settles when the member's run finishes, before the summary is written; so a
    later member's writes do not wait for the summary.
  - A step that applies state itself
    (`core:task/set-state@1`) is not put in order side by side; two routines that both change
    state belong in a group that runs one after another.
- 🚧 **Routine groups (2026-11-20).** Routines that share one cadence, one `when`, one stacking
  switch and one run limit (owner RG1, RG2, RG3, RN1). `routineGroup(cadence, { key, label?, when?,
  allowStacking?, caps?, run? })` declares one (`key` a slug; `run` is `'sequential'`, the default,
  or `'parallel'`); `register(group, pipeline, opts)` makes a member: it keeps `order`, `mode`,
  `values`, `minAge` and `label`, its trigger is the routine group's cadence and its key is the one
  the cadence alone derives, so every stored key stays. `RegistrationDecl.group` holds the routine
  group's key and is absent on a routine with none. A genre states them in
  `GenreDefaults.groups`; a preset in `groups`, `changeGroups` (a `RoutineGroupChange` per key) and
  `change: [{ of, group }]`. `effectiveRoutineGroups(genreGroups, presetChanges, sessionChanges)`
  sits beside `effectiveRegistrations` and layers the same way. The host's obligations: call
  `routineGroupFindings(effective registrations, effective routine groups, ctx)` in its whole-list
  pass beside `registrationFindings` (which stays per registration). It emits ten laws: the five
  routine group laws (`routine group`, `routine group duplicate`, `routine group member`,
  `routine group unknown`, `routine group empty`) and, for a group's own fields, the reused `cadence options`,
  `cadence clock`, `registration caps`, `registration when` and `registration label`; a host that
  filters findings by law must admit all ten. Fire a routine group as one
  unit on the routine group's cadence (a member a preset places keeps its own trigger, and the
  routine group's cadence governs); keep one cadence counter and one run limit per routine group
  (RG2, so `caps` is valid on any cadence); read a routine with no `group` as a routine group of
  one. An older host that ignores `groups` runs each member as a routine of its own on the trigger
  it carries. `run: 'parallel'` and write order: see `RunOptions.writeAfter` above.
- **Conformance.** C35 (every shipped registration fits), C36 (no plumbing reaches a member) and
  C37 (every preset is one level on one genre, one default per genre) judge a host's
  `shipped()` catalogue — pass its `pipelines` too, or C35 and half of C36 say what went
  unjudged.

---

## 1j. Lair rewrite primitives — typed entry fields, roll forms, owner-only channels (2026-10-21)

🚧 Declared in the SDK (Lair rewrite L1, D1–D3, D5–D6); the host half is the app's.

- **Typed entry fields.** `core:outlet/create-lore-entry@1` gained a `fields` in-port (`S.json`,
  the entry type's typed fields, its title-role `name` field excepted — that is the `name` port),
  reviewable at the gate. 🚧 `core:outlet/update-lore-entry@1` is new: `entry` (an id, a write
  result, or a name in the session's lorebook — `link-lore-entries@1`'s `to` rule), optional
  `name` · `content` · `fields`, the last a **patch** (named keys laid over the stored ones, `null`
  clears); it causes no event yet. The host holds both `fields` to the entry's type with
  `fieldsFindings(type, fields, { partial })` — the bare `entryType` id resolves — at the review
  gate and the commit, refusing a misfit with the field named, never trimming it. A pipeline asks
  for them with `jsonSchemaOf(type)` into `generate-json@1`'s `schema` (strict: every property
  required, `additionalProperties: false` — what the grammar compiler accepts) and may check the
  answer with `validateAgainst(type, answer)`.
- **The roll form and the dice block.** `MessageBlock` gained `roll` (a form: `fn`/`action` and
  `FormBlockFields`, plus `stat`, `stats?`, `bands`, `band?`, `by?`) and `dice` (a result: `stat`,
  `rolled`, `faces?`, `against?`, `outcome`, `five?`, `explain?`, `by?`). `formBlocksOf`,
  `assignBlockIds`, `assignBlockHead`, `stampBlockActions` and the effects line treat a roll as a
  form; `formAnswerSchema(roll)` is `{ check, stat, band }`, and `formFireOf` fires
  `{ check, stat, band, target? }` with the target read off the stored block. A host's own
  per-kind code must learn `roll` too (the answered stamp, the fire's value check). Bands come from
  the ruleset (`RulesetProps.difficultyBands`, `rollBlockBands`, `defaultDifficultyBand`).
- **Owner-only channels.** `ChannelDecl.audience: 'owner'` (default `all`; `channelAudience(shape,
  channel)` is the one reader) — the host sends the channel's rows and pushes to the session's
  owner only, refuses another member's send to it and leaves it out of their composer switch.
  Pipelines read and write it as before. `main` is never owner-only; an owner-only channel has no
  personal lanes.

---

## 1k. Character profile and cast members (2026-11-06)

🚧 Declared in the SDK (lane cv-sdk); the host half is the app's.

- **The character profile.** `CharacterProfileV1` and `CHARACTER_PROFILE_FIELDS` (17 fields)
  mirror the app's `shared/characters/profile.ts` field for field. Greetings are one list
  (`{ text, groupOnly? }[]`: the opener, the alternates, the group-only ones marked); creator
  notes are `{ text, lang?, variants }`; `summary` is a separate optional one-liner.
- **`CastMemberV1`.** `{ castMemberId, cardId, cardVersion, cardless, behindCard, follows,
  profile }` — `profile` is as the session reads it, followed fields already filled from the card.
- **`core:query/cast-member@1`.** In: `scope`, `member` (`seated-member:<id>`, `player-seat:<id>`
  or a cast member id); out `main` = `CastMemberV1`. An unknown form, a seat with no cast member
  or a member the session doesn't read is refused with a sentence. The host reads through the
  session's reading (the app's `membersAsRead`).
- **`core:outlet/update-cast-member@1`.** In: `member`, `changes` (`{ [profile field]: value |
  { follow: true } }`, review on `changes`); out `main`, `castVersionId`. One story write through
  the app's one writer `writeCastVersion`, anchored to the turn (Back takes it with the turn),
  coalescing a second change in the same turn and moment. The genre's `writes.lore` and the lore
  write mode decide where: the book's line, or under Review / Off the session's overlay row. A
  genre must wire it (no core genre or spec does); it causes no event yet.
  `changes` may also carry `nodeState` (`CAST_STATE_WORDS`) and `nodeVisibility`
  (`normal` / `legendary` / `hidden`), checked against those words and dated and anchored like
  the profile fields; the checker is the app's.
- **`update-character@1`** takes the profile names (`name`, `description`, `personality`,
  `scenario`, `greetings`, `exampleDialogues`) and writes the card's current version;
  `first_mes` / `mes_example` are removed, not aliased (owner 2026-11-05).
- **Card actions on a cast member** (🚧 2026-11-08). `core:inlet/card-action@1` has a
  `castMemberId` port beside `characterId`; on a member's run `characterId` is null, on a card's
  run `castMemberId` is. `attach-sprite` / `offer-media` then write to the member's own sprite
  sets / gallery (a wired `characterId` must be empty); `sprites-attached` / `media-offered`
  carry `castMemberId`, and `characterId` is null.
- **`character-images`** takes `castMemberId` for a card-less member (exactly one of it and
  `characterId`).
- **`SessionCastV1`.** `character` is card-shaped but has no `id` or `userId` for a card-less
  seat; read `ref` and `castMemberId`. `seatedByUserId` is the person who seated it and acts for
  it. `currentCastMemberId` is the member speaking a card-less seat's turn, from the scope; set
  only when `currentCharacterId` is null.
- `library-characters` leaves out a provided book's carrier cards; read a member's `cardId`
  through `core:query/cast-member@1` and write it by id with `update-character@1`.

## 1l. Story events: scenes first (2026-11-10)

🚧 Declared in the SDK (lane hist-C); the host half is the app's.

- **The rule** (owner, 2026-11-10): "encouraging pipelines/modders to be targeting scenes first
  for granular history updates, then history entries second, optimally compiling from scenes to
  history entries."
- **`core:outlet/note-scene@1`.** In: `text` (required), `scene` (optional scene id; else the
  lane's open scene), `sources`; out `main`; review on `text`. Refused when `writes.scenes:
  false`, the scene is another session's, or no scene is open. Never writes history or messages;
  notes reach `summarize-request@1` and Compile. The host stores them on the scene (the app's).
- **`create-lore-entry@1` with a history `entryType`** is the second choice: the host files it
  onto the day's one entry (the story-now day when undated), appending a paragraph. On the own-book route (**Review changes**, **Off**, a book someone else owns) that entry is the day's one entry of the session's own book (merged onto the lorebook's day at Apply).
  `update-lore-entry@1`: a history re-date is checked as a person's.
- **Compile** is a person's press, closed to pipelines and plugins.
- **`W_WRITES_HISTORY`** (a packager warning, not an error): a `create-lore-entry` node whose
  resolved `entryType` is `core:entry/history`; specs on `core:inlet/summarize-request@1` are
  exempt. `entryType` resolves through the SDK's `declaredNodeParams(doc, nodeKey)` (the node's
  params with default-preset params laid over), now shared with conformance C39.

## 1m. Benched seats (2026-11-10)

🚧 Declared in the SDK (lanes bench-L2, bench-L3); the host half is the app's.

- **The rule** (owner, 2026-11-10): a *benched* seat is in the session but out of play: out of the
  turns, out of the prompt, never picked as a speaking seat, and its cast member's private lore
  goes to the narrator, as a background member's does. A seat in play is live and not benched.
  Core never benches on its own: a person does (Bench, drag, Save), or a genre that opts in.
- **`core:outlet/set-seat-bench@1`.** In: `seat` (`seated-member:<id>`, `player-seat:<id>` or
  `character:<id>`) and `benched` (`true` benches, `false` brings back), both JSON; out `main`,
  `seat`, `seats`. Opt-in: refused, in words, unless the genre declares `writes.seats: true`. Tied
  to the turn: Back, a retake and deleting the turn put the seat back; Forward does it again; a
  person's later bench or bring-back wins (the undo only puts back a seat still as the pipeline
  left it). A seat already that way is a no-op; envoys and removed seats are refused. The host
  half is the app's: one writer, `setSeatBench`, and the record, one `seat-bench` session imprint (🚧 provisional name) per change, anchored to the turn.
- **`writes.seats`** (`SessionShape.writes`, on a genre's `shape`): absent = off, unlike `writes.lore` and `writes.scenes`,
  which default on. A person's own bench and drag are never gated by it.
- **The cast read.** `SessionCastV1.sessionCharacters[].enabled` and `sessionPersonas[].enabled`:
  `false` = benched. Every live seat is still listed, so a reader that must skip benched seats
  filters on `enabled !== false`, as the Dungeon Crawler's `liveSeats` does.
- **`characters.v1`** gives a benched persona seat `benched: true`, as it does a character seat; the
  `characters` template variable holds a card only for seats in play, plus the speaker.
- **Seat changes.** A bench or bring-back is a `cast-changed` event.

## 1n. Earlier scenes in the reply's prompt (2026-11-12)

🚧 Declared in the SDK (lane sense-prm); the host half is the app's. Every name is provisional.

- **The rule** (owner, 2026-11-12, ★E5 "Yes, as its own lane next"): a reply's prompt gains one
  block, *Earlier in the story* (`{{{earlierScenes}}}`), holding the summaries of the session's
  closed `main`-channel scenes **any of whose lines are no longer in the prompt**
  (`sceneStart < firstKeptLine`), oldest first, each under its scene's name. Only scenes with a
  usable summary (`done`, a person's or the scene summaries routine's) that are not compiled into a
  history entry; once compiled, a scene is the lorebook's and reaches the prompt as history does. The
  block has its own share of the budget; the oldest are left out first. No line is cut because a
  summary exists. Seamless by default, no setting: a genre opts in by wiring the query.
- **`core:query/earlier-scenes@1`** (`C.earlierScenes`, *Earlier scenes*). In: `scope`, `budget`
  (`$.contextBudget.available`, like `session-history`'s), and the optional text `channel` (the story
  channel whose earlier scenes are read; absent, `main`; the host reads only scenes on that story
  lane, so one channel's summaries never enter another's block; a channel that is not a story
  channel of the session reads as `main`). Param `share` (default 0.15, `0`–`1`,
  *Share — earlier scenes*). Out `main`: `{ maxTokens: number | null, scenes: Array<{ sceneId,
  name, summary, firstLineId }> }`: the eligible scenes **as data**, in story order (by where each
  starts: its opening line, else its smallest selected line), at most the newest 200;
  `maxTokens = floor(share × budget.total)`, `null` with no budget (then uncapped). A query writes
  nothing. ⚠ Not `scene-summary-due@1` (the routine's look) and not `core:spec/scene-summaries`
  (the routine that writes the summaries).
- **`core:task/assemble@2`** gains, additively: the optional in-port `earlierScenes` (fed only by
  that query's `main`), `renders.earlierScenes: 'core:var/earlier-scenes@1'` and the template name
  `earlierScenes` (a laid-out string). Unwired, the block is empty and the prompt is byte-identical.
  The host's binding renders only the scenes older than the first line the render keeps, newest
  first under `maxTokens`; its transcript fit counts the block at every candidate cut (held and
  fresh), so a held cut stays held once the block fills. A voice with no fit uses the first line it
  was given.
- **`core:var/earlier-scenes@1`** (`varEarlierScenes`, *Earlier in the story*): a list of
  `{ name, summary }`, oldest first. Shipped layouts *JSON* and *Titled JSON block* (heading
  `Earlier in the story:`).
- **Prompt blocks.** `SHIPPED_PROMPT_BLOCK_IDS` gains `earlierScenes` after `history`;
  `isShippedPromptBlocks` also accepts the list as it was before (`PREVIOUS_SHIPPED_PROMPT_BLOCK_IDS`,
  `@internal`), so a stored pack from before the block means "leave the template alone" and the
  shipped template renders it in place. A pack a person reordered does not get it by itself.
- **Who wires it.** Story's reply (`gather.earlierScenes.read`), Narrate and the side-character
  turn (`earlierScenes`); the Dungeon Crawler's Narrator (`earlierScenes`, sized by its own
  `sceneBudget` context budget, with no fit on its assemble). Chat writes no scenes; the Lair is not
  wired (its summaries may draw on the keeper's Sanctum: an open question for the owner).
- **Who is filtered.** 🚧 Earlier scenes are also filtered by the `speakerInCast` param (§1p): on a
  character's own turn only the scenes whose stored cast lists the speaker are returned (an open
  scene, a scene never worked out and a scene whose worked-out cast lists nobody are kept).

## 1o. Updating what exists instead of writing a second entry (2026-11-13)

🚧 Declared in the SDK (lane lore-match); the host half is the app's. Every name is provisional.

- **The rule** (owner, 2026-11-13, "Let the model rewrite it"): a step that writes lore about
  something the session already keeps shows the model that entry's name and whole text first, and
  the model returns the whole updated text, which replaces it. The change goes where every change
  to an existing entry goes (in place under **Full** on the owner's lorebook, unless it waits; a
  held change otherwise; in place for an own-book one), and Back, a swipe or a regenerate takes it
  with its turn. Children
  that expand on an entry are a later build.
- **`core:query/entries-named@1`** (`C.entriesNamed`, *Entries the lines name*). In: `scope`,
  `messages` (the rows the step read, `session-history@1`'s `messages`), `budget`
  (`$.contextBudget.available` of the step's write; optional). Params `entryTypes` (empty: world
  lore), `maxEntries` (default 12, `0` shows none), `share` (default 0.2). Out `main`:
  `Array<{ entryId, entryType, name, content, byPerson }>` — the entries of those types the session
  reads (own book first, then the attached lorebook, each as the session reads it, held changes
  included; switched-off, archived and unseen ones left out) whose name or one of whose keys appears
  as whole words (`namesName`) in one message row; at most `maxEntries`, within
  `floor(share × budget.total)` tokens (an entry too long for what is left is left out, later ones
  still tried). `byPerson` is `provenance: "human"`. Out `ids`: the `entryId`s of `main`, in order.
  Deterministic, no model; a query writes nothing. ⚠ Not `entity-search@1` (ranked retrieval) and
  not `lorebook-entries@1` (the listing).
- **`create-lore-entry@1` gains the optional in-port `shown`** (`S.json`, the `ids` above). Read
  only with `match: { name }`, and looked up by name first (own book, then lorebook), by a key
  term only when no book has a name hit: one entry it was shown, found by its name, is rewritten
  (content replaced, its own name kept); one entry of that name it was not shown keeps its text and
  gets the write's content as a new paragraph (onto what the session reads, an earlier held change
  kept); an entry met only by a key is not a match (a new entry, and a note naming whose key it
  met); content equal to what the entry says, or (for a paragraph) already one of its paragraphs,
  changes nothing; two or more entries of that name in one book write nothing for that item
  (`written: false`, a note naming them) and the run goes on. A rewrite or a paragraph answers
  `matched: true, written: false`, so no `core:event/lore-entry-created@1`. Without `shown`,
  `match` is unchanged (two candidates still refuse).
- **`core:script/entries-named-brief`** (seeded, *Show the model what is already kept*): handed
  `{ brief, entries, modes?, duties?, lists? }`, returns `{ brief }` — unchanged byte for byte when
  `entries` is empty (or no named duty is `full` or `review`), else the brief, a blank line, the
  instruction, `Already kept:` and one `- {"name","content"}` line per entry, a person's marked. With `lists` (bare entry type id → duty key) an entry whose duty is off is left out and each line names its list: `- (lore) {…}`.
  `fileLore` gains `shown?` (passed with `matchByName`).
- **Who wires it.** Story's sweep, its `lore` and `cast` duties (`sweep.due.named`, world and
  character lore); Chat's *Remember things* (`memory.due.named`, world lore). Not the sweep's
  `scenes` duty, not the assistant's write tools, not a plugin's pipeline unless it opts in.

## 1p. Entry time in the prompt and at the write (2026-11-15)

🚧 Every name here is provisional. Nothing below changes a shipped pipeline's prompt unless stated.

- **Firsthand ⏳: what a character was there for** (owner, 2026-11-15: "a per character filter on what
  gets put into their context"; opt-in per node). Three reads gain the optional in-ports
  `firsthandFor` (`S.rowIds`, the speaking cast member) and `firsthandBy` (`S.text`, a cast-level
  state slot id): `core:query/session-history@1`, `core:query/earlier-scenes@1` and
  `core:query/history-entries@1`. Unwired, each read is byte-identical. Wired, for a reply spoken by
  one cast member on its own turn: a scene is the member's when it spoke in it at least once (hidden
  and rewound lines do not count; Bench plays no part); with `firsthandBy`, a message is the
  member's when its value of that slot in force at the message equals the message speaker's; a
  scene summary is kept when the member was there for the scene's last message or more than half of
  it, and a closed scene with no live lines left (all deleted, hidden or rewound) is the member's
  when the member is in the scene's stored cast (`scene_characters`, role `participant`) and not
  otherwise; a History entry is left out when one of this session's scenes compiled into it fails that
  summary rule. A narrator's turn, an envoy's and a step writing for several characters read
  everything. The host owns the decision in one module (`sessions/firsthandFilter.ts`); each read's
  receipt says how many rows were left out and why.
  ⚠ `history-entries@1` does not drop rows from `main`: it appends them to its `exclusions`
  out-port. A spec that wires `firsthandFor` there must wire `exclusions` into eligibility, which
  also blocks the copies entity search and vector search find. `validate()` (law
  `firsthand 2026-11-15`) warns when some of the three reads in one spec carry the option and
  others do not, and when `history-entries@1` wires `firsthandFor` and its `exclusions` reach
  no eligibility check.
- **What a character's scenes are: the `speakerInCast` param** (🚧; name provisional; boolean,
  default `true`, label *Only scenes the speaker was in*) on every read that can hand a run a history
  entry and carries `knownToSpeaker`, and on `core:query/earlier-scenes@1`: `earlier-scenes`,
  `history-entries`, `world-lore`, `character-lore`, `lorebook-triggers`, `lorebook-entries`,
  `entries-named`, `vector-search`, `entity-search`, `entity-link`, `relationship-search` (all `@1`;
  wt-1b-fix2, 2026-11-17: was the first two). `session-history@1` is not given it (the transcript in the
  window is not filtered). The speaker is the character the run speaks as (`scope`'s
  `currentCharacterId`, then that card's seat's cast member; else `currentCastMemberId` for a card-less
  seat); a run that speaks as nobody (a narrator's turn, a routine, an envoy, a step writing for
  several characters) or a card in no seat reads everything. `earlier-scenes@1` returns only the
  scenes whose stored cast (`scene_characters`, role `participant`) lists the speaker; an open scene
  is kept, and so are a scene with no stored cast at all (its cast was never worked out) and one whose
  worked-out cast lists nobody. `history-entries@1`, for a compiled day: if the speaker is in the stored cast of every scene of
  this session compiled into it, the day's own text, as today; if it misses any, the day's text is
  replaced by the summaries of the scenes whose cast lists it, in story order, under the day's date;
  a day it is in none of, or whose kept scenes have no summary, is left out of the read itself; a
  day with none of this session's scenes (written by
  hand, or by another session) is untouched. Two assumptions: a fully attended day keeps its whole
  text, including scenes other sessions of a shared lorebook compiled into it (they are not judged);
  a replaced day keeps every attended scene's summary, in story order, with no length cap of its own
  (a replaced day larger than its share of the history part of the prompt is dropped whole by the
  ranker, never shortened; its receipt says how many tokens it needed and how many its share had left). The judgement is made once, in the host's
  lore read, so it holds however the day is found (the History step's keywords, search by meaning,
  entity search, the triggers read, keyword chains, a link's far end, the core tools); the host takes
  the value from the query that asked (`speakerInCast: false` in that read's `params` reaches the host
  read; absent means on), so a run reads everything only when every read it makes has it off (core
  tools carry no params and follow the default, on). Who a
  scene lists is the scene compiler's answer, stored once; the reads only ask the stored cast. Today
  that cast is senders, the roster (seated characters not benched, every player seat) and names in
  lines. Switching it off: set `speakerInCast: false` in the read's `params` slot
  (`params: slot.params()` on the node, then `.defaults((d) => d.params('<key>', { speakerInCast:
  false }))`, or a preset, a genre registration), as `knownToSpeaker`; a top-level `speakerInCast` in
  the node's config is read by nothing. The app implements it in one module,
  `sessions/speakerInCast.ts`. It stands beside firsthand (⏳), which is unchanged.
- **What a character remembers: the `speakerMemory` param** (🚧 ★; name and label provisional;
  boolean, default `true`, label *Read as the speaker remembers*; cm-1-w4, 2026-11-19) on every read
  that carries `speakerInCast`, declared right after it. On, a speaking character whose cast version
  has a Memory reads as of it: the lore read applies its *Remembers as of* line and date, and
  `earlier-scenes@1` leaves out the scenes before its *Nothing before*. The host reads the
  relationship and link reads at the same line and date (`relationships-perspectives@1` and
  `relationships-known@1` declare it too, last, with no `speakerInCast`; off, they read the ties as the session does). Off, the speaker reads as the
  session does. The host takes the value from the query that asked, as `speakerInCast` (`speakerMemory:
  false` in that read's `params`; absent means on); a lorebook with its Timeline off, and a turn no
  single character speaks, are not affected either way. The app judges it in
  `sessions/speakerMemory.ts` and gathers it into one panel switch per pipeline.
- **What a character does not know: the `knownToSpeaker` param** (🚧; boolean, default `true`,
  label *Only what the speaker knows*) on ten reads: `core:query/world-lore@1`,
  `character-lore@1`, `history-entries@1`, `lorebook-triggers@1`, `lorebook-entries@1` (and its
  `withLinks`), `vector-search@1`, `entity-search@1`, `entity-link@1`, `relationship-search@1`
  (the link hop) and `entries-named@1`. It leaves out the entries the speaking character does
  not know: an entry marked *not common knowledge* (`lorebook_entries.not_common_knowledge`)
  with no knowledge tie to it, or one a *kept from* tie wins for, marked or not. The place entry
  the speaker stands in (the value of `core:slot/location@1` on its own state owner, else the
  session's world value; an entry reference or a name matched to a place entry) always counts as
  known, even against a *kept from* tie. ⏳ While seats are stored in card form (`memberFormOn()`
  false; on in every shipped build since S4) a seat with no card has no state owner of its own, so its own value
  is skipped and it stands in the session's world value. Any cast→entry relationship that reads on the reply's
  line at its date counts as knowing; the knowledge ties (`narrative_relationships.knowledge_kind`:
  `was_told`, `knows`, `has_been_there`, `kept_from`) are left out of the graph, tie ranking,
  links and the ties in a prompt. A hand tie (`knows` / `kept_from`, undated, on no branch) wins
  for its pair over every other tie (D39); of two, the nearer, then the newest id. Otherwise the
  later date wins, then the nearer line, then *kept from*; undated is earliest; with the Timeline
  off dates play no part. The params are the whole
  interface: nothing is placed and no `exclusions` is wired.
  Who the speaker is: the read's own `speaker` in-port when wired, else the character the run
  speaks as (`scope`'s `currentCharacterId`, or `currentCastMemberId` for a card-less seat). A run
  that speaks as nobody (a narrator's turn, a routine, an action, an envoy, a step writing for
  several characters) reads everything, as does a card that sits in no seat. Chat's assistant and
  the Guide's envoy are not cast members and read everything.
  Where it applies: the host's `lorebook_entries` read drops what the speaker does not know
  before any mechanism sees it (query field `knownToSpeaker`), so the lore lanes, triggers (an
  unknown entry neither triggers nor is scanned in recursion), the place listing and its ways
  (no listed link names an unknown entry), vector and entity search (a hit with no visible row is
  withheld), entity-link, the hop (it never arrives at nor names an unknown entry) and
  entries-named all agree, and pinned entries are dropped too. The host's one module is
  `lorebooks/entryKnowledge.ts`, which also holds the only writers of the mark and of a knowledge
  tie (the lorebook's owner on the knowledge screens, and the outlet below for play's two kinds). The host loads once per run and speaker.
  The lore tools the model calls during a reply (`search_entries`, `get_entry`, `read_summary`) are
  judged too: `tools/coreTools.ts` `entriesFor` passes `knownToSpeaker: true` to the same read.
  Shown: each read logs a receipt note, *‹n› entries left out: not known by ‹name›* (and the
  kept-from and mixed forms), *No entries left out for ‹name›*, *No entries left out: nothing here
  is marked not common knowledge or kept from anyone*, or *Reads everything: not one cast
  member's turn*.
  Switching it off: set `knownToSpeaker: false` in the read's `params` slot (`params: slot.params()`
  on the node, then `.defaults((d) => d.params('<key>', { knownToSpeaker: false }))`, or a preset,
  a genre registration); a top-level `knownToSpeaker` in the node's config is read by nothing.
  No shipped spec does. 🚧 The app's settings show one switch per pipeline for every read that
  declares the param (D36, a panel-only control): it writes each read's own params address, so
  the run and a spec's per-read values are unchanged.
  ⚠ Limits: `core:query/turn-plan@1`'s `locationPassage` (prose for the room the party are
  heading into, no entry id stored beside it) is not judged; `relationships-known@1` and
  `-perspectives@1` carry cast-to-cast ties only; `mention-spans@1` returns message text spans;
  session history, earlier scenes and recalled lines are not judged for knowledge (what a
  character was there for, `firsthandFor` / `firsthandBy`, is a separate rule); entry names carried
  by state values (`state/resolve.ts` `nameLoreRefs` names every `{ entryId }` in a value; they reach
  a speaker's prompt through `session-state`, e.g. `{{stateSummary}}`, `{{location}}`, `{{state.*}}`)
  are not judged, pending a ruling; a card-less seat's lore-tool calls read everything
  (`ToolContext` carries no `currentCastMemberId`).
- **Dates in a layout: `date` and `dateDelta`.** A date a layout reads is a `StoryDateValue`
  (`year: { number, name? }`, `month`, `day`, `time`), and a distance is a `StoryDateDelta`
  (`sign`, `year`, `month`, `day`, `time`; no names). `core:var/history@1` is a list of
  `{ date, dateDelta, content }`, newest first (`undefined` when empty), which the shipped layout
  prints as a JSON list of `{"date", "dateDelta" (when set), "content"}`, one object per row, the
  date escaped (`{"date":"412-03-03","dateDelta":"-0y 0m 2d","content":"..."}`); each
  `core:var/earlier-scenes@1` row carries `date` and `dateDelta`; `core:var/current-date@1` is the
  same date value. The delta is the row minus the session's current date, over the parts both
  carry. Under a declared calendar it is exact, borrowing by month lengths; free-form, where a part
  would have to borrow, one is taken from the coarser part and that part's finer parts are `null`.
  `dateDelta` is `null` with no current date, with the Timeline off, when the present is borrowed
  from the newest history entry, or when the row has no date. The helpers `formatDate` and
  `formatDateDelta` (`FORMAT_DATE_HELPER`, `FORMAT_DATE_DELTA_HELPER`) are core's in both engines.
  A date the declared calendar cannot place carries `year.name = "Year 412"` and no month or day
  name, and prints as the free-form `Year 412, Mo. 13, Day 5` on every row and the current date.
  `core:var/story-calendar@1` (`storyCalendar`) is laid out by Assemble from the cast read's
  `storyTime.calendar`; no shipped template prints it. A saved custom layout written for the old
  keyed History is not migrated: it renders wrong, not as an error, and the layout check warns.
  Date arithmetic only: an entry's Decay never puts text in a prompt.
  The calendar's leap rule `{ every, month }` takes two optional exceptions (🚧 tl-2d, 2026-11-16):
  `skipEvery` (a multiple of `every`) and `keepEvery` (a multiple of `skipEvery`; needs it): a leap
  year every `every` years, except every `skipEvery`, except every `keepEvery`. The real rule is
  `{ every: 4, month: 2, skipEvery: 100, keepEvery: 400 }`, and `STORY_CALENDAR_PRESETS` has it as
  `real-calendar` (*The real calendar*, Monday-first, bare year number). A book stores its own copy of
  a calendar, never a link to a preset: existing books keep the rule they stored, and `twelve-months`
  is still every 4 years, unchanged.
  🚧 The rule may continue with `more` (the levels after `keepEvery`, each a multiple of the one
  before), at most `STORY_LEAP_MAX_LEVELS` (8) levels in all; `storyLeapLevels(rule)` lists them. The
  last level that divides a year decides: an odd-numbered level adds the day, an even-numbered one
  takes it away. The `storyCalendar` variable's `leap` carries `furtherLevels` (🚧,
  `{ every, addsLeapDay }[]`, levels 2 and after) for a layout, beside `skipEvery`, `keepEvery` and
  `more`. A host spells the calendar's month names for the story clock in `StoryClockV1.months` (🚧),
  which Chronicle's *Move the clock* form lists; absent when the book has no calendar.
- **Whether the session keeps a timeline: `SessionSettingsV1.timeline`** (🚧 tl-2a, 2026-11-16;
  name awaiting the owner). A boolean on the settings document (`$.input.session.timeline`, the
  `session-settings@1` re-read, a script's `session` extra; never the widget projection): the
  Timeline switch of the lorebook that governs the session, its attached lorebook's, else its
  own notes'. The app fills it in `resolveSessionSettings` from `sessionTimelineOf`
  (`lorebooks/timeline.ts`, the one reader of the switch), once per run. It holds for the
  session's life (the book lock: a session keeps the lorebook it started with) except when that
  lorebook's owner flips the switch; the next run reads the new value. `false`: story time does
  not move and nothing dated is written to the lorebook (each outlet refuses or writes undated, as
  its contract says). `true` promises a date only when the story has one: a line with no story clock and no dated history
  entry has no present, so `core:var/current-date@1` is absent. With a date, the host dates a
  write of play with the story's now (`loreWriteDateOf`, 🚧 tl-2c); with no date at all (an older,
  never-dated lorebook) the write is stored undated as before. If a write that needs the date
  reaches the store without it while the story has one, the host refuses it and writes nothing. Nothing on a genre or a preset changes: `GenreDecl.timeline: 'required'`
  and `PresetDefaults.timeline` still only pick a new session's notes' switch.
- **Story time in what a run reads** (owner T1 / T2, 2026-11-16: no switch, always delivered). One rule: on a lorebook that keeps **no timeline**,
  every story-time value a run can read is `null` (a date, a clock, a delta, a calendar, a day
  mark), whatever is stored; on one that keeps a timeline, values are as stored (`null` only where
  there is truly none). `SessionCastV1.storyTime` is always an object, and `timeline` is always
  present in it. No query has a param that switches time.

  | Field | Dated | Undatable | Timeless (stale values stored) |
  |---|---|---|---|
  | cast `storyTime.timeline` | `true` | `true` | `false` |
  | cast `storyTime.now` | clock | `null` | `null` |
  | cast `storyTime.calendar` | calendar | calendar | `null` |
  | cast `storyTime.sessionStart` | day | `null` | `null` |
  | `SessionSettingsV1.timeline` (agrees) | `true` | `true` | `false` |
  | `earlier-scenes@1` `openedStoryClock` | clock | `null` | `null` |
  | `stat-trail@1` `anchor.date` | date | `null` | `null` |
  | `cast-presences@1` `from` / `until` | stored | stored | `null` |
  | lore row `year/month/day` (a non-history Beginning) | stored | stored | `null` |
  | `entries-named@1` history | returned | returned | left out |
- **A value that does not fit its variable's declared scope** (a node handing down a flat string
  for a list) is not rendered through the layout. The variable prints its floor (its plain default,
  heading included), or nothing when the floor cannot render it, and the run's receipt names the
  variable, why, and which of the two happened. Flattening a value in a node is strongly
  discouraged: the layouts a variable offers are written for its declared shape.
- **Defaults for an entry a session writes.** An entry type (`EntryShape`) and a ruleset
  repertoire's entry may declare `defaultBeginning` (`'perpetual' | 'began'`) and
  `defaultDecayRate` (0 to 1); `core:outlet/create-lore-entry@1` takes the same two as **params**
  (never ports: a model's output cannot reach them; a preset may set them). Per field the writing
  step's value wins over the type's, else perpetual and 0. A type whose entries carry their own
  date rejects `defaultBeginning`; a bad value is the validation reason `bad-entry-default`. The
  host resolves the layers in one place (`lorebooks/entryDefaults.ts`), for a session's new entry
  only: never a match, a history day, a person's create, an import, a duplicate or a starter.
- **Recipes are executed.** A guide fence marked `js recipe <id>` is run by the app's
  `pipelines/scripts/guideRecipes.int.test.ts` from an explicit list and fails on an id it does
  not know; add the id there when you add a recipe.
- **Note who knows an entry** (`core:outlet/note-entry-knowledge@1`, `C.noteEntryKnowledge`; 🚧 kn-4b,
  2026-11-16; no shipped genre or preset places it; recipes in the genres guide). One cast member,
  one entry per write (an `each` clause for many; `max` is mandatory). `knowledgeKind` is play's
  two kinds only (`was_told`, `has_been_there`); `end: true` ends play's live ties for the pair, on
  the session's own line or in its notes, and never a hand tie. A live hand tie (`knows`,
  `kept_from`) for the pair writes nothing (`written: false`) and the receipt names it; a live tie
  of the same kind writes nothing and answers with its id. The app side: the `host.ts` commit case, `bindings.outlets.ts`, and
  `writeKnowledgeTie` / `endKnowledgeTie` in `server/lorebooks/entryKnowledge.ts`, with **the
  session's owner as the writer** (never the person who pressed). `loreWriteRefusal` is asked first
  (a genre's `writes.lore` reference lorebook refuses). It lands in the lorebook on the session's
  line, dated at the session's story date, when the owner owns the lorebook and lore writes are
  Full; otherwise in the session's notes as the session's own tie, offered in Apply to the lorebook's owner (a tie on an entry born in the notes goes with that entry).
  The write is imprinted as a `relationship` with the reply, so Back and a swipe take it back. It
  never sets or clears the **not common knowledge** mark (no outlet writes it). C39's `LORE_WRITES`
  does not list it: that list is the writes that take `sources`, and this outlet takes none.
  Precedence (D39, 2026-11-16): a hand tie always wins for its pair over every other tie, however
  dated; of two hand ties the nearer (the session's notes, then the line's steps), then the newest
  id; with none, the later date, the nearer line, then *kept from*.

## 1q. Genre provisos — the fields core enforces play rules from (2026-11-20)

🚧 Owner ruling G3D (2026-11-18). Every name is provisional.

- **`SessionShape.provisos`** (`GenreProvisos`, `sdk/src/provisos.ts`): `turnKeeping`, a boolean
  field (on = nobody deletes the latest turn); `sheetLatitude.owner` / `.player`, enum fields over
  `SHEET_LATITUDES`; `itemMoveLatitude.owner` / `.player`, enum fields over
  `ITEM_MOVE_LATITUDES`; `toolKinds`, a `string[]` field. Each value is the key of one of the
  genre's own `shape.fields` or of a value it pins in `settings`. `genre()` refuses a bad
  declaration (`assertProvisos`); `genreWarnings` warns about a field spelled like a core key the
  genre does not name (`provisoWarnings`).
- **The host reads only through `provisoFieldOf(genre, proviso, side?)`** (app
  `pipelines/entities/genreProvisos.ts`): the turn delete (`sessionKeepsEveryTurn`), the hand-edit
  judge (latitude, item moves, whether players see the two settings), the web and write tools
  (web tools also need the genre's `family: 'assistant'`), and the preset switch that clears the
  tool kinds. A guard test refuses a literal core field key anywhere else in the app (the two
  stored-data mappers excepted). A rule the genre names no field for does not apply.
- ⏳ A genre with no `provisos` (a stored plugin genre declared before them) answers core's own
  spellings — `keepEveryTurn`, `ownerSheetLatitude`, `playerSheetLatitude`, `ownerItemMoves`,
  `playerItemMoves`, `tools` — and the session's cascade decides the value (its fields, its
  settings, a preset's pin), exactly as before `provisos`. Nothing is written: a stored genre is
  read as it is, and a second boot changes nothing. All five core genres declare `provisos` (the
  Guide `{}`), so none of them takes this path.

## 1r. Prompt shaping — a field the genre's pipelines read (2026-11-21)

🚧 Owner ruling G3D (2026-11-18) and the 2026-11-15 ruling (a genre-specific setting is a node,
never a helper option). Every name is provisional.

- **Show outcomes is wired, not spelled.** `core:query/session-history@1` takes the in-port
  `outcomeNumbers`: wired, `false` reads each outcome row as its result in words
  (`metadata.diceWords`, stamped on every outcome row whatever the setting), anything else reads
  the rows as written. Each read's own wire decides; the rows are never changed. The Lair wires it
  on every history read of every spec it registers, from a `core:script/read-path` step reading
  its own field; `answerFormSpec`, `turnOrderSpec` / `narratorTurnOrder` and the reckoning
  routine take `outcomeNumbersFrom` (the genre's field key) and wire theirs (★ with the owner: a
  helper option, against the 2026-11-15 ruling — may give way to a node the genre places). The app's binding
  passes the wired value to the host's history read (`outcomeNumbers`), which uses it.
- ⏳ **An unwired read reads the session's `showDice` field** (app `messages/diceWords.ts`
  `diceHidden`, the one fallback module; a guard test refuses the literal anywhere else in the
  app): a plugin genre's spec from before the in-port, or an administrator's frozen copy of a core
  spec, keeps what it did. Nothing is written; a second boot changes nothing.
  `declarationFindings` warns about each registered pipeline of a genre with a `showDice` field
  that reads history unwired. Retires with 0.7.
- 🚧 ★ **Core's own keys, read by spelling** (each "stays" is with the owner): `characterDetail` (the host's cast read carries
  it, and the session's settings document resolves that read with no pipeline to wire it from),
  `authorsNote` (a core feature: its widget, socket and writer, and the context template's
  `{{#with ../authorsNote}}`), and `narratorInterjections` for the cause the host stamps on the
  narrator's unprompted line (`metadata.turnCause`, the host's fact by ★T-1). Whether the narrator
  speaks stays the turn-order spec's.

## 1s. A spoken line is an ordered list of files (2026-11-24)

🚧 Owner CF2 and CF5 (2026-11-23: "save the pieces as separate files in order and play them in
order"; "They don't have to be separate files per line, that's up to the pipeline"). Every name is
provisional; every change is additive under `@1`.

- **`core:oracle/speak@1` publishes `media`** (`S.mediaList`): every file of the line in play order.
  The host's effect makes one file per voice/inflection group, joins a group's pieces (the service
  input limit's split) inside its file, and bakes the `gapMs` pause into each group's WAV as
  trailing silence, every group but the last; a group whose pieces cannot be joined is one file per
  piece. `main` / `audio` stay `S.audio` and carry the first file. The requests are unchanged byte
  for byte: only what happens to the answers moved.
- **`core:outlet/attach-audio@1` takes `media`** (`S.mediaList`): non-empty, it is the take, in
  order; absent or empty, `audio` alone is a one-file take, as every earlier spec wires it. The
  host commits the whole take in one transaction (with `replace`, the line's earlier spoken parts
  go; the new parts land; `metadata.spoken` is written with `assetIds`, the attached files in
  order), deletes the earlier files after the commit, and announces the row once. A wired `speak →
  attach` that passes only `audio` keeps only the first file of a several-voice line: wire `media`.
- **The cue map**: a span's `assetIndex` names the file it sits in (`SpokenMeta.assetIds[i]`),
  its `startMs` / `endMs` inside that file; absent reads as the first. A record without `assetIds`
  (a line spoken before the list existed) reads as the line's newest `core:audio` part, so stored
  lines play unchanged: nothing is rewritten, no boot pass.
- **The player** is the host `audio` element's `playlist` (host elements 1.10): one element, the
  page moving it from file to file in its own `ended` handler (a fresh element per file would be a
  play nobody pressed, which phones refuse). The events' detail adds `playlistIndex` and
  `playlistLength`; the moves between files are not delivered, so `ended` arrives once.
- **Not built**: progressive attach (the take lands at the end of the run), streaming, a
  persistent audio source. One sound at a time still pauses every `audio` and `video` on the page.

---

## 2. Seams that will need work — known, not discovered

These are places where the draft is deliberately minimal. Each one is a substitution, not a
redesign, and the tests around them pin the contract rather than the implementation.

| seam                       | what the draft has                      | what core needs                                                                                                                                                      |
| -------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Jinja2 engine**          | ~200 lines: `{{ a.b }}` and `{% for %}` | a real Jinja2. Handlebars and Liquid already show the shape: the SDK declares them (`src/engines.ts`) and the host supplies the renderer, so this is registering one, not rewriting callers |
| **The packager's scanner** | a dependency-free lexical scan          | a real TypeScript parser. The scan is correct for the shapes it recognises and is explicitly commented as a placeholder — swap `scanSource` and keep `compilePlugin` |
| **Sidecars**               | no transport                            | `jsonrpc-stdio@1` (U13)                                                                                                                                              |

A template slot may name **one** language (`engine: handlebars.id`) or the **set** it accepts (`acceptedEngines: [handlebars.id, liquid.id]`, most-preferred first — the first entry is what a new template in that slot is written in, and the host offers the union of the accepted pools in one picker); both spellings stay valid, so declare `acceptedEngines` only when your slot genuinely renders more than one.

---

## 2a. One verdict per law — core's doors quote the SDK's verdicts (01 §13, plans/31 V4)

A rule has exactly one verdict function, registered with the SDK (`defineVerdict`,
`verdicts()`); every door — construction, the registry, `validate()`, publish, the run, the
fire, the write, a listing — calls it and quotes its sentence. Core's doors are the app's
half of that: `fireAction` hears `stalenessVerdict`, `effectsLineVerdict` (as a `press`)
and `audienceVerdict` (through `sessionActions.audienceVerdict`, which resolves the
portrayals and hands in the item rule's answer); `runtime/host.ts` hears `effectsLineVerdict`
at the block write (`block`, and `identity` for a foreign declaration); `boot/bindingCompat.ts`
hears `provisionalVerdict` at the registry; the client, through core-catalog's
`conversation` module, hears `audienceVerdict` (`messageVerbState.notYoursToUse`) and
`stalenessVerdict` (`formAnswer.staleOf`). A door that compares `effects === "world"`,
recomputes staleness, or writes its own wording of a refusal is a defect — add the input kind
to the verdict instead. The kit's **C27** holds a host to this through `HostUnderTest.doors`;
⏳ the app host that answers it is plans/31 V5.

---

## 3. What "integrated" means, as a checklist

- [ ] `@serene-pub/conformance` runs in CI against core's executor, all 37 green
- [x] one real session turn runs as a pipeline end to end, from a real event
- [ ] the parity corpus is byte-identical over fixtures drawn from real sessions
- [ ] every existing user prompt config appears as a preset's change, a session's values or a
      disabled preset of its genre, or as a reported exception
- [ ] debug mode reads from the preview, and the preview matches the send
- [ ] a plugin built with `serene-pub build` installs, and one built against another
      release is refused with a message naming the drift
- [ ] the old tables still work, unchanged, and are scheduled rather than dropped

---

## 4. The pattern worth carrying over

Every implementation finding in this draft has been **at a seam between two documents**,
never inside one. Allocation versus wire formatting, the proposal id versus the row id,
template scope versus typed ports, the packager versus the manifest. Each was consistent in
both places and wrong between them.

So when integrating: the risky work is not any single unit. It is the joins — the place
where the config resolver meets the executor, where the preview meets the send, where the
migration meets the parity harness. Those are where to spend the fixtures.


---

## 5. Seam census — every extension point, its stability and the tests that run it

Moved here from the plugin-author guides: this is a core developer's table. Each **seam** is an
extension point the SDK declares. A row gives its **stability** (the TSDoc tag on the symbols that
declare it: `@public` is frozen for SDK 1.0, `@experimental` can still change), the **shipped
implementations** (core, the app or the CLI), and the **tests** that run each one, as
`file` › `test name` — `sdk-tests/…` in this repository, `serene-pub/…` in the app.

The rule (R37): a seam either has a working implementation or it is tagged `@experimental`; no
seam is frozen while it is empty. What falls short is listed under [Gaps](#5c-gaps).

`sdk-tests/extendingCensus.test.ts` reads every table below whose header starts `| Seam |`. It
fails when a named test file is missing or no longer declares the named test, so the census
cannot go stale. Rename a test, update its row here in the same change. (Section 2's table
uses a lowercase `seam` header so the census test does not read it.)

### 5a. The pipeline surface

| Seam | Stability | Shipped implementations | Tests that run them |
| --- | --- | --- | --- |
| **Node kinds**: `inlet` · `query` · `task` · `oracle` · `outlet`, and `entry` for entry types | `handler()` @public · `Kind` @experimental | Core's catalog ships definitions of every kind. A package's `task`, `query`, `oracle` and `outlet` definitions run through `handler()` in the sandbox. Only core ships inlets and entry types | *task*: `sdk-tests/pluginHarness.test.ts` › `a task is pure: neither storage nor fetch` · *query, outlet*: `sdk-tests/pluginHarness.test.ts` › `a query and an outlet get the extension’s own files, and no network` · *oracle*: `sdk-tests/pluginHarness.test.ts` › `an oracle is the one kind that calls out` · *inlet*: `sdk-tests/messageVerbs.test.ts` › `each compiles clean, under its declared id, as one inlet straight into one outlet` · *entry*: `sdk-tests/entries.test.ts` › `an entry type is a registry row like any other, with kind entry` |
| **Provisional node definitions**: `core:oracle/speak@1` · `core:oracle/mcp-tool@1` · `core:oracle/mcp-resource@1` (`core:task/ruleset-resolve@1` left the list 2026-10-17 — the app binds it) | `C.speak`, `C.mcpTool`, `C.mcpResource` @experimental, with `provisional: true` | **None.** They are declared and have no handler. `validate()` refuses a document that places one, and none of them can be a swap | `sdk-tests/rulings.test.ts` › `the core definitions their plans own carry the flag, and no other core one does` · `sdk-tests/rulings.test.ts` › `a document that reached the executor anyway halts on the law, not on "no binding registered"` · `sdk-tests/modderPass.test.ts` › `a provisional definition cannot be a swap — it has no handler` |
| **Specs** (pipelines) | `spec()`, `pin()`, `slot()`, `use()` @public | Core's catalog specs. A package's own, under `pipelines` | *core*: `sdk-tests/coreCatalog.test.ts` › `the announcement builds — genres, pipelines, hooks validated as one package` · *package*: `sdk-tests/plugin.test.ts` › `it produces a manifest and the pipeline documents` |
| **Genres** | `genre()`, `GenreDecl` @public | Story, Chat, Guide, the Lair and the Dungeon Crawler, each with its defaults (`withGenreDefaults`); Whodunit and Writing Room are showcase plugins (`serene-pub-plugin-whodunit`, `serene-pub-plugin-writing-room`). A package's own genre | *every core genre*: `sdk-tests/coreCatalog.test.ts` › `exactly one create pipeline serves each genre, and one respond serves its turn` · *Lair*: `sdk-tests/lair.test.ts` › `the GM is never in the scene; guests join as participants; the dungeon is offered, never required` · *package*: `sdk-tests/modderPass.test.ts` › `a plugin genre gets its own spec from the same call — the id is taken, never derived` |
| **Presets** | `PresetInput` @experimental | Core's eight presets, each one set of changes on its genre's defaults (`register` · `drop` · `change` · `settings`). A package's own presets, for its genre or another's | `sdk-tests/presetsAsChanges.test.ts` › `the stored form: keys, never objects; bindings empty; no save-message written in; default marked` · `sdk-tests/presets.test.ts` › `three presets, one default, addressed by node key` · `sdk-tests/announce.test.ts` › `a preset leaving a required slot unbound refuses, and coverage says MISSING` |
| **Variable layouts**: a package's renderers for a variable, each named by a layout reference `<owner>/<slug>@<major>` | `variableLayout()`, `VariableLayoutInput`, `TemplateSeed.slug`, `parseVariableLayoutReference` @experimental | Core's shipped and automatic layouts, stamped `core/<slug>@<major>` at boot. A package's own, under `templates` with `kind: 'variables'`, referenced as `<plugin id>/<slug>@<major>`; the template check's `layout` helper and filter name one in a context template | `sdk-tests/variableLayouts.test.ts` › `builds the seed for a plugin variable, kebabing a camelCase name` · `sdk-tests/variableLayouts.test.ts` › `parses good references` · `serene-pub/src/lib/server/pipelines/boot/layoutReferences.int.test.ts` › `gives a declared layout <owner>/<the id's name>@<the id's major>, and an automatic one <owner>/json@<variable major>` |
| **A preset's variable layouts**: one layout per variable a preset states for its sessions | `PresetDecl.variableLayouts`, `PresetInput.variableLayouts`, `presetVariableLayoutFindings` @experimental | The app's `session_presets.variable_layouts`, written at install for a declared preset and from the preset form for a pub's; a reference no layout goes by is skipped and named on the presets list | `sdk-tests/presetVariableLayouts.test.ts` › `refuses a bad reference, naming the preset, key and value` · `sdk-tests/presetVariableLayouts.test.ts` › `accepts a reference to a layout nobody installed` · `serene-pub/src/lib/server/plugins/presetVariableLayouts.int.test.ts` › `lands in the column at install, a layout nobody installed accepted` |
| **Registrations**: an event, an action or a cadence runs a pipeline | `register()`, `RegistrationDecl`, `registrationFindings`, `fitOf` @experimental | Core's five genres' defaults (`coreGenres()`), the app's `registrations` rows and its door (`registrationDoor`). A package's genre defaults and presets | `sdk-tests/registrations.test.ts` › `registrationKeyOf is pure and agrees with register()` · `sdk-tests/fit.test.ts` › `the ruled sentence: a reply reads the speaker; scene-opened carries none` · `sdk-tests/coreGenreDefaults.test.ts` › `every genre states its defaults, and every preset is changes on them` · `sdk-tests/conformance.test.ts` › `C35–C37 · the layering laws: core’s catalogue passes, and a catalogue that breaks each fails in words` |
| **Cadences**: when a routine is due | `coreCadences`, `definePluginCadence`, `cadenceDue`, `simulateCadence` @experimental | Core's ten cadences, evaluated natively by the app; a plugin's through `core:script:cadence/due@1` in the sandbox | `sdk-tests/cadences.test.ts` › `every core cadence has a stable id, options as fields, the moments it wakes on and what it carries` · `sdk-tests/cadences.test.ts` › `the plugin cadence script kind is a verdict` |
| **Settings exposure**: what reaches a session's owner | `FieldDecl.reach`, `fixedAtStart`, `setting()`, `resolveExposure` @experimental | The app's derived settings form (`sessions/settingsForm.ts`) and start asks | `sdk-tests/exposure.test.ts` › `values follow the chain; the owner sees an owner-reach setting nobody locked` · `sdk-tests/exposure.test.ts` › `a lock stops every layer below; a locked setting is the admin’s to read` |
| **A prompt filed under a pipeline**: a package's prompt row offered to session owners on one pipeline's steps | `PromptDecl.forPipeline`, `promptFindings` @experimental | The app's template sync, which resolves the id to its local spec (`boot/registrySync.ts` `writeTemplateSeed`), and `promptsOffered` | `sdk-tests/announce.test.ts` › `an own-namespace pipeline the package does not declare refuses` · `sdk-tests/announce.test.ts` › `another package's pipeline is accepted and is not a requirement` · `serene-pub/src/lib/server/pipelines/boot/pluginTemplates.int.test.ts` › `is offered to a session owner on that pipeline, and to nobody once the plugin is switched off` |
| **Turn strategies** | `TurnStrategyPin`, `turnOrderSpec` @public · the pins (`C.turnRoundRobin`, …) @experimental | Round robin, round robin by user (`turn-user-split`), random, scripted, manual and narrator, plus the model path's advise oracle (`turn-advise`). A package's own strategy | *round robin*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `lists everyone who has not spoken since the person did, in candidate order` · *by user*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `narrows to the last sender's own candidates` · *random*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `prepares exactly one entry, and the same one for the same seed` · *scripted*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `takes the chain's order, marking what it changed` · *manual*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `manual prepares nothing, whatever the history` · *narrator*: `serene-pub/src/lib/server/pipelines/runtime/turnStrategies.test.ts` › `narrator prepares one entry in nobody's name after a person's line` · *advise*: `serene-pub/src/lib/server/pipelines/runtime/turnAdvise.int.test.ts` › `turnMode model: the model's order stands, via model, and the receipt names the oracle` · *package*: `sdk-tests/packageConformance.test.ts` › `C32 and C33 pass on a strategy that fits core’s chat turn order and behaves as a hook` |
| **Swaps**: definitions a person may put in a node's place | `expose.swaps`, `SwapContribution` @experimental | None in core (a session picks a turn order option, §1e). A package's spec that offers swaps; a package's swap contributions onto another package's spec | `sdk-tests/modderPass.test.ts` › `swaps land on the built node and in the document as definition ids, pin never repeated` · `sdk-tests/modderPass.test.ts` › `announce().swaps() lands on the document, the definition as its id` · `serene-pub/src/lib/server/pipelines/entities/bindings.int.test.ts` › `offers the pin first, then the node's declared swaps, read off the registry` |
| **Event listeners** | `eventListener()` @public · `EventListenerDecl` @experimental | The app's event host fans each core event out to the plugins listening for it | `serene-pub/src/lib/server/plugins/eventHost.test.ts` › `runs every subscriber of an event, in dispatch order` · `serene-pub/src/lib/server/plugins/eventHost.test.ts` › `keeps a thrown subscriber from touching its sibling's result` |
| **Package events** | `defineSessionEvent`, `ExtensionDecl.events` @experimental | A package's own session events, recorded by its pipelines and heard through the session-event inlet | `sdk-tests/customEvents.test.ts` › `registers it, so a lock may name it; core ids and bad ids are refused` · `sdk-tests/customEvents.test.ts` › `the receipt names the event the write caused; a write that wrote nothing causes nothing` |
| **Lifecycle callbacks** | `lifecycleCallback()`, `LIFECYCLE_MOMENTS`, `LifecycleMoment`, `LifecycleUpdateInput` @experimental | The host calls `startup` at boot, `enable` after a switch on, `disable` before a switch off, `update` on a replaced bundle's first run, `uninstall` before removal and `shutdown` during graceful shutdown. `load` has no caller (see [Gaps](#5c-gaps)). The compiler refuses `sidecarSpawn` and `scheduled` as not supported yet | `serene-pub/src/lib/server/plugins/SandboxManager.test.ts` › `calls a lifecycle hook as (input, ctx) on both backends` · `serene-pub/src/lib/server/plugins/SandboxManager.test.ts` › `lifecycle calls bypass the ready-gate and record as lifecycle` · *enable*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `enable fires once, after the switch, with an empty input` · *disable*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `disable fires once, before the switch, while still registered` · *update*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `update fires once, on the replaced bundle's first enable, with both versions` · *uninstall*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `uninstall fires once, before the row is removed` · *shutdown*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `shutdown fires once per registered plugin, then the manager is torn down` · *bounds*: `serene-pub/src/lib/server/plugins/lifecycle.int.test.ts` › `enable and disable still switch; uninstall still removes; shutdown still returns` · *dropped moments*: `sdk-tests/plugin.test.ts` › `a lifecycle callback for sidecarSpawn or scheduled is refused as not supported yet` |
| **Script kinds and hooks** | `defineScriptKind`, `ExtensionDecl.hooks` @experimental | Core's script kinds (`text/transform`, `candidates/filter`, …). A plugin's chain links, run through the one dispatch | `sdk-tests/scripts.test.ts` › `all eight are registered, and nothing else is` · `sdk-tests/scriptPoints.test.ts` › `a point declaring candidates/filter is offered to the applier as exactly that` · `serene-pub/src/lib/server/plugins/hookDispatch.test.ts` › `resolves owner + hook and forwards a success as a ScriptRunResult` |
| **Template engines** | `defineEngine` @experimental; a plugin's sandboxed engine is `templateEngines` on `defineExtension` @experimental | `plain` and `jinja2`. A package's own engine | *plain*: `sdk-tests/presets.test.ts` › `plain text is trivially exact — the reference implementation` · *jinja2*: `sdk-tests/presets.test.ts` › `jinja2 separates fixed literals from per-iteration literals` · *package*: `sdk-tests/presets.test.ts` › `an extension registers its own compiler and it renders` · `serene-pub/src/lib/server/plugins/engineHost.int.test.ts` › `registers at sync and renders through the sandbox` |
| **Plugin settings** | `defineSettings` @public | The generated settings form, and the host's settings store | `sdk-tests/settings.test.ts` › `the form layout groups in declaration order` · `serene-pub/src/lib/server/plugins/settingsHost.test.ts` › `encrypts a secret at rest and resolves plaintext only for the hook` |
| **Field controls** | `CONTROL_REGISTRY` @experimental | Boolean, number, text, select, ranking, weights, and the unknown-field fallback | `sdk-tests/generatedControls.test.ts` › `every FieldType either bridges to a value type or is handled by name` |
| **Declared permissions**: storage and network | `DeclaredPermissions` @experimental | The host's storage, which enforces the quota, and the host's fetch, which enforces the allowlist | *storage*: `serene-pub/src/lib/server/plugins/storageHost.test.ts` › `enforces the quota` · *network*: `serene-pub/src/lib/server/plugins/fetchHost.test.ts` › `matches an exact host on the default web ports only` · `sdk-tests/pluginHarness.test.ts` › `an oracle that declared no hosts is refused by name` |
| **Conformance package cases** C28–C33 | `conformPackage`, `manifestSeams` @experimental | C28 (event map), C29 (loops), C30 (clone parity), C31 (mounts), C32 (swap fit) and C33 (binding probe) | *C28, C29*: `sdk-tests/conformance.test.ts` › `95d · the six laws the showcase lanes hit each fail on a host that gets them wrong` · *C28*: `sdk-tests/eventMapLaws.test.ts` › `C28 refuses an uncaused event that is not a root, and an undeclared one` · *C29*: `sdk-tests/eventMapLaws.test.ts` › `C29: a loop needs one member with a termination policy; a chain needs none` · *C30*: `sdk-tests/packageConformance.test.ts` › `C30 parity passes on core’s messages widget against a clone, editing through the page’s field` · *C31*: `sdk-tests/packageConformance.test.ts` › `C31 mounts every listed module in a plugin’s box — clean modules pass, with the grants each names` · *C32, C33*: `sdk-tests/packageConformance.test.ts` › `C32 fails on a misfit, a node the host does not seat, and a definition the package does not declare` · `sdk-tests/packageConformance.test.ts` › `C33 fails on a strategy that returns a bare value, and on one with no handler, naming the probe` · `sdk-tests/packageConformance.test.ts` › `conformPackage runs the package cases only, and refuses a host case by name` |

### 5b. The UI surface

| Seam | Stability | Shipped implementations | Tests that run them |
| --- | --- | --- | --- |
| **Components** | `component()` @public · `ComponentDecl` @experimental | The components of core's widgets. A package's own components | `sdk-tests/hostElements.test.ts` › `a component declares slug, label, entry and framework — and no surface point (R25)` · `sdk-tests/hostElements.test.ts` › `a package's widget must name a component the package declares` |
| **Component frameworks** | `COMPONENT_FRAMEWORKS` @experimental · `svelteComponent` @public | `svelte` and `vanilla` (plain DOM) | *svelte*: `sdk-tests/componentCompile.test.ts` › `a scaffolded Svelte component compiles in-app from memory, with no renderer in it` · `sdk-tests/frozenArtifacts.test.ts` › `a frozen Svelte widget still reads its sections, asks a request, hears an event and invokes` · *vanilla*: `sdk-tests/componentBundle.test.ts` › `a vanilla scaffold builds too` · `sdk-tests/frozenArtifacts.test.ts` › `a frozen vanilla widget still restores its saved state, counts and saves` |
| **Renderer** (R23: out of sight behind the component client) | `guardedConnection` @experimental | Remote DOM: the UI worker's runtime, and the page's guarded receiver | `sdk-tests/guardedConnection.test.ts` › `records built with Remote DOM's own constants are judged and applied` · `serene-pub/src/lib/client/components/host/componentMount.dom.test.ts` › `core's own module edits unasked, its press relayed off the worker channel` |
| **Component mount points** | `WidgetDecl.component`, via `widget()` @experimental | `widget` only. The `page` mount point is not built (see [Gaps](#5c-gaps)) | *widget*: `serene-pub/src/lib/client/components/host/componentMount.dom.test.ts` › `core's other modules are widgets: their ids are their box's and they paint inside it, as a plugin's (F8)` · `serene-pub/src/lib/client/components/surfaces/panel.dom.test.svelte.ts` › `is posted its granted section by the table's name` |
| **Widgets** | `widget()`, `WidgetDecl` @experimental · `coreWidgets` @public | Core's messages, Stats, World State, scene portraits and Lore entries widgets. A package's own widgets | *all core*: `sdk-tests/widgetSections.test.ts` › `each names a component and resolves to core's remote — no switch, no native` · *messages*: `sdk-tests/coreConversationComponent.test.ts` › `core's conversation component renders, streams and edits` · *World State*: `sdk-tests/coreStateWidgets.test.ts` › `draws the world, one control per slot type, in core vocabulary` · *Stats*: `sdk-tests/coreStateWidgets.test.ts` › `scene: a card per cast member in play, a retired slot greyed and not editable` · *scene portraits*: `sdk-tests/coreScenePortraitsComponent.test.ts` › `core's scene portraits: the cast, its bars, the sprite-set menu only where allowed, the viewer's persona` · *Lore entries*: `sdk-tests/coreLoreEntriesComponent.test.ts` › `core's Lore entries pages the book through 'session-entries' and draws what the page answered` · *package*: `sdk-tests/widgetDecls.test.ts` › `a package widget names a component the package declares, once` |
| **Host elements** (`sp-*` and the plain elements a component may place) | `SP_HOST_ELEMENTS` @experimental | The app's `sp-*` implementations, and the receiver's element policy | `serene-pub/src/lib/client/components/hostElements/registry.test.ts` › `every sp element in SP_HOST_ELEMENTS is implemented, and nothing else is` · `sdk-tests/componentHarness.test.ts` › `an sp element event carries its declared detail; the locale arrives on ctx` |
| **Frame points** | `FramePoint`, `SurfacesDecl` @experimental | `session-view`, `page`, and a document inside a component (`sp-frame`, the `panel` point). All three are also mounted live, sandboxed, by the app's C7 gate spec `frames` (`scripts/c7Gate/specs/frames.ts`), which the census cannot name because it is not a test | *declarations*: `serene-pub/src/lib/server/plugins/frameHost.int.test.ts` › `reads session-view and page tolerantly` · *sp-frame*: `serene-pub/src/lib/client/components/frames/pluginFrame.dom.test.ts` › `what its host passes, and never a widget's data` · *protocol*: `sdk-tests/framePort.test.ts` › `protocol 2, and the surface point — not a hardcoded 1` |
| **Preview-harness targets** | `PreviewTarget`, `previewManifest` @experimental | Frame targets (`session-view`, `page`) and component targets (`widget`), drawn by `ui-preview` and, for authored components, by the in-app component preview | *frame*: `sdk-tests/surfaces.test.ts` › `reads an announce builder without the author compiling first` · *component*: `sdk-tests/surfaces.test.ts` › `components come through with their point and framework` · *in-app preview*: `serene-pub/src/lib/server/sockets/components.int.test.ts` › `mints a capability URL served only to its minter while it lives` |
| **Component test harness** | `mountComponent` @public | `@serene-pub/cli/testing` | `sdk-tests/componentHarness.test.ts` › `a scaffolded Svelte component renders its canned context, and hears a change` |
| **Widget request kinds and their askers** | `WIDGET_REQUEST_ASKERS`, `WIDGET_REQUEST_KINDS` @experimental | 46 request kinds, each asked by `any` widget, by `core` only, by a widget granted a `{ scope }`, or (`send`, `draft`, `set-attribute-value`) by a widget holding a **write grant** (`channel:<slug>:write`, `session:state:write`) while a person presses. The session page answers each one through its own module under `sessionPage/requests/`, which declines with a sentence | *askers*: `sdk-tests/widgetSections.test.ts` › `every kind says who may ask it — the five R21 kinds among them` · `serene-pub/src/lib/client/components/sessionPage/requests/askers.test.ts` › `a plugin's widget asking a core-only kind is refused, and the page's answer never runs` · *session-entries*: `serene-pub/src/lib/client/components/sessionPage/requests/sessionEntries.test.ts` › `asks for the page's own session, with titleOrKey as the socket's query` · *set-attribute-value*: `serene-pub/src/lib/client/components/sessionPage/requests/setAttributeValue.test.ts` › `writes one owner's value through the store, owning its error` · *set-entry-marks*: `serene-pub/src/lib/client/components/sessionPage/requests/setEntryMarks.test.ts` › `sends only the marks asked for, and resolves with both as they now stand` · *set-sprite-set*: `serene-pub/src/lib/client/components/sessionPage/requests/setSpriteSet.test.ts` › `writes the switch for the page's own session, and back to the card's own with null` · *clear-scene-image*: `serene-pub/src/lib/client/components/sessionPage/requests/clearSceneImage.test.ts` › `clears the page's pin on that side, and the projection the widget reads follows` · *messages*: `serene-pub/src/lib/client/components/sessionPage/requests/messages.test.ts` › `pages the asking widget's own window: cursor, limit and channel go to the server, rows come back projected` · *channel-lanes*: `serene-pub/src/lib/client/components/sessionPage/requests/channelLanes.test.ts` › `lists the lanes the log shows under the named channel, from the server` · *open-character*: `serene-pub/src/lib/client/components/sessionPage/requests/openCharacter.test.ts` › `a card the book does not hold opens the characters panel, then points it at the card` · *view-avatar*: `serene-pub/src/lib/client/components/sessionPage/requests/viewAvatar.test.ts` › `refuses a ref naming no one, in words` · *view-image*: `serene-pub/src/lib/client/components/sessionPage/requests/viewImage.test.ts` › `anyone may ask: the guard passes a plugin's widget on, and the answer holds it to the app's media` · *open-lore*: `serene-pub/src/lib/client/components/sessionPage/requests/openLore.test.ts` › `points the panel at the target, then opens it` · *prompt-details*: `serene-pub/src/lib/client/components/sessionPage/requests/promptDetails.test.ts` › `shows the line's recorded prompt` · *inspect-run*: `serene-pub/src/lib/client/components/sessionPage/requests/inspectRun.test.ts` › `refuses a viewer who is not an admin, in words, before looking anything up` · *pick-turn*: `serene-pub/src/lib/client/components/sessionPage/requests/pickTurn.test.ts` › `opens the turn picker, whatever the params` · *change-sprite*: `serene-pub/src/lib/client/components/sessionPage/requests/changeSprite.test.ts` › `anyone may ask: the guard passes a plugin's widget on; the control rule is the answer's` · *actions-seen*: `serene-pub/src/lib/client/components/sessionPage/requests/actionsSeen.test.ts` › `core only: a plugin's widget is refused in words and no mark is cleared` · *summarize*: `serene-pub/src/lib/client/components/sessionPage/requests/summarize.test.ts` › `core only: a plugin's widget is refused in words before anything is selected` · *send*: `serene-pub/src/lib/client/components/sessionPage/requests/send.test.ts` › `🚧 D4: a plugin's send opens behind the channel write grant, on a channel it declares` · *draft*: `serene-pub/src/lib/client/components/sessionPage/requests/draft.test.ts` › `🚧 D4: refused without the channel write grant, answered with it; core's always` · *switch-persona*: `serene-pub/src/lib/client/components/sessionPage/requests/switchPersona.test.ts` › `core only: a plugin's widget is refused in words and no persona changes` · *add-persona*: `serene-pub/src/lib/client/components/sessionPage/requests/addPersona.test.ts` › `core only: a plugin's widget is refused in words and no modal opens` · *fire-turn*: `serene-pub/src/lib/client/components/sessionPage/requests/fireTurn.test.ts` › `core only: a plugin's widget is refused in words and no turn fires` · *decide-proposal*: `serene-pub/src/lib/client/components/sessionPage/requests/decideProposal.test.ts` › `core only: a plugin's widget is refused in words and nothing is decided` · 🚧 *scene-open*: `serene-pub/src/lib/client/components/sessionPage/requests/sceneBoundaries.test.ts` › `opens a scene at the line, on the line's own lane, for the page's session` · *scene-close*: `serene-pub/src/lib/client/components/sessionPage/requests/sceneBoundaries.test.ts` › `ends the open scene at the line, or at its lane's newest line` · *scene-move*: `serene-pub/src/lib/client/components/sessionPage/requests/sceneBoundaries.test.ts` › `moves a live scene's opening, and a closed one's end` · *scene-rename*: `serene-pub/src/lib/client/components/sessionPage/requests/sceneBoundaries.test.ts` › `saves the trimmed name; a blank one clears it` · *scene-remove*: `serene-pub/src/lib/client/components/sessionPage/requests/sceneBoundaries.test.ts` › `asks first; the lane's first scene is deleted on yes, kept on no` · 🚧 *stop-run* (core only; Stop on a background run the turn line lists — a registered run is cancelled, a summary's activity too; no toast): `serene-pub/src/lib/client/components/sessionPage/requests/stopRun.test.ts` › `core only: a plugin's widget is refused in words and nothing is stopped` · *the conversation's asks*: `sdk-tests/coreConversationScenes.test.ts` › `Start and End scene here ask the host; a refusal is said under the line` · *summarize-scenes*: `serene-pub/src/lib/client/components/sessionPage/requests/summarizeScenes.test.ts` › `names the scenes asked for, or none for every scene with no summary yet, and says how many were queued` · *decide-scene-cue*: `serene-pub/src/lib/client/components/sessionPage/requests/decideSceneCue.test.ts` › `decides the cue as asked and resolves with the scene it opened, or null` · *harness*: `sdk-tests/componentHarness.test.ts` › `the test answers a component's requests as the page would, and every ask is logged` |
| **Scoped sections and grants** | `WIDGET_SCOPED_SECTIONS` @experimental | `session:full` (the dossier, `SessionDossierV1`; 🚧 its optional `runningRoutineNames` — the session's routines running past the host's short delay, names only — is the older host's fallback for the turn line's background line; 🚧 `runsInProgress` (`RunInProgressV1[]`: id, kind, name, status, since, readsReplyOf, parked, mayStop — the session's background runs, never a reply's or a line-bound run) is what the turn line lists, with Stop where `mayStop`; 🚧 `rerunWaitsFor` is the one sentence swipe, regenerate, delete, Back and Regenerate the last turn grey with while a run holds them; 🚧 `stepTimeLimitsOff` (`true` or absent) is told to administrators only, while the pub's step time limits are off; the turn line shows *Time limits off* in `turn-line.notice`; 🚧 `composer.sendShown` is told only to a turn line: whether a Composer beside it has Show the Send button on, which at the compact width reads as shown whatever it says), `session:state`, `persona` (the viewer's own, cut from the cast), `characters` and `lore` (the grant marker `{ granted: true }`), each posted only to a box granted it | `sdk-tests/widgetSections.test.ts` › `names each scope and the section it is posted as — session:state among them (R72)` · `serene-pub/src/lib/client/components/surfaces/panel.dom.test.svelte.ts` › `is posted persona cut from the cast, and lore as its grant marker — and neither ungranted` · `sdk-tests/componentHarness.test.ts` › `a plugin's box is posted only the scoped sections its grants cover; core's box every one` · `sdk-tests/componentHarness.test.ts` › `a component is told which of its scopes were granted: not granted is said, never left as loading` · `serene-pub/src/lib/client/components/surfaces/panel.dom.test.svelte.ts` › `is posted its granted section by the table's name` |
| **Person-press gate** | `PERSON_GATED_CORE_VERBS`, `PERSON_PRESS_WINDOW_MS` @experimental | One table, read by both the page and the harness | `sdk-tests/componentHarnessPage.test.ts` › `a plugin box's unprompted invoke of a gated verb is refused; a clicked one passes` · `sdk-tests/componentHarnessKeys.test.ts` › `a person's Enter on a keyed input opens the box's invoke gate, as on the page; a raised key alone never does` · `serene-pub/src/lib/client/components/host/componentMount.dom.test.ts` › `a plugin's press is judged by its gate — no person behind it, no edit` |
| **builtAgainst compatibility** | `ComponentBuiltAgainst`, `componentBuiltAgainstFinding` @experimental | `serene-pub build` records it. The host checks it for package components and for authored components | `sdk-tests/componentBuiltAgainst.test.ts` › `serene-pub build records builtAgainst on every component entry` · `sdk-tests/componentBuiltAgainst.test.ts` › `a vocabulary major the host lacks is refused; a newer minor mounts` · `sdk-tests/componentBuiltAgainst.test.ts` › `the harness refuses to mount a component built for a protocol this host does not speak` · *package*: `serene-pub/src/lib/server/components/compat.test.ts` › `today's record and no record mount; another protocol or an unreadable record is refused by name` · *authored*: `serene-pub/src/lib/server/components/compat.test.ts` › `judged off the stored fingerprint; one from before the record mounts` |
| **Clone and drift** | `cloneCoreComponent`, `driftReport` @experimental · `ComponentDecl.basedOn` @experimental | `serene-pub clone`, `serene-pub drift`, and the in-app clone with its core-changed banner | *clone*: `sdk-tests/cliClone.test.ts` › `writes every source file under components/<as>/ with its path kept, and a based-on.json` · *drift*: `sdk-tests/cliClone.test.ts` › `behind: lists the files core changed, added and removed, and flags the ones edited here too` · *in-app clone*: `serene-pub/src/lib/server/sockets/components.int.test.ts` › `a clone is a NEW widget: its own owner, basedOn the core source, core's declaration copied, compiled, off and unreviewed` · *in-app drift*: `serene-pub/src/lib/client/components/componentEditor/componentEditor.test.ts` › `shows only when core's source hash moved since the clone` |
| **Authored components** (written in the app) | 🚧 app-side. They reuse `ComponentDecl` and add no SDK symbol of their own | The Components admin page: the store, the compile service, `/authored-ui/`, the component preview and the component share file | `serene-pub/src/lib/server/components/authoredComponents.int.test.ts` › `create → get → list → update → delete, with the owner's own id` · `serene-pub/src/lib/server/components/compileService.int.test.ts` › `a compile gives the module, its SHA-256 and the toolchain fingerprint — deterministically` · `serene-pub/src/lib/client/components/host/componentMount.dom.test.ts` › `an authored component (C6) is never core's: its own worker, its presses gated, its ids its box's — whatever module it names` · `serene-pub/src/lib/server/components/authoredArtifact.dom.test.ts` › `core's Stats, compiled by the service from its source.json and read back from the cache, mounts as an authored owner and draws what core's draws` |
| **Venues**: where an action appears | `VENUE_KINDS` @experimental | `composer`, `message`, `extra`, `widget` and `form` are drawn. `session-settings`, `pipelines`, `admin` and `review` are declared but not drawn (see [Gaps](#5c-gaps)) | *the closed set*: `sdk-tests/actions.test.ts` › `a venue kind core does not offer is refused, with the list` · *composer*: `serene-pub/src/lib/server/sockets/sessions.actions.int.test.ts` › `quick → primary, else overflow; the floors are always present` · *message, extra*: `sdk-tests/actions.test.ts` › `every core verb lives at the message venue, retry also at extra; the turn control advance at extra alone (B7)` · *widget*: `serene-pub/src/lib/shared/widgets/context.test.ts` › `a contributed action goes to the host's OWN fire, with the subject, the values and the block` · *form*: `sdk-tests/coreConversationComponent.test.ts` › `a live form shows its buttons` |

### 5c. Gaps

These seams do not yet meet R37. None of them is `@public`, so the freeze does not cover
them. Each one needs to be built once, or to stay `@experimental` until it is.

- **Component mount point `page`.** It is promised in prose only (`ComponentDecl`'s doc
  comment, and `PreviewTarget.point`: "a page mount point comes later, R25"). No type or code
  declares it, and nothing mounts a component outside a widget. A package that needs a page
  today uses the `page` frame point instead.
- **Provisional node definitions** (`speak`, `mcp-tool`, `mcp-resource`). They are declared with
  no handler, on purpose (R-2), and are tagged `@experimental`. The tests prove that they are
  refused, not that they run.
- **Lifecycle moment `load`.** The host calls every other moment in `LIFECYCLE_MOMENTS`, but
  nothing in the app calls a `load` callback, so one declared for it never runs.
- **Venues.** `session-settings`, `pipelines`, `admin` and `review` are in `VENUE_KINDS`, but
  the app draws no list for them. An action placed only there appears nowhere.
- **Frame points `session-view` and `page`.** The tests read their declarations, but no test
  mounts either one. Only the `panel` point (a component's `sp-frame`) is mounted under test. The app's live
  gate does mount both: its `frames` spec (`GATE_SPECS=frames`) installs a fixture plugin and
  checks each frame's sandbox, CSP and what it is posted against a running instance. The gate
  is a script, not a test, so this seam stays listed until a test mounts them.
- **Preview harness.** `ui-preview`, the dev harness that draws frame targets and package
  component targets, has no test of its own. `previewManifest` is tested, and so is the in-app
  component preview, but the harness page that draws the targets is not.

## 6. Removed names — migration notes

A published name that is removed gets a note here: old → new, one example. The SDK has no
changelog file (release notes live on GitHub), so this section is the note.

### `core:outlet/attach-lorebook@1` — removed in 0.6 (★B-4, 2026-11-08)

**Why.** A session keeps the lorebook it started with: every session has one (its own book or an
overlay), chosen when the session is created and never swapped (★27-10, ★B-5). Reading a lorebook
into a session therefore has nothing left to do. `C.attachLorebook` is gone from
`@serene-pub/contracts`.

**Old → new.** Write into the session's lorebook (`core:outlet/create-lore-entry@1`), or start a
new session with the lorebook you wanted.

```ts
// Before: a node that read a lorebook into the session.
.outlet('read', ($) => C.attachLorebook.v1({ lorebookId: $.pick.lorebookId }))

// After: write what you need into the lorebook the session already has
// (`$.pick` is the same upstream node; `name` and `content` are its text out-ports).
.outlet('save', ($) => C.createLoreEntry.v1({ name: $.pick.name, content: $.pick.content }))
```

**What a stored pipeline that still names it does.** The run halts at that node with the sentence
below. `checkInstall` refuses a plugin that pins it (`E_UNKNOWN_TYPE`) and gives the same sentence
as the `fix`. Both read `removedNodeDefinitionSentence`, so the sentence lives once.

> Reading a lorebook into a session was removed in 0.6: a session keeps the lorebook it started
> with. Write into the session's lorebook instead, or start a new session with that lorebook.

`writes.library.sessions` stays declared (a published name) but nothing reads it since this removal.

### `turnOrderSpec({ swaps, advise, events })` — removed (TN4, 2026-11-18)

**Why.** A genre's turn order is a set of options on Turn order asked, one pipeline each (§1e),
not one pipeline with a strategy swapped in, a `decide` junction for the model path and a list
of events it is bound on. An option's causes are its registration's `when`, not its document.

**Old → new.** Drop `swaps`: register one option per strategy. Drop `advise`: the model option is
`modelTurnOrder(genre, { id })` (node `advise`). Drop `events`: put the ids in the registration's
`when`. `strategy` takes a task pin or an oracle pin; `sessionSettings: true` marks `pool` and
`mentioned` for session settings (what `swaps` implied).

```ts
// Before: one document, bound on every event, strategies swapped in.
const doc = turnOrderSpec({ id: 'acme.rp:spec/tavern-turn-order', genre: tavern,
  events: [sessionEvents.messageCompleted], strategy: C.turnRoundRobin, swaps: [C.turnRandom] })

// After: one option per strategy, registered once on Turn order asked.
const roundRobin = roundRobinTurnOrder(tavern, { id: 'acme.rp:spec/tavern-turn-order', sessionSettings: true })
const random = randomTurnOrder(tavern, { id: 'acme.rp:spec/tavern-turn-order-random', sessionSettings: true })
const when = { on: 'event.asked', in: [eventIdOf(sessionEvents.messageCompleted)] }
register(coreEvents.turnOrderAsked, roundRobin, { label: 'Round robin', when, default: true })
register(coreEvents.turnOrderAsked, random, { label: 'Random', when })
```

### `turnStrategyNode({ advise })` — removed (TN4, 2026-11-18)

**Why.** The strategy node's key no longer depends on a model path: a task pin is the node
`strategy`, an oracle pin the node `advise`.

**Old → new.** Name the key: `'strategy'`, or `'advise'` for the model option.

```ts
// Before
.scripts(turnStrategyNode({ advise }), chain)
// After
.scripts('strategy', chain)
```

### `TURN_ORDER_EVENTS`, `TURN_ORDER_NARRATOR_EVENTS` — removed (TN4, 2026-11-18)

**Why.** A genre states its causes in its option's `when`, over `event.asked`; no shared list of
events a spec is bound on exists.

**Old → new.** List the ids in the genre's own constant and read them in `when`.
`DUNGEON_CRAWLER_TURN_ORDER_EVENTS` stays (the same six events).

```ts
// Before
events: [...TURN_ORDER_EVENTS, sessionEvents.annexChanged]
// After
when: { on: 'event.asked', in: [sessionEvents.messageCompleted, sessionEvents.annexChanged] }
```

### `TurnOrderHandle.events`, `TurnOrderHandle.strategyNode` — removed (TN4, 2026-11-18)

**Why.** A handle holds options; each option has its own causes (`when`) and its own strategy
step (`strategy`, the definition id it pins).

**Old → new.** Read `handle.options`: each `{ spec, build, label, strategy, when, default? }`.

```ts
// Before
for (const id of handle.events) register(eventOf(id), handle.build())
// After
for (const o of handle.options) register(coreEvents.turnOrderAsked, o.build(), { label: o.label, when: o.when })
```

### `TURN_STRATEGY_NAMES` — removed (TN4, 2026-11-18)

**Why.** The names map was a copy for the widget's bundle; the one reader is `turnStrategyName`.

**Old → new.** Call `turnStrategyName(strategyId, t)` from `@serene-pub/core-catalog/turn-order`.

```ts
// Before
const name = TURN_STRATEGY_NAMES['core:task/turn-random']
// After
const name = turnStrategyName('core:task/turn-random@1', t)
```

### `TURN_MODE_FIELD` and the `turnMode` field; `AUTO_ADVANCE_FIELD`'s `off` · `next` · `round` — removed (TC1, TN4, 2026-11-18)

**Why.** The model deciding who speaks is a turn order option (`modelTurnOrder`), not a genre
field. Auto-advance is an on / off switch, and how far "on" runs is the genre's own second key,
so core has no silent default.

**Old → new.** Drop `turnMode`; register `modelTurnOrder` on Turn order asked. Declare
`AUTO_ADVANCE_FIELD` (a boolean, on by default) and state how far it runs: declare your own
`autoAdvanceRuns` field (`next` · `round`), or pin it in the genre's `settings`. A genre that
declares the switch and states no extent fires nothing, and a genre that never declared
Auto-advance is off; in both the session's owner is told.

```ts
// Before
fields: { autoAdvance: { ...AUTO_ADVANCE_FIELD, default: 'round' }, turnMode: TURN_MODE_FIELD }
// After
settings: { autoAdvanceRuns: 'round' },
shape: { fields: { autoAdvance: AUTO_ADVANCE_FIELD } },
```

**What a build and an install say.** `genreWarnings` (through `autoAdvanceWarnings`) warns, and
never refuses, for a genre with no `autoAdvance` field and for one that declares it and states no
extent. The CLI prints each as `W_AUTO_ADVANCE`; the app's install report carries them.

> This genre declares no Auto-advance, so nothing starts by itself in its sessions; the session's owner is told so on the Turn line. Declare the field to offer the switch.

> This genre declares Auto-advance and says nothing of how far it runs, so it never fires; the session's owner is told so on the Turn line. Pin autoAdvanceRuns in the genre's settings, or declare it as a field to offer the choice.

The CLI's `W_AUTO_ADVANCE` also warns (🚧) when a genre pins `autoAdvanceRuns` in its settings and its create pipeline's own `genre` block omits it or states another value: a session resolves its settings from the create row's block, so state `settings: <your genre>.settings` there too.

**A pipeline with no name.** The CLI warns `W_PIPELINE_UNNAMED` (🚧, never refuses) for a pipeline that offers session settings (a node with `expose.session` or `swaps`) and that no registration, in a genre's defaults, a preset or a turn order option, labels: its owner reads the settings card under its slug. Name it with `register(trigger, spec, { label })`.
