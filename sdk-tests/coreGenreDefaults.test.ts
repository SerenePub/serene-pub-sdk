/**
 * 🚧 **Core's genres on registrations** (PLAN-layering D4, lane 3,
 * 2026-10-20): each core genre's defaults are registrations, every preset is
 * changes on them, and Story's and Chat's background work runs as routines.
 *
 *  · **Parity.** What a session of each genre sees is UNCHANGED: under every
 *    preset, the effective registrations' events answer with the spec the
 *    inlet locks and preset bindings answered with before (event → spec),
 *    and the actions are the ones the companion rule offered (every core
 *    preset row carried no include list, so the rule decided).
 *  · **Presets as changes** — Minimal drops the three routines, Rule Based
 *    locks the rigour, Agentic sets the tools — and the **calls per turn**
 *    they imply are the numbers the start cards print.
 *  · **One door.** Every genre's defaults and every preset's effective set
 *    pass `registrationFindings` with no finding: fit, cadence options,
 *    values on nodes the pipelines have.
 *  · **The shared vocabulary** (A19) and the retired task machinery.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import {
	afterEachTurn,
	effectiveRegistrations,
	genreDefaultsOf,
	getDefinition,
	presetChangesOf,
	register,
	registrationFindings,
	settingValueOf,
	COMMON_VOCABULARY_ID,
	type EffectiveRegistration,
	type GenreDecl,
	type PresetDecl,
	type RegistrationDecl,
} from '@serene-pub/sdk'
import * as SDK from '@serene-pub/sdk'
import {
	CORE_SCRIPTS,
	CORE_SPECS,
	coreGenres,
	corePresets,
	corePresetSeeds,
	rulesets,
	storyRegistrations,
	storyReckoningSpec,
	dungeonCrawlerRegistrations,
} from '@serene-pub/core-catalog'

const ev = (slug: string) => `core:event/${slug}@1`
/**
 * Turn controls tc-1d (2026-11-18): a genre's turn order is its options on
 * Turn order asked, one registration each (their causes are each option's
 * `when`, `turnOrderAsked.test.ts`). `eventsOf` keeps one pipeline per event,
 * the last in key order: Story's five end with `-random`.
 */
const ASK = ev('turn-order-asked')

/**
 * What every preset of each genre resolved to before registrations (lane 3
 * measured it off the 10-19 catalogue: preset bindings + inlet locks + the
 * default save; actions by the companion rule).
 */
/**
 * 🚧 The per-line speech verbs (speech build, lane D + follow-up ★1, 2026-10-28):
 * `core:spec/speak-message` contributes *Read aloud* and *Say it as…*, and every
 * core genre registers both — they work whatever the session's Read aloud says.
 * Added to every genre's list below by lane V.
 */
const SPEAK_VERBS = ['core:spec/speak-message#read-aloud', 'core:spec/speak-message#say-it-as']
/** The automatic Read aloud's registration (sorted between the verbs): the genres that declare the *Read aloud* setting hold it. */
const READ_ON_SETTLE = 'core:spec/speak-message#read-aloud-on-settle'
const SPEAK_WITH_SETTLE = [SPEAK_VERBS[0]!, READ_ON_SETTLE, SPEAK_VERBS[1]!]

