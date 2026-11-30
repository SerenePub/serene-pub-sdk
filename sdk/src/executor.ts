/**
 * A minimal executor — enough to run a compiled document and produce a receipt.
 *
 * Not the real thing, but it enforces the laws the design says the executor owns:
 * discriminated results including halt, per-run seed, timeouts that bound execution
 * but never waiting, consumption budgets, per-kind injection, and core-emitted events.
 */

import { JUNCTION_CLAUSE_PORTS, envoyConfigKeysOf, type SpecDocument, type DocNode } from './document.js'
import { AMBIENT_SCRIPT_EXTRAS, getDefinition, opensLiveRow, removedNodeDefinitionSentence, seamsOf, type Kind, type Seam } from './descriptors.js'
import type { SeamAddress } from './scripts.js'
import { packageEventById } from './events.js'
import { collectDataRefs, isSlotRef, type SlotRef } from './refs.js'
import type {
	Receipt,
	NodeReceipt,
	NodeSwap,
	Outcome,
	ReceiptMeta,
	ScriptApplicationRecord,
} from './receipt.js'
import {
	resolveConfigSources,
	type ScopeKind,
	slotConnectionId,
	slotConnectionModelId,
	SLOT_VALUE,
	type ConfigWorld,
	type ResolvedConfig,
	type ResolvedConnection,
} from './config.js'
import { resolveSamplingValues } from './sampling.js'
import type { CapabilityId, CapabilitySet, Grade, OptionalCapsOf } from './capabilities.js'
import {
	hashPayload,
	isGated,
	resolvePosition,
	type Reviewer,
	type ReviewRecord,
} from './review.js'
import { isSecret } from './settings.js'
// The verdicts the run hears (01 §13): F39 at `resolveInput`, R-2 at the
// node, R-20 at a status. `verdicts.ts` reads only leaf vocabulary.
import { i18nVerdict, provisionalVerdict, refusalText, settingsTravelVerdict } from './verdicts.js'
import { i18nText } from './i18n.js'
import { previewTarget, roughTokens, type PreviewReport, type PreviewBlock } from './preview.js'
import { resolveClauseMode } from './clauses.js'
import { ITEM as ITEM_KEY } from './scope.js'
import { predicateHolds, readPath, truthy } from './predicates.js'
import { isAllocatedContext, measureWire, type AllocatedContext, type WireMeasure } from './wire.js'

// ── The reference behind a resolved slot ────────────────────────────────────

/**
 * The row a resolved ref slot's VALUES were read from.
 *
 * ## Why this exists
 *
 * `connection` and `sampling` are both ref slots, and `resolveSlot` returns two
 * different KINDS of thing for them: a connection resolves to a *reference*
 * (`{ id, kind, metadata }` — material is injected at call time), while sampling
 * resolves to the config's *values*, deliberately without an id, because the
 * nodes that read a sampling slot need the numbers. `core:task/context-budget@1`
 * derives the token budget from `contextTokens`, and the summarize batch cutter
 * fits a transcript into that same window.
 *
 * A host, however, does not send values — it sends a request built from a
 * `sampling_configs` ROW, so what it needs from this slot is the row id. It read
 * one off the connection slot's `{ id }` and found nothing on sampling's, which
 * a host cannot distinguish from "this node picked nothing" — so a per-node pick
 * moved the budget while the request went out on the capability default. The
 * budget was computed against one window and the prompt sent against another.
 *
 * ## Why a symbol, and why `Symbol.for`
 *
 * The values object is read by nodes, hashed into a plugin node's RNG label,
 * and written into the receipt. An ordinary key would show up in all three:
 * `Object.keys`, `JSON.stringify` and `for…in` skip symbol keys, so this is
 * invisible to every value reader while object spread — which copies own
 * enumerable symbol properties — still carries it to the host.
 *
 * `Symbol.for` rather than `Symbol()` because the registry is process-wide: two
 * copies of this module (a `dist` build and a source import, say) still agree on
 * the key. A `Symbol()` would differ between them and the reference would vanish
 * again, silently — which is the exact failure mode this whole mechanism exists
 * to end.
 *
 * ⚠ **It does not survive serialization**, by construction. That is safe only
 * because the one consumer — the host's `call` — runs in-process with the
 * binding that forwards it. Plugin node bindings receive their input across a
 * sandbox transport and get no `ctx.call`, so none of them can be on the reading
 * end today. If a plugin node ever gains the ability to dispatch, this reference
 * has to be re-projected at that transport rather than assumed to cross it.
 * @experimental
 */
export const SLOT_REF = Symbol.for('@serene-pub/sdk:slot-ref')

/**
 * The row id carried alongside a resolved slot's values, if there is one.
 *
 * Absent means "this node named nothing" — never "the id was lost". Read through
 * this rather than by indexing the symbol, so a host never has to know how the
 * reference is attached.
 * @internal
 */
export function slotRef(value: unknown): string | number | null {
	if (!value || typeof value !== 'object') return null
	const id = (value as Record<symbol, unknown>)[SLOT_REF]
	return typeof id === 'string' || typeof id === 'number' ? id : null
}

// ── Results ─────────────────────────────────────────────────────────────────

/** @experimental */
export type Result<T = unknown> =
	| { kind: 'ok'; value: T }
	| { kind: 'err'; reason: string }
	| { kind: 'cancelled'; reason?: string }
	| { kind: 'halt'; reason: string }

/** @public */
export const ok = <T>(value: T): Result<T> => ({ kind: 'ok', value })
/** @experimental */
export const err = (reason: string): Result<never> => ({ kind: 'err', reason })
/** @public */
export const halt = (reason: string): Result<never> => ({
	kind: 'halt',
	reason,
})
/** @experimental */
export const cancelled = (reason: string): Result<never> => ({
	kind: 'cancelled',
	reason,
})

// ── The union shape for gather, each, loop and junction clauses (13 §1) ─────

/**
 * One entry per branch, in **declaration order** — never completion order, which is
 * the same rule event dispatch already follows, so the system has one
 * ordering rule rather than two.
 * @experimental
 * @ruling 11 §3
 */
export interface BranchResult {
	branchKey: string
	index: number
	result: Result
	/**
	 * junction clauses only: whether this branch's predicate selected it.
	 * A skipped branch publishes `halt('not selected')` with `fired: false`;
	 * the union's `ok`/`values` read the fired branches. Absent on
	 * async/map/loop, whose branches all ran by construction.
	 * @ruling 20 §10
	 */
	fired?: boolean
}

/** What a clause publishes. `main` aliases `branches` so `$ref(clauseId)` works bare. @experimental */
export interface BranchResults {
	branches: BranchResult[]
	main: BranchResult[]
	/** The `ok` values in order — what a downstream fold actually wants. */
	values: unknown[]
	ok: boolean
}

/**
 * Values are scoped, not global.
 *
 * A single shared map cannot hold two iterations of a map at once, which is why the
 * earlier draft forced every map sequential. A scope chain fixes that and is also what
 * makes nested clauses correct: an iteration writes into its own scope and reads through
 * to its parent, so two iterations never see each other's intermediate values.
 */
class ValueScope {
	private own = new Map<string, unknown>()
	constructor(private parent?: ValueScope) {}
	get(k: string): any {
		return this.own.has(k) ? this.own.get(k) : this.parent?.get(k)
	}
	has(k: string): boolean {
		return this.own.has(k) || !!this.parent?.has(k)
	}
	set(k: string, v: unknown) {
		this.own.set(k, v)
	}
	child() {
		return new ValueScope(this)
	}
}

// ── The discriminated write result (13 §7j-b) ───────────────────────────────

/** @experimental */
export type WriteResult =
	| { status: 'committed'; ids: Record<string, unknown> }
	| { status: 'pending'; proposalId: string }

/** @experimental */
export const isCommitted = (w: WriteResult): w is Extract<WriteResult, { status: 'committed' }> =>
	w.status === 'committed'

import type { LogLevel } from './hooks.js'
import { isStatusText, sameStatus, type LastStatus, type StatusText } from './status.js'

// ── Injection surfaces, per kind (F11) ──────────────────────────────────────

/** @experimental */
export interface TaskCtx {
	/**
	 * Only present when the descriptor declares randomness — keeps Tasks pure.
	 * @ruling F11
	 */
	random?: () => number
	signal: AbortSignal
	/**
	 * Says this node is still making progress.
	 *
	 * A definition whose `timeoutKind` is `'idle'` is timed on the gap
	 * between signs of progress rather than on its whole run: each `pulse()`
	 * restarts that window. A long reply streaming steadily never times out;
	 * one that goes quiet for the definition's `timeoutMs` does. The instance
	 * ceiling (`RunOptions.timeoutCeilingMs`) still bounds the invocation, so
	 * pulsing never runs a node forever. On a `'wall'` definition it does
	 * nothing — that clock was never about progress.
	 *
	 * Cheap enough to call on every chunk. The host is handed the same
	 * function for the request it performs on a node's behalf
	 * (`CallHandles.pulse`), so an oracle that only calls `ctx.call` gets its
	 * stream counted without doing anything; call it yourself when the work
	 * is your own (a long loop, a read in pages).
	 *
	 * **Not** `progress` (a message for display, never timed) and **not**
	 * `status` (what the person watching is told). Nothing is recorded.
	 *
	 * Always supplied by the executor; optional on the type for the reason
	 * `status` is — an older host and a hand-built ctx in a test are still a
	 * `TaskCtx` — so a handler calls it as `ctx.pulse?.()`.
	 *
	 * ⏳ Core handlers only today: a process-transport plugin hook's ctx
	 * carries `{ input }` (see `status`), and its own timeout is the host's.
	 * @ruling F36
	 */
	pulse?(): void
	progress(message: string): void
	/**
	 * What this node is doing, for the person watching.
	 *
	 * Callable at any point, by any kind: a query says *{speaker} is
	 * thinking*, the oracle five nodes later says *{speaker} is typing*. The
	 * text is a locale map with `{vars}`; the client resolves the locale, and
	 * `{speaker}` is the one variable the host fills (a handler is blind to
	 * who is speaking, and stays so). A status persists until the next one
	 * or the run's end; the host hears each change through
	 * `RunOptions.onStatus`.
	 *
	 * **Ephemeral**: never a parameter, never declared on the
	 * definition, never a node row on the receipt. The one record the
	 * receipt keeps is the *last* status, and only when the run ended
	 * `halt`, `err` or `cancelled` — `Receipt.lastStatus`. A malformed text
	 * (no `en`) is dropped with a note on the node row rather than failing
	 * the node: a typo in a status must never cost somebody their reply.
	 *
	 * Always supplied by the executor; optional on the type for the same
	 * reason `reportCacheUsage` is — an older host, and every hand-built
	 * ctx in a test, is still a `TaskCtx` — so a handler calls it as
	 * `ctx.status?.(…)`. A status is progress, and progress must never be
	 * the reason a handler throws.
	 *
	 * ⏳ A process-transport plugin hook's ctx carries `{ input }` only
	 * today; `ctx.status` is core-handler only until the sandbox ctx is
	 * projected. A plugin node calling it sees nothing throw — the
	 * optional-chain above is what makes that quiet rather than a crash —
	 * it just has no status to set.
	 * @ruling R-19, F34, U6
	 */
	status?(text: StatusText): void
	/**
	 * Which iteration of an `each` or `loop` body this invocation is —
	 * present only inside one, the `random` posture. `index` is 0-based;
	 * `count` is how many the `each` has and is absent inside a `loop`,
	 * whose `max` is a ceiling rather than a total. Identity for a status
	 * (*summarising part 2 of 5*), never a value: the item itself arrives on
	 * the port the spec wired.
	 */
	iteration?: { index: number; count?: number }
	log(level: LogLevel, message: string, detail?: unknown): void
	/**
	 * This run's tokenizer, already loaded and therefore **synchronous**.
	 *
	 * The same function the wire measurement and the receipt use, so a binding
	 * that counts a candidate and the executor that later checks whether the
	 * formed payload fits are measuring with one instrument. That is the whole
	 * reason it is granted rather than left to each binding: retrieval decides
	 * a candidate's cost, ranking spends a budget in those units, and Assemble
	 * allocates over the integers they produced — three steps that must agree,
	 * and did not while each reached for `roughTokens` independently.
	 *
	 * Always present. It is `roughTokens` when no tokenizer was configured or
	 * the configured one could not be loaded (`RunOptions.tokenizer`), never
	 * absent, so a binding never needs a fallback of its own — a binding's own
	 * fallback is how the two sides start disagreeing again.
	 */
	countTokens(value: unknown): number
	/**
	 * The interior-point broker — present **only** when the
	 * descriptor declares `scriptPoints` and the host supplied an engine, the
	 * `declaresRandomness` posture: which nodes can run scripts, and where, is
	 * answerable from the document. The binding provides the *moment*; the
	 * user's configuration provides the *content* — a point name is the only
	 * thing that can be passed, never script ids, and an undeclared point
	 * throws. Applications land in the receipt marked `appliedBy: 'binding'`.
	 *
	 * `apply` is the broker: whatever the point's kinds flow — a string, a
	 * selection, a cast — goes in and the chain's fold comes back, or the
	 * input unchanged when nothing was attached. `applyText` is the
	 * text-only spelling it began as, kept as a typed alias.
	 * @ruling 18 §4e, 18 §4e (v1)
	 */
	scripts?: {
		apply(point: string, value: unknown): Promise<unknown>
		applyText(point: string, text: string): Promise<string>
	}
}
/** @experimental */
export interface QueryCtx extends TaskCtx {
	read(table: string, q?: unknown): unknown
	/**
	 * Deliberately absent: fetch. A Query may not reach the network.
	 * @ruling 16 §1
	 */
}
/** @experimental */
export interface OracleCtx<Caps extends CapabilityId = CapabilityId> extends TaskCtx {
	/** Material is injected here per call and never readable from config. */
	call(payload: unknown): Promise<unknown>
	connectionMetadata: Record<string, unknown>
	sampling: Record<string, unknown>
	reportUsage(tokens: number): void
	reportSampling(applied: Record<string, unknown>, ignored: string[]): void
	/**
	 * What the provider REPORTED about this call's prompt, as opposed to what
	 * the run spent on it (`reportUsage`).
	 *
	 * ⚠ **Recording only.** Nothing here is charged to the budget, nothing is
	 * reordered, and a binding that calls this has changed no request. It exists
	 * so "is the prompt caching I am paying for actually happening" has an
	 * answer on the receipt instead of nowhere.
	 *
	 * ⚠ **Pass only the numbers the service actually gave.** An absent field
	 * stays absent on the receipt: "does not report reuse" and "reused nothing"
	 * are opposite findings and a zero collapses them.
	 *
	 * Optional so that an older host, and every hand-built ctx in a test, is
	 * still a `OracleCtx` — the binding calls it as `ctx.reportCacheUsage?.()`.
	 */
	reportCacheUsage?(usage: { prompt?: number; cached?: number; cacheWrite?: number }): void
	/**
	 * Is this capability available on the connection actually bound?
	 *
	 * Returns the GRADE rather than a boolean, so a binding can tell "the API
	 * does this itself" from "we are emulating it" — the two have different costs
	 * and sometimes different output. `false` means no, and 0 never escapes as a
	 * grade, so a plain truthiness test is correct.
	 *
	 * A grade is read against the capability's own bands (`topGrade(id)` is its
	 * best), never against a global scale: `1` is a middling `tools` and the very
	 * best `text->image` there is.
	 *
	 * **Only the ids this node declared `optional` are askable.** A `requires` id
	 * is guaranteed by the time a binding runs — asking would be dead code — and
	 * an undeclared id is a question the node has no business asking, so both are
	 * compile errors when the binding is written through `providerBinding()`.
	 *
	 * The fallback is the author's to write. That is the ruling: the type system
	 * makes absence impossible to *forget about*, and what to do instead is a
	 * decision only the author can make.
	 */
	can(id: Caps): Grade | false
}
/** @experimental */
export interface OutletCtx extends TaskCtx {
	commit(payload: unknown): Promise<Record<string, unknown>>
	emit(handle: string, payload: unknown): void
}

