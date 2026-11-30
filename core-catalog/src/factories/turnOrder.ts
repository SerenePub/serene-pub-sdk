/**
 * Turn order as event-driven state (PLAN-turn-order §4.5, R1–R5; built
 * 2026-09-22 as A6).
 *
 * ## What this spec is
 *
 * **One option among a genre's turn order options** on Turn order asked. It
 * answers the question "whose turn is it" by **writing it down**:
 *
 * ```
 * event ─► history ─► pool ─► mentioned ─► strategy ─► set-turn-order
 * ```
 *
 * On a rules strategy it calls no model, writes no message and costs no token
 * — five reads and a `jsonb_set`. The model option (`modelTurnOrder`) seats an
 * oracle in place of `strategy`, which asks a model once per recompute. What
 * it produces is the session's stored turn order: the prepared turns, the
 * candidates they were drawn from, and what the order answers. Every surface
 * that asks "who is next" renders that state, and the reply run fires an
 * entry out of it (§4.6).
 *
 * ## Options, not swaps
 *
 * A genre registers one pipeline per option on Turn order asked (R24); the
 * session's choice picks which one runs, and the one marked `default` runs
 * when it chose none. The causes an option answers are its registration's
 * `when` over `event.asked`, never part of the document. A strategy is not
 * swapped into a node: each option pins its own, and keeps its own pool and
 * mention settings.
 *
 * ## One document per option (R27)
 *
 * `turnOrderSpec()` below is the **public** builder, with one ready-made
 * builder per core strategy: `roundRobinTurnOrder`, `byUserTurnOrder`,
 * `randomTurnOrder`, `narratorTurnOrder` and `modelTurnOrder`. One document
 * serves one genre — the preset check refuses a preset binding a spec whose
 * lock names another genre (24 §4) — so an option's id is taken, never derived.
 */
import { compile, coreEvents, slot, spec, S } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import type { ConditionDecl, Descriptor, GenreDecl, NodeSpec, SpecDocument } from '@serene-pub/sdk'
import { applyWiring, jsonPart, wiring } from '../shared/calls.js'
import { chainIf, type ScopeOf } from '../shared/chains.js'

/**
 * 🚧 `core:script/unprompted-modes` (2026-10-20): the genre's voices settings
 * — its fields `sideCast` and `narratorInterjections`, read off the settings
 * document a turn-order spec's inlet carries — as `core:task/turn-unprompted@1`
 * reads them: `{ 'side-cast', 'narrator-interjections' }`, each `full` or
 * `off`, plus `narrator-every` (1, 2 or 3; present only when the narrator is
 * on). `sideCast` set `true` (or a stored `full` / `review`) is on.
 * `narratorInterjections` reads `true`, `full`, `review` and `every-round` as
 * every round, `every-2nd-round` as 2, `every-3rd-round` as 3; anything else
 * is off (2026-11-04, playtest ruling item 7). Seeded by core (`CORE_SCRIPTS`); a turn-order spec with `unprompted` runs it.
 * @experimental
 */
export const UNPROMPTED_MODES_SCRIPT = Object.freeze({
	typeId: 'core:script:data/transform@1',
	seedKey: 'core:script/unprompted-modes',
	name: 'Turn order: who may speak up unprompted',
	source: [
		'var doc = value && typeof value === "object" ? value.session : null;',
		'var f = doc && typeof doc === "object" && doc.fields && typeof doc.fields === "object" ? doc.fields : {};',
		'function on(x) { return x === true || x === "full" || x === "review"; }',
		'var n = f.narratorInterjections;',
		'var every = n === "every-2nd-round" ? 2 : n === "every-3rd-round" ? 3 : n === true || n === "full" || n === "review" || n === "every-round" ? 1 : 0;',
		'var out = { "side-cast": on(f.sideCast) ? "full" : "off", "narrator-interjections": every ? "full" : "off" };',
		'if (every) out["narrator-every"] = every;',
		'return out;',
	].join('\n'),
	varsIn: Object.freeze(['value']),
	varsOut: Object.freeze(['value']),
})

/** @experimental */
export const TURN_ORDER_VERSION = '1.0.0'

