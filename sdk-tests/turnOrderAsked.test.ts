/**
 * programme 2.3, TC1, TC2 (owner 2026-11-18) — the SDK half of the turn-order
 * ask: the `turn-order-asked` event, the event flag `runsOne` (one
 * registration runs, the session's choice else the one marked `default`),
 * `RegistrationDecl.default` and its merge across layers, the door's
 * `registration default` law, the genre warning for defaults that register no
 * turn order, and conformance C41.
 *
 * Nothing here runs a pipeline: these are declarations and the pure merge.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
	CORE_EVENTS,
	allEvents,
	coreEvents,
	defineEvent,
	effectiveRegistrations,
	eventById,
	eventIdOf,
	everyNTurns,
	genre,
	genreWarnings,
	register,
	registrationFindings,
	S,
	getShape,
	sessionEvents,
	withGenreDefaults,
} from '@serene-pub/sdk'
import type { SessionRegistrationRow, TurnOrderAskedPayload } from '@serene-pub/sdk'
import { conform } from '@serene-pub/conformance'
import type { HostUnderTest } from '@serene-pub/conformance'
import * as C from '@serene-pub/contracts'
import {
	CORE_SPECS,
	DUNGEON_CRAWLER_TURN_ORDER_EVENTS,
	TURN_ORDER_BY_GENRE,
	coreAnnouncement,
	coreGenreRegistrations,
	coreGenres,
	roundRobinTurnOrder,
	storyGenre,
	turnOrderSpec,
} from '../core-catalog/src/index.js'
import { onRoutine, onUserMessage } from './registrationFixtures.js'

const A = onUserMessage('tc1a:spec/round-robin', ['speaker'])
const B = onUserMessage('tc1a:spec/by-initiative', ['speaker'])
const Cc = onUserMessage('tc1a:spec/by-hand', ['speaker'])

const regA = register(coreEvents.turnOrderAsked, A, { label: 'Round robin', default: true })
const regB = register(coreEvents.turnOrderAsked, B, { label: 'By initiative' })
const regC = register(coreEvents.turnOrderAsked, Cc, { label: 'By hand', default: true })
const defaultKeys = (list: ReturnType<typeof effectiveRegistrations>) =>
	list.filter((r) => r.default === true).map((r) => r.key)
const ownLaw = (decls: Parameters<typeof registrationFindings>[0]) =>
	registrationFindings(decls).filter((f) => f.law === 'registration default')

describe('the declaration', () => {
	test('turn-order-asked is a declared-root action that runs one registration, and the only such core event', () => {
		const e = coreEvents.turnOrderAsked
		assert.equal(eventIdOf(e), 'core:event/turn-order-asked@1')
		assert.equal(e.name?.en, 'Turn order asked')
		assert.equal(e.runsOne, true)
		assert.equal(e.family, 'action')
		assert.equal(e.declaredRoot, true)
		assert.equal(eventById('core:event/turn-order-asked@1')?.slug, 'turn-order-asked')
		const only = Object.values(CORE_EVENTS).filter((x) => x.runsOne)
		assert.deepEqual(only.map((x) => x.slug), ['turn-order-asked'])
		assert.ok(allEvents().some((x) => x.slug === 'turn-order-asked'))
	})

	test('defineEvent refuses a runsOne that is not true', () => {
		assert.throws(
			() =>
				defineEvent({
					slug: 'tc1a-bad-runs-one',
					version: 1,
					family: 'action',
					affectsUser: false,
					runsOne: false as never,
					description: 'x',
				}),
			/runsOne/,
		)
	})
})

describe('the payload', () => {
	test('turn-order-asked carries core:shape/turn-order-asked@1, a registered shape of its own', () => {
		assert.equal(S.turnOrderAsked, 'core:shape/turn-order-asked@1')
		assert.equal(coreEvents.turnOrderAsked.payload, S.turnOrderAsked)
		assert.equal(getShape(S.turnOrderAsked)?.id, 'core:shape/turn-order-asked@1')
		assert.notEqual(S.turnOrderAsked, S.turnOrderChanged)
	})

	test('the payload names the event that raised the ask as asked, with its cause', () => {
		const p: TurnOrderAskedPayload = {
			sessionId: 3,
			at: 1,
			asked: eventIdOf(coreEvents.messageCreated),
			cause: { kind: 'user', userId: 1 },
		}
		assert.equal(p.asked, 'core:event/message-created@1')
		// @ts-expect-error — the causing event is `asked`, never `event`
		const q: TurnOrderAskedPayload = { sessionId: 3, at: 1, event: 'x' }
		assert.ok(q)
	})
})

describe('register', () => {
	test('keeps default and the label', () => {
		assert.equal(regA.default, true)
		assert.deepEqual(regA.label, 'Round robin')
		assert.equal(regB.default, undefined)
	})
})

describe('the merge: genre, preset, session', () => {
	const genreList = [regA, regB]

	test('a preset change marking B makes B the one default; A loses it and says the preset did', () => {
		const out = effectiveRegistrations(genreList, { change: [{ key: regB.key, default: true }] })
		assert.deepEqual(defaultKeys(out), [regB.key])
		const a = out.find((r) => r.key === regA.key)!
		assert.equal('default' in a, false)
		assert.ok(a.changedBy?.includes('preset'))
	})

	test('a preset registering C as default leaves only C default', () => {
		const out = effectiveRegistrations(genreList, { register: [regC] })
		assert.deepEqual(defaultKeys(out), [regC.key])
	})

	test('a preset that marks nothing leaves A the default', () => {
		const out = effectiveRegistrations(genreList, { change: [{ key: regB.key, label: 'Other' }] })
		assert.deepEqual(defaultKeys(out), [regA.key])
	})

	test('a session row carrying a default registration is alone the default', () => {
		const out = effectiveRegistrations(genreList, null, [{ key: regC.key, registration: regC }])
		assert.deepEqual(defaultKeys(out), [regC.key])
		assert.ok(out.find((r) => r.key === regA.key)?.changedBy?.includes('session'))
	})

	test("a session change row never carries the mark: the session's choice is its own column", () => {
		const row = { key: regB.key, default: true, order: 3 } as SessionRegistrationRow
		const out = effectiveRegistrations(genreList, null, [row])
		assert.deepEqual(defaultKeys(out), [regA.key])
		const b = out.find((r) => r.key === regB.key)!
		assert.equal('default' in b, false)
		assert.equal(b.order, 3)
	})
})

describe('the door: registration default', () => {
	test('none marked warns once', () => {
		const f = ownLaw([regB])
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'warning')
	})

	test('two marked is an error naming both keys', () => {
		const f = ownLaw([regA, regC])
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'error')
		assert.match(f[0]!.message, new RegExp(regA.key))
		assert.match(f[0]!.message, new RegExp(regC.key))
	})

	test('one marked raises nothing', () => {
		assert.deepEqual(ownLaw([regA, regB]), [])
	})

	test('default on an event where every registration runs is an error', () => {
		const f = ownLaw([register(coreEvents.messageRespond, A, { default: true })])
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'error')
	})

	test('default that is not true is an error', () => {
		const f = ownLaw([register(coreEvents.turnOrderAsked, A, { default: 'yes' as never })])
		assert.ok(f.some((x) => x.severity === 'error' && /true or left out/.test(x.message)))
	})
})

describe('the genre warning', () => {
	test('defaults without a turn order warn once; with one, none; without defaults, none', () => {
		const base = { name: 'Story', family: 'story' as const, events: { [sessionEvents.messageRespond]: { required: true } } }
		const bare = withGenreDefaults(genre('tc1a:genre/bare', base), {
			registrations: [register(coreEvents.messageRespond, A)],
		})
		const asked = withGenreDefaults(genre('tc1a:genre/asked', base), { registrations: [regA] })
		const plain = genre('tc1a:genre/plain', base)
		const mine = (g: Parameters<typeof genreWarnings>[0]) => genreWarnings(g).filter((w) => /turn-order-asked/.test(w))
		assert.equal(mine(bare).length, 1)
		assert.doesNotMatch(mine(bare)[0]!, /template/)
		assert.deepEqual(mine(asked), [])
		assert.deepEqual(mine(plain), [])
	})
})

describe('C41', () => {
	const g = (id: string, registrations: unknown[]) =>
		withGenreDefaults(
			genre(id, { name: 'Story', family: 'story', events: { [sessionEvents.messageRespond]: { required: true } } }),
			{ registrations: registrations as never },
		)
	const hostOf = (genres: unknown[], presets: unknown[]) =>
		({ name: 'c41', shipped: () => ({ genres, presets }) }) as unknown as HostUnderTest
	const run = async (host: HostUnderTest) => (await conform(host, {} as never, { only: ['C41'] }))[0]!

	test('core’s catalogue passes', async () => {
		const { document } = coreAnnouncement()
		const r = await run(hostOf(document.genres as never, document.presets as never))
		assert.equal(r.pass, true, r.error)
		assert.equal(r.skipped, undefined)
	})

	test('a catalogue marking one default passes; a no-catalogue host skips', async () => {
		const good = g('tc1a:genre/c41-good', [regA, regB])
		const r = await run(hostOf([good], [{ slug: 'p', genre: good.id, registrations: { change: [{ key: regB.key, default: true }] } }]))
		assert.equal(r.pass, true, r.error)
		assert.equal(r.skipped, undefined)
		const none = await run({ name: 'c41' } as unknown as HostUnderTest)
		assert.equal(none.pass, true)
		assert.match(none.skipped!.join(' '), /shipped\(\)/)
	})

	test('a preset whose registrations mark two defaults fails naming both keys', async () => {
		const bare = g('tc1a:genre/c41-bad', [regB])
		const r = await run(
			hostOf([bare], [{ slug: 'two', genre: bare.id, registrations: { register: [regA, regC] } }]),
		)
		assert.equal(r.pass, false)
		assert.match(r.error!, new RegExp(regA.key))
		assert.match(r.error!, new RegExp(regC.key))
	})
})

describe('a registration on an event reads the event: `event` in `when`', () => {
	const causes = [eventIdOf(coreEvents.messageCompleted), eventIdOf(coreEvents.messageEdited)]
	const law = (decls: Parameters<typeof registrationFindings>[0]) =>
		registrationFindings(decls).filter((f) => f.law === 'registration when')

	test('an event registration may read event.asked: the door judges it clean', () => {
		const r = register(coreEvents.turnOrderAsked, A, { when: { on: 'event.asked', in: causes }, default: true })
		assert.deepEqual(law([r]), [])
	})

	test("an action's or routine's `when` that reads `event.…` warns: there is no event to read", () => {
		const routine = register(everyNTurns({ n: 2 }), onRoutine('tc1d:spec/cadence', []), {
			when: { on: 'event.asked', equals: 'x' },
		})
		const f = law([routine])
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'warning')
		assert.match(f[0]!.message, /an action's or routine's `when` has no event to read/)
		// A published value is read by any family.
		assert.deepEqual(law([register(everyNTurns({ n: 2 }), onRoutine('tc1d:spec/cadence', []), { when: { on: 'state.world.x', equals: 1 } })]), [])
	})
})

describe('two writers of one order', () => {
	const asked = eventIdOf(coreEvents.turnOrderAsked)
	const perEvent = roundRobinTurnOrder(storyGenre, { id: 'tc1d:spec/per-event-order' })
	const option = roundRobinTurnOrder(storyGenre, { id: 'tc1d:spec/option-order' })
	const docs = new Map([perEvent, option].map((d) => [d.id, d]))
	const findings = (decls: Parameters<typeof registrationFindings>[0]) =>
		registrationFindings(decls, { pipeline: (id) => docs.get(id) }).filter((f) => f.law === 'registration turn order')
	const onOption = register(coreEvents.turnOrderAsked, option, { default: true })
	const onEvent = register(coreEvents.messageCompleted, perEvent)

	test('options on Turn order asked plus a per-event turn-order registration warn, naming the event', () => {
		const f = findings([onOption, onEvent])
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'warning')
		assert.match(f[0]!.message, /message-completed/)
		assert.match(f[0]!.message, /two writers of one order/)
	})

	test('options alone, or a per-event registration alone, draw none', () => {
		assert.deepEqual(findings([onOption]), [])
		assert.deepEqual(findings([onEvent]), [])
	})

	test('the five shipped genres draw neither warning nor the registers-nothing one', () => {
		const regs = coreGenreRegistrations()
		const pipeline = (id: string) => CORE_SPECS.find((s) => s.slug === id)?.build()
		for (const g of coreGenres()) {
			assert.equal(
				registrationFindings(regs[g.id]!, { pipeline }).filter((f) => f.law === 'registration turn order').length,
				0,
				g.id,
			)
			assert.deepEqual(genreWarnings(g).filter((w) => /turn-order-asked|Turn order asked|two writers/.test(w)), [], g.id)
			assert.ok(
				regs[g.id]!.some((r) => r.trigger.family === 'event' && r.trigger.event === asked),
				`${g.id} registers an option on Turn order asked`,
			)
		}
	})
})

describe('core’s turn order options', () => {
	const handle = (g: { id: string }) => TURN_ORDER_BY_GENRE.find((t) => t.genre.id === g.id)!
	const causes = (g: { id: string }) => (handle(g).options[0]!.when as unknown as { in: string[] }).in
	const byGenre = [
		{ id: 'core:genre/story', labels: ['Round robin', 'Round robin by user', 'Random', 'Narrator replies', 'Model decides who speaks'], defaultSpec: 'core:spec/story-turn-order', causes: 9 },
		{ id: 'core:genre/chat', labels: ['Round robin'], defaultSpec: 'core:spec/assistant-turn-order', causes: 9 },
		{ id: 'core:genre/guide', labels: ['Round robin'], defaultSpec: 'core:spec/guide-turn-order', causes: 9 },
		{ id: 'core:genre/lair', labels: ['Narrator replies'], defaultSpec: 'core:spec/lair-turn-order', causes: 4 },
		{ id: 'core:genre/dungeon-crawler', labels: ['Round by round'], defaultSpec: 'core:spec/dungeon-crawler-turn-order', causes: 6 },
	]

	for (const row of byGenre)
		test(`${row.id}: its options, one default (the old spec id), and its causes in \`when\``, () => {
			const h = handle(row)
			assert.deepEqual(h.options.map((o) => o.label), row.labels)
			assert.deepEqual(h.options.filter((o) => o.default).map((o) => o.spec), [row.defaultSpec])
			assert.equal(h.options[0]!.default, true)
			assert.equal(h.spec, row.defaultSpec)
			assert.equal(h.build(), h.options[0]!.build())
			for (const o of h.options) {
				assert.deepEqual(o.when, { on: 'event.asked', in: causes(row) }, o.spec)
				assert.equal(causes(row).length, row.causes)
				assert.equal(new Set(causes(row)).size, row.causes)
			}
			const regs = coreGenreRegistrations()[row.id]!.filter(
				(r) => r.trigger.family === 'event' && r.trigger.event === eventIdOf(coreEvents.turnOrderAsked),
			)
			assert.deepEqual(regs.map((r) => r.pipeline), h.options.map((o) => o.spec))
			assert.deepEqual(regs.map((r) => r.label), row.labels)
			assert.deepEqual(regs.map((r) => r.default === true), h.options.map((_, i) => i === 0))
			for (const r of regs) assert.deepEqual(r.when, { on: 'event.asked', in: causes(row) })
		})

	test('the Lair’s four and the Dungeon Crawler’s six causes are the ones named', () => {
		assert.deepEqual(causes({ id: 'core:genre/lair' }), [
			'core:event/message-completed@1',
			'core:event/message-deleted@1',
			'core:event/message-hidden@1',
			'core:event/session-branched@1',
		])
		assert.deepEqual(causes({ id: 'core:genre/dungeon-crawler' }), [...DUNGEON_CRAWLER_TURN_ORDER_EVENTS])
	})

	test('every option is published, under its own id', () => {
		for (const h of TURN_ORDER_BY_GENRE)
			for (const o of h.options) assert.equal(CORE_SPECS.filter((s) => s.slug === o.spec).length, 1, o.spec)
	})

	test('the model option’s strategy node is the turn-advise oracle with its three slots', () => {
		const o = handle({ id: 'core:genre/story' }).options.find((x) => x.strategy === C.turnAdvise.id)!
		const advise = o.build().nodes.find((n) => n.key === 'advise')!
		assert.equal(advise.definitionId, 'core:oracle/turn-advise')
		assert.deepEqual(advise.expose, { session: true })
		const config = advise.config as Record<string, { __ref?: string; slot?: string }>
		for (const slot of ['connection', 'sampling', 'prompts'])
			assert.deepEqual([config[slot]?.__ref, config[slot]?.slot], ['slot', slot])
	})

	test('every option document keeps its node keys: event, [showOutcomes], history, pool, mentioned, strategy or advise, [voices, unprompted], write', () => {
		const spine = (doc: { nodes: Array<{ key: string }> }) => doc.nodes.map((n) => n.key).filter((k) => !k.includes('.'))
		for (const h of TURN_ORDER_BY_GENRE)
			for (const o of h.options) {
				const key = o.strategy === C.turnAdvise.id ? 'advise' : 'strategy'
				const story = h.genre.id === 'core:genre/story'
				// 🚧 cpl-H2 (2026-11-21): the Lair's history read wires `outcomeNumbers` from its Show outcomes field.
				const lair = h.genre.id === 'core:genre/lair'
				assert.deepEqual(
					spine(o.build()),
					['event', ...(lair ? ['showOutcomes'] : []), 'history', 'pool', 'mentioned', key,...(story ? ['voices', 'unprompted'] : []), 'write'],
					o.spec,
				)
				assert.equal(o.build().nodes.some((n) => n.key.startsWith('seats.')), story, o.spec)
			}
	})

	test('turnOrderSpec takes no swaps, advise or events', () => {
		const base = { id: 'tc1d:spec/refuses', genre: storyGenre, strategy: C.turnRoundRobin }
		// @ts-expect-error — an option's causes are its registration's `when`
		turnOrderSpec({ ...base, events: [] })
		// @ts-expect-error — a strategy is pinned per option, never swapped in
		turnOrderSpec({ ...base, swaps: [C.turnRandom] })
		// @ts-expect-error — a model strategy is the pin of the model option
		turnOrderSpec({ ...base, advise: C.turnAdvise })
	})
})