/** @experimental */
export type Hook = (input: any, ctx: any) => Result | Promise<Result>

/**
 * An oracle handler, with `ctx.can()` narrowed to what its own definition declared.
 *
 * The one hop that matters. `pin` already carries the descriptor's literal type
 * through, so reading `optional` off it here is enough — there is no need to
 * thread capability generics through a catalog and a binding map, and every hop
 * that does not exist is a hop that cannot silently widen to `string` and take
 * the safety with it.
 *
 * ```ts
 * providerBinding(C.generateText, async (input, ctx) => {
 *   ctx.can('json_schema')   // ✅ declared optional on the connection slot
 *   ctx.can('grammar')       // ❌ compile error — this node never declared it
 * })
 * ```
 * @experimental
 */
export function providerBinding<
	D extends { slots?: Record<string, { optional?: readonly CapabilityId[] }> },
>(
	// The PINNED form only. A `{descriptor: D} | D` union here looks more
	// permissive and is strictly worse: inference across a union falls back to
	// the constraint, `D['slots']` widens, and `can()` silently becomes `never`.
	_type: { descriptor: D },
) {
	// CURRIED on purpose. Passing the type and the callback to one call means the
	// callback's `ctx` is contextually typed while `D` is still being inferred,
	// so it resolves against the constraint rather than the argument and `can()`
	// collapses to `never` — compiling fine, narrowing nothing. Splitting the
	// calls forces `D` to settle first.
	return (
		fn: (input: any, ctx: OracleCtx<OptionalCapsOf<D['slots']>>) => Result | Promise<Result>,
	): Hook => fn as Hook
}

/** @experimental */
export interface Bindings {
	[definitionIdAtVersion: string]: Hook
}

// ── Deterministic RNG from the run seed (F11) ───────────────────────────────

/** @internal */
export function seededRandom(seed: string): () => number {
	let h = 2166136261
	for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
	return () => {
		h = Math.imul(h ^ (h >>> 15), 2246822507)
		h = Math.imul(h ^ (h >>> 13), 3266489909)
		return ((h ^= h >>> 16) >>> 0) / 4294967296
	}
}

// ── Node lifecycle events (progress, F34) ───────────────────────────────────

/**
 * One node invocation, starting or settling. Identity only — no payloads, no
 * values: this exists so a progress card can say "step 3 of 7 · drafting",
 * and anything richer belongs to the receipt.
 * @experimental
 */
export interface NodeEvent {
	phase: 'start' | 'end'
	nodeKey: string
	definitionId: string
	/**
	 * The node's kind, typed so a consumer that compares it against a
	 * spelling the vocabulary has since retired fails to compile rather than
	 * silently never matching (a past rename left one progress card dead).
	 * @ruling U3
	 */
	kind: Kind
	/** Invocations begun so far — a done-count, monotonic within the run. */
	seq: number
	/**
	 * Nodes the document declares. A floor, not a total: map fan-out adds
	 * invocations at runtime, so `seq` may legitimately pass it.
	 */
	declared: number
	iteration?: number
	/** Present on `end`. */
	result?: Result['kind']
}

// ── Script chains (18 §4a) ──────────────────────────────────────────────────

/**
 * One declared hook, as the applier sees it: the address, the phase, and the
 * declaration's attachment rule. The executor computes this from the type's
 * `scripts` slot; the applier never reads a descriptor.
 * @experimental
 */
export interface ScriptHookSite {
	nodeKey: string
	definitionId: string
	/**
	 * The seam's address — `in:<port>`, `out:<port>` or `<pointKey>`
	 * (`SeamAddress`). The one spelling of where a
	 * chain ran; `slot`/`phase`/`port` stay beside it for one release (⏳).
	 * @ruling PLAN-script-placement D1
	 */
	at: SeamAddress
	slot: string
	phase: 'before' | 'after'
	port: string
	accepts: string[]
	extras: string[]
	/**
	 * Who triggered the application: the executor at a declared port hook
	 * (`substrate`, the default), or a binding invoking a declared interior
	 * point through `ctx.scripts` (`binding`). The applier records it
	 * per link, so hook interiors letting user policy in stay visible.
	 * @ruling 18 §4e
	 */
	origin?: 'substrate' | 'binding'
}

/** A site's extras: the slot's own, then the ambient set, each once. */
const withAmbientExtras = (own: readonly string[] = []): string[] => [
	...new Set([...own, ...AMBIENT_SCRIPT_EXTRAS]),
]

/** @experimental */
export interface ScriptChainOutcome {
	value: unknown
	applications: ScriptApplicationRecord[]
	/**
	 * What the applier had to say about the chain AS A WHOLE, beside the
	 * per-link records — a value it declined to hand on, say. Folded into the
	 * node's `notes` on the receipt, so a reader finds it where the node's
	 * other asides are rather than under a link that did nothing wrong.
	 */
	notes?: string[]
	/**
	 * The chain cannot be allowed to run on without it: the node halts with
	 * this reason, and the run reports `outcome: 'halt'`, `haltReason`,
	 * `haltNodeKey` as for a review rejection. Set by the host applier for two
	 * cases — a `text/stop` guard whose seam no longer resolves, and 🚧 a
	 * script STEP (`core:task/run-script@1`) whose script failed: its answer
	 * is its script's (2026-10-19). A stop *verdict* still truncates.
	 *
	 * At a port seam the halt lands before the binding (`in:`) or in place of
	 * its result (`out:`; an outlet's write has already happened). At an
	 * interior point the broker throws so the binding stops where it stands,
	 * and the node's result is `halt` even if the binding catches the throw.
	 * @ruling PLAN-script-placement D4, R-O2
	 */
	halt?: { reason: string }
}

/**
 * Thrown out of `ctx.scripts.apply` when the applier asks the node to halt
 * (`ScriptChainOutcome.halt`), so a binding mid-work stops at the point. The
 * executor turns the node's result into `halt` whatever the binding does with
 * it.
 * @experimental
 */
export class ScriptSeamHalt extends Error {
	constructor(readonly reason: string) {
		super(reason)
		this.name = 'ScriptSeamHalt'
	}
}

/**
 * The host's script engine, behind a seam.
 *
 * The executor owns *where* chains apply — the substrate placement that keeps
 * a binding unable to see or decline one — and the host owns *how* a script
 * runs, because the sandbox is an engine choice the SDK must not embed. The
 * contract the applier must keep is the script law set: a failing link degrades
 * (skip it, record `err`, continue), transforms fold in order, verdicts
 * reduce to the earliest index, and every link comes back as an application
 * record whatever happened. A *thrown* applier is treated as engine failure:
 * the value passes through unchanged and the failure is recorded — a broken
 * engine must never cost somebody their reply, and must never vanish either.
 * @experimental
 * @ruling 18 §4a, §7, 18, S2
 */
export type ScriptChainApplier = (
	site: ScriptHookSite,
	/** The resolved slot value — an ordered list of script row ids. */
	chain: unknown,
	/** The current value at the site's port. */
	value: unknown,
) => Promise<ScriptChainOutcome>

// ── Run options ─────────────────────────────────────────────────────────────

/** A run's place in a tree of runs — see `RunOptions.lineage`. @experimental */
export interface RunLineage {
	parentRunId: string
	rootRunId: string
	/** 0 for a root; a child is its parent's depth plus one. */
	depth: number
}