/**
 * A pin a turn-order spec may seat as `strategy`: a task over `candidates`
 * and `messages` that publishes `turn-entries@1` on `main` and `order`.
 * Structural, so a plugin's own strategy fits exactly as core's six do.
 */
type TurnStrategyDescriptor = Descriptor<
	{ main: typeof S.turnEntries; order: typeof S.turnEntries },
	{ candidates: typeof S.turnCandidates; messages: typeof S.messages },
	string
> & { kind: 'task' }
/**
 * A pin at any type version (`@1`, `@2` …): only `id` and `descriptor` are
 * read, and the node is built from the descriptor. The ports are also checked
 * by the spec's edges.
 * @public
 */
export type TurnStrategyPin = { readonly id: string; readonly descriptor: TurnStrategyDescriptor }

type TurnAdviseDescriptor = Descriptor<
	{ main: typeof S.turnEntries; order: typeof S.turnEntries },
	{ candidates: typeof S.turnCandidates; messages: typeof S.messages },
	string
> & { kind: 'oracle' }
/**
 * A pin a turn-order spec may seat as its model strategy (R41): an oracle
 * over `candidates` and `messages` publishing `turn-entries@1` on `main` and
 * `order`, with a model's `connection`, `sampling` and `prompts` slots —
 * `core:oracle/turn-advise@1`, or a plugin's own. Its node key is `advise`.
 * @experimental
 */
export type TurnAdvisePin = { readonly id: string; readonly descriptor: TurnAdviseDescriptor }

/** An oracle pin asks a model; a task pin is a rule. */
const isAdvise = (pin: TurnStrategyPin | TurnAdvisePin): pin is TurnAdvisePin => pin.descriptor.kind === 'oracle'

/** The node an advise pin seats, whatever its type version. */
const adviseNode = (
	advise: TurnAdvisePin,
	config: Record<string, unknown>,
): NodeSpec<TurnAdviseDescriptor> => ({ __node: true, descriptor: advise.descriptor, config })

/** The node a strategy pin seats, whatever its type version. */
const strategyNode = (
	strategy: TurnStrategyPin,
	config: Record<string, unknown>,
): NodeSpec<TurnStrategyDescriptor> => ({ __node: true, descriptor: strategy.descriptor, config })

/** The `pool` node's params, as a genre pins them (§4.4). @experimental */
export interface TurnPoolParams {
	characters?: 'active' | 'all' | 'none'
	personas?: 'none' | 'all' | 'others'
	envoys?: 'in-turn' | 'none' | 'only' | 'except'
	envoySlugs?: string[]
}

/**
 * **One turn order option for one genre** (R27). Core's and every plugin
 * genre's come from this one call, or from the ready-made builder of the
 * strategy:
 *
 * ```ts
 * const tavernRoundRobin = roundRobinTurnOrder(tavern, { id: 'acme.rp:spec/tavern-turn-order' })
 * register(coreEvents.turnOrderAsked, tavernRoundRobin, {
 *   label: 'Round robin',
 *   when: { on: 'event.asked', in: [sessionEvents.messageCompleted] },
 *   default: true,
 * })
 * ```
 *
 * `id` is taken, never derived (R26). `strategy` is the pin — a task pin is a
 * rule (node key `strategy`), an oracle pin asks a model (node key `advise`).
 * `pool` is the author preset on the pool node, the one road configuration
 * takes: declared default, the author's preset over it, an administrator's
 * deviation, a session's override last. A preset binds the result like any
 * spec: `bindings: [tavernRoundRobin, …]`.
 *
 * With `sessionSettings`, `pool` and `mentioned` are marked for session
 * settings (§4.11, R42): who is eligible and the mention rule's lookback.
 * Without, the spec shows no turn control at all.
 * @public
 */