const TODAY: Record<string, { events: Record<string, string>; actions: string[] }> = {
	'core:genre/story': {
		events: {
			[ASK]: 'core:spec/story-turn-order-random',
			[ev('session-created')]: 'core:spec/story-create',
			[ev('message-respond')]: 'core:spec/story-respond',
			[ev('form-addressed')]: 'core:spec/story-answer-form',
			[ev('message-offered')]: 'core:spec/save-message',
			// 🚧 2026-11-11 (sense-clk, PLAN-sensible-engine §2.11; sense-clk2; sense-st2b): the round tick moves Story's clock by the round worth, as the Lair's does.
			[ev('round-ended')]: 'core:spec/round-tick',
		},
		actions: [
			...SPEAK_WITH_SETTLE,
			'core:spec/story-advance-time#advance-time',
			'core:spec/story-answer#answer',
			'core:spec/story-generate-image#generate-image',
			'core:spec/story-illustrate-scene#illustrate-scene',
			'core:spec/story-look#look',
			'core:spec/story-narrate#narrate',
			'core:spec/story-rest#rest',
			'core:spec/story-side-character#narrate-character',
		],
	},
	'core:genre/chat': {
		events: {
			[ASK]: 'core:spec/assistant-turn-order',
			[ev('session-created')]: 'core:spec/assistant-create',
			[ev('message-respond')]: 'core:spec/assistant-respond',
			[ev('form-addressed')]: 'core:spec/assistant-answer-form',
			[ev('message-offered')]: 'core:spec/save-message',
		},
		actions: [...SPEAK_VERBS],
	},
	'core:genre/guide': {
		events: {
			[ASK]: 'core:spec/guide-turn-order',
			[ev('session-created')]: 'core:spec/guide-create',
			[ev('message-respond')]: 'core:spec/guide-respond',
			[ev('form-addressed')]: 'core:spec/guide-answer-form',
			[ev('message-offered')]: 'core:spec/save-message',
		},
		actions: [...SPEAK_WITH_SETTLE],
	},
	/**
	 * 🚧 The Lair, rewritten 2026-10-21 (PLAN-lair-build D7): not the 10-19
	 * parity any more — its reply is `lair-reply`, a seated guest is welcomed
	 * on `member-added`, Time passes left and Roll came (the GM's own, and a
	 * roll form's answer). What every preset sees is its defaults minus what
	 * *Words only* drops (below).
	 */
	'core:genre/lair': {
		events: {
			[ASK]: 'core:spec/lair-turn-order',
			[ev('session-created')]: 'core:spec/lair-create',
			[ev('message-respond')]: 'core:spec/lair-reply',
			[ev('member-added')]: 'core:spec/lair-welcome',
			[ev('form-addressed')]: 'core:spec/lair-answer-form',
			[ev('message-offered')]: 'core:spec/save-message',
			// 🚧 2026-11-11 (sense-st2b, owner ruling): the round tick moves the Lair's clock too, in every preset.
			[ev('round-ended')]: 'core:spec/round-tick',
		},
		actions: [
			'core:spec/lair-build-room#build-room',
			'core:spec/lair-file-room#file',
			'core:spec/lair-nudge#nudge',
			'core:spec/lair-reveal#reveal',
			'core:spec/lair-roll#roll',
			'core:spec/lair-roll-answer#answer',
			'core:spec/lair-room-answer#room',
			'core:spec/lair-trap#trap',
			'core:spec/lair-whisper#whisper',
			...SPEAK_WITH_SETTLE,
		],
	},
	'core:genre/dungeon-crawler': {
		events: {
			[ASK]: 'core:spec/dungeon-crawler-turn-order',
			[ev('session-created')]: 'core:spec/dungeon-crawler-create',
			[ev('message-respond')]: 'core:spec/dungeon-crawler-respond',
			[ev('member-added')]: 'core:spec/dungeon-crawler-welcome',
			[ev('form-addressed')]: 'core:spec/dungeon-crawler-answer-form',
			[ev('message-offered')]: 'core:spec/save-message',
		},
		actions: [
			'core:spec/dungeon-crawler-goal#goal',
			'core:spec/dungeon-crawler-interview#answer',
			'core:spec/dungeon-crawler-rest#rest',
			'core:spec/dungeon-crawler-reveal#reveal',
			...SPEAK_VERBS,
		],
	},
}

const genres = () => coreGenres() as readonly GenreDecl[]
const defaultsOf = (g: GenreDecl): readonly RegistrationDecl[] => genreDefaultsOf(g)!.registrations
const effective = (p: PresetDecl): EffectiveRegistration[] => {
	const g = genres().find((x) => x.id === p.genre)!
	return effectiveRegistrations(defaultsOf(g), presetChangesOf(p, defaultsOf(g)))
}
const eventsOf = (rs: readonly RegistrationDecl[]) =>
	Object.fromEntries(rs.flatMap((r) => (r.trigger.family === 'event' ? [[r.trigger.event, r.pipeline]] : [])))
/** A summary's action (R50): `#summarize-world`, `#summarize-scene`, … — no listing offers it (`form` venue). */
const SUMMARIZE = /#summarize-(world|character|scene|history)$/
/** The close-out (pr-6 R-d): the genre's summarize-scene on its Close out action — unlisted too (`form` venue). */
const CLOSE_OUT = /#close-out$/
/** The actions a session SEES — not the summaries' (nor the close-out). */
// Moved 2026-10-25 (pr-6 B4): every summarize-scene spec contributes the close-out action; summaries register it with minAge 0.
const actionsOf = (rs: readonly RegistrationDecl[]) =>
	rs.flatMap((r) => (r.trigger.family === 'action' && !SUMMARIZE.test(r.trigger.action) && !CLOSE_OUT.test(r.trigger.action) ? [r.trigger.action] : [])).sort()
/** The summaries a genre registers (R50), by pipeline. */
const summariesOf = (rs: readonly RegistrationDecl[]) =>
	rs.flatMap((r) => (r.trigger.family === 'action' && SUMMARIZE.test(r.trigger.action) ? [r.pipeline] : [])).sort()
const routinesOf = (rs: readonly EffectiveRegistration[]) =>
	Object.fromEntries(rs.flatMap((r) => (r.trigger.family === 'routine' ? [[r.key, r.mode ?? 'full']] : [])))

/**
 * The model calls one turn costs, as the start card counts them: the reply
 * (one), plus every routine that runs once a turn or a round and is not
 * Off. A sweep every N turns and a routine on an event are not per-turn
 * costs; the card says "plus a summary every few turns" in words.
 */