/** @experimental */
export interface RunOptions {
	input: unknown
	bindings: Bindings
	world?: ConfigWorld
	seed?: string
	runId?: string
	triggerSource?: Receipt['triggerSource']
	triggerRef?: string
	actorUserId?: string
	/**
	 * Who portrays each participant this run concerns — the host's answer,
	 * resolved before `run` is called and stamped on the receipt at
	 * construction, so it is pinned before the first node. The
	 * executor never reads it and no node can: a definition that needs the
	 * answer declares an in-port and the host wires it.
	 * @ruling R-21 (4)
	 */
	portrayals?: Receipt['portrayals']
	/**
	 * The swaps the host seated before calling `run`, by node key: the
	 * document's `definitionId` there is already the swap, and this names the
	 * pin it replaced and whose choice it was. Recorded on that node's row as
	 * `swap`; every other node's row says `swap: null` — the pin ran. Pass
	 * `{}` when nothing was swapped; left out, rows carry no `swap` at all,
	 * because the executor cannot tell a pin from a swap it was not told
	 * about. The executor never resolves a swap itself.
	 * @experimental 🚧
	 */
	swaps?: Record<string, NodeSwap>
	/**
	 * Host facts about how the run was reached (`ReceiptMeta`), recorded
	 * verbatim on the receipt at construction.
	 * @experimental 🚧
	 */
	meta?: ReceiptMeta
	/**
	 * Where this run stands in a tree of runs (its *lineage*): the run
	 * that dispatched it, the root of the tree, and how deep. Stamped on the
	 * receipt at construction as `parentRunId`, `rootRunId` and `depth`; a
	 * run nothing dispatched is its own root at depth 0. The host enforces
	 * the per-root caps at dispatch (`form-addressed`) and reads these
	 * back off the receipt; the executor only records them.
	 * @ruling 01 §8, U5d
	 */
	lineage?: RunLineage
	/**
	 * Instance ceiling — config may not exceed it. Caps every
	 * definition's `timeoutMs`, and is also the absolute bound on an `idle`
	 * definition's invocation: pulses restart its window, never this.
	 * @ruling F36
	 */
	timeoutCeilingMs?: number
	/**
	 * 🚧 Apply no step time limit for this run: neither a definition's `timeoutMs`
	 * nor `timeoutCeilingMs`. A pub's diagnostic switch (an administrator finding
	 * out whether a time limit is what stops a step); a stuck step then waits until
	 * the host stops the run. The executor does not abort a node in flight on
	 * `cancelSignal` (it is checked between nodes), so the host's stop must reach
	 * the requests the node waits on — core's does: every request it performs
	 * listens to the run's own signal. Limits a host enforces inside its own
	 * calls (a sandbox's deadline, a connection's idle watchdog) are the host's and
	 * are not touched. Read once, at the run's start.
	 * @experimental
	 */
	stepTimeLimitsOff?: boolean
	/**
	 * Force every clause sequential, as an admin may.
	 * @ruling 01 §4
	 */
	forceSequential?: boolean
	budget?: { tokens?: number; nodeExecutions?: number }
	/** Which subscribers core would dispatch to, for the emitted record. */
	subscribers?: Record<string, number>
	/**
	 * Simulated wait — never counted against a timeout.
	 * @ruling 01 §5
	 */
	now?: () => number
	/**
	 * Host-supplied review resolver. `sync` parks on it; waiting is free.
	 * @ruling F13
	 */
	reviewer?: Reviewer
	/**
	 * Host-supplied script engine. Absent means no chains apply —
	 * a host that has not built the sandbox runs every spec exactly as before,
	 * which is what makes this seam additive.
	 * @ruling 18 §4a
	 */
	applyScripts?: ScriptChainApplier
	/**
	 * Node lifecycle observation, for progress display and nothing else.
	 *
	 * Fired as each node's invocation starts and again when it settles, with
	 * enough identity to drive a progress card — never the payload. Progress is
	 * not a second receipt: it carries no values, it is not recorded, and a
	 * host that wants what ran reads the receipt afterwards. Inherent to
	 * every run rather than wired per trigger, which is what lets any UI show
	 * "step 3 of 7" without knowing what the pipeline does.
	 * @ruling F34
	 */
	onNode?: (event: NodeEvent) => void
	/**
	 * A node set its status — `ctx.status` on any kind's ctx.
	 *
	 * Fired with the node's key and the text as the handler wrote it: the
	 * host fills `{speaker}` (`HOST_FILLED_STATUS_VARS`), routes the text to
	 * the run's live row, its progress card and the session list, and
	 * resolves nothing — the locale is the client's. Fired only when the
	 * text CHANGES: a second node repeating the status the first set is not
	 * a new status, and six parallel retrieval reads all saying *thinking*
	 * are one status, not six. Ephemeral like `onNode`: not recorded,
	 * except as `Receipt.lastStatus` on a run that did not end `ok`. An
	 * observer that throws is its own problem.
	 * @ruling R-19, F34
	 */
	onStatus?: (nodeKey: string, text: StatusText) => void
	/**
	 * Time this run sat in the admin-visible queue before being dequeued.
	 * Recorded, and deliberately **not** added to any elapsed figure: queue wait
	 * consumes no budget and trips no timeout — a run's clock starts
	 * when it is dequeued.
	 * @ruling 13 §3, F13, F36
	 */
	queuedMs?: number
	/**
	 * Checked between nodes. Returning a value stops the run as `cancelled`, with the
	 * actor recorded — so "an admin stopped it" stays distinguishable from "it broke",
	 * which is why there are four result kinds rather than three.
	 * @ruling 13 §3
	 */
	cancelSignal?: () => { by: string; reason: string } | undefined
	/**
	 * 🚧 Promises the host hands this run: every write-class outlet of the run
	 * (`effects: 'write'`) waits, before it starts, until every promise given has
	 * settled — resolved or rejected. Reads, prompts and model calls do not wait.
	 * A rejected promise opens the gate as a resolved one does: the earlier run's
	 * failure is its own, and this run proceeds. The wait is not execution, so no
	 * timeout clock runs on it. The executor never inspects what the promises
	 * stand for; the host decides when each settles. A Stop (`cancelSignal`) is
	 * read when the gate opens: a run stopped while waiting ends `cancelled`
	 * once released, and writes nothing. Absent or empty: no wait.
	 * @experimental
	 * @ruling RG3, RN1
	 */
	writeAfter?: readonly Promise<unknown>[]
	/**
	 * Compact a receipt that halts before any effectful node: trigger, spec version,
	 * halt node/reason and elapsed, with no payloads and no node rows.
	 *
	 * Defaults to on **for event-triggered runs only**. That is where the multiplier
	 * lives — a hot event × every subscribed pipeline × every message, where most
	 * subscribers halt immediately and that is success. A run someone started
	 * by clicking happens once per click and keeps its full detail.
	 * @ruling 13 §2, 01 §5
	 */
	compactHaltReceipts?: boolean
	/**
	 * Debug mode in chat: run normally, then **halt at the pre-call substrate** instead of
	 * invoking the oracle — after the input resolves and the payload is formed, so the
	 * numbers shown are the numbers that would have been sent (src/preview.ts).
	 *
	 * `true` stops at the first oracle **on the spine**; pass `atNode` to override. The
	 * preview costs whatever ran before it, including the embedding call inside the gather
	 * block — a preview that skipped retrieval would show a context nobody would get.
	 *
	 * A preview is a **dry run** unless `dry` says otherwise — see there. The
	 * pipeline creates its own reply row now, as an outlet placed before
	 * the oracle; a preview that committed it would leave a row behind for
	 * every token estimate.
	 * @ruling R-17
	 */
	preview?: boolean | { atNode?: string }
	/**
	 * Perform no writes.
	 *
	 * Every outlet still runs — its binding is invoked, its payload is formed,
	 * the review gate still sees it — but `ctx.commit` returns a **synthetic
	 * id** (`dry:<nodeKey>`) instead of reaching the host, `ctx.emit` reaches
	 * nothing, the node row is marked `dry: true`, and the event the write
	 * would have caused is recorded flagged `dry` rather than as emitted.
	 * Downstream nodes read the synthetic id exactly as they would a real one,
	 * so the run's shape is the shape a real run has.
	 *
	 * Defaults to `true` when `preview` is set and `false` otherwise. Pass it
	 * explicitly to run a document to completion without leaving anything
	 * behind — the oracle is still called, because nothing here is a stand-in
	 * for the model.
	 *
	 * ⚠ **For a plugin author:** a preview of your spec performs none of its
	 * writes, including any outlet you placed *before* the node the preview
	 * halts at — that outlet runs, its binding is invoked, and its commit is
	 * a synthetic id. If a downstream node in your spec needs a real row to
	 * exist during a preview, that is a design to reconsider rather than a
	 * flag to flip: there is no per-outlet exemption, and `dry: false` on a
	 * preview is the host's call, not the document's.
	 * @ruling R-21 (1), F36
	 */
	dry?: boolean
	/**
	 * The run has ended, whatever way it ended.
	 *
	 * Called exactly once, after the receipt is final and before it is
	 * returned, with the outcome and the run's **live row** — the row the most
	 * recent live-row outlet committed (see `Descriptor.liveRow`). This is the
	 * one seam a host has for the guarantee no node can give: a run stopped
	 * mid-stream has nothing left to run, so the row its placeholder created
	 * would stay generating forever unless the host finalises it here. The
	 * partial text is the host's — it owns the stream — which is why the
	 * summary carries the row and not the text.
	 *
	 * Awaited, so a host can finish its row before the receipt is stored. A
	 * throwing hook is absorbed: finalising a row is the host's promise to its
	 * users, and a broken promise must not also cost the receipt.
	 *
	 * **Whatever way it ended** includes the run throwing. A host seam that
	 * fails outside a binding — a reviewer, a slot resolution — propagates
	 * out of `run`, and before this was a `finally` it propagated past the
	 * hook, so the placeholder a fresh turn had made stayed generating with
	 * nobody left to finish it. Now the hook fires first with `kind: 'err'`
	 * and `error` set to the thrown object, and the throw continues after it.
	 */
	onRunEnd?: (end: RunEnd) => void | Promise<void>
	/**
	 * Which tokenizer this run budgets with — an **id**, not a function.
	 *
	 * The id core stores on the connection (`connections.token_counter`), passed
	 * through unchanged. `run` resolves it before the clock starts: loading is
	 * asynchronous and happens once, here; counting is synchronous everywhere
	 * after, which is what lets the allocation and wire-measurement loops stay
	 * loops (see `src/tokenizers.ts` for why that split is the whole design).
	 *
	 * An id nobody registered a loader for, or one whose loader throws, degrades
	 * to `roughTokens` and says so in `receipt.notes`. A tokenizer never fails a
	 * run.
	 */
	tokenizer?: string
	/**
	 * A counter supplied directly, bypassing `tokenizer`.
	 *
	 * Predates `tokenizer` and still honoured, because a test that wants a
	 * deterministic count should not have to register a loader to get one — the
	 * SDK's own preview suite passes a counter that returns 999_999 for objects
	 * precisely to prove the wire measurement is what the receipt reports.
	 *
	 * **Wins when both are given.** An explicit function is a more specific
	 * instruction than an id to look up, and the precedence has to be stated
	 * somewhere rather than discovered. A host should pass `tokenizer`: an id is
	 * a fact that lands in configuration and in the receipt, where a closure is
	 * neither.
	 */
	countTokens?: (v: unknown) => number
	/**
	 * The host's I/O, injected into the per-kind contexts (see `HostServices`).
	 *
	 * Absent, every service is the in-memory stand-in this draft has always used —
	 * which is what keeps the SDK's own suite hermetic. Present, a Query's `read`
	 * reaches a real database and an outlet's `commit` writes a real row.
	 */
	host?: HostServices
}

/**
 * What only the host can do.
 *
 * The executor owns *sequencing*; it has never owned *I/O*, and the split is why the
 * same executor can run in an author's test with no database and in core against a
 * live one. Until this existed, core's only way to reach a database from a binding was
 * to close over a connection — which works, and quietly moves the effect outside the
 * substrate that the review gate, the budget and the receipt all sit in.
 *
 * So the shape here is deliberate: **a binding describes the effect and the host
 * performs it.** An outlet returns what it wants written, and `commit` writes it. That
 * is already how a sidecar outlet has to work (no DB channel across a process
 * boundary), and having in-process and out-of-process outlets obey the same rule
 * means the review gate sees the same thing in both cases: a payload, before anything
 * happened.
 * @experimental
 * @ruling F19
 */
export interface HostServices {
	/**
	 * Scoped read for a Query. The node is passed so the host can enforce scope.
	 * @ruling F30
	 */
	read?(table: string, query: unknown, node: NodeRef): unknown | Promise<unknown>
	/** Perform an outlet's described write and return the row identity. */
	commit?(payload: unknown, node: NodeRef): Promise<Record<string, unknown>>
	/**
	 * Dispatch an oracle call. Credentials are injected here and never readable.
	 *
	 * `run` carries the run-level facts a call may need and a node may not
	 * see — today the **live row**. Streaming is run-level: the
	 * oracle publishes its stream and stays blind to messages; the host routes
	 * it to the row this run's placeholder created, if there is one. Passed on
	 * every call rather than kept anywhere a binding could read.
	 *
	 * `handles` is the calling node's own: its signal, which aborts when the
	 * node's clock runs out, and its `pulse`. A host performing a request
	 * listens to the first (together with its own cancel) and calls the
	 * second on every sign of life — see `CallHandles`. The executor always
	 * passes them; optional so a host can still be driven directly, as a test
	 * does, with no node clock behind the call. A host that wraps another
	 * must forward them.
	 * @ruling F18, R-21 (2)
	 */
	call?(payload: unknown, node: NodeRef, run: RunFacts, handles?: CallHandles): Promise<unknown>
	/**
	 * Core emits; a node only names the handle.
	 * @ruling F8
	 */
	emit?(handle: string, payload: unknown, node: NodeRef): void
	/**
	 * Connection **metadata** for an oracle — readable. Material is never returned
	 * here; it is applied inside `call` and never crosses into a binding.
	 * @ruling F18
	 */
	connection?(node: NodeRef): {
		metadata?: Record<string, unknown>
		sampling?: Record<string, unknown>
		/**
		 * What the bound connection can actually do — the resolved set, never the
		 * declaration. Readable like `metadata` and for the same reason: a binding
		 * has to be able to take a different path when a capability is absent, and
		 * it cannot do that from a fact it is not told.
		 */
		capabilities?: CapabilitySet
	}
}

/** @experimental */
export interface NodeRef {
	key: string
	definitionId: string
	definitionVersion: number
	kind: string
}

/**
 * What the executor knows about the run as a whole, handed to the host.
 *
 * **Not** a value: nothing here lands on a port or in a node's input, which
 * is what keeps the oracle blind to messages. A binding asks for text and gets
 * text; the host, which is the one party that can write a row, is told which
 * row this run is currently filling.
 * @experimental
 */
export interface RunFacts {
	/**
	 * The row the most recent live-row outlet committed in this run
	 * (`Descriptor.liveRow`), or undefined when none has. A create → update
	 * pair on one row inside one run is one primary row;
	 * this is that row while the run is between the two.
	 * @ruling 01 §7 restated, R-17
	 */
	liveRow?: string | number
	/** Whether this run performs writes — see `RunOptions.dry`. */
	dry: boolean
}

/**
 * The calling node's own handles on one `HostServices.call` — as opposed to
 * `RunFacts`, which are the run's.
 *
 * A request the host performs for an oracle is the oracle's work as far as
 * its clock is concerned, and only the host sees that work happen: the
 * stream's chunks, the wait for a model server's queue, a model loading. So
 * the executor hands over both ends of the clock.
 * @experimental
 * @ruling F36
 */
export interface CallHandles {
	/**
	 * Aborts when the node's clock runs out (`timeoutMs`). Abort the request
	 * on it — combined with the run's own cancel, e.g. `AbortSignal.any` — or
	 * a timed-out node leaves the model server generating into nothing.
	 */
	signal: AbortSignal
	/**
	 * The node's `ctx.pulse` (see `TaskCtx.pulse`): call it on every sign that
	 * the request is alive. Restarts an `idle` clock; does nothing to a `wall`
	 * one.
	 */
	pulse(): void
}

/** What `RunOptions.onRunEnd` is told. @experimental */
export interface RunEnd extends RunFacts {
	kind: Outcome
	receipt: Receipt
	/**
	 * What the run THREW, when it ended by throwing rather than by a node's
	 * verdict — a host seam that failed outside any binding's try (a reviewer
	 * that could not push its form, a slot that would not resolve). `kind` is
	 * `err` and the receipt carries the message; this is the object, for a
	 * host whose redaction rule needs the class. Absent on every other end.
	 */
	error?: unknown
}

const EMPTY_WORLD: ConfigWorld = {
	overrides: [],
	samplingConfigs: [],
	connections: [],
	activeConnection: {},
}

class BudgetExceeded extends Error {}

/**
 * The counter this run will use, resolved and loaded once.
 *
 * Two things are deliberate here.
 *
 * **The registry is reached through a dynamic import.** The barrel exports
 * `run`, and the barrel is imported by browser code in at least one host, so a
 * static import would drag the tokenizer registry — and everything a host's
 * registered loaders reach through it — into every bundle that can see this
 * function. Dynamic keeps `@serene-pub/sdk/tokenizers` a real split point.
 *
 * **Nothing here can throw.** Not the import, not the load, not an id nobody
 * has heard of. A run whose budgeting fell back to an estimate is a run with a
 * worse estimate; a run that failed because a merge table would not parse is a
 * user with no reply. The note that comes back is how the difference stays
 * visible.
 */
async function resolveTokenizer(
	opts: RunOptions,
): Promise<{ count: (v: unknown) => number; degraded?: string }> {
	if (opts.countTokens) return { count: opts.countTokens }
	if (!opts.tokenizer) return { count: roughTokens }
	try {
		const { loadTokenizer } = await import('./tokenizers.js')
		return await loadTokenizer(opts.tokenizer)
	} catch (e) {
		return {
			count: roughTokens,
			degraded:
				`the tokenizer registry could not be loaded, so this run budgeted with the ` +
				`rough estimate: ${(e as Error).message}`,
		}
	}
}