export function turnOrderSpec(opts: {
	id: string
	genre: GenreDecl
	strategy: TurnStrategyPin | TurnAdvisePin
	pool?: TurnPoolParams
	/**
	 * Which channel the `history` node reads (lair re-plan R6) — the author
	 * preset on its `channel` param, beside `pool`'s. Absent: the declared
	 * default, `main`. `'*'` reads every channel, which is what makes the
	 * narrator strategy prepare one entry per channel whose newest row is a
	 * person's (R5): the Lair's Sanctum line is answered on the Sanctum.
	 */
	historyChannel?: string
	/**
	 * 🚧 Script chains on the `strategy` node, by interior point and seed key
	 * (`PresetBuilder.scripts`) — `{ select: [{ seedKey }] }` for
	 * `turn-scripted`'s `select`. The host writes the seeded rows' ids into
	 * the shipped config. Absent: no chain, the strategy's own answer.
	 */
	scripts?: Record<string, Array<{ seedKey: string }>>
	/**
	 * 🚧 **Unprompted turns** (lane 2, 2026-10-19; genre settings since
	 * 2026-10-20): the genre's voices settings — its fields `sideCast` and
	 * `narratorInterjections` (`SIDE_CAST_FIELD`, `NARRATOR_INTERJECTIONS_FIELD`)
	 * — applied to the order the strategy prepared: `voices`
	 * (`core:script/unprompted-modes`, the fields read off the settings
	 * document) then `unprompted` (`core:task/turn-unprompted@1`) before the
	 * write. `narrate` is the action a narrator's own line fires. Absent: no
	 * such steps, and the strategy's order is written as it came.
	 */
	unprompted?: { narrate?: string }
	/**
	 * 🚧 **Nobody can take a turn** (owner ruling 2026-11-08): after the
	 * write, the `main` composer is closed with `reason` while the pool has
	 * no candidate at all — no character, persona or envoy seated — and
	 * opened again once it has one. The session's own answer to "who could
	 * reply?", read off `pool`, never a count a genre keeps. Absent: the
	 * composer is left as it is. (`emptyCastClosure` closes the same way at
	 * create, where no turn order runs yet.)
	 */
	emptyCast?: { reason: string }
	/** Marks `pool` and `mentioned` for session settings (§4.11, R42). Absent: no turn control. */
	sessionSettings?: true
	/**
	 * 🚧 The key of the genre's field that carries Show outcomes: the
	 * `history` read wires it as `session-history@1`'s `outcomeNumbers`.
	 * Absent: the read wires nothing.
	 */
	outcomeNumbersFrom?: string
	version?: string
}): SpecDocument {
	const {
		id,
		genre,
		strategy,
		pool = {},
		historyChannel,
		scripts,
		unprompted,
		emptyCast,
		sessionSettings,
		outcomeNumbersFrom,
		version = TURN_ORDER_VERSION,
	} = opts
	const outcomes = wiring()
	// The voices read the genre's two fields; a genre that does not declare
	// them could never turn an unprompted voice on (R26).
	const fields = (genre.shape?.fields ?? {}) as Record<string, unknown>
	if (unprompted && (!fields.sideCast || !fields.narratorInterjections))
		throw new Error(
			`turnOrderSpec('${id}'): unprompted needs genre '${genre.id}' to declare the fields sideCast and ` +
				`narratorInterjections (SIDE_CAST_FIELD, NARRATOR_INTERJECTIONS_FIELD) — the voices are its settings`,
		)
	const advise = isAdvise(strategy) ? strategy : undefined
	const rule = isAdvise(strategy) ? undefined : strategy
	// R42: with `sessionSettings`, who may be seated and the mention rule show as turn controls.
	const controls = sessionSettings ? { expose: { session: true } } : undefined

	/**
	 * The inlet suits Turn order asked (§4.1): one document per option. The
	 * visible history is what every rule reads to decide who has already
	 * spoken; the cast rides on the inlet in the settings document (§4.12),
	 * resolved after the write that caused this event. `pool` decides who may
	 * be seated at all; `mentioned` (R8) moves whoever was named to the front
	 * without changing who is in. `maintenance` because it is a background
	 * lane (ruled 2026-10-05): it runs after the turn, off its critical path,
	 * and carries no turn of its own.
	 */
	const opened = spec(id, { version, taxonomy: { role: 'maintenance' } }).inlet('event', C.sessionEvent.v1(), {
		suits: [coreEvents.turnOrderAsked],
	})
	/** The genre's Show outcomes field, read off the settings document; with no `outcomeNumbersFrom` the step is not added. */
	const shown = chainIf(!!outcomeNumbersFrom, opened, (o) =>
		jsonPart(o, outcomes, 'showOutcomes', ($) => $.event.session, 'fields.' + outcomeNumbersFrom!, 'Show outcomes'),
	)
	const upToMentioned = shown
		.query('history', ($) =>
			C.sessionHistory.v1({
				scope: $.event.sessionScope,
				...(outcomeNumbersFrom ? { outcomeNumbers: $.showOutcomes.main } : {}),
				params: slot.params(),
			}),
		)
		.task(
			'pool',
			($) => C.turnPool.v1({ cast: $.event.cast, messages: $.history.main, params: slot.params() }),
			controls,
		)
		.task(
			'mentioned',
			($) =>
				C.turnMentioned.v1({ candidates: $.pool.main, messages: $.history.main, params: slot.params() }),
			controls,
		)

	/**
	 * The strategy — turns candidates into entries, never halts (an empty
	 * order is an answer). A rule is the task `strategy`; a model is the
	 * oracle `advise`, whose connection, sampling and prompts are session
	 * settings. Built as one or the other, typed as both: what follows reads
	 * `$.advise.order` for a model, `$.strategy.order` for a rule.
	 */
	const decided = chainIf(
		!advise,
		chainIf(!!advise, upToMentioned, (u) =>
			u.oracle(
				'advise',
				($) =>
					adviseNode(advise!, {
						candidates: $.mentioned.main,
						messages: $.history.main,
						connection: slot.connection(),
						sampling: slot.sampling(),
						prompts: slot.prompts(),
					}),
				{ expose: { session: true } },
			),
		),
		(u) =>
			u.task('strategy', ($: ScopeOf<typeof u>) =>
				strategyNode(rule!, { candidates: $.mentioned.main, messages: $.history.main }),
			),
	)
	const orderOf = ($: ScopeOf<typeof decided>) => (advise ? $.advise.order : $.strategy.order)

	/**
	 * 🚧 The voices (lane 2; genre settings since 2026-10-20): the genre's
	 * two voices fields read off the settings document, then at most one
	 * unprompted entry at the head once the round is over. Reads only.
	 */
	const voiced = chainIf(!!unprompted, decided, (d) =>
		d
			.task(
				'voices',
				($) => C.runScript.v1({ input: { session: $.event.session }, params: slot.params() }),
				{ expose: { label: 'Who may speak up unprompted' } },
			)
			.task('unprompted', ($) =>
				C.turnUnprompted.v1({
					order: orderOf($),
					candidates: $.pool.main,
					messages: $.history.main,
					modes: $.voices.main,
					params: slot.params(),
				}),
			),
	)

	const written = voiced
		/**
		 * The one write path (§4.2). `basedOnAt` is the answered event's
		 * instant, so an order computed from an older event is dropped
		 * rather than landing on top of a newer one; `cause` travels on into
		 * `turn-order-changed`, which is how auto-advance can tell a
		 * person's send from a migration's backfill. `order` is the
		 * strategy's, or, with unprompted turns, theirs over it.
		 */
		.outlet('write', ($) =>
			C.setTurnOrder.v1({
				order: unprompted ? $.unprompted.order : orderOf($),
				candidates: $.pool.main,
				basedOnAt: $.event.at,
				event: $.event.event,
				cause: $.event.cause,
			}),
		)

	/**
	 * The composer gate (`emptyCast`): a side branch after the write, on the
	 * pool's candidates. Nobody: close (idempotent — the same closure written
	 * again — and only on a seat or session event, since no line can be sent
	 * while it stands). Somebody: open ONLY the closure this gate set, read off
	 * the settings document's `composerStates` (`main`, everyone, this reason),
	 * so a closure another pipeline put on `main` is never lifted here.
	 *
	 * ⚠ Every branch carries a node: a branch with none is not stored (a
	 * clause's chains are derived from its members on load), so an empty
	 * `otherwise` made the published document drift from this one.
	 */
	const OURS = { path: 'composerStates.main.*.reason', equals: emptyCast?.reason } as const
	const gated = chainIf(!!emptyCast, written, (w) =>
		w.junction('seats', { on: ($) => $.pool.main }, (j) =>
			j
				.when('nobody', { path: 'length', equals: 0 }, (n) =>
					n.outlet(
						'close',
						() => C.setComposerState.v1({ channel: 'main', open: false, reason: emptyCast!.reason }),
						{ expose: { label: 'Close the composer while nobody can reply' } },
					),
				)
				.otherwise('somebody', (o) =>
					o.junction('closed', { on: ($) => $.event.session }, (c) =>
						c.when('ours', OURS, (k) =>
							k.outlet('open', () => C.setComposerState.v1({ channel: 'main', open: true }), {
								expose: { label: 'Open the composer once someone can reply' },
							}),
						),
					),
				),
		),
	)

	return compile(
		gated
			// The author preset on `pool`, only when the genre pins anything:
			// an empty value would be a preset that changes nothing.
			.defaults((p) => {
				const pooled = Object.keys(pool).length ? p.params('pool', { ...pool }) : p
				const read = historyChannel ? pooled.params('history', { channel: historyChannel }) : pooled
				const narrated = unprompted?.narrate ? read.params('unprompted', { narrate: unprompted.narrate }) : read
				const voices = unprompted ? narrated.scripts('voices', [{ seedKey: UNPROMPTED_MODES_SCRIPT.seedKey }]) : narrated
				return applyWiring(scripts ? voices.scripts(advise ? 'advise' : 'strategy', scripts) : voices, outcomes)
			})
			.build(),
	)
}

