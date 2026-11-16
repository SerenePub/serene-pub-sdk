/**
 * 🚧 Firsthand (opt-in, 2026-11-15): `core:query/session-history@1` and
 * `core:query/earlier-scenes@1` and `core:query/history-entries@1` declare
 * `firsthandFor` and `firsthandBy` as in-ports (never parameters), and
 * `validate()` warns when a document wires `firsthandFor` on one of the three
 * node types and on none of another it holds.
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { compile, sessionEvents, spec, suppliesOf, use, validate } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'

const LAW = 'firsthand 2026-11-15'

describe('firsthand · declarations', () => {
	for (const [name, def] of [
		['session-history', C.sessionHistory],
		['earlier-scenes', C.earlierScenes],
		['history-entries', C.historyEntries],
	] as const) {
		test(`${name} declares firsthandFor and firsthandBy as in-ports, not params`, () => {
			const s = suppliesOf(def)
			assert.ok(s.ports.includes('firsthandFor'))
			assert.ok(s.ports.includes('firsthandBy'))
			const params = (def.v1 as unknown as { slots?: { params?: { schema?: object } } }).slots?.params?.schema
			const keys = Object.keys(params ?? (def as any).slots?.params?.schema ?? {})
			assert.equal(keys.includes('firsthandFor'), false)
			assert.equal(keys.includes('firsthandBy'), false)
		})
	}
})

type Wire = { history?: boolean; scenes?: boolean; entries?: boolean }
type Has = { history: boolean; scenes: boolean; entries?: boolean }

const build = (has: Has, wire: Wire) => {
	let b: any = spec('acme.firsthand:reply', { version: '1.0.0' }).inlet('input', C.userMessage.v1(), {
		genre: use('core:genre/story'),
		event: sessionEvents.messageRespond,
	})
	if (has.history)
		b = b.query('history', ($: any) =>
			C.sessionHistory.v1({
				scope: $.input.sessionScope,
				...(wire.history ? { firsthandFor: $.input.characterId } : {}),
			}),
		)
	if (has.scenes)
		b = b.query('scenes', ($: any) =>
			C.earlierScenes.v1({
				scope: $.input.sessionScope,
				...(wire.scenes ? { firsthandFor: $.input.characterId } : {}),
			}),
		)
	if (has.entries)
		b = b.query('entries', ($: any) =>
			C.historyEntries.v1({
				scope: $.input.sessionScope,
				...(wire.entries ? { firsthandFor: $.input.characterId } : {}),
			}),
		)
	if (has.entries && wire.entries)
		b = b.task('eligible', ($: any) =>
			C.eligibility.v1({ candidates: $.entries.main, exclusions: [$.entries.exclusions] as any }),
		)
	return compile(b.build())
}

const warned = (has: Has, wire: Wire) =>
	validate(build(has, wire))
		.filter((f) => f.law === LAW)
		.map((f) => ({ key: f.nodeKey, severity: f.severity, message: f.message, fix: f.fix }))

const both: Has = { history: true, scenes: true }

describe('firsthand · the two reads agree', () => {
	test('history filtered, summaries not: warns on the earlier scenes node', () => {
		const w = warned(both, { history: true })
		assert.equal(w.length, 1)
		assert.equal(w[0]!.key, 'scenes')
		assert.equal(w[0]!.severity, 'warning')
		assert.equal(
			w[0]!.message,
			"'scenes' reads every earlier scene's summary, while the session history beside it leaves out what the speaker was not there for",
		)
		assert.equal(
			w[0]!.fix,
			"wire firsthandFor (and firsthandBy, if the history names one) on 'scenes' as on the history",
		)
	})

	test('summaries filtered, history not: warns on the session history node', () => {
		const w = warned(both, { scenes: true })
		assert.equal(w.length, 1)
		assert.equal(w[0]!.key, 'history')
		assert.equal(
			w[0]!.message,
			"'history' reads every message, while the earlier scenes beside it leave out what the speaker was not there for",
		)
		assert.equal(
			w[0]!.fix,
			"wire firsthandFor (and firsthandBy, if the earlier scenes name one) on 'history' as on the earlier scenes",
		)
	})

	test('no warning when both are fed, or neither is', () => {
		assert.deepEqual(warned(both, { history: true, scenes: true }), [])
		assert.deepEqual(warned(both, {}), [])
	})

	test('no warning when the document holds only one of the two node types', () => {
		assert.deepEqual(warned({ history: true, scenes: false }, { history: true }), [])
		assert.deepEqual(warned({ history: false, scenes: true }, { scenes: true }), [])
	})
})

describe('firsthand · the third read, history entries', () => {
	const hAndE: Has = { history: true, scenes: false, entries: true }

	test('entries filtered, history not: warns on the session history node', () => {
		const w = warned(hAndE, { entries: true })
		assert.equal(w.length, 1)
		assert.equal(w[0]!.key, 'history')
		assert.equal(
			w[0]!.message,
			"'history' reads every message, while the history entries beside it leave out what the speaker was not there for",
		)
		assert.equal(
			w[0]!.fix,
			"wire firsthandFor (and firsthandBy, if the history entries name one) on 'history' as on the history entries",
		)
	})

	test('history filtered, entries not: warns on the history entries node', () => {
		const w = warned(hAndE, { history: true })
		assert.equal(w.length, 1)
		assert.equal(w[0]!.key, 'entries')
		assert.equal(
			w[0]!.message,
			"'entries' reads every history entry, while the session history beside it leaves out what the speaker was not there for",
		)
		assert.equal(
			w[0]!.fix,
			"wire firsthandFor (and firsthandBy, if the history names one) on 'entries' as on the history",
		)
	})

	test('all three fed: no finding; none fed: no finding', () => {
		const all: Has = { history: true, scenes: true, entries: true }
		assert.deepEqual(warned(all, { history: true, scenes: true, entries: true }), [])
		assert.deepEqual(warned(all, {}), [])
	})
})

describe('firsthand · an entries filter that reaches no eligibility check', () => {
	const entriesOnly = (wired: boolean, eligible: boolean) => {
		let b: any = spec('acme.firsthand:entries', { version: '1.0.0' }).inlet('input', C.userMessage.v1(), {
			genre: use('core:genre/story'),
			event: sessionEvents.messageRespond,
		})
		b = b.query('entries', ($: any) =>
			C.historyEntries.v1({
				scope: $.input.sessionScope,
				...(wired ? { firsthandFor: $.input.characterId } : {}),
			}),
		)
		if (eligible)
			b = b.task('eligible', ($: any) =>
				C.eligibility.v1({ candidates: $.entries.main, exclusions: [$.entries.exclusions] as any }),
			)
		return validate(compile(b.build()))
			.filter((f) => f.law === LAW)
			.map((f) => ({ key: f.nodeKey, severity: f.severity, message: f.message, fix: f.fix }))
	}

	test('wired firsthandFor, no eligibility check: warns', () => {
		const w = entriesOnly(true, false)
		assert.equal(w.length, 1)
		assert.equal(w[0]!.key, 'entries')
		assert.equal(w[0]!.severity, 'warning')
		assert.equal(
			w[0]!.message,
			"'entries' leaves out the history entries the speaker was not there for, but its exclusions reach no eligibility check, so nothing is left out",
		)
		assert.equal(
			w[0]!.fix,
			"wire $.entries.exclusions into the eligibility check's exclusions, beside the lore reads'",
		)
	})

	test('exclusions wired into an eligibility check: no finding', () => {
		assert.deepEqual(entriesOnly(true, true), [])
	})

	test('firsthandFor not wired: no finding', () => {
		assert.deepEqual(entriesOnly(false, false), [])
	})
})