/** @experimental */
export async function run(doc: SpecDocument, opts: RunOptions): Promise<Receipt> {
	const world = opts.world ?? EMPTY_WORLD
	const seed = opts.seed ?? 'seed:0'
	const rng = seededRandom(seed)
	const now = opts.now ?? (() => Date.now())
	const limitsOff = opts.stepTimeLimitsOff === true
	// Clauses are addressed alongside nodes so a clause can carry a setting of
	// its own — its execution mode. Keys cannot collide: a clause id qualifies
	// the nodes inside it (`drafting` contains `drafting.item.draft`), so the
	// clause's own id is never also a node's.
	const sources = resolveConfigSources(world, [
		...doc.nodes.map((n) => n.key),
		...doc.clauses.map((b) => b.id),
		// An envoy's config (R-18 (2)) is addressed like a node's, at the
		// synthetic key a `slot.prompts({ envoy })` compiled to; the host
		// projects the genre's declaration there and the panel's deviations
		// sit above it.
		...envoyConfigKeysOf(doc),
	])
	// Values and the layer each won at, from ONE walk: the executor reads the
	// values, and each node's receipt row keeps the layers (`configLayers`).
	const config: ResolvedConfig = {}
	const layers: Record<string, Record<string, Record<string, ScopeKind>>> = {}
	for (const [key, slots] of Object.entries(sources)) {
		const values: Record<string, Record<string, unknown>> = {}
		const won: Record<string, Record<string, ScopeKind>> = {}
		for (const [slot, paths] of Object.entries(slots)) {
			values[slot] = {}
			won[slot] = {}
			for (const [path, resolved] of Object.entries(paths)) {
				values[slot]![path] = resolved.value
				won[slot]![path] = resolved.scopeKind
			}
		}
		config[key] = values
		if (Object.keys(won).length) layers[key] = won
	}

	// The one await a tokenizer costs, taken BEFORE `startedAt` is stamped: a
	// cold merge table is setup, not work, and charging the first run of a
	// process for it would make elapsed times mean two different things
	// depending on how recently the server restarted — the same reason
	// `queuedMs` is recorded and excluded.
	const tokenizer = await resolveTokenizer(opts)
	const countTokens = tokenizer.count

	const receipt: Receipt = {
		runId: opts.runId ?? 'run:test',
		specId: doc.id,
		specVersion: doc.version,
		schemaVersion: 1,
		seed,
		triggerSource: opts.triggerSource ?? 'input',
		triggerRef: opts.triggerRef,
		actorUserId: opts.actorUserId,
		// Pinned at construction — before any node — and never touched again.
		...(opts.portrayals ? { portrayals: opts.portrayals } : {}),
		...(opts.meta && Object.keys(opts.meta).length ? { meta: { ...opts.meta } } : {}),
		// Lineage likewise: a dispatched child names its parent and root
		// here, before node 1; a root run has neither and stands at 0.
		...(opts.lineage
			? { parentRunId: opts.lineage.parentRunId, rootRunId: opts.lineage.rootRunId }
			: {}),
		depth: opts.lineage?.depth ?? 0,
		queuedMs: opts.queuedMs,
		startedAt: now(),
		endedAt: 0,
		outcome: 'ok',
		nodes: [],
		emitted: [],
		consumption: { tokens: 0, nodeExecutions: 0 },
	}

	// Said out loud rather than left to be inferred from numbers that look
	// plausible. A run that silently budgeted with an estimate when somebody had
	// chosen a real tokenizer is the failure this whole option exists to end,
	// and it would be invisible if the fallback were quiet.
	if (tokenizer.degraded) receipt.notes = [...(receipt.notes ?? []), tokenizer.degraded]

	/** Set the moment any node with declared effects is invoked — gates compaction. */
	let effectfulNodeRan = false
	/**
	 * The status the run is showing right now: the last one any node
	 * set. Ephemeral — it reaches the host through `onStatus` and lands on
	 * the receipt only as `lastStatus`, and only when the run did not end
	 * `ok`. Never on a node row.
	 * @ruling R-19, R-21, F34
	 */
	let lastStatus: LastStatus | undefined

	const previewAt = opts.preview
		? previewTarget(
				// 🚧 An oracle that only prepares the prompt is run through, not
				// stopped before (`Descriptor.previewRunsThrough`, O9).
				doc.nodes.filter(
					(n) => !getDefinition(`${n.definitionId}@${n.definitionVersion}`)?.previewRunsThrough,
				),
				typeof opts.preview === 'object' ? opts.preview.atNode : undefined,
				// 🚧 A junction's branches are on the route (2026-10-23): Story's
				// reply writes inside its `reply` junction.
				doc.clauses ?? [],
			)
		: undefined

	// A preview performs no writes (R-21 (1)); an explicit `dry` says so for a
	// run that goes to the end.
	const dry = opts.dry ?? !!opts.preview
	/**
	 * The run's live row — see `RunFacts.liveRow`. Set by the most recent
	 * live-row outlet that committed, read by every oracle call after it, and
	 * reported once more at the end so the host can finalise it.
	 */
	let liveRow: string | number | undefined

	/**
	 * Hoist what the panel needs into one place. Almost all of it is already recorded —
	 * Assemble's allocation record and the oracle's resolved input. The only figure
	 * that exists nowhere else is the count of the formed payload.
	 */
	const buildPreview = (
		node: DocNode,
		input: Record<string, unknown>,
		definitionId: string,
		targetedBy: PreviewReport['targetedBy'],
		wire?: WireMeasure,
		wireCtx?: AllocatedContext,
	): PreviewReport => {
		const ctxValue = (input as any).context ?? (input as any).main ?? input
		const conn = (input as any).connection
		const budgetNode = doc.nodes.find((n) => n.definitionId === 'core:task/context-budget')
		const budgetValue = budgetNode ? values.get(budgetNode.key) : undefined

		// Prefer the allocated blocks, which carry the trail. Fall back to sniffing an
		// allocation array only for specs core has not migrated yet.
		const allocatedSource =
			wireCtx ??
			(Object.values(input).find(isAllocatedContext) as AllocatedContext | undefined)
		const legacyAlloc = (ctxValue as any)?.alloc ?? (ctxValue as any)?.allocation
		const allocation = allocatedSource?.allocation ?? legacyAlloc

		const blocks: PreviewBlock[] = allocatedSource
			? allocatedSource.blocks.map((b) => ({
					id: b.id,
					sourceKey: b.sourceKey,
					role: b.role,
					weight: b.weight,
					priority: b.priority,
					included: b.included,
					tokens: b.tokens,
					why: b.why,
					reason: b.why?.[b.why.length - 1],
				}))
			: (Array.isArray(legacyAlloc) ? legacyAlloc : []).map((a: any) => ({
					sourceKey: a.sourceKey,
					weight: a.weight,
					priority: a.priority,
					included: (a.included ?? 0) > 0,
					tokens: countTokens(a.rendered ?? a.text ?? ''),
					reason:
						a.reason ??
						(a.available !== undefined &&
						a.included !== undefined &&
						a.available > a.included
							? `${a.available - a.included} of ${a.available} dropped — budget`
							: undefined),
				}))

		const tokens = wire?.tokens ?? countTokens(ctxValue)
		const available =
			(budgetValue as any)?.available ??
			(ctxValue as any)?.budget ??
			allocatedSource?.allocation.budget
		return {
			atNode: node.key,
			definitionId,
			targetedBy,
			connection: conn
				? {
						id: conn.id,
						kind: conn.kind,
						contextLength: conn.metadata?.contextLength,
						tokenizer: conn.metadata?.tokenizer,
					}
				: undefined,
			budget: {
				maxContext: (budgetValue as any)?.maxContext ?? conn?.metadata?.contextLength,
				reserved: (budgetValue as any)?.reserved,
				available,
			},
			context: {
				rendered: redact(wire ? wire.payload : ctxValue),
				tokens,
			},
			wire: wire
				? {
						format: wire.format,
						blockTokens: wire.blockTokens,
						overheadTokens: wire.overheadTokens,
					}
				: undefined,
			blocks,
			totals: {
				blocks: blocks.length,
				included: blocks.filter((b) => b.included).length,
				dropped: blocks.filter((b) => !b.included).length,
				tokensIncluded: blocks.filter((b) => b.included).reduce((n, b) => n + b.tokens, 0),
				tokensDropped: blocks.filter((b) => !b.included).reduce((n, b) => n + b.tokens, 0),
				overBudgetBy:
					wire?.overBudgetBy ??
					(typeof available === 'number' && tokens > available
						? tokens - available
						: undefined),
			},
			allocation,
		}
	}

	const values = new ValueScope()
	values.set(doc.nodes[0]?.key ?? 'input', opts.input)
	const reviews: ReviewRecord[] = []

	let seq = 0
	const budget = {
		tokens: opts.budget?.tokens ?? Infinity,
		nodes: opts.budget?.nodeExecutions ?? Infinity,
	}

	const spendTokens = (n: number) => {
		receipt.consumption.tokens += n
		if (receipt.consumption.tokens > budget.tokens)
			throw new BudgetExceeded('token budget exceeded')
	}

	const ordered = doc.nodes.slice().sort((a, b) => a.position - b.position)

	const resolveInput = (node: DocNode, scope: ValueScope, note?: (m: string) => void) => {
		const cfg: Record<string, unknown> = { ...node.config }
		for (const { path, ref } of collectDataRefs(node.config)) {
			setPath(cfg, path, readPort(scope.get(ref.node), ref.port))
		}
		for (const [k, v] of Object.entries(cfg)) {
			if (!isSlotRef(v)) continue
			const ref = v as SlotRef
			// F39 — settings never travel; only data does (12 §2 P3). The
			// substrate's `settings` is not a slot a reference may name:
			// `SlotRef.slot` cannot spell it and `slot.*` never produces it, so
			// one here is hand-crafted, and before this guard the generic
			// fallthrough in `resolveSlot` handed the binding ANOTHER node's
			// switches. It resolves to nothing, whoever it names — a node's
			// own switches are read by the executor at the node and handed to
			// no binding — and the row says so, because a silent `{}` is "it
			// does nothing" with no error anywhere. `validate()` refuses the
			// document with the same sentence: `core:verdict/settings-travel`
			// owns it, and this is the run's door (01 §13). A reference naming
			// no slot is not it — `validate()` refuses that shape; an
			// unvalidated one falls through to `resolveSlot` as before.
			const heard = settingsTravelVerdict.judge({
				kind: 'reference',
				node: node.key,
				key: k,
				slot: ref.slot,
				target: node.resolvedRefs?.[k] ?? ref.ofNode ?? node.key,
			})
			if (!heard.ok) {
				note?.(
					`${settingsTravelVerdict.law}: ${i18nText(heard.sentence)}; resolved to nothing — ` +
						`${i18nText(heard.fix)}`,
				)
				cfg[k] = {}
				continue
			}
			cfg[k] = resolveSlot(node, ref)
		}
		return cfg
	}

	/**
	 * Row-id equality across the string/number divide.
	 *
	 * The panel stores a pick as a number; `buildWorld` projects ids as strings.
	 * Neither is wrong on its own, and `===` between them is quietly always false.
	 */
	const sameId = (a: unknown, b: unknown): boolean =>
		a != null && b != null && String(a) === String(b)

	const resolveSlot = (node: DocNode, ref: SlotRef) => {
		const targetKey =
			node.resolvedRefs?.[
				Object.keys(node.config).find((k) => node.config[k] === ref) ?? ''
			] ??
			ref.ofNode ??
			node.key
		const slotName = ref.slot
		if (slotName === 'connection') {
			const d = getDefinition(`${node.definitionId}@${node.definitionVersion}`)
			const targetNode = doc.nodes.find((n) => n.key === targetKey) ?? node
			const td = getDefinition(`${targetNode.definitionId}@${targetNode.definitionVersion}`)
			// The type's shape, then the slot's own: a Task has no shape of its
			// own, and its connection slot states the kind it takes
			// (`SlotDecl.shape`, which `requiredConnections` already reads) —
			// `core:task/query-windows@1`'s embedding slot, since `embed-text`
			// stopped declaring one to reference (2026-10-05). Every oracle
			// declares the same shape on both, so nothing else moves.
			const kind =
				td?.shape ?? td?.slots?.connection?.shape ?? d?.shape ?? d?.slots?.connection?.shape
			const stored = config[targetKey]?.['connection']?.[SLOT_VALUE]
			/**
			 * The pick, then the instance default — but the default answers only
			 * for a slot that names **nothing**.
			 *
			 * The distinction is the whole defect. A pick is a PAIR
			 * (`ConnectionSlotValue`), and this branch used to compare the stored
			 * value itself against a connection id: an object stringified to
			 * `[object Object]`, matched nothing, and `??` then handed the whole
			 * thing to `activeConnection` — so a slot that named a connection
			 * perfectly clearly ran against a different one. Reading the endpoint
			 * half first is only half the fix; the other half is that a slot which
			 * names something we cannot resolve must resolve to NOTHING. Falling
			 * back there is how "you picked the wrong server" becomes "your reply
			 * came from somewhere else", with no error either way.
			 *
			 * So: `stored == null` is the only door to the default. A value that
			 * names an unreadable endpoint, or one this world does not have,
			 * leaves as null — unconfigured, which a host can say out loud.
			 */
			const pubDefault = kind ? world.activeConnection[kind] : undefined
			const chosenId = stored == null ? pubDefault : slotConnectionId(stored)
			// Compared as strings, because the two sides genuinely differ in type:
			// the panel commits a pick as a JSON number, and the world projects
			// connection ids as strings. `===` between them is always false, and
			// the miss used to fall through to `activeConnection` — which on most
			// installs holds the very connection that was picked, so the bug
			// looked fixed.
			const conn =
				chosenId == null ? undefined : world.connections.find((c) => sameId(c.id, chosenId))
			const modelId = slotConnectionModelId(stored)
			const model =
				modelId == null
					? undefined
					: world.models?.find(
							(m) => sameId(m.id, modelId) && sameId(m.connectionId, conn?.id),
						)
			// metadata only — material is injected by the executor at call time (01 §10)
			return conn
				? ({
						id: conn.id,
						kind: conn.kind,
						metadata: conn.metadata,
						// The model half of the same pick, carried rather than
						// dropped — a host reducing this back to an endpoint id is
						// how a model chosen in a panel reached no request. Null
						// when the slot named no model, the fallback included:
						// `activeConnection` holds endpoint ids alone.
						modelId,
						contextWindow: model?.contextWindow ?? null,
					} satisfies ResolvedConnection)
				: null
		}
		if (slotName === 'sampling' || slotName === 'speechSampling') {
			/**
			 * The pick, then the instance default — the same two-step the
			 * `connection` branch above already takes, and `kind` is derived the
			 * same way so the two cannot disagree about which node's modality is
			 * being asked about.
			 *
			 * ⚠ The fallback was missing, and its absence was invisible because
			 * dispatch has one: a slot with no pick resolved to `{}` here while
			 * the call still went out against the instance default's window. A
			 * node that only forwards this (every oracle — the host reduces it
			 * back to a row id) could not tell. A node that READS it could: the
			 * summarize batch cutter has to fit a prompt into that window, and
			 * with `{}` it clamped against nothing on every install that had not
			 * picked a sampling config per step.
			 *
			 * A Task with no shape and no shaped target still gets no fallback —
			 * `core:task/context-budget@1` names its own `sampling` slot and is
			 * unaffected, because there is no modality to look a default up by.
			 */
			const targetNode = doc.nodes.find((n) => n.key === targetKey) ?? node
			const targetDef = getDefinition(`${targetNode.definitionId}@${targetNode.definitionVersion}`)
			const ownDef = getDefinition(`${node.definitionId}@${node.definitionVersion}`)
			// 🚧 A second sampling slot (O7 — `speechSampling`) speaks the
			// vocabulary its OWN declaration names, never the node's shape:
			// the speech of a text call is the TTS vocabulary's.
			const kind =
				slotName === 'sampling'
					? (targetDef?.shape ?? ownDef?.shape)
					: ((targetDef?.slots?.[slotName] as { shape?: string } | undefined)?.shape ??
						(ownDef?.slots?.[slotName] as { shape?: string } | undefined)?.shape)
			// Split from the fallback below, because only this half is a PICK.
			// The reference handed to the host is the pipeline config speaking
			// (`pipelineConfig`, tier 2); the instance default is a tier the host
			// reads for itself, from the same `connection_defaults` rows this
			// projection comes from. Carrying the fallback down as though the
			// pipeline had named it would relabel the tier a resolution reports
			// while changing no value — a lie with no upside.
			const picked = config[targetKey]?.[slotName]?.[SLOT_VALUE] as
				string | number | undefined
			const refId = picked ?? (kind ? (world.activeSampling?.[kind] ?? undefined) : undefined)
			const base = world.samplingConfigs.find((s) => sameId(s.id, refId))
			const overrides = { ...(config[node.key]?.[slotName] ?? {}) }
			delete (overrides as any)[SLOT_VALUE]
			// The config's switchboard applies here exactly as it does on the
			// direct path: a sampler switched off must not reach the provider
			// merely because a pipeline is what asked for it. A world carrying no
			// `enabled` predates the distinction and is read as all-on.
			const stored = !base
				? {}
				: base.enabled
					? resolveSamplingValues({
							shape: base.shape,
							values: base.values,
							enabled: base.enabled,
						})
					: base.values
			// Node overrides sit ABOVE the switchboard: a spec naming a value for
			// this node is stating it outright, not toggling a stored one.
			const values: Record<string, unknown> = { ...stored, ...overrides }
			// The row these values came from, for the host that has to send a
			// request built from a ROW rather than from numbers — see `SLOT_REF`.
			//
			// `base.id` and not `picked`: the id and the values then describe the
			// same row BY CONSTRUCTION, which is the whole point. A pick naming a
			// row this world does not carry resolves to no values, and attaching
			// its id anyway would hand the host a window the budget above never
			// saw — the same divergence, pointed the other way.
			if (picked != null && base) (values as Record<symbol, unknown>)[SLOT_REF] = base.id
			return values
		}
		if (slotName === 'params') {
			// A declared default is a promise the type makes; without this it was
			// decoration. Nothing applied `default:` from a parameters schema, so
			// a spec that did not override `budget` got `undefined` — which reads
			// downstream as a budget of zero, excludes every block, and renders a
			// context with its lore silently missing.
			const paramsSchemaOf = (n: DocNode) =>
				((getDefinition(`${n.definitionId}@${n.definitionVersion}`)?.slots as any)?.[
					slotName
				]?.schema ?? {}) as Record<string, { default?: unknown; shared?: boolean }>
			const resolveAt = (
				n: DocNode,
				schema: Record<string, { default?: unknown }>,
				keep: (field: string) => boolean,
			) => {
				const out: Record<string, unknown> = {}
				for (const [k, v] of Object.entries(schema))
					if (keep(k) && v?.default !== undefined) out[k] = v.default
				for (const [k, v] of Object.entries(config[n.key]?.[slotName] ?? {}))
					if (keep(k)) out[k] = v
				return out
			}
			const ownSchema = paramsSchemaOf(node)
			if (targetKey === node.key) return resolveAt(node, ownSchema, () => true)

			/**
			 * A reference, and two addresses (see
			 * `FieldDecl.shared`). The referencing node's OWN declaration says
			 * which of its fields it holds in common with the owner: those
			 * resolve at the owner — the owner's declared default under the
			 * owner's stored value, because a shared setting is the owner's
			 * policy and filling a lane's gaps from the lane's own defaults
			 * would call the result the owner's. Every other field is the
			 * node's own — its share of the window, its ceiling — and resolves
			 * at its own address exactly as an unreferenced slot would, so one
			 * `slot.params({ node })` carries both halves and the spec names
			 * the owner once.
			 *
			 * The owner's schema is read for the shared half so a shared field
			 * the owner declares under a different default takes the owner's;
			 * a shared field the owner does not declare at all keeps the
			 * referencing node's default, so a reference to an owner of a
			 * different definition degrades to "own everywhere" rather than to
			 * `undefined`.
			 * @ruling R-7 P2 (2026-09-16)
			 */
			const targetNode = doc.nodes.find((n) => n.key === targetKey) ?? node
			const ownerSchema = paramsSchemaOf(targetNode)
			const shared = new Set(
				Object.entries(ownSchema)
					.filter(([, v]) => v?.shared === true)
					.map(([k]) => k),
			)
			const own = resolveAt(node, ownSchema, (k) => !shared.has(k))
			const fromOwner = resolveAt(
				targetNode,
				{ ...Object.fromEntries([...shared].map((k) => [k, ownSchema[k]!])), ...ownerSchema },
				(k) => shared.has(k),
			)
			return { ...own, ...fromOwner }
		}
		// The generic slots (prompts, template) honour the reference target
		// too: a shared prompts slot reads the *owner's* configured values, so
		// one authored text serves every node that declared it shared (13 §12
		// finding i). Without `ofNode` the target is the node itself, which is
		// the behaviour every existing spec compiled against. `settings` never
		// reaches here — `resolveInput` stops it first (F39).
		return config[targetKey]?.[slotName] ?? {}
	}

	const invokeInner = async (
		node: DocNode,
		scope: ValueScope,
		blockMode?: 'sequential' | 'parallel',
		iteration?: number,
		iterationCount?: number,
	): Promise<Result> => {
		const d = getDefinition(`${node.definitionId}@${node.definitionVersion}`)
		if (!d) {
			const removed = removedNodeDefinitionSentence(node.definitionId)
			return err(
				removed
					? `${node.key}: ${removed}`
					: `unknown type ${node.definitionId}@${node.definitionVersion}`,
			)
		}
		// Declared, not bound (plans/29 R-2). `validate()` refuses the document;
		// this is the same refusal for a document that reached the executor by
		// another door — a stored version older than the flag — so it halts on
		// the law rather than on "no binding registered" pointing at bindings.ts.
		// `core:verdict/provisional` owns the sentence; this is its run door.
		const placed = provisionalVerdict.judge({
			kind: 'placement',
			nodeKey: node.key,
			definitionId: node.definitionId,
			definitionVersion: node.definitionVersion,
			provisional: d.provisional === true,
		})
		if (!placed.ok) return err(refusalText(placed))
		const hook = opts.bindings[`${node.definitionId}@${node.definitionVersion}`]
		const started = now()
		const nr: NodeReceipt = {
			nodeKey: node.key,
			seq: seq++,
			kind: node.kind,
			definitionId: `${node.definitionId}@${node.definitionVersion}`,
			result: 'ok',
			startedAt: started,
			endedAt: started,
			elapsedMs: 0,
			blockMode,
			iteration,
			resolvedRefs: node.resolvedRefs,
			...(layers[node.key] ? { configLayers: layers[node.key] } : {}),
			// Only a host that says what it seated can say "the pin ran".
			...(opts.swaps ? { swap: opts.swaps[node.key] ?? null } : {}),
			notes: [],
		}

		receipt.consumption.nodeExecutions++
		if (receipt.consumption.nodeExecutions > budget.nodes)
			throw new BudgetExceeded('node execution budget exceeded')

		// ── Script chains (18 §4a) ────────────────────────────────────────────
		// Substrate placement, like the review gate below — and deliberately
		// *before* both the gate and the preview halt: a chain is configuration,
		// so the payload a reviewer approves and the payload the preview shows
		// are the payload the binding will actually receive. The binding never
		// sees a chain and cannot decline one; declaring the hook is all a type
		// does, and a host with no engine (`applyScripts` absent) runs every
		// spec exactly as before. Declared above the input branch because an
		// input node has a hook of its own — see there.
		// Every seam this definition declares, in run order (`seamsOf`, D1).
		// `portSeams` is "has any port seam" for the three gates below.
		const seams = seamsOf(d)
		const portSeams = seams.filter((sm) => sm.kind !== 'point')
		/**
		 * The one read path: resolve the chain at
		 * the seam's storage address, build the site, invoke the applier and
		 * record what it says. Storage is unchanged — a slot's chain at
		 * `config[node][slot]['']`, a point's at `config[node].scripts[point]`.
		 * Per-origin behaviour (engine-failure absorption, alias propagation,
		 * the undeclared-point throw) stays with the callers, unchanged.
		 *
		 * An empty or absent chain still reaches the applier: the host may
		 * carry seam-level sources of its own — a connection's stop guards
		 * apply whether or not the pipeline configured a chain, and
		 * the applier is the side that knows.
		 * @ruling PLAN-script-placement D2, 18 §4b
		 */
		const applyAtSeam = async (
			seam: Seam,
			value: unknown,
			origin: 'substrate' | 'binding',
		): Promise<ScriptChainOutcome> => {
			const point = seam.kind === 'point'
			const site: ScriptHookSite = {
				nodeKey: node.key,
				definitionId: nr.definitionId,
				at: seam.at,
				slot: point ? 'scripts' : seam.slot!,
				phase: seam.kind === 'out' ? 'after' : 'before',
				port: point ? seam.at : seam.port!,
				accepts: [...seam.accepts],
				// A slot's own extras, then the ambient set; a point declares
				// none of its own, so it is handed the ambient set (R32).
				extras: withAmbientExtras(seam.extras),
				...(origin === 'binding' ? { origin } : {}),
			}
			const chain = point
				? config[node.key]?.['scripts']?.[seam.at]
				: config[node.key]?.[seam.slot!]?.['']
			const outcome = await opts.applyScripts!(site, chain, value)
			if (outcome.applications.length)
				nr.scripts = [...(nr.scripts ?? []), ...outcome.applications]
			if (outcome.notes?.length) nr.notes!.push(...outcome.notes)
			return outcome
		}
		/** The port path: every `in:` or `out:` seam, in order, over a bag. */
		const applyChainsAt = async (
			phase: 'before' | 'after',
			bag: Record<string, unknown>,
		): Promise<{ bag: Record<string, unknown>; halt?: string }> => {
			if (!opts.applyScripts) return { bag }
			let out = bag
			for (const seam of portSeams) {
				if ((seam.kind === 'out' ? 'after' : 'before') !== phase) continue
				const port = seam.port!
				if (!(port in out)) continue
				const before = (out as Record<string, unknown>)[port]
				try {
					const outcome = await applyAtSeam(seam, before, 'substrate')
					// Alias-preserving: a task publishing {main, messages} as one
					// value keeps agreeing with itself after the rewrite — a
					// downstream edge may pull either name.
					out = { ...out, [port]: outcome.value }
					for (const [k, v] of Object.entries(out))
						if (k !== port && v === before)
							(out as Record<string, unknown>)[k] = outcome.value
					// The applier asked the node to halt (D4): no further seam runs.
					if (outcome.halt) return { bag: out, halt: outcome.halt.reason }
				} catch (e) {
					// Engine failure, absorbed like an optional node's failure
					// (18 S2): the value passes through unchanged and the record
					// is loud. A broken sandbox must never cost somebody their
					// reply, and must never vanish either.
					nr.scripts = [
						...(nr.scripts ?? []),
						{
							scriptId: -1,
							name: '(engine)',
							// The engine itself failed, before any link ran: there is
							// no script kind to name, so the record says so.
							scriptKind: '',
							phase,
							appliedBy: 'substrate',
							result: 'err',
							reason: (e as Error).message,
						},
					]
				}
			}
			return { bag: out }
		}
		/**
		 * A node halted by a seam: settle the record, return the halt.
		 * @ruling D4
		 */
		const haltAtSeam = (reason: string): Result => {
			nr.endedAt = now()
			nr.elapsedMs = nr.endedAt - nr.startedAt
			nr.result = 'halt'
			nr.reason = reason
			receipt.nodes.push(nr)
			return halt(reason)
		}

		if (node.kind === 'inlet') {
			// An input has no invocation to wrap, but it can still declare a
			// hook: phase `after`, over the value it publishes — which is what
			// retrieval and the prompt see. The stored user message, written
			// before the turn began, stays untouched by construction.
			let published = opts.input
			if (
				portSeams.length &&
				published &&
				typeof published === 'object' &&
				!Array.isArray(published)
			) {
				const r = await applyChainsAt('after', published as Record<string, unknown>)
				published = r.bag
				if (r.halt !== undefined) return haltAtSeam(r.halt)
			}
			scope.set(node.key, published)
			nr.output = published
			nr.endedAt = now()
			receipt.nodes.push(nr)
			return ok(published)
		}
		if (!hook) return err(`no binding registered for ${node.definitionId}@${node.definitionVersion}`)

		let input = resolveInput(node, scope, (m) => nr.notes!.push(m))

		// ── Switched off ──────────────────────────────────────────────────────
		//
		// Only a node whose contract already says an empty result is fine may be
		// turned off, which is exactly what `optional` declares. Reusing it
		// rather than inventing a second flag means the question "is it safe to
		// have nothing here" is answered once, by the author, in the place
		// downstream nodes already read.
		//
		// Distinct from `toggleable`, which is for shape-transparent
		// passthroughs — a source query is not a passthrough, and turning one
		// off produces nothing rather than forwarding its input.
		//
		// Skipped before the binding runs, so a disabled source costs no query
		// at all. That is the point: `share: 0` starves a source, this one does
		// not ask for it.
		//
		// The address is the substrate's `settings` slot (R-9,
		// `settingsSlot.ts`): declared on the registry row for every optional
		// definition, read here as it always was.
		if (d.optional === true && config[node.key]?.['settings']?.['enabled'] === false) {
			nr.endedAt = now()
			nr.elapsedMs = nr.endedAt - nr.startedAt
			nr.result = 'ok'
			nr.notes!.push('skipped: switched off')
			receipt.nodes.push(nr)
			return ok({})
		}

		if (portSeams.length) {
			const r = await applyChainsAt('before', input)
			input = r.bag
			if (r.halt !== undefined) return haltAtSeam(r.halt)
		}

		// ── The review gate (01 §7) ───────────────────────────────────────────
		// Substrate placement: after the input resolves, before the binding is invoked.
		// Keys on declared effects, not on kind, so an effectful oracle gates too.
		// `settings.review` is the substrate slot's second field (`settingsSlot.ts`).
		if (isGated(d.effects)) {
			const position = resolvePosition(
				d.reviewDefault,
				config[node.key]?.['settings']?.['review'],
			)
			// A dry run commits nothing (R-21 (1)), so there is nothing for a
			// person to approve: the gate is recorded, never consulted. Without
			// this a gated outlet BEFORE the preview halt — respond's
			// `placeholder` — parked a card on every debounced token-count
			// preview, so one turn showed several review prompts.
			if (position !== 'off' && dry) {
				nr.notes!.push(`review '${position}': not asked — dry run`)
				reviews.push({
					nodeKey: node.key,
					position,
					action: 'approve',
					originalHash: hashPayload(input),
					by: 'system:dry-run',
				})
			} else if (position !== 'off') {
				const originalHash = hashPayload(input)
				if (!opts.reviewer) {
					nr.endedAt = now()
					nr.result = 'err'
					nr.reason = `review is '${position}' but no reviewer is available`
					receipt.nodes.push(nr)
					return err(nr.reason)
				}
				const decision = await opts.reviewer({
					nodeKey: node.key,
					definitionId: nr.definitionId,
					payload: input,
					position,
				})
				const rec: ReviewRecord = {
					nodeKey: node.key,
					position,
					action: decision.action,
					originalHash,
					by: decision.by,
					at: decision.at,
				}
				if (decision.action === 'reject') {
					reviews.push(rec)
					nr.endedAt = now()
					nr.result = 'halt'
					nr.reason = 'rejected at review'
					receipt.nodes.push(nr)
					return halt('rejected at review')
				}
				if (decision.action === 'edit') {
					// The binding receives the edited payload and cannot tell (F14).
					input = decision.payload as Record<string, unknown>
					rec.editedHash = hashPayload(input)
				}
				reviews.push(rec)
			} else {
				reviews.push({
					nodeKey: node.key,
					position,
					action: 'approve',
					originalHash: hashPayload(input),
				})
			}
		}

		// ── Wire formatting, at the pre-call substrate (16 §7) ────────────────
		// Allocation happened upstream in Assemble; this is where blocks become the
		// payload the connection actually wants. Once, here — never inside the
		// allocation loop, and never a second time for the preview.
		let wire: WireMeasure | undefined
		// Kept because formatting replaces the port value — the panel still needs the blocks.
		let wireCtx: AllocatedContext | undefined
		if (d.slots) {
			const wireSlot = Object.entries(d.slots).find(([, sd]) => sd.kind === 'wire')
			if (wireSlot) {
				const [slotName, decl] = wireSlot
				const chosen =
					(config[node.key]?.['wire'] as unknown as string | undefined) ??
					((input as any)[slotName] as string | undefined) ??
					decl.format
				const port = Object.entries(input).find(([, v]) => isAllocatedContext(v))
				if (chosen && port) {
					const portName = port[0]
					const ctx = port[1] as AllocatedContext
					wireCtx = ctx
					const available = (input as any).budget?.available ?? ctx.allocation.budget
					try {
						wire = measureWire(chosen, ctx, (t) => countTokens(t), available)
						input = { ...input, [portName]: wire.payload }
						nr.notes!.push(
							`wire ${wire.format}: ${wire.blockTokens} block + ${wire.overheadTokens} scaffold = ${wire.tokens} tokens` +
								(wire.overBudgetBy ? `  ⚠ OVER by ${wire.overBudgetBy}` : ''),
						)
					} catch (e) {
						nr.endedAt = now()
						nr.result = 'err'
						nr.reason = (e as Error).message
						receipt.nodes.push(nr)
						return err(nr.reason)
					}
					// An over-budget payload is `err`, not a silent trim and not a retry:
					// a retry would re-invoke Assemble, which is a back-edge the graph
					// cannot show (F9, F25). It means declared overhead is wrong, and
					// that should be loud (16 §7).
					if (wire.overBudgetBy) {
						nr.endedAt = now()
						nr.result = 'err'
						nr.reason =
							`formatted payload is ${wire.tokens} tokens against ${available} available — ` +
							`over by ${wire.overBudgetBy}. The estimate came from wire format '${wire.format}'`
						receipt.nodes.push(nr)
						return err(nr.reason)
					}
				}
			}
		}

		// ── The preview halt (debug mode) ─────────────────────────────────────
		// Same substrate point as the review gate, and deliberately *before* it: there
		// is nothing to review when nothing will be sent. The payload is formed and
		// counted here, so the panel shows the real figure rather than a parallel
		// estimate that drifts from what actually goes out.
		const stoppedBy = previewAt?.stops.get(node.key)
		if (stoppedBy) {
			receipt.preview = buildPreview(
				node,
				input,
				nr.definitionId,
				stoppedBy,
				wire,
				wireCtx,
			)
			nr.input = redact(input)
			nr.endedAt = now()
			nr.elapsedMs = nr.endedAt - nr.startedAt
			nr.result = 'halt'
			nr.reason = `preview: stopped before ${node.key}, nothing sent`
			receipt.nodes.push(nr)
			return halt(nr.reason)
		}

		nr.input = redact(input)

		// Gates receipt compaction (13 §2): once anything effectful has been invoked,
		// the run is worth recording in full whatever happens next.
		if (d.effects && d.effects !== 'none') effectfulNodeRan = true

		const ceilingMs = limitsOff ? Infinity : (opts.timeoutCeilingMs ?? Infinity)
		const timeoutMs = limitsOff ? Infinity : Math.min(d.timeoutMs ?? Infinity, ceilingMs)
		nr.timeoutMsApplied = Number.isFinite(timeoutMs) ? timeoutMs : undefined

		const controller = new AbortController()
		// F36: `wall` bounds the invocation; `idle` bounds the gap between
		// pulses, and the pub's ceiling still bounds the whole.
		const clock = nodeClock(
			{
				ms: timeoutMs,
				kind: d.timeoutKind ?? 'wall',
				ceilingMs,
			},
			controller,
		)
		const base: TaskCtx = {
			signal: controller.signal,
			pulse: clock.pulse,
			progress: () => {}, // ephemeral, never recorded (F34)
			// The status seam (R-19), on the same ephemeral footing: the host
			// hears it, the receipt keeps only the last one on a run that
			// did not end `ok`. A malformed text — no `i18n`, a map without
			// `en`, a blank one — is a note and the status is dropped (R-20),
			// never a failure: a status is advisory. The note quotes
			// `core:verdict/i18n` — the run is one of R-20's doors (01 §13).
			status: (text) => {
				if (!isStatusText(text)) {
					const heard = i18nVerdict.judge({
						value: (text as { i18n?: unknown } | null | undefined)?.i18n,
						where: 'status.i18n',
						required: true,
					})
					nr.notes!.push(`status ignored: ${heard.ok ? 'a status is { i18n, vars? }' : refusalText(heard)}`)
					return
				}
				const changed = !sameStatus(lastStatus?.text, text)
				lastStatus = { nodeKey: node.key, text }
				if (!changed) return
				try {
					opts.onStatus?.(node.key, text)
				} catch {
					// A status display must never take a run down.
				}
			},
			log: (lvl, m) => nr.notes!.push(`${lvl}: ${m}`),
			countTokens,
		}
		if (d.declaresRandomness) base.random = rng
		// Inside an `each` or a `loop`: which body this is, for a status that
		// wants to count. `count` only where the clause knows its total.
		if (iteration !== undefined)
			base.iteration = {
				index: iteration,
				...(iterationCount !== undefined ? { count: iterationCount } : {}),
			}

		// The interior-point broker (18 §4e): granted only when the descriptor
		// declares points and the host supplied an engine — `ctx.scripts`
		// simply does not exist otherwise, the `declaresRandomness` posture.
		// The binding names a declared point and nothing else; the chain the
		// user attached there (slot `scripts`, path = the point key) is what
		// runs; applications land in the receipt marked `appliedBy: 'binding'`,
		// so an interior letting user policy in stays visible from outside.
		// Set when an interior point's applier asked the node to halt (D4); read
		// after the binding settles, so the node halts even if the binding
		// caught the `ScriptSeamHalt` and carried on.
		let interiorHalt: string | undefined
		if (opts.applyScripts && d.scriptPoints?.length) {
			// The full shape, deprecated spellings folded — so `accepts` is
			// always the point's own (R-11), never a literal written here.
			const declared = seams.filter((sm) => sm.kind === 'point')
			const apply = async (point: string, value: unknown): Promise<unknown> => {
				const known = declared.find((sp) => sp.at === point)
				if (!known)
					throw new Error(
						`'${point}' is not a script point '${nr.definitionId}' declares. ` +
							`Declared: ${declared.map((sp) => sp.at).join(', ')}. ` +
							`Points are part of the hashed contract — declare it on the descriptor.`,
					)
				// An applier throw is absorbed and recorded, as at a port seam (18 S2;
				// the `ScriptChainApplier` contract); only a halt reaches the binding.
				let outcome: Awaited<ReturnType<typeof applyAtSeam>>
				try {
					outcome = await applyAtSeam(known, value, 'binding')
				} catch (e) {
					;(nr.scripts ??= []).push({
						scriptId: -1,
						name: '(engine)',
						scriptKind: '',
						phase: 'before',
						appliedBy: 'binding',
						result: 'err',
						reason: (e as Error).message,
					})
					return value
				}
				if (outcome.halt) {
					interiorHalt ??= outcome.halt.reason
					throw new ScriptSeamHalt(outcome.halt.reason)
				}
				return outcome.value
			}
			base.scripts = {
				apply,
				applyText: async (point: string, text: string) => {
					const out = await apply(point, text)
					return typeof out === 'string' ? out : text
				},
			}
		}

		const nodeRef: NodeRef = {
			key: node.key,
			definitionId: node.definitionId,
			definitionVersion: node.definitionVersion,
			kind: node.kind,
		}
		const host = opts.host

		let ctx: any = base
		if (node.kind === 'query')
			ctx = {
				...base,
				read: (table: string, q?: unknown) =>
					host?.read ? host.read(table, q, nodeRef) : [],
			} satisfies QueryCtx
		if (node.kind === 'oracle') {
			const conn = host?.connection?.(nodeRef)
			/**
			 * What the bound connection can actually do.
			 *
			 * Narrowed to the ids this node DECLARED, not the connection's whole
			 * set: a binding may only ask about what its own type said it might
			 * use. Anything else would let a node quietly depend on a capability
			 * it never advertised, which is the thing the declaration exists to
			 * prevent — and the picker filters on those declarations, so a
			 * dependency outside them was never checked at bind time either.
			 */
			const d = getDefinition(`${node.definitionId}@${node.definitionVersion}`)
			const declared = new Set<string>()
			for (const slot of Object.values(d?.slots ?? {}))
				for (const id of slot.optional ?? []) declared.add(id)
			const have: Partial<Record<string, Grade>> = conn?.capabilities ?? {}
			ctx = {
				...base,
				connectionMetadata: conn?.metadata ?? (input as any).connection?.metadata ?? {},
				sampling: conn?.sampling ?? (input as any).sampling ?? {},
				can: (id: CapabilityId) => {
					if (!declared.has(id)) return false
					// `typeof` as well as `> 0`: this set comes off a JSON column
					// nothing type-checked, and a truthiness test alone would hand a
					// binding a string it would then compare numerically.
					const grade = have[id]
					return typeof grade === 'number' && grade > 0 ? grade : false
				},
				call: async (p: unknown) => {
					// Recorded before dispatch, so an oracle that throws still leaves the
					// request in the receipt — the failing call is the one worth reading.
					nr.request = p
					return host?.call
						? await host.call(
								p,
								nodeRef,
								{ liveRow, dry },
								{ signal: controller.signal, pulse: clock.pulse },
							)
						: p
				},
				reportUsage: (t: number) => {
					nr.tokens = (nr.tokens ?? 0) + t
					spendTokens(t)
				},
				reportSampling: (applied, ignored) => {
					nr.samplingApplied = applied
					nr.samplingIgnored = ignored
				},
				reportCacheUsage: (usage) => {
					// Each field only if it was given: absent must survive as
					// absent all the way to the panel, or "this service does not
					// say" is reported as "nothing was reused".
					if (typeof usage?.prompt === 'number') nr.tokensPrompt = usage.prompt
					if (typeof usage?.cached === 'number') nr.tokensCached = usage.cached
					if (typeof usage?.cacheWrite === 'number')
						nr.tokensCacheWrite = usage.cacheWrite
				},
			} satisfies OracleCtx
		}
		/**
		 * The row this outlet committed, if it committed one — read off the
		 * COMMIT rather than off what the binding chose to publish, because
		 * the publish is the binding's business and the row is the host's.
		 */
		let committedRow: string | number | undefined
		let wroteNothing = false
		if (node.kind === 'outlet') {
			ctx = {
				...base,
				commit: async (p: unknown) => {
					// A recording names its event by literal (E1). A document that
					// reached the executor without publish's check could name a
					// core event — forging a `session-created` — or one nobody
					// declared; the executor refuses both itself.
					if (d.causesEventFrom) {
						const named = node.config[d.causesEventFrom]
						if (typeof named !== 'string' || named.startsWith('core:') || !packageEventById(named))
							throw new Error(
								`'${node.key}' records ${typeof named === 'string' ? `'${named}'` : 'no event'} — ` +
									`only an event a package declared may be recorded; core's are caused by core's writes`,
							)
					}
					// A dry run's outlet reaches no host (R-21 (1)). The id is
					// synthetic and says so, so a downstream node — and a reader
					// of the receipt — can tell it from a row.
					const ids = dry
						? (() => {
								nr.dry = true
								nr.notes!.push('dry: nothing committed')
								return { id: `dry:${node.key}` }
							})()
						: host?.commit
							? await host.commit(p, nodeRef)
							: { id: `row:${node.key}`, ...(p as object) }
					const id = (ids as { id?: unknown }).id
					if (typeof id === 'string' || typeof id === 'number') committedRow = id
					// A host that looked and found nothing to write (an unchanged
					// annex) says so; the write caused no event (M3/W1).
					if ((ids as { written?: unknown }).written === false) wroteNothing = true
					return ids
				},
				emit: (handle: string, payload?: unknown) => {
					nr.notes!.push(dry ? `emit → ${handle} (dry)` : `emit → ${handle}`)
					if (!dry) host?.emit?.(handle, payload, nodeRef)
				},
			} satisfies OutletCtx
		}

		let res: Result
		try {
			res = await clock.race(Promise.resolve(hook(input, ctx)))
		} catch (e) {
			if (e instanceof BudgetExceeded) throw e
			if (e instanceof NodeTimeout) {
				nr.timedOut = true
				res = err(e.message)
			} else {
				res = err((e as Error).message)
			}
		}
		// An interior point asked the node to halt (D4) — whatever the binding
		// returned or threw after it.
		if (interiorHalt !== undefined) res = halt(interiorHalt)

		nr.endedAt = now()
		nr.elapsedMs = nr.endedAt - nr.startedAt
		nr.result = res.kind

		// An optional node's failure is not the run's failure (see
		// `Descriptor.optional`). Recorded before it is absorbed: `result`
		// stays `err` and `reason` keeps the message, so the receipt reads as
		// "this failed and the run went on" rather than as a success.
		if (res.kind === 'err' && d.optional === true) {
			nr.reason = (res as any).reason
			nr.recoveredAsEmpty = true
			res = ok({})
		}

		if (res.kind === 'ok') {
			// A gate-eligible outlet publishes the discriminated write result, so the
			// committed and pending cases are the same shape and a downstream type has
			// to handle both (13 §7j-b). There is no branch node to check `status` with
			// (F25), so the obligation belongs to the port shape, not to the spec.
			let published = res.value
			// ── Script chains, after phase (18 §4a) — over what the binding
			// published, before it reaches the scope any downstream edge reads.
			let afterHalt: string | undefined
			if (
				portSeams.length &&
				published &&
				typeof published === 'object' &&
				!Array.isArray(published)
			) {
				const r = await applyChainsAt('after', published as Record<string, unknown>)
				published = r.bag
				afterHalt = r.halt
			}
			if (afterHalt !== undefined) {
				// Halted at an `out:` seam (D4): nothing reaches the scope. An
				// outlet's write has already happened — the halt stops the run,
				// it cannot unwrite.
				nr.result = 'halt'
				nr.reason = afterHalt
				res = halt(afterHalt)
			} else {
				if (node.kind === 'outlet' && isGated(d.effects)) {
					// Wrap only if it is not already discriminated — but publish
					// either way. This used to skip publishing entirely when a
					// binding returned a `WriteResult` itself, so the binding doing
					// the *right* thing got the worse wiring: no `main`, and no
					// port typed `write-result@1` populated. Nothing caught it
					// because the only in-tree producer of `pending` was the
					// executor's own async-review branch, which called
					// `publishWriteResult` on its own; retiring that branch is what
					// surfaced this.
					const w: WriteResult = isWriteResult(published)
						? published
						: {
								status: 'committed',
								ids: (published ?? {}) as Record<string, unknown>,
							}
					published = publishWriteResult(w, d.ports.out)
				}
				// The run's live row (R-21 (2)): the row this outlet committed,
				// when the declaration says its row is the one a stream goes to.
				// A dry run's synthetic id counts — a downstream oracle in a dry
				// run still streams to nothing, and the host is told so by `dry`
				// rather than by the row's absence. Judged on the node's inputs,
				// not on what its binding chose to commit: a complete message from
				// the same outlet is an ordinary write, not the live row (F7, W1).
				if (d.liveRow && opensLiveRow(input) && committedRow !== undefined) liveRow = committedRow
				scope.set(node.key, published)
				res = ok(published)
				nr.output = redact(published)
			}
		} else if (res.kind === 'halt' || res.kind === 'err' || res.kind === 'cancelled') {
			nr.reason = (res as any).reason
		}

		// Core emits, not the node (01 §8 / F8). The event is the definition's,
		// or — for a recording — the one its literal names (E1).
		const caused =
			d.causesEvent ??
			(d.causesEventFrom && typeof node.config[d.causesEventFrom] === 'string'
				? (node.config[d.causesEventFrom] as string)
				: undefined)
		if (res.kind === 'ok' && node.kind === 'outlet' && d.effects === 'write' && caused && !wroteNothing) {
			receipt.emitted.push({
				event: caused,
				cause: node.key,
				subscribers: opts.subscribers?.[caused] ?? 0,
				// Recorded, never dispatched: a dry run caused nothing, and a
				// reader of the receipt has to be able to tell that from a
				// write whose subscribers happened to be zero.
				...(dry ? { dry: true as const } : {}),
			})
		}

		receipt.nodes.push(nr)
		return res
	}

	/**
	 * The invocation, observed. `onNode` fires at start and settle with node
	 * identity and never a payload — an observer that throws is the
	 * observer's problem, not the run's.
	 * @ruling F34
	 */
	const invoke = async (
		node: DocNode,
		scope: ValueScope,
		blockMode?: 'sequential' | 'parallel',
		iteration?: number,
		iterationCount?: number,
	): Promise<Result> => {
		const ev = (phase: 'start' | 'end', result?: Result['kind']) => {
			try {
				opts.onNode?.({
					phase,
					nodeKey: node.key,
					definitionId: `${node.definitionId}@${node.definitionVersion}`,
					kind: node.kind as Kind,
					seq,
					declared: doc.nodes.length,
					iteration,
					...(result ? { result } : {}),
				})
			} catch {
				// Progress display must never take a run down.
			}
		}
		ev('start')
		const res = await invokeInner(node, scope, blockMode, iteration, iterationCount)
		ev('end', res.kind)
		return res
	}

	/**
	 * Admin kill — `cancelled`, not `err`, with the actor recorded.
	 * @ruling 13 §3
	 */
	const checkCancel = (): boolean => {
		const c = opts.cancelSignal?.()
		if (!c) return false
		receipt.outcome = 'cancelled'
		receipt.cancelledBy = c.by
		receipt.haltReason = c.reason
		return true
	}

	// ── Level execution ──────────────────────────────────────────────────────
	// A "level" is the spine, or one chain of one clause. Nodes and nested clauses are
	// interleaved by declaration position, so the structure the author wrote is the
	// structure that runs — clauses nest exactly as nodes do.

	type Level = { clauseId?: string; chain?: string }

	/**
	 * **The write order.** A clause may run its
	 * chains in parallel, and its chains may write. A write-class outlet in
	 * chain *i* starts only once every chain declared before it — in this
	 * clause and in every enclosing parallel clause — has finished. So the
	 * clause's commits land in declaration order whatever the mode, and a
	 * parallel run leaves the state a sequential one leaves. Reads, prompts
	 * and model calls still run side by side; only the writes take turns.
	 *
	 * A chain waits on lower-numbered chains only, so no wait is ever a
	 * cycle. The wait sits before the node starts, so it is waiting, never
	 * execution: no timeout clock runs on it. A run's root level starts with
	 * the host's `writeAfter` promises in its gate.
	 * @ruling 01 §4, W1b (owner 2026-09-23), F36
	 */
	type WriteGate = readonly Promise<unknown>[]
	const writesOnLevel = (node: DocNode): boolean =>
		node.kind === 'outlet' &&
		getDefinition(`${node.definitionId}@${node.definitionVersion}`)?.effects === 'write'
	/**
	 * Run `run(0..n-1)` in parallel, handing chain *i* the parent's gate plus
	 * "every chain before *i* has finished".
	 */
	const parallelInOrder = async <T,>(
		items: T[],
		gate: WriteGate,
		run: (item: T, i: number, gate: WriteGate) => Promise<Result>,
	): Promise<Result[]> => {
		const finished = items.map(() => {
			let done!: () => void
			const p = new Promise<void>((r) => (done = r))
			return { p, done }
		})
		return Promise.all(
			items.map((item, i) =>
				run(item, i, [...gate, ...finished.slice(0, i).map((f) => f.p)]).finally(() =>
					finished[i]!.done(),
				),
			),
		)
	}

	const itemsAt = (level: Level) => {
		const nodes = ordered
			.filter((n) => n.clauseId === level.clauseId && n.clauseChain === level.chain)
			.map((node) => ({
				sort: node.position,
				run: node,
				isClause: false as const,
			}))
		const clauses = doc.clauses
			.filter((b) => b.clauseId === level.clauseId && b.clauseChain === level.chain)
			.map((clause) => ({
				sort: clause.position,
				run: clause,
				isClause: true as const,
			}))
		return [...nodes, ...clauses].sort((a, b) => a.sort - b.sort)
	}

	const runLevel = async (
		level: Level,
		scope: ValueScope,
		clauseMode?: 'sequential' | 'parallel',
		iteration?: number,
		iterationCount?: number,
		gate: WriteGate = [],
	): Promise<Result> => {
		let last: Result = ok(null)
		for (const item of itemsAt(level)) {
			if (checkCancel()) return cancelled('cancelled')
			if (!item.isClause && gate.length && writesOnLevel(item.run as DocNode)) {
				await Promise.all(gate)
				if (checkCancel()) return cancelled('cancelled')
			}
			last = item.isClause
				? await runClause(item.run as SpecDocument['clauses'][number], scope, gate)
				: await invoke(item.run as DocNode, scope, clauseMode, iteration, iterationCount)
			// A node that settled badly while the stop was pending settled
			// badly BECAUSE of the stop: an oracle whose call was aborted
			// returns `halt`, and reading that as the node's own decision would
			// file a person's Stop as the pipeline giving up. The stop is the
			// fact; the node's row keeps its own reason (13 §3).
			if (last.kind !== 'ok') return checkCancel() ? cancelled('cancelled') : last
		}
		return last
	}

	const runClause = async (
		clause: SpecDocument['clauses'][number],
		scope: ValueScope,
		gate: WriteGate = [],
	): Promise<Result> => {
		// `forceSequential` still wins over both: it is how a preview replays a
		// run deterministically, and a user setting must not be able to make a
		// preview nondeterministic.
		const mode = opts.forceSequential
			? 'sequential'
			: resolveClauseMode(clause.mode, config[clause.id]?.['settings']?.['mode'])
		const collected: BranchResult[] = []

		/**
		 * The clause's own output, addressable by its id.
		 *
		 * `into` is the parent scope for every construct but the loop, which
		 * publishes into its own scope first so the body can read it — see the
		 * carry below. The union reads `collected` live, so one publish keeps
		 * answering as iterations arrive.
		 */
		const publish = (into: ValueScope = scope) => {
			const union: BranchResults = {
				branches: collected,
				get main() {
					return this.branches
				},
				get values() {
					return this.branches
						.filter((b) => b.result.kind === 'ok')
						.map((b) => (b.result as Extract<Result, { kind: 'ok' }>).value)
				},
				get ok() {
					return collected.every((b) => b.result.kind === 'ok')
				},
			}
			into.set(clause.id, union)
		}

		if (clause.kind === 'gather') {
			// Chains share the scope: a sibling is addressable by its qualified key, and
			// keys are unique, so there is nothing to collide.
			const run = (chain: string, g: WriteGate = gate) =>
				runLevel({ clauseId: clause.id, chain }, scope, mode, undefined, undefined, g)
			const results =
				mode === 'parallel'
					? await parallelInOrder(clause.chains, gate, (chain, _i, g) => run(chain, g))
					: await sequential(clause.chains, (chain) => run(chain))
			clause.chains.forEach((chain, i) =>
				collected.push({
					branchKey: chain,
					index: i,
					result: results[i]!,
				}),
			)
			publish()
			return collected.find((b) => b.result.kind !== 'ok')?.result ?? ok(null)
		}

		if (clause.kind === 'each') {
			const items = resolveEachItems(clause.over, scope)
			if (clause.max !== undefined && items.length > clause.max) {
				return err(
					`each '${clause.id}' received ${items.length} items but declares max ${clause.max}`,
				)
			}
			// Each iteration gets its own scope, so genuinely parallel maps are correct
			// rather than merely equivalent-if-you-squint.
			const run = async (item: unknown, i: number, g: WriteGate = gate): Promise<Result> => {
				const child = scope.child()
				child.set(`${clause.id}.${ITEM_KEY}`, item)
				return runLevel({ clauseId: clause.id, chain: 'item' }, child, mode, i, items.length, g)
			}
			const results =
				mode === 'parallel'
					? await parallelInOrder(items, gate, run)
					: await sequential(
							items.map((item, i) => ({ item, i })),
							({ item, i }) => run(item, i),
						)
			items.forEach((_, i) =>
				collected.push({
					branchKey: `${clause.id}[${i}]`,
					index: i,
					result: results[i]!,
				}),
			)
			publish()
			return collected.find((b) => b.result.kind !== 'ok')?.result ?? ok(null)
		}

		if (clause.kind === 'junction') {
			// ── route (20 §10) ───────────────────────────────────────────────
			// The decision is data a task computed; the routing is declaration.
			// Every predicate's evaluation is recorded — fired and skipped
			// alike — so "why did the lore branch not run" answers from rows.
			const value = resolvePredicate(clause.on, scope)
			const branches = clause.branches ?? {}
			// The predicate core is `predicates.ts` — the same `readPath` /
			// `predicateHolds` an action's enabled-when reads (U5e), so a
			// branch and a greyed button can never disagree about a value.
			const read = (path?: string): unknown => readPath(value, path)
			const describe = (p: {
				path?: string
				equals?: unknown
				equalsPath?: string
				truthy?: boolean
				default?: boolean
			}): string =>
				p.default
					? 'default'
					: p.equals !== undefined
						? `${p.path ?? 'value'} equals ${JSON.stringify(p.equals)}`
						: p.equalsPath !== undefined
							? `${p.path ?? 'value'} equals the value at ${p.equalsPath}`
							: `${p.path ?? 'value'} truthy`
			const fires = (p: {
				path?: string
				equals?: unknown
				equalsPath?: string
				truthy?: boolean
				default?: boolean
			}): boolean => {
				if (p.default) return false // resolved after the others
				// The routed value is handed in twice on purpose: once as the
				// subject (`read(p.path)`) and once as the **scope** an
				// `equalsPath` reads its other side from. One document, read
				// twice — which is what lets a branch ask *is the accused the
				// culprit?* about two ports of the same task, rather than only
				// *is the accused Vell?* against a literal the author typed.
				return predicateHolds(p, read(p.path), value)
			}
			const fired = new Map<string, boolean>()
			for (const chain of clause.chains) fired.set(chain, fires(branches[chain] ?? {}))
			const anyFired = [...fired.values()].some(Boolean)
			for (const chain of clause.chains)
				if (branches[chain]?.default) fired.set(chain, !anyFired)

			receipt.notes = [
				...(receipt.notes ?? []),
				...clause.chains.map(
					(chain) =>
						`junction '${clause.id}': '${chain}' ${
							fired.get(chain) ? 'fired' : 'skipped'
						} (${describe(branches[chain] ?? {})})`,
				),
			]

			const firedChains = clause.chains.filter((c) => fired.get(c))
			const run = (chain: string, g: WriteGate = gate) =>
				runLevel({ clauseId: clause.id, chain }, scope, mode, undefined, undefined, g)
			const results = new Map<string, Result>()
			if (mode === 'parallel') {
				const rs = await parallelInOrder(firedChains, gate, (chain, _i, g) => run(chain, g))
				firedChains.forEach((c, i) => results.set(c, rs[i]!))
			} else {
				for (const c of firedChains) {
					if (checkCancel()) return cancelled('cancelled')
					results.set(c, await run(c))
				}
			}

			clause.chains.forEach((chain, i) =>
				collected.push({
					branchKey: chain,
					index: i,
					result: results.get(chain) ?? halt('not selected by route'),
					fired: !!fired.get(chain),
				}),
			)
			// The union's ok/values read the *fired* branches: a skipped branch
			// is a stated outcome, never a failure and never a value.
			const union: BranchResults = {
				branches: collected,
				get main() {
					return this.branches
				},
				get values() {
					return this.branches
						.filter((b) => b.fired && b.result.kind === 'ok')
						.map((b) => (b.result as Extract<Result, { kind: 'ok' }>).value)
				},
				ok: collected.every((b) => !b.fired || b.result.kind === 'ok'),
			}
			// A junction passes its result on (PLAN-turn-order §4.14, M4): the
			// fired branch's own ports — its last node's published value — are
			// readable under the clause's id, beside the four clause ports, so
			// `$.decide.order` needs no fold node. The first fired branch in
			// declaration order answers when several fire; `validate()` holds
			// every branch to publishing any port a spec reads this way.
			const answered = collected.find((b) => b.fired && b.result.kind === 'ok')
			const firedValue = answered ? (answered.result as Extract<Result, { kind: 'ok' }>).value : undefined
			if (firedValue && typeof firedValue === 'object')
				for (const [port, v] of Object.entries(firedValue as Record<string, unknown>))
					if (!JUNCTION_CLAUSE_PORTS.has(port)) (union as unknown as Record<string, unknown>)[port] = v
			scope.set(clause.id, union)
			return collected.find((b) => b.fired && b.result.kind !== 'ok')?.result ?? ok(null)
		}

		// ── loop (01 §4a) ────────────────────────────────────────────────────
		// Do-while: run the body, then re-read the declared predicate. A tool loop
		// always wants one generate before it can know whether to stop.
		const max = clause.max ?? 0
		/**
		 * The carry: one scope for the whole loop, holding the clause's
		 * accumulating output.
		 *
		 * A tool loop is only a loop if the next prompt can see the last
		 * result, and the body cannot reference a node declared after it —
		 * `makeScope` makes a back-edge unwritable. What *is* declared
		 * before the body is the clause itself, so `$.tools.values` reads the
		 * iterations that have already finished. Each iteration still runs in
		 * a child of this, so an iteration's node values stay private to it
		 * and a loop remains the same construct as a parallel map.
		 * @ruling F9, F26
		 */
		const carry = scope.child()
		publish(carry)
		let ran = 0
		const stoppedOn = (stopped: 'predicate' | 'ceiling' | 'interrupted') => {
			receipt.loops = [
				...(receipt.loops ?? []),
				{ clauseId: clause.id, iterations: ran, stopped },
			]
			publish()
		}
		for (let i = 0; i < max; i++) {
			if (checkCancel()) {
				stoppedOn('interrupted')
				return cancelled('cancelled')
			}
			const child = carry.child()
			const r = await runLevel({ clauseId: clause.id, chain: 'item' }, child, 'sequential', i, undefined, gate)
			ran++
			collected.push({
				branchKey: `${clause.id}[${i}]`,
				index: i,
				result: r,
			})
			if (r.kind !== 'ok') {
				stoppedOn('interrupted')
				return r
			}
			const again = clause.repeatWhile ? resolvePredicate(clause.repeatWhile, child) : false
			if (!truthy(again)) {
				stoppedOn('predicate')
				return ok(null)
			}
		}
		stoppedOn('ceiling')
		// Reaching `max` is not an error — it is the bound doing its job, and the
		// receipt says so rather than leaving a truncated loop looking successful.
		receipt.notes = [
			...(receipt.notes ?? []),
			`loop '${clause.id}' reached its declared max of ${max}`,
		]
		return ok(null)
	}

	/** Set when the run ended by throwing; rethrown after the run-end hook. */
	let thrown: { error: unknown } | undefined
	try {
		const rootGate: WriteGate = (opts.writeAfter ?? []).map((p) =>
			Promise.resolve(p).then(
				() => undefined,
				() => undefined,
			),
		)
		const outcome = await runLevel({ clauseId: undefined, chain: undefined }, values, undefined, undefined, undefined, rootGate)
		if (outcome.kind === 'halt') {
			receipt.outcome = 'halt'
			receipt.haltReason = outcome.reason
			receipt.haltNodeKey ??= receipt.nodes.find((n) => n.result === 'halt')?.nodeKey
		} else if (outcome.kind !== 'ok') {
			receipt.outcome = outcome.kind
			if (outcome.kind === 'err') {
				receipt.haltReason ??= outcome.reason
				receipt.haltNodeKey ??= receipt.nodes.find((n) => n.result === 'err')?.nodeKey
			}
			// Where a Stop landed (13 §3): the node whose settle the stop
			// converted — an oracle that halted on its abort — so the inspector
			// can say *Stopped at generate on request*. A stop that landed
			// between nodes names none: nothing was interrupted.
			if (outcome.kind === 'cancelled')
				receipt.haltNodeKey ??= [...receipt.nodes]
					.reverse()
					.find((n) => n.result !== 'ok' && !n.recoveredAsEmpty)?.nodeKey
		}
	} catch (e) {
		receipt.outcome = 'err'
		receipt.haltReason = (e as Error)?.message ?? String(e)
		// Anything but the budget is the host's failure and still propagates —
		// after the run-end hook below has had its say, which is the R-17
		// guarantee: a throw is one more way a run ends, not a way out of it.
		if (!(e instanceof BudgetExceeded)) thrown = { error: e }
	}

	receipt.endedAt = now()
	receipt.reviews = reviews
	// Receipts sort by execution order for rendering.
	receipt.nodes.sort((a, b) => a.seq - b.seq)

	// What it was doing when it died (R-21, "optional, taken"): the last
	// status, on a run that ended `halt`, `err` or `cancelled` — never on
	// `ok`, and never on a preview's halt, which is the pipeline stopping
	// where it was asked to rather than dying.
	if (lastStatus && receipt.outcome !== 'ok' && !receipt.preview)
		receipt.lastStatus = lastStatus

	// ── Compact receipt (13 §2) ───────────────────────────────────────────────
	// The per-message multiplier is a hot event × every subscribed pipeline, where
	// most subscribers halt on the first node and that is success (01 §5). Those
	// runs keep their attribution and lose their payloads.
	// A preview is never compacted — the preview *is* the payload. Worth noting that the
	// trigger-source rule already gets this right on its own (a preview is `ui`), but
	// relying on that would be an accident rather than a decision.
	const compactDefault = receipt.triggerSource === 'event' && !receipt.preview
	if (
		(opts.compactHaltReceipts ?? compactDefault) &&
		receipt.outcome === 'halt' &&
		!effectfulNodeRan
	) {
		receipt.compact = true
		receipt.compactedNodeCount = receipt.nodes.length
		receipt.nodes = []
		receipt.reviews = []
	}

	// The run-level guarantee (R-17): whatever ended the run — a verdict, the
	// budget, or a throw on its way out — the host hears about it once, with
	// the row it may have to finish. Absorbed if it throws — see
	// `RunOptions.onRunEnd`.
	if (opts.onRunEnd) {
		try {
			await opts.onRunEnd({
				kind: receipt.outcome,
				liveRow,
				dry,
				receipt,
				...(thrown ? { error: thrown.error } : {}),
			})
		} catch (e) {
			receipt.notes = [
				...(receipt.notes ?? []),
				`the host's run-end hook failed: ${(e as Error).message}`,
			]
		}
	}

	if (thrown) throw thrown.error
	return receipt
}