/** What each builder takes: `turnOrderSpec`'s options but the genre and the strategy it pins. */
type TurnOrderOptions = Omit<Parameters<typeof turnOrderSpec>[0], 'genre' | 'strategy'>

/** **Round robin** option: each in the pool speaks in turn. @experimental */
export const roundRobinTurnOrder = (genre: GenreDecl, opts: TurnOrderOptions): SpecDocument =>
	turnOrderSpec({ ...opts, genre, strategy: C.turnRoundRobin })

/** **By user** option: round robin split by the person each seat belongs to. @experimental */
export const byUserTurnOrder = (genre: GenreDecl, opts: TurnOrderOptions): SpecDocument =>
	turnOrderSpec({ ...opts, genre, strategy: C.turnUserSplit })

/** **Random** option: the next speaker is drawn at random from the pool. @experimental */
export const randomTurnOrder = (genre: GenreDecl, opts: TurnOrderOptions): SpecDocument =>
	turnOrderSpec({ ...opts, genre, strategy: C.turnRandom })

/** **Narrator replies** option: one narrator turn per person's line. @experimental */
export const narratorTurnOrder = (genre: GenreDecl, opts: TurnOrderOptions): SpecDocument =>
	turnOrderSpec({ ...opts, genre, strategy: C.turnNarrator })

/** **Model** option: a model decides who speaks (R41); its node key is `advise`. @experimental */
export const modelTurnOrder = (genre: GenreDecl, opts: TurnOrderOptions): SpecDocument =>
	turnOrderSpec({ ...opts, genre, strategy: C.turnAdvise })

/**
 * One core genre's turn order, by value (R26): its default option's document
 * and every option the genre registers on Turn order asked.
 * @experimental
 */
export interface TurnOrderHandle {
	genre: GenreDecl
	/** The default option's spec id — what core's presets bind and `CORE_SPECS` publishes it under. */
	spec: string
	/** The default option's document, built once. */
	build: () => SpecDocument
	/** Every option, the default first. */
	options: ReadonlyArray<{
		/** The option's spec id. */
		spec: string
		/** The option's document, built once. */
		build: () => SpecDocument
		label: string
		/** The definition id the option's strategy step pins (`C.turnRandom.id`, `C.turnAdvise.id` …). */
		strategy: string
		/** The causes the option answers: `{ on: 'event.asked', in: [...] }`. */
		when: ConditionDecl
		default?: true
	}>
}
