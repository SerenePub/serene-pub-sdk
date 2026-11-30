/**
 * 🚧 **Registrations** — which pipeline runs on which trigger (PLAN-layering
 * D1; R6, R7, R24, R30, R31, R34, A4, A8, A12; LS1).
 *
 * Pipelines and the things they listen to are two separate things. A
 * pipeline declares what it does (and the events it **suits**, for pickers
 * only); a **registration** says "this trigger runs this pipeline, here":
 *
 * ```ts
 * register(coreEvents.messageRespond, storyReply, { values: { … } })   // an event pipeline
 * register(narrate.actions.narrate, narrate)                         // an action pipeline
 * register(everyNTurns({ n: 5 }), storySweep, { mode: 'review' })    // a routine
 * ```
 *
 * The genre's defaults hold registrations; a preset adds, drops and changes
 * them (one level, R2); a session keeps its own rows. Every layer's
 * registrations are **data with an origin** (§11-1), and every origin passes
 * one door: `registrationFindings` (§11-2).
 *
 * ## The key is derived, never typed (A8, R34)
 *
 * `register()` derives the registration's stable identity from what it is —
 * the trigger and the pipeline: `message-respond→story-reply`,
 * `every-n-turns→story-sweep`, `story-narrate#narrate→story-narrate`. A core
 * id contributes its name; another package's its namespace and name
 * (`acme.dice:roll`), so two packages' pipelines never share a key. Changing
 * a cadence's options or a `when` keeps the key — stored session values and
 * a routine's queue survive an administrator's edit; a different pipeline or
 * trigger is a different registration. Two alike in one layer warn, never
 * refuse (R34).
 *
 * ## One registration runs
 *
 * An event declared `runsOne` runs exactly one of its registrations: the
 * session's choice, else the one marked `default: true`. Each registration is
 * an option a session's owner picks, named by its `label`. A later layer's
 * `default` replaces the earlier layers' (`effectiveRegistrations`); the door
 * refuses two marks in one layer and warns when none is marked.
 *
 * ## Objects first; strings warn (R30, A18)
 *
 * `register()` takes the declared objects — an event (`coreEvents.…`, a
 * package's `defineSessionEvent`), an action handle (`spec.actions.<key>`),
 * a cadence (`everyNTurns(…)`), a pipeline (the spec you built, or
 * `use('…')`). A string still works, as a fallback, and the door says so.
 * @experimental
 * @ruling R6, R7, R24, R30, R31, R34, A4, A8, A12, LS1, §11
 */

import type { BuiltSpec } from './builder.js'
import type { SpecDocument } from './document.js'
import type { ExternalRef, PresetDecl } from './announce.js'
import type { Finding } from './validate.js'
import { i18nFindings, type I18n } from './i18n.js'
import {
	CORE_EVENTS,
	EVENT_ID,
	eventById,
	eventIdOf,
	isEventDef,
	isSessionEventDecl,
	notADeclaredEvent,
	type EventDef,
	type SessionEventDecl,
} from './events.js'
import {
	CADENCE_ID,
	ON_EVENT,
	cadenceClock,
	cadenceOptionFindings,
	isCadenceRef,
	type CadenceRef,
} from './cadences.js'
import { conditionFindings, type ConditionDecl } from './conditions.js'
import { CLAUSE_MODES, type ClauseMode } from './clauses.js'
import { fitOf } from './entities.js'
import { actionsOf, isActionIdentity, type NormalizedAction } from './actions.js'
import { getDefinition, templateExposureOf } from './descriptors.js'
import { exposureFindings } from './exposure.js'

// ── Triggers ────────────────────────────────────────────────────────────────

/**
 * The trigger families — open (LS1): Live is a later family, and a closed
 * union would make it a breaking change after SDK 1.0. The registration door
 * refuses a family the host does not support, with a sentence.
 * @experimental
 * @ruling LS1
 */
export type TriggerFamily = 'event' | 'action' | 'routine' | (string & {})

/** The families core's host supports today. @experimental */
export const TRIGGER_FAMILIES = ['event', 'action', 'routine'] as const

/**
 * What starts a registered pipeline: an event (by id), an action a person
 * fires (by identity, `<spec slug>#<key>`), or a cadence (a routine).
 * @experimental
 */
export type Trigger =
	| { readonly family: 'event'; readonly event: string }
	| { readonly family: 'action'; readonly action: string }
	| { readonly family: 'routine'; readonly cadence: CadenceRef }

/**
 * A registration's changes to the pipeline's declared defaults — the preset
 * and genre layers of the value cascade (R38): `{ [nodeKey]: { [slot]: value } }`.
 * Prompts, templates, sampling and loadouts by library reference; parameters
 * by value. Never a connection: what a step runs on is an administrator's
 * loadout, never a registration's.
 * @experimental
 * @ruling R38
 */
export type RegistrationValues = Readonly<Record<string, Readonly<Record<string, unknown>>>>

/** A routine's mode (R37): off, held for review, or applied. @experimental */
export type RoutineMode = 'off' | 'review' | 'full'

/** The routine modes. @experimental */
export const ROUTINE_MODES: readonly RoutineMode[] = ['off', 'review', 'full']

/**
 * A routine's run limit (R11, RG2) — each at most the owner's user setting,
 * which is at most the system's. It counts a routine group's runs (a routine
 * with no routine group is one of its own), and is valid on any cadence.
 * @experimental
 * @ruling R11, RG2
 */
export interface RoutineCaps {
	/** How long the session may go without a person's interaction before the routine stops running. */
	readonly idleTimeoutMinutes?: number
	/** How many runs may happen since the last interaction. */
	readonly maxRunsInRow?: number
}

/**
 * One registration: this trigger runs this pipeline — in the genre's
 * defaults, a preset's changes, or a session's rows.
 * @experimental
 * @ruling D1
 */
export interface RegistrationDecl {
	/** DERIVED, never typed: `<trigger key>→<pipeline key>` (`registrationKeyOf`). */
	readonly key: string
	readonly trigger: Trigger
	/** The spec id of the pipeline that runs. */
	readonly pipeline: string
	/**
	 * Runs only when this holds over the session's published values (R31: absent = always). A
	 * registration on an event also reads that event's payload, under the reserved name `event`
	 * (`event.asked` on Turn order asked); an action's or a routine's `when` has no event to read.
	 */
	readonly when?: ConditionDecl
	/** Changes to the pipeline's declared defaults (R38). */
	readonly values?: RegistrationValues
	/** Many per trigger (R24): run in this order, then by key. */
	readonly order?: number
	/** Routines only (R37): default `full`. */
	readonly mode?: RoutineMode
	/** Routines only (R18): default false — a firing that finds one waiting is refused. */
	readonly allowStacking?: boolean
	/**
	 * Routines only (R11, RG2), an administrator's: the run limit counts a routine group's runs (a
	 * routine with no routine group is one of its own); valid on any cadence.
	 */
	readonly caps?: RoutineCaps
	/**
	 * 🚧 How old a line must be before this registration's run may name it in `sources` — a message
	 * count on the line's lane (pass 9 S3, ruled 2026-10-24). Absent: `minAgeOf`'s family default —
	 * 20 for a routine, 0 for an action or an event (a person vouches; the scene closed).
	 */
	readonly minAge?: number
	/**
	 * What the settings call it, when not the pipeline's name — on an event where one registration
	 * runs, the name of the option a session's owner picks.
	 */
	readonly label?: I18n
	/**
	 * 🚧 On an event where one registration runs (`EventDef.runsOne`): the one that
	 * runs when the session chose none. At most one per event in a layer; a later
	 * layer's mark replaces the earlier layers' (`effectiveRegistrations`). Refused
	 * on any other trigger (`registrationFindings`).
	 * ⚠ Not a pipeline's default preset (`.defaults()`), not a field's `default` value.
	 * @ruling programme 2.3, TC2, TN1 (owner 2026-11-18)
	 */
	readonly default?: true
	/**
	 * 🚧 The routine group this routine belongs to (its key). Set by `register(routineGroup(…), …)`
	 * or a preset's `change: [{ of, group }]`. Absent: the routine is a routine group of its own
	 * (the host's reading); the SDK never adds `group` to such a declaration.
	 */
	readonly group?: string
}