const PER_TURN = new Set(['core:cadence/after-each-turn@1', 'core:cadence/after-each-round@1'])
const callsPerTurn = (rs: readonly EffectiveRegistration[]) =>
	(rs.some((r) => r.trigger.family === 'event' && r.trigger.event === ev('message-respond')) ? 1 : 0) +
	rs.filter((r) => r.trigger.family === 'routine' && PER_TURN.has(r.trigger.cadence.id) && r.mode !== 'off').length

const pipelines = () => {
	const docs = new Map(CORE_SPECS.map((s) => [s.slug, s.build()]))
	return (id: string) => docs.get(id)
}

describe("core's genres on registrations (lane 3)", () => {
	test('every genre states its defaults, and every preset is changes on them', () => {
		assert.deepEqual(genres().map((g) => g.id).sort(), Object.keys(TODAY).sort())
		for (const g of genres()) assert.ok(defaultsOf(g).length > 0, g.id)
		for (const p of corePresets()) {
			// A preset never lists the genre's pipelines again: no bindings, no include list.
			assert.deepEqual(p.bindings, {}, p.slug)
			assert.equal(p.actions, undefined, p.slug)
		}
		// One default preset per genre, marked by the preset itself (R22, A18).
		for (const g of genres())
			assert.equal(corePresets().filter((p) => p.genre === g.id && p.default).length, 1, g.id)
	})

	test('the automatic Read aloud is registered by exactly the genres that declare the Read aloud setting', () => {
		const settle = 'core:spec/speak-message#read-aloud-on-settle'
		const holds = (id: string, action: string) =>
			defaultsOf(genres().find((g) => g.id === id)!).filter((r) => r.trigger.family === 'action' && r.trigger.action === action).length
		for (const id of ['core:genre/story', 'core:genre/guide', 'core:genre/lair']) assert.equal(holds(id, settle), 1, id)
		for (const id of ['core:genre/chat', 'core:genre/dungeon-crawler']) assert.equal(holds(id, settle), 0, id)
		for (const g of genres())
			for (const verb of SPEAK_VERBS) assert.equal(holds(g.id, verb), 1, `${g.id} ${verb}`)
	})

	test("parity: under every preset, the events and actions a session sees are today's", () => {
		/** 🚧 *Words only* (the Lair, D7): no rolls and no rooms — their actions dropped. */
		const DROPPED: Record<string, readonly string[]> = {
			'lair-words-only': [
				'core:spec/lair-build-room#build-room',
				'core:spec/lair-file-room#file',
				'core:spec/lair-roll#roll',
				'core:spec/lair-roll-answer#answer',
				'core:spec/lair-room-answer#room',
			],
		}
		for (const p of corePresets()) {
			const rs = effective(p)
			assert.deepEqual(eventsOf(rs), TODAY[p.genre]!.events, `${p.slug}: events`)
			const dropped = DROPPED[p.slug] ?? []
			assert.deepEqual(actionsOf(rs), TODAY[p.genre]!.actions.filter((a) => !dropped.includes(a)), `${p.slug}: actions`)
		}
		// The seed rows a host on bindings still reads say the same (⏳ to lane 5a) —
		// on Turn order asked, the genre's default option.
		const defaultOption = (genreId: string) =>
			defaultsOf(genres().find((g) => g.id === genreId)!).find((r) => r.trigger.family === 'event' && r.trigger.event === ASK && r.default)!.pipeline
		for (const seed of corePresetSeeds())
			assert.deepEqual(
				Object.fromEntries(Object.entries(seed.bindings).map(([e, b]) => [e, b.spec])),
				{ ...TODAY[seed.genreId]!.events, [ASK]: defaultOption(seed.genreId) },
				seed.seedKey,
			)
	})

	test('the round tick (sense-clk, 2026-11-11; sense-clk2: no values, reads the round worth; sense-st2b: Story and the Lair, in their genre defaults): no model', () => {
		const ROUND_ENDED = ev('round-ended')
		const TICK = 'core:spec/round-tick'
		for (const g of genres()) {
			const regs = defaultsOf(g)
			const onRound = regs.filter((r) => r.trigger.family === 'event' && r.trigger.event === ROUND_ENDED)
			const naming = regs.filter((r) => r.pipeline === TICK)
			if (g.id === 'core:genre/story' || g.id === 'core:genre/lair') {
				assert.equal(onRound.length, 1, g.id)
				assert.equal(naming.length, 1, g.id)
				assert.equal(onRound[0]!.pipeline, TICK, g.id)
				// Nothing is exposed on the tick: the registration carries no values.
				assert.equal((onRound[0] as any).values, undefined, g.id)
				// Only main's round end moves the clock automatically (CP9).
				assert.deepEqual((onRound[0] as any).when, { on: 'event.lane', equals: 'main' }, g.id)
			} else {
				assert.equal(onRound.length, 0, `${g.id}: nothing on round-ended`)
				assert.equal(naming.length, 0, `${g.id}: nothing names the spec`)
			}
		}
		// Every Story and Lair preset ticks; no preset adds the registration itself (it comes from the genre defaults).
		for (const p of corePresets().filter((q) => q.genre === 'core:genre/story' || q.genre === 'core:genre/lair')) {
			assert.ok(effective(p).some((r) => r.trigger.family === 'event' && r.trigger.event === ROUND_ENDED && r.pipeline === TICK), `${p.slug}: ticks`)
			assert.equal(presetChangesOf(p, defaultsOf(genres().find((g) => g.id === p.genre)!))?.register?.length ?? 0, 0, `${p.slug}: adds no registration`)
		}

		const doc: any = pipelines()(TICK)
		assert.ok(doc, 'the spec is in CORE_SPECS')
		assert.ok(!doc.nodes.some((n: any) => String(n.definitionId).startsWith('core:oracle/')), 'no model call')
		const node = (key: string) => doc.nodes.find((n: any) => n.key === key)
		assert.equal(node('tick').expose, undefined, 'nothing exposed')
		assert.equal(node('worth').definitionId, 'core:query/round-worth')
		assert.deepEqual(doc.presets?.[0]?.values ?? [], [], 'no values')
		const advance = node('clock.moves.clocked.at.advance')
		assert.equal(advance.definitionId, 'core:outlet/advance-story-clock')
		assert.equal(advance.config.cause, 'tick')
		assert.equal(advance.config.onRefusal, 'skip')
		// The outlet sits in the `clocked` clause's `at` branch, on the presences read's `at`, inside the junction on `tick.moves`.
		const clause = (id: string) => doc.clauses.find((c: any) => c.id === id)
		assert.deepEqual(clause('clock').on, { __ref: 'data', node: 'tick', port: 'moves' })
		assert.deepEqual(clause('clock.moves.clocked').on, { __ref: 'data', node: 'clock.moves.present', port: 'at' })
		assert.equal(clause('clock.moves.clocked').clauseId, 'clock')
		assert.equal(node('clock.moves.present').definitionId, 'core:query/cast-presences')
		assert.equal(node('clock.moves.present').clauseId, 'clock')
		assert.equal(advance.clauseId, 'clock.moves.clocked')
		// No third gate: no `modes` step, no `keeper` clause, no session-settings read.
		assert.equal(node('clock.moves.clocked.at.modes'), undefined)
		assert.equal(clause('clock.moves.clocked.at.keeper'), undefined)
		assert.ok(!doc.nodes.some((n: any) => String(n.definitionId).startsWith('core:query/session-settings')))
	})

	test('the scenes routine (sense-scn, 2026-11-12): Story, the Lair and the crawl register it every 2 rounds; Minimal drops it; the three genres begin scenes by themselves', () => {
		const SPEC = 'core:spec/scene-boundaries'
		const CADENCE = 'core:cadence/every-n-rounds@1'
		for (const g of genres()) {
			const named = defaultsOf(g).filter((r) => r.pipeline === SPEC)
			if (['core:genre/story', 'core:genre/lair', 'core:genre/dungeon-crawler'].includes(g.id)) {
				assert.equal(named.length, 1, g.id)
				const t = named[0]!.trigger as any
				assert.equal(t.family, 'routine', g.id)
				assert.equal(t.cadence.id, CADENCE, g.id)
				assert.equal(t.cadence.options.n, 2, g.id)
				assert.equal((g as any).shape.scenes.mode, 'automatic', g.id)
			} else assert.equal(named.length, 0, `${g.id}: registers no scenes routine`)
		}
		const holds = (slug: string) => effective(corePresets().find((x) => x.slug === slug)!).some((r) => r.pipeline === SPEC)
		assert.equal(holds('story-minimal'), false)
		for (const slug of ['story-living', 'story-rule-based', 'dungeon-crawler-default']) assert.equal(holds(slug), true, slug)
		for (const p of corePresets().filter((q) => q.genre === 'core:genre/lair')) assert.equal(holds(p.slug), true, p.slug)
		// It makes no model call, so no preset's calls per turn moved (the cadence is not a per-turn one).
		assert.equal(PER_TURN.has(CADENCE), false)
	})

	test("Back's step is read off the registered genre: Story one message per press, the others the whole turn", () => {
		// The registered declaration, as the host reads it (`getGenre`), never a
		// test's own stand-in: a `history` written inside `shape` is ignored by
		// `genre()`, and Story's sat there until 2026-11-13, so Back took the
		// whole turn in every shipped build while every test that supplied the
		// setting itself passed.
		assert.deepEqual(SDK.getGenre('core:genre/story')?.history, { settle: 'on-commit', back: 'message' })
		for (const id of ['core:genre/lair', 'core:genre/dungeon-crawler', 'core:genre/chat', 'core:genre/guide'])
			assert.notEqual(SDK.getGenre(id)?.history?.back, 'message', id)
		// And no core genre hides a `history` in its shape, where nothing reads it.
		for (const g of SDK.genres())
			assert.equal((g.shape as Record<string, unknown> | undefined)?.history, undefined, g.id)
	})

	test('the scene summaries routine (sense-sum, 2026-11-12): Story, the Lair and the crawl register it every 2 rounds at minAge 0; Minimal drops it; Chat and the Guide have none', () => {
		const SPEC = 'core:spec/scene-summaries'
		for (const g of genres()) {
			const named = defaultsOf(g).filter((r) => r.pipeline === SPEC)
			if (['core:genre/story', 'core:genre/lair', 'core:genre/dungeon-crawler'].includes(g.id)) {
				assert.equal(named.length, 1, g.id)
				const t = named[0]!.trigger as any
				assert.equal(t.family, 'routine', g.id)
				assert.equal(t.cadence.id, 'core:cadence/every-n-rounds@1', g.id)
				assert.equal(t.cadence.options.n, 2, g.id)
				assert.equal(named[0]!.minAge, 0, g.id)
				assert.equal((named[0] as any).mode ?? 'full', 'full', g.id)
			} else assert.equal(named.length, 0, `${g.id}: registers no scene summaries routine`)
		}
		const holds = (slug: string) => effective(corePresets().find((x) => x.slug === slug)!).some((r) => r.pipeline === SPEC)
		assert.equal(holds('story-minimal'), false)
		for (const slug of ['story-living', 'story-rule-based', 'dungeon-crawler-default']) assert.equal(holds(slug), true, slug)
		for (const p of corePresets().filter((q) => q.genre === 'core:genre/lair')) assert.equal(holds(p.slug), true, p.slug)
		for (const p of corePresets().filter((q) => ['core:genre/chat', 'core:genre/guide'].includes(q.genre)))
			assert.equal(holds(p.slug), false, p.slug)
	})

	test('Scene keeping (owner RGN6, 2026-11-20): Story, the Lair and the crawl put the scenes routine and the scene summaries routine in one routine group, boundaries first; every other routine stays a group of its own; Chat and the Guide declare none', () => {
		const GROUPED = ['core:genre/story', 'core:genre/lair', 'core:genre/dungeon-crawler']
		for (const g of genres()) {
			const groups = genreDefaultsOf(g)?.groups ?? []
			const routines = defaultsOf(g).filter((r) => r.trigger.family === 'routine')
			if (GROUPED.includes(g.id)) {
				assert.equal(groups.length, 1, g.id)
				const [keeping] = groups
				assert.equal(keeping!.key, 'scene-keeping', g.id)
				assert.equal(keeping!.label, 'Scene keeping', g.id)
				assert.equal(keeping!.cadence.id, 'core:cadence/every-n-rounds@1', g.id)
				assert.equal((keeping!.cadence.options as { n?: number }).n, 2, g.id)
				assert.equal(keeping!.run ?? 'sequential', 'sequential', g.id)
				// Its routines in declared order (`order`, then key): boundaries, then summaries — the keys unchanged.
				const members = routines.filter((r) => r.group === 'scene-keeping')
				assert.deepEqual(
					members.map((r) => r.key).sort(),
					['every-n-rounds→scene-boundaries', 'every-n-rounds→scene-summaries'],
					g.id,
				)
				for (const r of members) assert.equal(r.order, undefined, `${g.id}: ${r.key} keeps no order of its own`)
				assert.deepEqual(
					routines.filter((r) => r.group !== undefined && r.group !== 'scene-keeping').map((r) => r.key),
					[],
					`${g.id}: no other routine group`,
				)
				assert.deepEqual(
					SDK.routineGroupFindings(defaultsOf(g), groups, { layer: g.id }).map((f) => f.message),
					[],
					g.id,
				)
			} else {
				assert.equal(groups.length, 0, `${g.id}: declares no routine group`)
				assert.deepEqual(routines.filter((r) => r.group !== undefined).map((r) => r.key), [], g.id)
			}
		}
	})

	test('Story registers no Ask (retired 2026-11-04, owner §0-F), and Answer stays', () => {
		for (const p of corePresets().filter((q) => q.genre === 'core:genre/story')) {
			const acts = actionsOf(effective(p))
			assert.ok(!acts.some((a) => a.startsWith('core:spec/story-ask')), `${p.slug}: no Ask`)
			assert.ok(acts.includes('core:spec/story-answer#answer'), `${p.slug}: Answer stays`)
		}
	})

	test('the summaries (R50): every genre registers world, character, history and its own summarize-scene, on the summarize action', () => {
		const shared = ['core:spec/summarize-character', 'core:spec/summarize-history', 'core:spec/summarize-world']
		const scene: Record<string, string> = {
			'core:genre/story': 'core:spec/story-summarize-scene',
			'core:genre/chat': 'core:spec/summarize-scene',
			'core:genre/guide': 'core:spec/guide-summarize-scene',
			'core:genre/lair': 'core:spec/lair-summarize-scene',
			'core:genre/dungeon-crawler': 'core:spec/dungeon-crawler-summarize-scene',
		}
		for (const p of corePresets())
			assert.deepEqual(summariesOf(effective(p)), [...shared, scene[p.genre]!].sort(), `${p.slug}: summaries`)
		// 🚧 pr-6 R-d: the same summariser, registered once more on the Close out action with `minAge: 0`.
		for (const p of corePresets()) {
			const closing = effective(p).filter((r) => r.trigger.family === 'action' && CLOSE_OUT.test(r.trigger.action))
			assert.deepEqual(closing.map((r) => r.pipeline), [scene[p.genre]!], `${p.slug}: close-out`)
			assert.equal(closing[0]!.minAge, 0, `${p.slug}: close-out minAge`)
		}
	})

	test('the routines each preset runs, at the mode it runs them', () => {
		const by = Object.fromEntries(corePresets().map((p) => [p.slug, routinesOf(effective(p))]))
		// 🚧 GM 2026-10-23 (G1 ★5, S3): Story's clock after the rules' Rest — no model call, so Minimal keeps it.
		const afterRest = { 'on-event→story-after-rest': 'full' }
		// 🚧 2026-11-12 (sense-scn): the scenes routine, every 2 rounds, no model — Story's, the Lair's and the crawl's.
		// 🚧 2026-11-12 (sense-sum): and the scene summaries routine, every 2 rounds, no model of its own — the same three.
		const scenes = { 'every-n-rounds→scene-boundaries': 'full', 'every-n-rounds→scene-summaries': 'full' }
		const living = {
			...scenes,
			'after-each-round→story-reckoning': 'full',
			'every-n-turns→story-sweep': 'full',
			'on-event→story-illustrate-new-scene': 'off',
			...afterRest,
		}
		assert.deepEqual(by['story-minimal'], afterRest) // the scenes routine and the scene summaries routine are dropped
		assert.deepEqual(by['story-living'], living)
		assert.deepEqual(by['story-rule-based'], living)
		assert.deepEqual(by['chat-basic'], { 'every-n-turns→assistant-memory': 'off' })
		assert.deepEqual(by['chat-agentic'], { 'every-n-turns→assistant-memory': 'off' })
		assert.deepEqual(by['guide-default'], {})
		// 🚧 lane G3 (2026-10-23, S3): the crawl's own effects after the rules' Rest.
		assert.deepEqual(by['dungeon-crawler-default'], { 'on-event→dungeon-crawler-after-rest': 'full', ...scenes })
		// 🚧 The Lair's (D7, 2026-10-21): the keeper after each round at Review, the
		// Castellan's notes, filing the current room Off — the keeper Off on Words only.
		const lair = {
			...scenes,
			'after-each-round→lair-keeper': 'review',
			'on-event→lair-scratchpad': 'full',
			'on-event→lair-file-current-room': 'off',
		}
		assert.deepEqual(by['lair-rules'], lair)
		assert.deepEqual(by['lair-rules-and-dice'], lair)
		assert.deepEqual(by['lair-words-only'], { ...scenes, 'after-each-round→lair-keeper': 'off', 'on-event→lair-scratchpad': 'full' })
	})

	test("🚧 S3 (GM, G1 ★5): Story's After a rest answers the rules' Rest — the story clock moves by it", () => {
		const r = storyRegistrations()
		assert.equal(r.afterRest.pipeline, 'core:spec/story-after-rest')
		assert.equal(r.afterRest.trigger.family, 'routine')
		assert.equal((r.afterRest.trigger as any).cadence.options.event, 'core:event/rest-taken@1')
		const doc = pipelines()(r.afterRest.pipeline)!
		const advance = doc.nodes.find((n: any) => n.definitionId === 'core:outlet/advance-story-clock') as any
		assert.equal(advance.config.cause, 'keeper')
		assert.equal(advance.config.onRefusal, 'skip')
		// How long: the rest the rules raised, else their longest; none without minutes (a plain function here; QuickJS in the app).
		const script = CORE_SCRIPTS.find((s: any) => s.seedKey === 'core:script/story-after-rest')!
		const run = (value: unknown) => new Function('value', script.source)(value)
		const rests = [{ id: 'long', label: 'A long rest', minutes: 480 }, { id: 'short', label: 'A short rest', minutes: 60 }]
		const cause = (rest: string) => ({ moment: 'event', payload: { values: { owner: 'character:1', rest } } })
		assert.deepEqual(run({ cause: cause('short'), ruleset: { rests } }), { by: 60, unit: 'minutes' })
		assert.deepEqual(run({ cause: cause(''), ruleset: { rests } }), { by: 480, unit: 'minutes' })
		assert.deepEqual(run({ cause: cause('nap'), ruleset: { rests } }), { by: 0, unit: 'minutes' })
		assert.deepEqual(run({ cause: cause('long'), ruleset: { rests: [{ id: 'long', label: 'Rest', minutes: 0 }] } }), { by: 0, unit: 'minutes' })
		assert.deepEqual(run({ cause: cause('long'), ruleset: {} }), { by: 0, unit: 'minutes' })
	})

	test("🚧 S3: the crawl's Rest steps aside while the rules offer one; After a rest answers theirs", () => {
		const r = dungeonCrawlerRegistrations()
		const rest = r.actions.find((x) => x.pipeline === 'core:spec/dungeon-crawler-rest')!
		// The host's fact, by the function's declaration (`unlessRulesOffer`): never two Rests.
		assert.deepEqual(rest.when, { not: { on: 'rules.invokable.core:function/rest@1', truthy: true } })
		assert.equal(r.afterRest.pipeline, 'core:spec/dungeon-crawler-after-rest')
		assert.equal(r.afterRest.trigger.family, 'routine')
		assert.equal((r.afterRest.trigger as any).cadence.options.event, 'core:event/rest-taken@1')
		assert.ok(SDK.eventById('core:event/rest-taken@1'), 'a declared core event (SDK.coreEvents.restTaken)')
		for (const a of r.actions) if (a !== rest) assert.equal(a.when, undefined, a.pipeline)
	})

	test('presets as changes: Minimal, Rule Based and Agentic state only what differs', () => {
		const r = storyRegistrations()
		const p = (slug: string) => corePresets().find((x) => x.slug === slug)!
		const minimal = p('story-minimal')
		assert.deepEqual([...(minimal.registrations?.drop ?? [])].sort(), [r.reckoning.key, r.sweep.key, r.illustrate.key, r.scenes.key, r.sceneSummaries.key].sort())
		assert.deepEqual(minimal.registrations?.change, [
			{ key: r.reply.key, values: { reading: { params: { scene: false } } } },
		])
		// R55: no `applyActionChanges` — Rest follows the reckoning, which Minimal drops.
		assert.equal(minimal.settings, undefined)
		// The reply's own setting the change sets exists on the reply (values land on a node it has).
		const reply = pipelines()(r.reply.pipeline)!
		assert.ok(reply.nodes.some((n: { key: string; definitionId: string }) => n.key === 'reading' && n.definitionId === 'core:task/reply-duties'))
		assert.equal(p('story-living').registrations, undefined)
		assert.equal(p('story-living').default, true)
		const ruleBased = p('story-rule-based')
		assert.equal(ruleBased.registrations, undefined)
		assert.deepEqual(settingValueOf(ruleBased.settings!.rigour), { value: 'scripts', lock: true, askAtStart: false })
		assert.deepEqual(p('chat-agentic').settings, { tools: ['web', 'lore', 'image', 'clock', 'calculator', 'history'] })
		assert.equal(p('chat-basic').settings, undefined)
		assert.deepEqual(genreDefaultsOf(genres().find((g) => g.id === 'core:genre/chat'))!.settings, { tools: [] })
	})

	test('the calls per turn each preset implies are the numbers its card prints', () => {
		const want: Record<string, number> = {
			'story-minimal': 1,
			'story-living': 2,
			'story-rule-based': 2,
			'chat-basic': 1,
			'chat-agentic': 1,
			'guide-default': 1,
			// 🚧 The Lair (D7): the plan, and the keeper after each round — Off on
			// Words only. ⚠ Not counted here: one character turn per AI delver who
			// speaks (each a run of the reply, fired by the turn order).
			'lair-words-only': 1,
			'lair-rules': 2,
			'lair-rules-and-dice': 2,
		}
		for (const [slug, n] of Object.entries(want)) {
			const p = corePresets().find((x) => x.slug === slug)!
			assert.equal(callsPerTurn(effective(p)), n, slug)
			// ⏳ Still stated for the card the app prints; it must agree.
			if (p.callsPerTurn !== undefined) assert.equal(p.callsPerTurn, n, `${slug}: stated`)
		}
	})

	test('one door: every genre default and every preset passes registrationFindings clean', () => {
		const pipeline = pipelines()
		for (const g of genres())
			assert.deepEqual(
				registrationFindings(defaultsOf(g), { pipeline, layer: g.id }).map((f) => f.message),
				[],
				g.id,
			)
		for (const p of corePresets())
			assert.deepEqual(registrationFindings(effective(p), { pipeline, layer: p.slug }).map((f) => f.message), [], p.slug)
	})

	test("the reckoning reads only the session, so an administrator may swap its cadence (R12, R36)", () => {
		const doc = storyReckoningSpec()
		const swapped = register(afterEachTurn(), doc)
		assert.deepEqual(
			registrationFindings([swapped], { pipeline: () => doc }).map((f) => f.message),
			[],
		)
		// A routine on the routine inlet, with its duties as its own owner-reached settings.
		assert.equal(doc.nodes[0]!.definitionId, 'core:inlet/routine')
		const duties = doc.nodes.find((n) => n.key === 'duties')!
		assert.equal(duties.definitionId, 'core:task/reckoning-duties')
		const schema = (getDefinition('core:task/reckoning-duties@1')!.slots as any).params.schema
		assert.deepEqual(Object.keys(schema), ['attributes', 'conditions', 'time', 'placesOnMove', 'timedExpiry'])
		for (const d of Object.values(schema) as any[]) assert.equal(d.reach, 'owner')
	})

	test("🚧 S3: Story's Rest steps aside while the rules offer their own (`rules.invokable`, the host's fact)", async () => {
		const { restFunction, storySession, unlessRulesOffer } = await import('@serene-pub/core-catalog')
		const rest = storyRegistrations().actions.find((r) => r.trigger.family === 'action' && r.trigger.action === 'core:spec/story-rest#rest')!
		assert.ok(rest, "Story's Rest is registered")
		// Named by the function's declaration: the path is derived, never typed.
		const leaf = storySession().rules.invokable(restFunction)
		assert.equal(leaf.path, `rules.invokable.${SDK.rulesInvokableSegment(restFunction.id)}`)
		assert.deepEqual(rest.when, { not: { on: leaf.path, truthy: true } })
		assert.deepEqual(rest.when, unlessRulesOffer(storySession(), restFunction))
		// Holds while the rules use no invokable rest; not while they do.
		assert.equal(SDK.evaluateCondition(rest.when, { rules: { invokable: {} } }), true)
		assert.equal(SDK.evaluateCondition(rest.when, {}), true)
		assert.equal(SDK.evaluateCondition(rest.when, { rules: { invokable: { [SDK.rulesInvokableSegment(restFunction.id)]: true } } }), false)
		// Only Rest: every other Story action is registered as it was, with no `when`.
		for (const r of storyRegistrations().actions) if (r !== rest) assert.equal(r.when, undefined, r.key)
		// A package's id with dots reads as one segment.
		assert.equal(SDK.rulesInvokableSegment('acme.pack:function/nap@1'), 'acme_pack:function/nap@1')
	})

	test('every pipeline a registration names is published, and none names a genre (locks → suits)', () => {
		const published = new Set(CORE_SPECS.map((s) => s.slug))
		for (const g of genres()) for (const r of defaultsOf(g)) assert.ok(published.has(r.pipeline), `${g.id}: ${r.pipeline}`)
		for (const s of CORE_SPECS) assert.equal((s.build() as any).input, undefined, s.slug)
	})
})