/**
 * Every out port a gate-eligible outlet declares as `write-result@1` resolves to the
 * *same* discriminated value. A port named `messageId` therefore hands downstream the
 * result, not an id — which is the point: there may not be an id yet.
 * @ruling 13 §7j-b
 */
function publishWriteResult(w: WriteResult, out?: Record<string, string>): Record<string, unknown> {
	const published: Record<string, unknown> = { ...w, main: w }
	for (const [port, shape] of Object.entries(out ?? {})) {
		if (shape === 'core:shape/write-result@1') published[port] = w
	}
	return published
}

const isWriteResult = (v: unknown): v is WriteResult =>
	!!v &&
	typeof v === 'object' &&
	'status' in (v as object) &&
	((v as WriteResult).status === 'committed' || (v as WriteResult).status === 'pending')

/**
 * A loop's `repeatWhile` is a **port reference**, resolved in the iteration's own scope.
 * Not an expression: a reference keeps the construct renderable ("repeats while
 * generate.hasToolCalls, max 8") and keeps a second expression language out of the design.
 */
function resolvePredicate(ref: unknown, scope: { get(k: string): any }): unknown {
	if (!ref || typeof ref !== 'object' || (ref as any).__ref !== 'data') return ref
	const r = ref as { node: string; port: string }
	return readPort(scope.get(r.node), r.port)
}

