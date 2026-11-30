/**
 * 🚧 Routine groups (owner RG1, RG2, RG3, RN1; lane rg-1a, 2026-11-20): the
 * declaration, the key a member keeps, the door (`routineGroupFindings`) and
 * the merge (`effectiveRoutineGroups`). A registration with no routine group
 * carries no `group`, and a genre with none carries no `groups`.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
	routineGroup,
	register,
	registrationKeyOf,
	registrationFindings,
	routineGroupFindings,
	effectiveRegistrations,
	effectiveRoutineGroups,
	genre,
	genreDefaultsOf,
	withGenreDefaults,
	coreEvents,
	everyNTurns,
	everyNRounds,
	systemCron,
	timelineCron,
	type RegistrationDecl,
	type RoutineGroupDecl,
	type Finding,
} from '@serene-pub/sdk'
import { coreGenres } from '@serene-pub/core-catalog'
import { onRoutine, onUserMessage } from './registrationFixtures.js'

const scenesPipe = onRoutine('rg1:spec/scenes', ['session'])
const summaryPipe = onRoutine('rg1:spec/summaries', ['session'])
const replyPipe = onUserMessage('rg1:spec/reply', ['speaker'])

const two = everyNRounds({ n: 2 })
const scenes = routineGroup(two, { key: 'scenes' })

const lawsOf = (fs: Finding[]) => fs.map((f) => f.law)
const only = (fs: Finding[], law: string) => fs.filter((f) => f.law === law)

describe('routineGroup() and register(group, …)', () => {
	test('the shape: frozen, stated options only', () => {
		const g = routineGroup(two, {
			key: 'world-turns',
			allowStacking: true,
			caps: { maxRunsInRow: 4 },
			run: 'parallel',
			label: 'World turns',
		})
		assert.ok(Object.isFrozen(g))
		assert.deepEqual(Object.keys(g).sort(), ['allowStacking', 'cadence', 'caps', 'key', 'label', 'run'])
		assert.deepEqual(Object.keys(scenes).sort(), ['cadence', 'key'])
		assert.equal(scenes.cadence, two)
	})

	test('it throws on a non-cadence, a non-object, an unknown option, a bad key', () => {
		assert.throws(() => routineGroup({} as never, { key: 'a' }), /the first argument is a cadence/)
		assert.throws(() => routineGroup(two, null as never), /options are an object/)
		assert.throws(
			() => routineGroup(two, { key: 'a', nope: 1 } as never),
			/'nope' is not a routine group option — one of key, label, when, allowStacking, caps, run/,
		)
		assert.throws(() => routineGroup(two, {} as never), /key is a slug/)
		assert.throws(() => routineGroup(two, { key: 'Bad Key' }), /key is a slug/)
		assert.throws(() => routineGroup(two, { key: 'a--b' }), /key is a slug/)
	})

	test('a member is the cadence registration plus group, with the same key', () => {
		const member = register(scenes, scenesPipe, { order: 3, mode: 'review', minAge: 5 })
		const alone = register(scenes.cadence, scenesPipe, { order: 3, mode: 'review', minAge: 5 })
		assert.equal(member.key, alone.key)
		assert.equal(member.key, registrationKeyOf(scenes, scenesPipe))
		assert.deepEqual(member, { ...alone, group: 'scenes' })
		assert.deepEqual(Object.keys(member).slice(0, 4), ['key', 'trigger', 'pipeline', 'group'])
		assert.equal('group' in alone, false)
		assert.equal('group' in register(two, scenesPipe), false)
	})
})

describe('keys and defaults stay byte-identical', () => {
	test('core genres: keys derive from trigger and pipeline; only Scene keeping (RGN6) carries a group, in Story, the Lair and the crawl', () => {
		const GROUPED = ['core:genre/story', 'core:genre/lair', 'core:genre/dungeon-crawler']
		const MEMBERS = ['every-n-rounds→scene-boundaries', 'every-n-rounds→scene-summaries']
		for (const g of coreGenres()) {
			const d = genreDefaultsOf(g)
			if (!d) continue
			const grouped = GROUPED.includes(g.id)
			if (grouped) assert.deepEqual((d.groups ?? []).map((x) => x.key), ['scene-keeping'], g.id)
			else assert.equal('groups' in d, false, g.id)
			for (const r of d.registrations) {
				assert.equal(r.key, registrationKeyOf(r.trigger, r.pipeline), `${g.id} ${r.key}`)
				if (grouped && MEMBERS.includes(r.key)) assert.equal(r.group, 'scene-keeping', `${g.id} ${r.key}`)
				else assert.equal('group' in r, false, `${g.id} ${r.key}`)
			}
		}
	})

	test('a genre declared without groups has no groups key; with groups it carries them', () => {
		const g = genre('rg1:genre/story', { name: 'Story', family: 'story', events: {} })
		const reg = register(everyNTurns({ n: 5 }), scenesPipe)
		const bare = withGenreDefaults(g, { registrations: [reg] })
		assert.deepEqual(Object.keys(bare.defaults!), ['registrations'])
		assert.equal(JSON.stringify(bare.defaults), JSON.stringify({ registrations: [reg] }))
		const empty = withGenreDefaults(g, { registrations: [reg], groups: [] })
		assert.equal('groups' in empty.defaults!, false)
		const g2 = genre('rg1:genre/story2', { name: 'Story2', family: 'story', events: {} })
		const withGroups = withGenreDefaults(g2, {
			registrations: [register(scenes, scenesPipe)],
			groups: [scenes],
		})
		assert.deepEqual(genreDefaultsOf(withGroups)!.groups, [scenes])
		assert.throws(
			() => withGenreDefaults(g2, { registrations: [], groups: [{} as never] }),
			/groups\[0\]: not a routine group — make each with routineGroup\(cadence, \{ key \}\)/,
		)
		assert.throws(
			() => withGenreDefaults(g2, { registrations: [], groups: 'x' as never }),
			/groups: a list of routine groups/,
		)
	})
})

describe('routineGroupFindings', () => {
	const member = register(scenes, scenesPipe)
	const ctx = { layer: "the genre's defaults" }

	test('null or undefined groups skip the check; an empty list still judges registrations', () => {
		assert.deepEqual(routineGroupFindings([member], null), [])
		assert.deepEqual(routineGroupFindings([member], undefined), [])
		const f = routineGroupFindings([member], [], ctx)
		assert.deepEqual(lawsOf(f), ['routine group unknown'])
		assert.equal(
			f[0]!.message,
			"registration 'every-n-rounds→rg1:scenes' in the genre's defaults is in routine group 'scenes', which is not declared in the genre's defaults",
		)
		assert.equal(
			f[0]!.fix,
			"declare it — routineGroup(cadence, { key: 'scenes' }) — or register the routine on a cadence of its own",
		)
	})

	test('a clean routine group and member give nothing', () => {
		assert.deepEqual(routineGroupFindings([member], [scenes], ctx), [])
	})

	test('not a routine group', () => {
		const f = routineGroupFindings([], [{ key: 'x' } as never, null as never], ctx)
		assert.deepEqual(
			f.map((x) => x.message),
			[
				"routine group 'x' in the genre's defaults is not a routine group",
				"routine group '#2' in the genre's defaults is not a routine group",
			],
		)
		assert.equal(f[0]!.fix, 'make it with routineGroup(cadence, { key })')
		assert.ok(f.every((x) => x.severity === 'error' && x.law === 'routine group'))
	})

	test('key not a slug', () => {
		const f = routineGroupFindings([], [{ key: 'Bad Key', cadence: two }], ctx)
		const k = only(f, 'routine group').filter((x) => /lowercase/.test(x.message))
		assert.equal(k.length, 1)
		assert.equal(k[0]!.message, "routine group 'Bad Key' in the genre's defaults: the key is lowercase letters, digits and dashes")
		assert.equal(k[0]!.fix, "name it like 'scenes' or 'world-turns'")
	})

	test('cadence options and the story clock', () => {
		const badOpts = routineGroup({ id: 'core:cadence/every-n-turns@1', options: { n: 'x' } } as never, { key: 'a' })
		const opts = only(routineGroupFindings([], [badOpts], ctx), 'cadence options')
		assert.ok(opts.length >= 1)
		assert.ok(opts[0]!.message.startsWith("routine group 'a' in the genre's defaults cadence"))
		const story = routineGroup(timelineCron({ every: 1, unit: 'days' }), { key: 'days' })
		const clock = only(routineGroupFindings([], [story], { ...ctx, storyClock: false }), 'cadence clock')
		assert.equal(clock.length, 1)
		assert.equal(
			clock[0]!.message,
			"routine group 'days' in the genre's defaults: needs a story clock, and the session has none",
		)
		assert.equal(clock[0]!.fix, 'attach a lorebook with a calendar, or register on another cadence')
		assert.deepEqual(only(routineGroupFindings([], [story], ctx), 'cadence clock'), [])
	})

	test('run and allowStacking', () => {
		const f = routineGroupFindings(
			[],
			[
				{ key: 'a', cadence: two, run: 'async' as never },
				{ key: 'b', cadence: two, allowStacking: 'yes' as never },
				{ key: 'c', cadence: two, run: 'parallel', allowStacking: false },
			],
			ctx,
		)
		assert.deepEqual(
			only(f, 'routine group').map((x) => x.message),
			[
				"routine group 'a' in the genre's defaults: run is 'sequential' or 'parallel'",
				"routine group 'b' in the genre's defaults: allowStacking is true or false",
			],
		)
		assert.equal(only(f, 'routine group')[0]!.fix, 'leave it out to run its routines one after another')
		assert.equal(only(f, 'routine group')[1]!.fix, 'leave it out for the default (off)')
	})

	test('caps: whole numbers and within the system — the same sentences as a registration', () => {
		const g = routineGroup(two, { key: 'a', caps: { maxRunsInRow: 20, idleTimeoutMinutes: 0 } })
		const f = only(routineGroupFindings([], [g], { ...ctx, caps: { maxRunsInRow: 12 } }), 'registration caps')
		assert.deepEqual(
			f.map((x) => x.message),
			[
				"routine group 'a' in the genre's defaults: caps.idleTimeoutMinutes is a whole number, 1 or more",
				"routine group 'a' in the genre's defaults: caps.maxRunsInRow is 20, above the system's 12",
			],
		)
		const reg = register(systemCron({ every: 1, unit: 'hours' }), scenesPipe, { caps: { maxRunsInRow: 20 } })
		const rf = only(registrationFindings([reg], { caps: { maxRunsInRow: 12 } }), 'registration caps')
		assert.equal(rf[0]!.message.replace(/^registration '[^']*': /, ''), "caps.maxRunsInRow is 20, above the system's 12")
		assert.equal(f.find((x) => /above/.test(x.message))!.fix, rf[0]!.fix)
	})

	test('when: judged, and an event read warns', () => {
		const bad = routineGroup(two, { key: 'a', when: { on: 'x', gt: 'two' } as never })
		const w = only(routineGroupFindings([], [bad], ctx), 'registration when')
		assert.ok(w.length >= 1 && w.every((x) => x.severity === 'error'))
		const ev = routineGroup(two, { key: 'b', when: { on: 'event.asked', truthy: true } as never })
		const e = only(routineGroupFindings([], [ev], ctx), 'registration when').filter((x) => x.severity === 'warning')
		assert.equal(e.length, 1)
		assert.equal(
			e[0]!.message,
			"routine group 'b' in the genre's defaults: a routine group's `when` has no event to read — 'event.…' is the payload of the event an event registration answers",
		)
		assert.equal(e[0]!.fix, 'read a published value instead')
	})

	test('label is judged', () => {
		const g = routineGroup(two, { key: 'a', label: { fr: 'x' } as never })
		const f = only(routineGroupFindings([], [g], ctx), 'registration label')
		assert.equal(f.length >= 1, true)
		assert.equal(f[0]!.severity, 'error')
	})

	test('duplicate keys, once per key', () => {
		const f = only(
			routineGroupFindings([], [scenes, routineGroup(two, { key: 'scenes' }), routineGroup(two, { key: 'scenes' })], ctx),
			'routine group duplicate',
		)
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'error')
		assert.equal(
			f[0]!.message,
			"3 routine groups in the genre's defaults have the key 'scenes' — one key names one routine group",
		)
		assert.equal(f[0]!.fix, 'rename one: routineGroup(cadence, { key })')
	})

	test('group on an event or an action registration', () => {
		const onEvent = { ...register(coreEvents.messageRespond, replyPipe), group: 'scenes' } as RegistrationDecl
		const f = routineGroupFindings([onEvent], [scenes], ctx)
		const m = only(f, 'routine group member')
		assert.equal(m.length, 1)
		assert.equal(
			m[0]!.message,
			"registration 'message-respond→rg1:reply' in the genre's defaults: 'group' is a routine's — this registration is on an event",
		)
		assert.equal(m[0]!.fix, "drop 'group'")
		const onAction = {
			key: 'a#b→a',
			trigger: { family: 'action', action: 'a#b' },
			pipeline: 'a',
			group: 'scenes',
		} as RegistrationDecl
		assert.match(only(routineGroupFindings([onAction], [scenes]), 'routine group member')[0]!.message, /this registration is on an action$/)
	})

	test('a member restating what its routine group owns', () => {
		const m = register(scenes, scenesPipe, {
			when: { on: 'x', truthy: true } as never,
			allowStacking: true,
			caps: { maxRunsInRow: 2 },
		})
		const f = only(routineGroupFindings([m], [scenes], ctx), 'routine group member')
		assert.deepEqual(
			f.map((x) => x.message),
			[
				"registration 'every-n-rounds→rg1:scenes' in the genre's defaults: 'when' belongs to its routine group 'scenes' — a member runs whenever its routine group fires",
				"registration 'every-n-rounds→rg1:scenes' in the genre's defaults: 'allowStacking' belongs to its routine group 'scenes' — the routine group's firing is what waits or stacks",
				"registration 'every-n-rounds→rg1:scenes' in the genre's defaults: 'caps' belongs to its routine group 'scenes' — one run limit counts the whole routine group",
			],
		)
		assert.deepEqual(
			f.map((x) => x.fix),
			[
				'state it on the routine group: routineGroup(cadence, { key, when })',
				'state it on the routine group: routineGroup(cadence, { key, allowStacking })',
				'state it on the routine group: routineGroup(cadence, { key, caps })',
			],
		)
		assert.ok(f.every((x) => x.severity === 'error'))
	})

	test('a member on another cadence than its routine group is not a finding', () => {
		const placed = { ...register(everyNTurns({ n: 5 }), scenesPipe), group: 'scenes' } as RegistrationDecl
		assert.deepEqual(routineGroupFindings([placed], [scenes], ctx), [])
	})

	test('an empty routine group warns', () => {
		const lone = routineGroup(two, { key: 'lonely' })
		const f = routineGroupFindings([member], [scenes, lone], ctx)
		assert.deepEqual(lawsOf(f), ['routine group empty'])
		assert.equal(f[0]!.severity, 'warning')
		assert.equal(f[0]!.message, "routine group 'lonely' in the genre's defaults has no routine — it fires nothing")
		assert.equal(f[0]!.fix, 'register a routine on it — register(group, pipeline) — or leave it out')
	})

	test('registrationFindings of a grouped member gives none of the routine group laws', () => {
		const m = register(scenes, scenesPipe, { mode: 'review' })
		const laws = lawsOf(registrationFindings([m]))
		assert.ok(!laws.some((l) => l.startsWith('routine group')))
		assert.deepEqual(registrationFindings([m]), registrationFindings([register(two, scenesPipe, { mode: 'review' })]))
	})
})

describe('effectiveRoutineGroups', () => {
	const stories: RoutineGroupDecl = routineGroup(everyNTurns({ n: 7 }), { key: 'stories', run: 'sequential' })
	const genreGroups = [stories, scenes]

	test('genre only: by key, sorted, origin genre', () => {
		const e = effectiveRoutineGroups(genreGroups)
		assert.deepEqual(e.map((g) => g.key), ['scenes', 'stories'])
		assert.ok(e.every((g) => g.origin === 'genre' && g.changedBy === undefined))
		assert.deepEqual(effectiveRoutineGroups(undefined), [])
	})

	test('the first of two alike in a layer wins', () => {
		const twin = routineGroup(everyNTurns({ n: 1 }), { key: 'scenes' })
		assert.equal(effectiveRoutineGroups([scenes, twin])[0]!.cadence, two)
	})

	test("a preset's changeGroups replace the stated fields whole, changedBy preset", () => {
		const e = effectiveRoutineGroups(
			[routineGroup(two, { key: 'scenes', caps: { maxRunsInRow: 1, idleTimeoutMinutes: 5 } })],
			{ changeGroups: [{ key: 'scenes', run: 'parallel', caps: { maxRunsInRow: 9 } }] },
		)
		assert.equal(e[0]!.run, 'parallel')
		assert.deepEqual(e[0]!.caps, { maxRunsInRow: 9 })
		assert.equal(e[0]!.cadence, two)
		assert.deepEqual(e[0]!.changedBy, ['preset'])
		assert.equal(e[0]!.origin, 'genre')
	})

	test("a preset's groups replace a genre group of that key, origin preset", () => {
		const mine = routineGroup(everyNTurns({ n: 3 }), { key: 'scenes', allowStacking: true })
		const added = routineGroup(everyNTurns({ n: 4 }), { key: 'alpha' })
		const e = effectiveRoutineGroups(genreGroups, { groups: [mine, added] })
		assert.deepEqual(e.map((g) => g.key), ['alpha', 'scenes', 'stories'])
		const s = e.find((g) => g.key === 'scenes')!
		assert.equal(s.origin, 'preset')
		assert.equal(s.cadence, mine.cadence)
		assert.equal(s.allowStacking, true)
		assert.equal(e.find((g) => g.key === 'alpha')!.origin, 'preset')
	})

	test('session changes apply to groups present; unknown keys are ignored', () => {
		const e = effectiveRoutineGroups(
			genreGroups,
			{ changeGroups: [{ key: 'nope', run: 'parallel' }, { key: 'scenes', run: 'parallel' }] },
			[
				{ key: 'scenes', allowStacking: true },
				{ key: 'missing', allowStacking: true },
			],
		)
		assert.deepEqual(e.map((g) => g.key), ['scenes', 'stories'])
		const s = e[0]!
		assert.equal(s.run, 'parallel')
		assert.equal(s.allowStacking, true)
		assert.deepEqual(s.changedBy, ['preset', 'session'])
		assert.equal(e[1]!.changedBy, undefined)
	})
})

describe('effectiveRegistrations with a group change', () => {
	test('the routine carries group; its key and trigger do not move', () => {
		const reg = register(everyNTurns({ n: 5 }), summaryPipe)
		const e = effectiveRegistrations([reg], { change: [{ key: reg.key, group: 'scenes' }] })
		assert.equal(e[0]!.group, 'scenes')
		assert.equal(e[0]!.key, reg.key)
		assert.deepEqual(e[0]!.trigger, reg.trigger)
		assert.deepEqual(e[0]!.changedBy, ['preset'])
		assert.equal('group' in effectiveRegistrations([reg])[0]!, false)
	})
})