describe('the shared vocabulary (A19)', () => {
	test('rulesets.common is core:vocabulary/common@1, and both core rulesets play it', () => {
		assert.equal(rulesets.common.id, COMMON_VOCABULARY_ID)
		assert.deepEqual(Object.keys(rulesets.common.world), ['location', 'time', 'weather'])
		assert.deepEqual(Object.keys(rulesets.common.cast), [
			'health',
			'mood',
			'level',
			'class',
			'currency',
			'things',
			'conditions',
			'relationships',
		])
		assert.deepEqual(Object.keys(rulesets.common.location), ['waysOut', 'notes'])
		assert.equal(rulesets.common.cast.health.id, 'core:slot/hp@1')
		assert.equal(rulesets.common.cast.currency.id, 'core:slot/currency@1')
		// 🚧 All three since 2026-10-22 (M3): Wherewithal, the diceless one, plays it too.
		for (const r of [rulesets.core.freeform, rulesets.core.visItineris, rulesets.core.wherewithal]) {
			assert.equal(SDK.getRuleset(r.id)?.plays?.[0], COMMON_VOCABULARY_ID, r.id)
			assert.equal(r.cast.things, rulesets.common.cast.things, r.id)
		}
		assert.equal(rulesets.core.visItineris.cast.spellPoints.id, 'core:slot/itineris-spell-points@1')
		assert.equal(rulesets.core.wherewithal.cast.nerve.id, 'core:slot/wherewithal-nerve@1')
	})

	test("🚧 the genres' rulesets (M3, 2026-10-22): Story recommends Wherewithal; no genre names a ruleset template", () => {
		const story = genres().find((g) => g.id === 'core:genre/story')!
		assert.deepEqual((story.rulesets as { recommended: readonly string[] }).recommended, [
			'core:ruleset/freeform@1',
			'core:ruleset/vis-itineris@1',
			'core:ruleset/wherewithal@1',
		])
		for (const g of genres()) {
			const rs = (g.rulesets ?? {}) as { only?: string[]; recommended?: string[] }
			for (const id of [...(rs.only ?? []), ...(rs.recommended ?? [])]) {
				assert.equal(SDK.isRulesetTemplateId(id), false, `${g.id} names the template ${id}`)
				assert.ok(SDK.getRuleset(id), `${g.id} names ${id}, which is registered`)
			}
			assert.deepEqual(SDK.genreRulesetFindings(g.id, g), [], g.id)
		}
		// Wherewithal decides by its rules, so every rigour Story offers is played.
		const w = SDK.getRuleset('core:ruleset/wherewithal@1')!
		assert.ok(Object.values(SDK.normaliseRuleset(w).conventions.methods).some((m) => m.kind !== 'none'))
	})

	test('the task machinery is retired', () => {
		for (const name of ['resolveTasks', 'taskDue', 'sweepDue', 'TASK_GROUPS', 'normaliseTaskSettings'])
			assert.equal((SDK as Record<string, unknown>)[name], undefined, name)
		assert.equal(getDefinition('core:task/resolve-tasks@1'), undefined)
		for (const g of genres()) assert.equal((g as { tasks?: unknown }).tasks, undefined, g.id)
	})
})