/**
 * Read a port off an upstream value.
 *
 * `main` means **the whole value** when the producer declared no distinct `main` — which
 * is exactly the case for a map or loop item, where the "producer" is a raw list element
 * that never had ports at all. Without this, `$.$item` on a plain object silently
 * resolves to undefined, which is the least debuggable failure available.
 */
function readPort(upstream: unknown, port: string): unknown {
	if (!upstream || typeof upstream !== 'object') return upstream
	if (port === 'main' && !(port in (upstream as object))) return upstream
	return (upstream as any)[port]
}

/** `over` is either a literal list or a data ref into an upstream value. */
function resolveEachItems(over: unknown, values: { get(k: string): any }): unknown[] {
	if (Array.isArray(over)) return over
	if (over && typeof over === 'object' && (over as any).__ref === 'data') {
		const r = over as { node: string; port: string }
		const v = readPort(values.get(r.node), r.port)
		return Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]
	}
	return []
}

async function sequential<T, R>(items: T[], fn: (t: T) => Promise<R>): Promise<R[]> {
	const out: R[] = []
	for (const i of items) out.push(await fn(i))
	return out
}

/**
 * A node's own clock ran out; the message is the receipt's reason.
 * @ruling F36
 */
class NodeTimeout extends Error {}

/**
 * One invocation's clock, by the definition's `timeoutKind`.
 *
 * - `wall` — `ms` from the start of the invocation to its end, whatever the
 *   node does in between. `pulse` does nothing.
 * - `idle` — `ms` between signs of progress: every `pulse` restarts the
 *   window, so a reply that streams for twenty minutes is fine and one that
 *   goes silent for `ms` is not. The pub's ceiling, when finite, still
 *   bounds the whole invocation, so no amount of pulsing runs a node forever.
 *
 * Real time only. Simulated waiting (`RunOptions.now`) never reaches it, and
 * neither does a review gate — those park outside any invocation.
 *
 * Either way the node's own signal aborts when the clock runs out, which is
 * what a host's in-flight request listens to (`CallHandles.signal`): a timeout
 * that let the request run on would leave a model server generating into
 * nothing, with the next request queued behind it.
 * @ruling F36
 */