/**
 * 🚧 A routine group: routines that share one cadence, one `when`, one stacking switch and one
 * run limit (RG1, RG2). Made with `routineGroup(cadence, { key, … })`; a routine joins it with
 * `register(group, pipeline)` or a preset's `change: [{ of, group }]`. A routine with no routine
 * group is a routine group of its own (the host's reading).
 * @experimental
 * @ruling RG1, RG2, RG3, RN1
 */
export interface RoutineGroupDecl {
	/** Author-chosen slug: lowercase letters, digits and dashes. */
	readonly key: string
	/** When the routine group fires. */
	readonly cadence: CadenceRef
	readonly label?: I18n
	/** Over the session's published values; a routine group has no event to read. */
	readonly when?: ConditionDecl
	/** Default false — a firing that finds one waiting is refused. */
	readonly allowStacking?: boolean
	/** The routine group's run limit. */
	readonly caps?: RoutineCaps
	/** How its routines run: `sequential` (default, one after another) or `parallel` (side by side). */
	readonly run?: ClauseMode
}

/** What `register()` takes beside the trigger and the pipeline. @experimental */
export type RegistrationOptions = Omit<RegistrationDecl, 'key' | 'trigger' | 'pipeline' | 'group'>

const OPTION_KEYS = ['when', 'values', 'order', 'mode', 'allowStacking', 'caps', 'label', 'minAge', 'default'] as const

/** 🚧 The routine default (ruled 2026-10-24). @experimental */
export const DEFAULT_ROUTINE_MIN_AGE = 20

/** 🚧 A registration's effective minAge. @experimental */
export function minAgeOf(r: Pick<RegistrationDecl, 'trigger' | 'minAge'>): number {
	return r.minAge ?? (r.trigger.family === 'routine' ? DEFAULT_ROUTINE_MIN_AGE : 0)
}

/**
 * An action, as an object a registration names: `narrate.actions.narrate`
 * (`spec.actions.<key>` on a built spec, typed from its declarations) —
 * derive, don't spell (A18).
 * @experimental
 */
export interface ActionHandle {
	readonly __handle: 'action'
	/** The spec that declares it. */
	readonly spec: string
	readonly key: string
	/** `<spec slug>#<key>` — what stored forms hold. */
	readonly identity: string
	/** Where it appears — its venues' kinds. */
	readonly venues: readonly string[]
	/** What a press collects first — `text`, `recipients`, `clockStep`. */
	readonly collects: readonly string[]
}

/** Is this an action handle? @experimental */
export const isActionHandle = (v: unknown): v is ActionHandle =>
	!!v &&
	typeof v === 'object' &&
	(v as ActionHandle).__handle === 'action' &&
	typeof (v as ActionHandle).identity === 'string'

/** The handle of one declared action. @internal */
export function actionHandle(
	specId: string,
	a: Pick<NormalizedAction, 'key' | 'venue' | 'collects'>,
): ActionHandle {
	const venues = (Array.isArray(a.venue) ? a.venue : [a.venue])
		.map((v) => v?.kind)
		.filter((k): k is NonNullable<typeof k> => !!k)
	return Object.freeze({
		__handle: 'action' as const,
		spec: specId,
		key: a.key,
		identity: `${specId}#${a.key}`,
		venues: Object.freeze([...new Set(venues)]),
		collects: Object.freeze(Object.keys(a.collects ?? {})),
	})
}

/**
 * The handles of every action a spec (or its document) declares, by key.
 * `spec.actions` on a built spec is this, typed.
 * @experimental
 */
export function actionHandlesOf(s: {
	id: string
	meta?: { contributes?: unknown }
	contributes?: unknown
}): Record<string, ActionHandle> {
	const contributes = s.meta ? s.meta.contributes : s.contributes
	const out: Record<string, ActionHandle> = {}
	for (const a of actionsOf({ id: s.id, contributes })) out[a.key] = actionHandle(s.id, a)
	return out
}

/** What `register()` accepts as a trigger: the declared objects, or a string (warned, R30). @experimental */
export type TriggerInput =
	EventDef | SessionEventDecl | ActionHandle | CadenceRef | RoutineGroupDecl | Trigger | string

/** What `register()` accepts as a pipeline: the spec you built or compiled, `use('…')`, or a string (warned, R30). @experimental */
export type PipelineInput = BuiltSpec | SpecDocument | ExternalRef | string

// ── Routine groups ──────────────────────────────────────────────────────────

const ROUTINE_GROUP_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ROUTINE_GROUP_OPTION_KEYS = ['key', 'label', 'when', 'allowStacking', 'caps', 'run'] as const

const isRoutineGroupShaped = (v: unknown): v is RoutineGroupDecl =>
	!!v &&
	typeof v === 'object' &&
	typeof (v as RoutineGroupDecl).key === 'string' &&
	isCadenceRef((v as RoutineGroupDecl).cadence)

/**
 * 🚧 Declare a routine group: routines that fire together on `cadence`, counted and limited as
 * one. `key` is the author's slug (`scenes`, `world-turns`). A routine joins it with
 * `register(group, pipeline)` or a preset's `change: [{ of, group }]`. Judges nothing but the
 * shape; the values are `routineGroupFindings`'s.
 * @experimental
 * @ruling RG1, RG2, RG3, RN1
 */
export function routineGroup(
	cadence: CadenceRef,
	opts: {
		key: string
		label?: I18n
		when?: ConditionDecl
		allowStacking?: boolean
		caps?: RoutineCaps
		run?: ClauseMode
	},
): RoutineGroupDecl {
	if (!isCadenceRef(cadence))
		throw new Error(
			'routineGroup(): the first argument is a cadence — everyNRounds({ n: 2 }), everyNTurns(…), systemCron(…), …',
		)
	if (!opts || typeof opts !== 'object' || Array.isArray(opts))
		throw new Error('routineGroup(): options are an object — { key, label?, when?, allowStacking?, caps?, run? }')
	for (const k of Object.keys(opts))
		if (!(ROUTINE_GROUP_OPTION_KEYS as readonly string[]).includes(k))
			throw new Error(
				`routineGroup(): '${k}' is not a routine group option — one of ${ROUTINE_GROUP_OPTION_KEYS.join(', ')}`,
			)
	if (typeof opts.key !== 'string' || !ROUTINE_GROUP_KEY.test(opts.key))
		throw new Error(
			"routineGroup(): key is a slug of lowercase letters, digits and dashes — name it like 'scenes' or 'world-turns'",
		)
	return Object.freeze({
		key: opts.key,
		cadence,
		...Object.fromEntries(
			ROUTINE_GROUP_OPTION_KEYS.filter((k) => k !== 'key' && opts[k] !== undefined).map((k) => [k, opts[k]]),
		),
	}) as RoutineGroupDecl
}

// ── Keys ────────────────────────────────────────────────────────────────────

/** The arrow a registration key joins its two halves with. @experimental */
export const REGISTRATION_KEY_JOIN = '→'

/**
 * The part of an id a key carries: a core id's name (`message-respond`,
 * `story-reply`, `every-n-turns`), another package's namespace and name
 * (`acme.dice:roll`) — so two packages never share a key.
 */