function nodeClock(
	limit: { ms: number; kind: 'wall' | 'idle'; ceilingMs: number },
	controller: AbortController,
): { pulse(): void; race<T>(p: Promise<T>): Promise<T> } {
	const { ms, kind, ceilingMs } = limit
	let window: ReturnType<typeof setTimeout> | undefined
	let cap: ReturnType<typeof setTimeout> | undefined
	let expire: ((reason: string) => void) | undefined

	const restart = () => {
		if (!expire || !Number.isFinite(ms)) return
		if (window !== undefined) clearTimeout(window)
		const fire = expire
		window = setTimeout(
			() =>
				fire(
					kind === 'idle'
						? `timeout after ${ms}ms without progress`
						: `timeout after ${ms}ms`,
				),
			ms,
		)
	}

	return {
		pulse: () => {
			if (kind === 'idle') restart()
		},
		race<T>(p: Promise<T>): Promise<T> {
			const capped = kind === 'idle' && Number.isFinite(ceilingMs)
			if (!Number.isFinite(ms) && !capped) return p
			return new Promise<T>((resolve, reject) => {
				const settle = () => {
					expire = undefined
					if (window !== undefined) clearTimeout(window)
					if (cap !== undefined) clearTimeout(cap)
				}
				expire = (reason) => {
					settle()
					controller.abort()
					reject(new NodeTimeout(reason))
				}
				restart()
				if (capped) {
					const fire = expire
					cap = setTimeout(
						() => fire(`timeout after ${ceilingMs}ms (the pub's ceiling)`),
						ceilingMs,
					)
				}
				p.then(
					(v) => {
						settle()
						resolve(v)
					},
					(e) => {
						settle()
						reject(e)
					},
				)
			})
		},
	}
}

function setPath(obj: any, path: string[], value: unknown) {
	let cur = obj
	for (let i = 0; i < path.length - 1; i++) {
		const k = path[i]!
		cur[k] = Array.isArray(cur[k]) ? [...cur[k]] : { ...(cur[k] ?? {}) }
		cur = cur[k]
	}
	cur[path[path.length - 1]!] = value
}

/**
 * Vectors, material and secrets never enter a receipt.
 * @ruling 16 §1a, 01 §10, 13 §6
 */
function redact(v: unknown): unknown {
	if (Array.isArray(v) && v.length > 8 && v.every((x) => typeof x === 'number')) {
		return { $vector: true, dims: v.length }
	}
	if (Array.isArray(v)) return v.map(redact)
	// A secret-typed setting is redacted **by its type**, which is the entire reason
	// the field is typed rather than free-form: core can identify it without knowing
	// what the plugin called it (13 §6).
	if (isSecret(v)) return '[secret]'
	if (v && typeof v === 'object') {
		const out: Record<string, unknown> = {}
		for (const [k, val] of Object.entries(v)) {
			if (k === 'material' || k === 'credentials') {
				out[k] = '[redacted]'
				continue
			}
			out[k] = redact(val)
		}
		return out
	}
	return v
}

/**
 * replay(receipt) — deterministic, never re-infers.
 * @experimental
 * @ruling F16
 */
export async function replay(
	doc: SpecDocument,
	receipt: Receipt,
	bindings: Bindings,
): Promise<Receipt> {
	const recorded = new Map(receipt.nodes.map((n) => [n.nodeKey, n.output]))
	const replayBindings: Bindings = { ...bindings }
	for (const n of receipt.nodes) {
		if (n.kind !== 'oracle') continue
		replayBindings[n.definitionId] = async () => ok(recorded.get(n.nodeKey))
	}
	return run(doc, {
		input: receipt.nodes[0]?.output,
		bindings: replayBindings,
		seed: receipt.seed,
		runId: receipt.runId + ':replay',
	})
}