function keySegment(id: string): string {
	const bare = id.replace(/@[^@/#]*$/, '')
	const colon = bare.indexOf(':')
	if (colon === -1) return bare
	const ns = bare.slice(0, colon)
	const tail = bare.slice(bare.lastIndexOf('/') + 1).replace(/^[^:]*:/, '')
	return ns === 'core' ? tail : `${ns}:${tail}`
}

/** A trigger's half of a registration key. @experimental */
export function triggerKeyOf(trigger: Trigger | { family: string; [k: string]: unknown }): string {
	switch (trigger.family) {
		case 'event':
			return keySegment((trigger as { event: string }).event)
		case 'action': {
			const identity = (trigger as { action: string }).action
			const hash = identity.lastIndexOf('#')
			return `${keySegment(identity.slice(0, hash))}#${identity.slice(hash + 1)}`
		}
		case 'routine':
			return keySegment((trigger as { cadence: CadenceRef }).cadence.id)
		default: {
			const ref = (trigger as { ref?: unknown }).ref
			return `${trigger.family}:${typeof ref === 'string' ? keySegment(ref) : ''}`
		}
	}
}

/**
 * A registration's stable identity, derived (A8): `<trigger key>→<pipeline
 * key>` — `message-respond→story-reply`, `every-n-turns→story-sweep`,
 * `story-narrate#narrate→story-narrate`. Pure; the host derives the same key
 * for a row it stores.
 * @experimental
 * @ruling A8, R34
 */
export function registrationKeyOf(
	trigger: Trigger | TriggerInput,
	pipeline: string | { id: string },
): string {
	// Through `triggerOf`, which reads an event object (whose own `family` is
	// data or action) before a trigger (whose `family` is event, action, …).
	const t = triggerOf(trigger as TriggerInput).trigger
	const id = typeof pipeline === 'string' ? pipeline : pipeline.id
	return `${triggerKeyOf(t)}${REGISTRATION_KEY_JOIN}${keySegment(id)}`
}

// ── register() ──────────────────────────────────────────────────────────────

/** Registrations written with a string where an object exists (R30) — warned at the door. */
const spelled = new WeakMap<object, string[]>()
/** The version range a `use('…@range')` pipeline carried — the preset's requirement (A16). */
const ranges = new WeakMap<object, string>()

/** A trigger read from what `register()` was handed; `spelled` names the strings. @internal */
export function triggerOf(input: TriggerInput): { trigger: Trigger; spelled?: string; group?: string } {
	if (typeof input === 'string') {
		if (EVENT_ID.test(input))
			return { trigger: { family: 'event', event: input }, spelled: input }
		if (CADENCE_ID.test(input))
			return {
				trigger: {
					family: 'routine',
					cadence: Object.freeze({ id: input, options: Object.freeze({}) }),
				},
				spelled: input,
			}
		if (isActionIdentity(input))
			return { trigger: { family: 'action', action: input }, spelled: input }
		throw new Error(
			`register(): '${input}' is not an event id, an action identity or a cadence id — pass the object: ` +
				`coreEvents.messageRespond, spec.actions.<key>, everyNTurns({ n: 5 })`,
		)
	}
	if (isRoutineGroupShaped(input))
		return { trigger: { family: 'routine', cadence: input.cadence }, group: input.key }
	if (isSessionEventDecl(input) || isEventDef(input))
		return { trigger: { family: 'event', event: eventIdOf(input) } }
	if (isActionHandle(input)) return { trigger: { family: 'action', action: input.identity } }
	if (isCadenceRef(input)) return { trigger: { family: 'routine', cadence: input } }
	if (
		input &&
		typeof input === 'object' &&
		typeof (input as { family?: unknown }).family === 'string'
	)
		return { trigger: input as Trigger }
	throw new Error(
		`register(): the trigger is ${input === null ? 'null' : typeof input} — pass an event (coreEvents.…), ` +
			`an action (spec.actions.<key>) or a cadence (everyNTurns(…), systemCron(…), …)`,
	)
}

/** The spec id a registration names, and the range a `use()` carried. @internal */
export function pipelineOf(input: PipelineInput): { id: string; spelled?: string; range?: string } {
	if (typeof input === 'string') {
		if (!input)
			throw new Error(
				"register(): the pipeline is an empty string — pass the spec you built, or use('<spec id>')",
			)
		return { id: input.replace(/@\d+$/, ''), spelled: input }
	}
	if (input && typeof input === 'object' && (input as ExternalRef).kind === 'external-ref')
		return {
			id: (input as ExternalRef).id,
			...((input as ExternalRef).range ? { range: (input as ExternalRef).range } : {}),
		}
	if (input && typeof input === 'object' && typeof (input as { id?: unknown }).id === 'string')
		return { id: (input as { id: string }).id }
	throw new Error(
		`register(): the pipeline is ${input === null ? 'null' : typeof input} — pass the spec you built, or use('<spec id>')`,
	)
}

/**
 * Register a pipeline on a trigger — the one way a pipeline is mounted. The
 * key is derived (A8); `opts` are the registration's `when`, `values`,
 * `order` and, for a routine, `mode`, `allowStacking` and `caps`. Nothing
 * here refuses what the door judges (fit, cadence options, duplicates): call
 * `registrationFindings`, which a package build and a host both do. A routine
 * group (`routineGroup(…)`) as the trigger makes the routine a member of it.
 * @experimental
 * @ruling D1, A8, R30
 */
export function register(
	trigger: TriggerInput,
	pipeline: PipelineInput,
	opts: RegistrationOptions = {},
): RegistrationDecl {
	const t = triggerOf(trigger)
	const p = pipelineOf(pipeline)
	if (opts && typeof opts !== 'object')
		throw new Error('register(): options are an object — { when?, values?, order?, mode?, … }')
	for (const k of Object.keys(opts ?? {}))
		if (!(OPTION_KEYS as readonly string[]).includes(k))
			throw new Error(
				`register(): '${k}' is not a registration option — one of ${OPTION_KEYS.join(', ')}`,
			)
	const decl: RegistrationDecl = Object.freeze({
		key: registrationKeyOf(t.trigger, p.id),
		trigger: Object.freeze({ ...t.trigger }) as Trigger,
		pipeline: p.id,
		...(t.group !== undefined ? { group: t.group } : {}),
		...Object.fromEntries(
			OPTION_KEYS.filter((k) => opts?.[k] !== undefined).map((k) => [k, opts[k]]),
		),
	})
	const strings = [t.spelled, p.spelled].filter((s): s is string => !!s)
	if (strings.length) spelled.set(decl, strings)
	if (p.range) ranges.set(decl, p.range)
	return decl
}

/** The `use('…@range')` range a registration's pipeline carried, if any (A16). @internal */
export const registrationRange = (decl: RegistrationDecl): string | undefined => ranges.get(decl)

// ── The door ────────────────────────────────────────────────────────────────

/**
 * What the door is handed beside the registrations. Every field is
 * optional: a check the context cannot support is skipped, never guessed.
 * @experimental
 */
export interface RegistrationContext {
	/** Resolve a pipeline by spec id — the specs this build or install knows. Absent: pipelines, fit and emits are not checked. */
	pipeline?: (id: string) => BuiltSpec | SpecDocument | undefined
	/**
	 * Pipelines this context cannot judge — another package's, which a
	 * package build records as a requirement and the instance that has it
	 * checks. Neither resolved nor called missing.
	 */
	external?: (id: string) => boolean
	/** The trigger families the host supports (LS1). Default: event, action, routine. */
	families?: readonly TriggerFamily[]
	/** Whether the session (or the genre's sessions) has a story clock. `false` refuses story-clock cadences. */
	storyClock?: boolean
	/** The system's cron caps (R11): a registration's own may not exceed them. */
	caps?: RoutineCaps
	/** What the registrations are, for sentences — `the genre's defaults`, `preset 'story-minimal'`. */
	layer?: string
}

const MAX_ORDER = 1_000_000

/** Every pipeline a registration list names that emits — `{ event → [emitted] }` per registration. */
function emitsOf(p: BuiltSpec | SpecDocument | undefined): string[] {
	return [...((p as { emits?: readonly string[] } | undefined)?.emits ?? [])]
}

/** The event a registration listens to, when it listens to one (an event, or a routine on `onEvent`). */
function listenedEvent(d: RegistrationDecl): string | undefined {
	if (d.trigger?.family === 'event') return d.trigger.event
	if (d.trigger?.family === 'routine' && d.trigger.cadence?.id === ON_EVENT.id) {
		const ev = d.trigger.cadence.options?.event
		return typeof ev === 'string' ? ev : undefined
	}
	return undefined
}

/**
 * Cycles among emitted events (A12): a registration listening to E runs a
 * pipeline that emits F, a registration listening to F runs one that emits E.
 * Each cycle once, as the events in order.
 * @experimental
 * @ruling A12
 */
export function emitCycles(
	decls: readonly RegistrationDecl[],
	pipeline: (id: string) => BuiltSpec | SpecDocument | undefined,
): string[][] {
	const edges = new Map<string, Set<string>>()
	for (const d of decls) {
		const ev = listenedEvent(d)
		if (!ev) continue
		for (const out of emitsOf(pipeline(d.pipeline))) {
			const set = edges.get(ev) ?? new Set<string>()
			set.add(out)
			edges.set(ev, set)
		}
	}
	const cycles: string[][] = []
	const seen = new Set<string>()
	const visit = (node: string, path: string[]) => {
		const at = path.indexOf(node)
		if (at !== -1) {
			const cycle = path.slice(at)
			const id = [...cycle].sort().join('|')
			if (!seen.has(id)) {
				seen.add(id)
				cycles.push([...cycle, node])
			}
			return
		}
		if (path.length > 64) return
		for (const next of edges.get(node) ?? []) visit(next, [...path, node])
	}
	for (const start of [...edges.keys()].sort()) visit(start, [])
	return cycles
}

const err = (law: string, message: string, fix: string): Finding => ({
	law,
	severity: 'error',
	message,
	fix,
})
const warn = (law: string, message: string, fix: string): Finding => ({
	law,
	severity: 'warning',
	message,
	fix,
})

/** Every path a stored condition's leaves read. */
function conditionPaths(c: unknown): string[] {
	if (!c || typeof c !== 'object') return []
	const o = c as { on?: unknown; all?: unknown; any?: unknown; not?: unknown }
	if (typeof o.on === 'string') return [o.on]
	const kids = Array.isArray(o.all) ? o.all : Array.isArray(o.any) ? o.any : o.not !== undefined ? [o.not] : []
	return kids.flatMap(conditionPaths)
}

/** The definition of the outlet that writes a session's turn order. */
const SET_TURN_ORDER_DEFINITION = 'core:outlet/set-turn-order'

/** A run limit's two checks — whole numbers, within the system's — for a registration and a routine group alike. */
function capsFindings(caps: RoutineCaps, at: string, ctx: RegistrationContext): Finding[] {
	const out: Finding[] = []
	for (const k of ['idleTimeoutMinutes', 'maxRunsInRow'] as const) {
		const v = caps?.[k]
		if (v === undefined) continue
		if (typeof v !== 'number' || !Number.isInteger(v) || v < 1)
			out.push(
				err(
					'registration caps',
					`${at}: caps.${k} is a whole number, 1 or more`,
					`set caps.${k} to a whole number`,
				),
			)
		else if (ctx.caps?.[k] !== undefined && v > ctx.caps[k]!)
			out.push(
				err(
					'registration caps',
					`${at}: caps.${k} is ${v}, above the system's ${ctx.caps[k]}`,
					`set it to ${ctx.caps[k]} or less — each layer is at most the one above (R11)`,
				),
			)
	}
	return out
}

/** The slots a registration's values may set (R38): never a connection. */
const VALUE_SLOTS = [
	'prompts',
	'template',
	'variables',
	'sampling',
	'speechSampling',
	'loadout',
	'params',
	'settings',
	'scripts',
] as const

/**
 * **The one registration door** (§11-2): every origin — the genre's defaults,
 * a preset, a session row, a future tool — is judged here, by the SDK at a
 * package build and by the host at install, update and publish (A11).
 *
 *  · the family is one the host supports (LS1);
 *  · the trigger names something declared — an event, an action its spec
 *    contributes, a cadence with valid options (R10, R15, R20) and, on the
 *    story clock, a session that has one;
 *  · the pipeline resolves, and **fits** the trigger (R4, R12);
 *  · routine-only fields (`mode`, `allowStacking`, `caps`) sit on routines,
 *    caps within the system's (RG2);
 *  · `values` set the slots a registration may (never a connection), on
 *    nodes the pipeline has;
 *  · the pipeline exposes no model plumbing to the owner (ruled 10-12);
 *  · two registrations alike **warn** (R34); a cycle among emitted events
 *    **refuses** (A12); a string where an object exists **warns** (R30).
 * @experimental
 * @ruling §11-2, R4, R11, R12, R30, R34, A11, A12, LS1
 */
export function registrationFindings(
	decls: readonly RegistrationDecl[],
	ctx: RegistrationContext = {},
): Finding[] {
	const out: Finding[] = []
	const layer = ctx.layer ? ` in ${ctx.layer}` : ''
	const families = ctx.families ?? TRIGGER_FAMILIES
	const counts = new Map<string, number>()
	for (const [i, d] of decls.entries()) {
		const at = `registration '${d?.key ?? `#${i + 1}`}'${layer}`
		if (!d || typeof d !== 'object' || !d.trigger || typeof d.pipeline !== 'string') {
			out.push(
				err(
					'registration shape',
					`${at} is not a registration`,
					'make it with register(trigger, pipeline, { … })',
				),
			)
			continue
		}
		counts.set(d.key, (counts.get(d.key) ?? 0) + 1)
		const strings = spelled.get(d)
		if (strings)
			out.push(
				warn(
					'registration reference',
					`${at} names ${strings.map((s) => `'${s}'`).join(' and ')} as a string`,
					'pass the declared object — coreEvents.…, spec.actions.<key>, a cadence, the spec value or use(…) — so a typo is a compile error (R30)',
				),
			)
		const family = d.trigger.family
		if (!(families as readonly string[]).includes(family)) {
			out.push(
				err(
					'registration family',
					`${at}: ${family} pipelines are not available on this host yet`,
					`register on ${families.join(', ')}`,
				),
			)
			continue
		}
		const expected = registrationKeyOf(d.trigger, d.pipeline)
		if (d.key !== expected)
			out.push(
				err(
					'registration key',
					`${at}: the key is '${d.key}', and its trigger and pipeline derive '${expected}'`,
					'never type a key — register() derives it (A8)',
				),
			)

		// The trigger.
		let action: { venue?: unknown; collects?: { recipients?: unknown } } | undefined
		if (d.trigger.family === 'event') {
			const ev = d.trigger.event
			if (!eventById(ev))
				out.push(
					err(
						'registration trigger',
						`${at}: ${notADeclaredEvent(ev)}`,
						'register on a declared event',
					),
				)
			else if (ev === 'core:event/turn-order-changed@1')
				out.push(
					err(
						'registration trigger',
						`${at}: '${ev}' is core-internal — the turn-order push reads it`,
						'register on core:event/message-completed@1 or another session event',
					),
				)
		} else if (d.trigger.family === 'action') {
			const identity = d.trigger.action
			if (!isActionIdentity(identity))
				out.push(
					err(
						'registration trigger',
						`${at}: '${identity}' is not an action identity`,
						"name the action by its handle — spec.actions.<key> ('<spec slug>#<key>')",
					),
				)
			else if (ctx.pipeline) {
				const hash = identity.lastIndexOf('#')
				const specId = identity.slice(0, hash)
				const declarer = ctx.external?.(specId) ? undefined : ctx.pipeline(specId)
				if (declarer) {
					const contributes =
						'meta' in declarer
							? declarer.meta.contributes
							: (declarer as SpecDocument).contributes
					const found = actionsOf({ id: declarer.id, contributes }).find(
						(a) => a.key === identity.slice(hash + 1),
					)
					if (!found)
						out.push(
							err(
								'registration trigger',
								`${at}: '${specId}' declares no action '${identity.slice(hash + 1)}'`,
								'name an action the spec contributes — spec.actions.<key>',
							),
						)
					else action = found
				}
			}
		} else if (d.trigger.family === 'routine') {
			for (const f of cadenceOptionFindings(d.trigger.cadence, `${at} cadence`))
				out.push(
					err(
						'cadence options',
						f,
						'state the cadence with its ready-made function — everyNTurns({ n }), systemCron({ every, unit }), …',
					),
				)
			if (
				ctx.storyClock === false &&
				d.trigger.cadence &&
				cadenceClock(d.trigger.cadence) === 'story'
			)
				out.push(
					err(
						'cadence clock',
						`${at}: needs a story clock, and the session has none`,
						'attach a lorebook with a calendar, or register on another cadence',
					),
				)
		}

		// Routine-only fields.
		const routine = d.trigger.family === 'routine'
		for (const k of ['mode', 'allowStacking', 'caps'] as const)
			if (d[k] !== undefined && !routine)
				out.push(
					err(
						'routine fields',
						`${at}: '${k}' is a routine's — this registration is on ${d.trigger.family === 'event' ? 'an event' : 'an action'}`,
						`drop '${k}'`,
					),
				)
		if (d.mode !== undefined && !ROUTINE_MODES.includes(d.mode))
			out.push(
				err(
					'routine fields',
					`${at}: mode '${String(d.mode)}' is not one of ${ROUTINE_MODES.join(', ')}`,
					"use 'off', 'review' or 'full'",
				),
			)
		if (d.allowStacking !== undefined && typeof d.allowStacking !== 'boolean')
			out.push(
				err(
					'routine fields',
					`${at}: allowStacking is true or false`,
					'leave it out for the default (off)',
				),
			)
		if (d.minAge !== undefined && (typeof d.minAge !== 'number' || !Number.isInteger(d.minAge) || d.minAge < 0))
			out.push(
				err(
					'summary depth',
					`${at}: minAge is a whole number of lines, 0 or more`,
					'leave it out for the default — 20 on a routine, 0 on an action or an event',
				),
			)
		if (d.caps !== undefined) out.push(...capsFindings(d.caps, at, ctx))
		if (
			d.order !== undefined &&
			(typeof d.order !== 'number' ||
				!Number.isInteger(d.order) ||
				Math.abs(d.order) > MAX_ORDER)
		)
			out.push(
				err(
					'registration order',
					`${at}: order is a whole number`,
					'order registrations on one trigger with 0, 10, 20 …',
				),
			)
		if (d.when !== undefined) {
			for (const f of conditionFindings(d.when, `${at} when`))
				out.push(
					err(
						'registration when',
						f,
						'build the condition with the typed builders — isTrue(…), eq(…), and(…)',
					),
				)
			if (d.trigger.family !== 'event' && conditionPaths(d.when).some((x) => x.startsWith('event.')))
				out.push(
					warn(
						'registration when',
						`${at}: an action's or routine's \`when\` has no event to read — 'event.…' is the payload of the event an event registration answers`,
						"read a published value instead, or register on the event",
					),
				)
		}
		if (d.default !== undefined) {
			const ev = d.trigger.family === 'event' ? d.trigger.event : undefined
			if (d.default !== true)
				out.push(
					err(
						'registration default',
						`${at}: default is true or left out`,
						'leave it out, or mark the one registration that runs when the session chose none with default: true',
					),
				)
			else if (ev === undefined)
				out.push(
					err(
						'registration default',
						`${at}: 'default' belongs to a registration on an event where one registration runs — this one is on ${d.trigger.family === 'action' ? 'an action' : 'a routine'}`,
						"drop 'default'",
					),
				)
			else if (eventById(ev) && !eventById(ev)?.runsOne)
				out.push(
					err(
						'registration default',
						`${at}: 'default' belongs to a registration on an event where one registration runs — every registration on '${ev}' runs`,
						"drop 'default'",
					),
				)
		}
		if (d.label !== undefined)
			for (const f of i18nFindings(d.label, `${at} label`))
				out.push(err('registration label', f, "a string or a locale map with 'en'"))

		// The pipeline: resolvable, fitting, values on its nodes, no plumbing exposed.
		const elsewhere = ctx.external?.(d.pipeline) === true
		const p = elsewhere ? undefined : ctx.pipeline?.(d.pipeline)
		if (ctx.pipeline && !p && !elsewhere)
			out.push(
				err(
					'registration pipeline',
					`${at} runs '${d.pipeline}', which is not installed`,
					'register a pipeline this package ships or requires',
				),
			)
		if (d.values !== undefined) {
			if (!d.values || typeof d.values !== 'object' || Array.isArray(d.values))
				out.push(
					err(
						'registration values',
						`${at}: values are { [step]: { [slot]: value } }`,
						'set values per step and slot',
					),
				)
			else
				for (const [nodeKey, slots] of Object.entries(d.values)) {
					if (p && !p.nodes.some((n) => n.key === nodeKey))
						out.push(
							err(
								'registration values',
								`${at} sets values on '${nodeKey}', which '${d.pipeline}' has no step called`,
								`one of ${p.nodes.map((n) => `'${n.key}'`).join(', ')}`,
							),
						)
					for (const slot of Object.keys(slots ?? {}))
						if (slot === 'connection')
							out.push(
								err(
									'registration values',
									`${at} sets a connection on '${nodeKey}'`,
									"a registration never names a connection — what a step runs on is an administrator's loadout",
								),
							)
						else if (!(VALUE_SLOTS as readonly string[]).includes(slot))
							out.push(
								err(
									'registration values',
									`${at} sets '${slot}' on '${nodeKey}'`,
									`set one of ${VALUE_SLOTS.join(', ')}`,
								),
							)
				}
		}
		if (p) {
			const fit = fitOf(p, d.trigger, { action })
			if (!fit.ok)
				out.push(
					err(
						'registration fit',
						`${at}: ${fit.sentence}`,
						'register it on a trigger that carries what it reads, or a pipeline that reads less (R4)',
					),
				)
			for (const n of p.nodes) {
				const def = getDefinition(`${n.definitionId}@${n.definitionVersion}`)
				for (const [slotName, slot] of Object.entries(def?.slots ?? {})) {
					const schema = (slot as { schema?: Record<string, unknown> }).schema
					if (!schema) continue
					for (const f of exposureFindings(
						schema as never,
						`'${d.pipeline}' ${n.key}.${slotName}`,
					))
						out.push(
							err(
								'exposed plumbing',
								`${at}: ${f}`,
								'model plumbing is never exposed to a member (ruled 10-12)',
							),
						)
				}
				for (const m of def ? templateExposureOf(def) : [])
					out.push(
						warn(
							'exposed template',
							`${at}: '${d.pipeline}' ${n.key}: ${m}`,
							'templates are an administrator\'s (owner ruling G7): drop reach: \'owner\' from it',
						),
					)
			}
			out.push(
				...pipelineDefaultsFindings(p).map((m) =>
					warn(
						'pipeline defaults',
						`${at}: ${m}`,
						"move the preset's values into a registration's values, or into .defaults()",
					),
				),
			)
		}
	}
	for (const [key, n] of counts)
		if (n > 1)
			out.push(
				warn(
					'registration duplicate',
					`registration '${key}'${layer} is declared ${n} times — the same trigger and pipeline`,
					'keep one: two alike are one registration (R34)',
				),
			)
	// Two writers of one order: options on Turn order asked, and a registration on another event
	// whose pipeline writes the turn order too.
	if (ctx.pipeline) {
		const asked = eventIdOf(CORE_EVENTS.turnOrderAsked)
		const live = decls.filter(
			(d) => d && typeof d === 'object' && d.trigger?.family === 'event' && typeof d.pipeline === 'string',
		)
		if (live.some((d) => d.trigger.family === 'event' && d.trigger.event === asked))
			for (const d of live) {
				if (d.trigger.family !== 'event' || d.trigger.event === asked || ctx.external?.(d.pipeline)) continue
				const p = ctx.pipeline(d.pipeline)
				if (p?.nodes.some((n) => n.definitionId === SET_TURN_ORDER_DEFINITION))
					out.push(
						warn(
							'registration turn order',
							`registrations${layer} register turn order options on Turn order asked and '${d.key}' still writes the turn order on '${d.trigger.event}' — two writers of one order`,
							'drop the per-event turn-order registration; the options on Turn order asked write it',
						),
					)
			}
	}
	const onOneEvent = new Map<string, RegistrationDecl[]>()
	for (const d of decls) {
		if (!d || typeof d !== 'object' || !d.trigger || typeof d.pipeline !== 'string') continue
		if (!(families as readonly string[]).includes(d.trigger.family)) continue
		if (d.trigger.family !== 'event' || eventById(d.trigger.event)?.runsOne !== true) continue
		onOneEvent.set(d.trigger.event, [...(onOneEvent.get(d.trigger.event) ?? []), d])
	}
	for (const [ev, group] of onOneEvent) {
		const marked = group.filter((d) => d.default === true)
		if (marked.length > 1)
			out.push(
				err(
					'registration default',
					`${marked.length} registrations${layer} on '${ev}' are marked default (${marked.map((d) => `'${d.key}'`).join(', ')}) — one registration runs on it, so one is the default`,
					'keep default: true on one of them',
				),
			)
		else if (!marked.length)
			out.push(
				warn(
					'registration default',
					`registrations${layer} on '${ev}' mark none as default — a session that chose none has no option to run`,
					'mark one: register(…, { default: true })',
				),
			)
	}
	if (ctx.pipeline)
		for (const cycle of emitCycles(decls, ctx.pipeline))
			out.push(
				err(
					'emits cycle',
					`registrations${layer} form a cycle through emitted events: ${cycle.join(' → ')}`,
					"break it — drop one registration, or a pipeline's emits (A12)",
				),
			)
	return out
}

/**
 * 🚧 **The routine group door**: the whole-list check a host calls beside
 * `registrationFindings`, which stays per registration. It judges each routine
 * group (shape, key, cadence, clock, `run`, stacking, run limit, `when`, label,
 * duplicates), each registration's `group` (a routine's, naming a declared
 * routine group, never restating what the routine group owns), and warns about
 * a routine group no routine is in. A host passes the effective routine groups
 * (`effectiveRoutineGroups`) with the effective registrations. `groups` of
 * `null` or `undefined`: a check the context cannot support is skipped.
 * @experimental
 * @ruling RG1, RG2, RG3
 */
export function routineGroupFindings(
	decls: readonly RegistrationDecl[],
	groups: readonly RoutineGroupDecl[] | null | undefined,
	ctx: RegistrationContext = {},
): Finding[] {
	if (groups === null || groups === undefined) return []
	const out: Finding[] = []
	const layer = ctx.layer ? ` in ${ctx.layer}` : ''
	const counts = new Map<string, number>()
	const declared = new Set<string>()
	for (const [i, g] of groups.entries()) {
		const gat = `routine group '${typeof g?.key === 'string' ? g.key : `#${i + 1}`}'${layer}`
		if (!isRoutineGroupShaped(g)) {
			out.push(err('routine group', `${gat} is not a routine group`, 'make it with routineGroup(cadence, { key })'))
			continue
		}
		counts.set(g.key, (counts.get(g.key) ?? 0) + 1)
		declared.add(g.key)
		if (!ROUTINE_GROUP_KEY.test(g.key))
			out.push(
				err(
					'routine group',
					`${gat}: the key is lowercase letters, digits and dashes`,
					"name it like 'scenes' or 'world-turns'",
				),
			)
		for (const f of cadenceOptionFindings(g.cadence, `${gat} cadence`))
			out.push(
				err(
					'cadence options',
					f,
					'state the cadence with its ready-made function — everyNTurns({ n }), systemCron({ every, unit }), …',
				),
			)
		if (ctx.storyClock === false && cadenceClock(g.cadence) === 'story')
			out.push(
				err(
					'cadence clock',
					`${gat}: needs a story clock, and the session has none`,
					'attach a lorebook with a calendar, or register on another cadence',
				),
			)
		if (g.run !== undefined && !(CLAUSE_MODES as readonly unknown[]).includes(g.run))
			out.push(
				err(
					'routine group',
					`${gat}: run is 'sequential' or 'parallel'`,
					'leave it out to run its routines one after another',
				),
			)
		if (g.allowStacking !== undefined && typeof g.allowStacking !== 'boolean')
			out.push(
				err('routine group', `${gat}: allowStacking is true or false`, 'leave it out for the default (off)'),
			)
		if (g.caps !== undefined) out.push(...capsFindings(g.caps, gat, ctx))
		if (g.when !== undefined) {
			for (const f of conditionFindings(g.when, `${gat} when`))
				out.push(
					err(
						'registration when',
						f,
						'build the condition with the typed builders — isTrue(…), eq(…), and(…)',
					),
				)
			if (conditionPaths(g.when).some((x) => x.startsWith('event.')))
				out.push(
					warn(
						'registration when',
						`${gat}: a routine group's \`when\` has no event to read — 'event.…' is the payload of the event an event registration answers`,
						'read a published value instead',
					),
				)
		}
		if (g.label !== undefined)
			for (const f of i18nFindings(g.label, `${gat} label`))
				out.push(err('registration label', f, "a string or a locale map with 'en'"))
	}
	for (const [g, n] of counts)
		if (n > 1)
			out.push(
				err(
					'routine group duplicate',
					`${n} routine groups${layer} have the key '${g}' — one key names one routine group`,
					'rename one: routineGroup(cadence, { key })',
				),
			)
	const named = new Set<string>()
	for (const [i, d] of decls.entries()) {
		if (!d || typeof d !== 'object' || !d.trigger || typeof d.pipeline !== 'string') continue
		if (d.group === undefined) continue
		const at = `registration '${d.key ?? `#${i + 1}`}'${layer}`
		const g = d.group
		if (d.trigger.family !== 'routine') {
			out.push(
				err(
					'routine group member',
					`${at}: 'group' is a routine's — this registration is on ${d.trigger.family === 'event' ? 'an event' : 'an action'}`,
					"drop 'group'",
				),
			)
			continue
		}
		named.add(g)
		if (!declared.has(g)) {
			out.push(
				err(
					'routine group unknown',
					`${at} is in routine group '${g}', which is not declared${layer}`,
					`declare it — routineGroup(cadence, { key: '${g}' }) — or register the routine on a cadence of its own`,
				),
			)
			continue
		}
		const owned = [
			['when', 'a member runs whenever its routine group fires', 'when'],
			['allowStacking', "the routine group's firing is what waits or stacks", 'allowStacking'],
			['caps', 'one run limit counts the whole routine group', 'caps'],
		] as const
		for (const [k, why, field] of owned)
			if (d[k] !== undefined)
				out.push(
					err(
						'routine group member',
						`${at}: '${k}' belongs to its routine group '${g}' — ${why}`,
						`state it on the routine group: routineGroup(cadence, { key, ${field} })`,
					),
				)
	}
	for (const g of declared)
		if (!named.has(g))
			out.push(
				warn(
					'routine group empty',
					`routine group '${g}'${layer} has no routine — it fires nothing`,
					'register a routine on it — register(group, pipeline) — or leave it out',
				),
			)
	return out
}

/**
 * Author presets a pipeline ships that are not its declared defaults (R38,
 * PLAN-layering D5): only the `default: true` one (`.defaults()`) is read;
 * the rest are ignored, each named here.
 * @experimental
 * @ruling R38
 */
export function pipelineDefaultsFindings(p: {
	id: string
	presets?: ReadonlyArray<{ slug: string; default?: boolean }>
}): string[] {
	return (p.presets ?? [])
		.filter((x) => !x.default)
		.map(
			(x) =>
				`'${p.id}' ships the author preset '${x.slug}', which is ignored — a pipeline's values come from its declared defaults and the registrations that change them (R38)`,
		)
}

// ── Presets as changes, and the merge (R2, R22; D4) ─────────────────────────

/**
 * One change a preset makes to a registration of the genre's defaults —
 * named by its key (derived from the registration the preset was handed).
 * @experimental
 */
export interface RegistrationChange {
	readonly key: string
	readonly values?: RegistrationValues
	readonly mode?: RoutineMode
	/**
	 * Over the session's published values; for a registration on an event, also that event's
	 * payload under the reserved name `event` (`event.asked` on Turn order asked). Absent for
	 * actions and routines.
	 */
	readonly when?: ConditionDecl
	readonly allowStacking?: boolean
	readonly caps?: RoutineCaps
	/**
	 * 🚧 How old a line must be before this registration's run may name it in `sources` — a message
	 * count on the line's lane (pass 9 S3, ruled 2026-10-24). Absent: `minAgeOf`'s family default —
	 * 20 for a routine, 0 for an action or an event (a person vouches; the scene closed).
	 */
	readonly minAge?: number
	readonly order?: number
	readonly label?: I18n
	/** A preset marks the option that runs by default. */
	readonly default?: true
	/** 🚧 Places the routine into a routine group (its key); the routine's key, trigger and state are unchanged. */
	readonly group?: string
}

/**
 * 🚧 A change to one routine group, named by its key: each stated field
 * replaces the earlier layer's whole (`caps` included).
 * @experimental
 * @ruling RG1, RN1
 */
export interface RoutineGroupChange {
	readonly key: string
	readonly cadence?: CadenceRef
	readonly label?: I18n
	readonly when?: ConditionDecl
	readonly allowStacking?: boolean
	readonly caps?: RoutineCaps
	readonly run?: ClauseMode
}

/**
 * A preset's changes on top of the genre's defaults (R2): registrations it
 * adds, the keys it drops, and the changes it makes to the rest — and the
 * routine groups it declares or changes.
 * @experimental
 * @ruling R2, R3, RG1
 */
export interface PresetRegistrationChanges {
	readonly register?: readonly RegistrationDecl[]
	readonly drop?: readonly string[]
	readonly change?: readonly RegistrationChange[]
	/** 🚧 Routine groups this preset declares. */
	readonly groups?: readonly RoutineGroupDecl[]
	/** 🚧 Changes to the genre's routine groups. */
	readonly changeGroups?: readonly RoutineGroupChange[]
}

/**
 * One session row over the effective registrations: a change to one
 * (`mode`, `values`, …), `dropped` (switched off by the session — gone from
 * the list), or a whole registration of the session's own origin
 * (`registration`, §11-1).
 * @experimental
 * @ruling §11-1, R37
 */
export interface SessionRegistrationRow {
	readonly key: string
	readonly dropped?: boolean
	readonly registration?: RegistrationDecl
	readonly origin?: string
	readonly mode?: RoutineMode
	readonly values?: RegistrationValues
	readonly when?: ConditionDecl
	readonly allowStacking?: boolean
	readonly caps?: RoutineCaps
	/**
	 * 🚧 How old a line must be before this registration's run may name it in `sources` — a message
	 * count on the line's lane (pass 9 S3, ruled 2026-10-24). Absent: `minAgeOf`'s family default —
	 * 20 for a routine, 0 for an action or an event (a person vouches; the scene closed).
	 */
	readonly minAge?: number
	readonly order?: number
}

/** A registration as it stands in a session, with where it came from. @experimental */
export type EffectiveRegistration = RegistrationDecl & {
	/** The layer that added it: `genre`, `preset`, `session`, or a session row's own origin. */
	readonly origin: 'genre' | 'preset' | 'session' | (string & {})
	/** The layers that changed it, in order. */
	readonly changedBy?: readonly string[]
}

const CHANGE_KEYS = ['values', 'mode', 'when', 'allowStacking', 'caps', 'order', 'label', 'minAge', 'default', 'group'] as const

/** A copy of a registration that keeps what `register()` noted about it (a string reference, a range). */
function carried<T extends object>(from: RegistrationDecl, to: T): T {
	const s = spelled.get(from)
	if (s) spelled.set(to, s)
	const r = ranges.get(from)
	if (r) ranges.set(to, r)
	return to
}

/** Merge one layer's values over another's: node → slot, a slot's value replaced whole. */
function mergeValues(
	base: RegistrationValues | undefined,
	over: RegistrationValues | undefined,
): RegistrationValues | undefined {
	if (!over) return base
	if (!base) return over
	const out: Record<string, Record<string, unknown>> = {}
	for (const [k, v] of Object.entries(base)) out[k] = { ...v }
	for (const [k, v] of Object.entries(over)) out[k] = { ...(out[k] ?? {}), ...v }
	return out
}

function applyChange(
	r: EffectiveRegistration,
	change: Partial<RegistrationChange>,
	by: string,
): EffectiveRegistration {
	const next: Record<string, unknown> = { ...r }
	for (const k of CHANGE_KEYS) {
		if (change[k] === undefined) continue
		next[k] = k === 'values' ? mergeValues(r.values, change.values) : change[k]
	}
	next.changedBy = [...(r.changedBy ?? []), by]
	return carried(r, next) as unknown as EffectiveRegistration
}

/** A layer's `default` mark replaces the earlier layers' on the same event: the others lose theirs. */
function yieldDefaults(byKey: Map<string, EffectiveRegistration>, marked: ReadonlySet<string>, by: string): void {
	const events = new Set<string>()
	for (const key of marked) {
		const r = byKey.get(key)
		if (r?.default && r.trigger.family === 'event') events.add(r.trigger.event)
	}
	if (!events.size) return
	for (const [key, r] of [...byKey]) {
		if (!r.default || marked.has(key) || r.trigger.family !== 'event' || !events.has(r.trigger.event)) continue
		const { default: _default, ...rest } = r
		byKey.set(key, carried(r, { ...rest, changedBy: [...(r.changedBy ?? []), by] }) as EffectiveRegistration)
	}
}

/**
 * **Effective registrations** — the genre's defaults ⊕ a preset's changes ⊕
 * a session's rows (PLAN-layering D4). Pure; the host's resolver reuses it.
 * A dropped registration is gone; a routine switched Off stays, with
 * `mode: 'off'` (R8). Sorted by `order`, then key (R24). Within one layer the
 * first of two alike wins — the door warns about the second (R34). A layer
 * that marks a registration `default` on an event takes the mark from the
 * others on that event: a later layer's default replaces the earlier layers'.
 * A session's change row never carries the mark: the session's choice is its
 * own column, read by the host. A routine in a routine group carries `group`
 * (from its declaration, or a layer's change) and nothing else about it
 * changes; its routine group's cadence, `when`, stacking and run limit are
 * read from `effectiveRoutineGroups`.
 * @experimental
 * @ruling R2, R8, R22, R24, R34
 */
export function effectiveRegistrations(
	genreDefaults: readonly RegistrationDecl[] | undefined,
	presetChanges?: PresetRegistrationChanges | null,
	sessionRows?: readonly SessionRegistrationRow[] | null,
): EffectiveRegistration[] {
	const byKey = new Map<string, EffectiveRegistration>()
	for (const r of genreDefaults ?? [])
		if (!byKey.has(r.key)) byKey.set(r.key, carried(r, { ...r, origin: 'genre' }))
	if (presetChanges) {
		const marked = new Set<string>()
		for (const key of presetChanges.drop ?? []) byKey.delete(key)
		for (const c of presetChanges.change ?? []) {
			const r = byKey.get(c.key)
			if (r) byKey.set(c.key, applyChange(r, c, 'preset'))
			if (r && c.default === true) marked.add(c.key)
		}
		const added = new Set<string>()
		for (const r of presetChanges.register ?? []) {
			if (added.has(r.key)) continue
			added.add(r.key)
			byKey.set(r.key, carried(r, { ...r, origin: 'preset' }))
			if (r.default === true) marked.add(r.key)
		}
		yieldDefaults(byKey, marked, 'preset')
	}
	const sessionMarked = new Set<string>()
	for (const row of sessionRows ?? []) {
		if (row.dropped) {
			byKey.delete(row.key)
			continue
		}
		if (row.registration) {
			byKey.set(
				row.registration.key,
				carried(row.registration, { ...row.registration, origin: row.origin ?? 'session' }),
			)
			if (row.registration.default === true) sessionMarked.add(row.registration.key)
			continue
		}
		const r = byKey.get(row.key)
		if (!r) continue
		// The session's choice lives on the session (`sessions.turn_order_option`), never in a mark.
		const { default: _default, ...change } = row as SessionRegistrationRow & { readonly default?: unknown }
		byKey.set(row.key, applyChange(r, change, 'session'))
	}
	yieldDefaults(byKey, sessionMarked, 'session')
	return [...byKey.values()].sort(
		(a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
	)
}

const GROUP_CHANGE_KEYS = ['cadence', 'label', 'when', 'allowStacking', 'caps', 'run'] as const

type EffectiveRoutineGroup = RoutineGroupDecl & {
	readonly origin: 'genre' | 'preset' | (string & {})
	readonly changedBy?: readonly string[]
}

function applyGroupChange(g: EffectiveRoutineGroup, change: RoutineGroupChange, by: string): EffectiveRoutineGroup {
	const next: Record<string, unknown> = { ...g }
	for (const k of GROUP_CHANGE_KEYS) if (change[k] !== undefined) next[k] = change[k]
	next.changedBy = [...(g.changedBy ?? []), by]
	return next as unknown as EffectiveRoutineGroup
}

/**
 * 🚧 **Effective routine groups** — the genre's routine groups ⊕ a preset's
 * changes ⊕ a session's changes, layered as `effectiveRegistrations` is: the
 * genre's by key (the first of two alike in a layer wins); the preset's
 * `changeGroups` on the ones present (an unknown key is ignored); the preset's
 * `groups` set by key (replacing a genre's of that key, origin `preset`); the
 * session's changes on the ones present. Sorted by key. Pure; refuses nothing
 * (`routineGroupFindings` judges).
 * @experimental
 * @ruling RG1, RG2
 */
export function effectiveRoutineGroups(
	genreGroups: readonly RoutineGroupDecl[] | undefined,
	presetChanges?: PresetRegistrationChanges | null,
	sessionChanges?: readonly RoutineGroupChange[] | null,
): Array<
	RoutineGroupDecl & {
		readonly origin: 'genre' | 'preset' | (string & {})
		readonly changedBy?: readonly string[]
	}
> {
	const byKey = new Map<string, EffectiveRoutineGroup>()
	for (const g of genreGroups ?? []) if (!byKey.has(g.key)) byKey.set(g.key, { ...g, origin: 'genre' })
	if (presetChanges) {
		for (const c of presetChanges.changeGroups ?? []) {
			const g = byKey.get(c.key)
			if (g) byKey.set(c.key, applyGroupChange(g, c, 'preset'))
		}
		const added = new Set<string>()
		for (const g of presetChanges.groups ?? []) {
			if (added.has(g.key)) continue
			added.add(g.key)
			byKey.set(g.key, { ...g, origin: 'preset' })
		}
	}
	for (const c of sessionChanges ?? []) {
		const g = byKey.get(c.key)
		if (g) byKey.set(c.key, applyGroupChange(g, c, 'session'))
	}
	return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/** Do two triggers name the same thing (event, action, or cadence id)? @experimental */
export function sameTrigger(a: Trigger, b: Trigger): boolean {
	if (a.family !== b.family) return false
	if (a.family === 'event') return a.event === (b as typeof a).event
	if (a.family === 'action') return a.action === (b as typeof a).action
	if (a.family === 'routine') return a.cadence.id === (b as typeof a).cadence.id
	return false
}

/**
 * ⏳ A preset's changes, read from whatever it states (PLAN-layering D4):
 * `registrations` when it states them; otherwise derived from its
 * pre-registration form — the aliases kept to 0.7:
 *
 *  · `bindings` → for each event, the genre's defaults on that event are
 *    dropped and the bound spec registered (a binding replaced the event's
 *    one pipeline); a binding the defaults already hold changes nothing.
 *  · `actions.include` → the listed actions registered, and the defaults'
 *    action registrations not listed dropped (the include list was the whole
 *    set). Absent: the defaults' actions stand.
 *
 * `aliasConfigs` names, per derived registration key, the named
 * configuration a binding carried — configurations retire (R38); the host's
 * data upgrade turns each into that registration's values.
 * @experimental
 */
export function presetChangesOf(
	preset: Pick<PresetDecl, 'bindings' | 'actions'> & {
		registrations?: PresetRegistrationChanges
	},
	genreDefaults?: readonly RegistrationDecl[],
): PresetRegistrationChanges & { aliasConfigs?: Readonly<Record<string, string>> } {
	if (preset.registrations) return preset.registrations
	const defaults = genreDefaults ?? []
	const register: RegistrationDecl[] = []
	const drop = new Set<string>()
	const aliasConfigs: Record<string, string> = {}
	for (const [event, binding] of Object.entries(preset.bindings ?? {})) {
		if (!binding?.spec) continue
		const trigger: Trigger = { family: 'event', event }
		const key = registrationKeyOf(trigger, binding.spec)
		if (binding.config) aliasConfigs[key] = binding.config
		if (defaults.some((d) => d.key === key)) continue
		for (const d of defaults)
			if (d.trigger.family === 'event' && d.trigger.event === event) drop.add(d.key)
		register.push(Object.freeze({ key, trigger, pipeline: binding.spec }))
	}
	if (preset.actions) {
		const included = new Set(preset.actions.include)
		for (const d of defaults)
			if (d.trigger.family === 'action' && !included.has(d.trigger.action)) drop.add(d.key)
		for (const identity of preset.actions.include) {
			const hash = identity.lastIndexOf('#')
			const trigger: Trigger = { family: 'action', action: identity }
			const key = registrationKeyOf(trigger, identity.slice(0, hash))
			if (defaults.some((d) => d.key === key)) continue
			register.push(Object.freeze({ key, trigger, pipeline: identity.slice(0, hash) }))
		}
	}
	return {
		...(register.length ? { register } : {}),
		...(drop.size ? { drop: [...drop] } : {}),
		...(Object.keys(aliasConfigs).length ? { aliasConfigs } : {}),
	}
}
