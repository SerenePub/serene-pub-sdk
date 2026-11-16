/**
 * 🚧 Entry knowledge (opt-in, 2026-11-15): `core:query/unknown-entries@1`
 * declares its ports, is not optional, and `validate()` warns when its
 * `exclusions` reach no eligibility check.
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { compile, sessionEvents, spec, suppliesOf, use, validate } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'

const LAW = 'entry knowledge 2026-11-15'

describe('unknown entries · declaration', () => {
	test('id, ports, not optional', () => {
		const def = (C.unknownEntries as any).descriptor
		assert.equal(def.id, 'core:query/unknown-entries@1')
		assert.equal(def.optional, undefined)
		const s = suppliesOf(C.unknownEntries)
		assert.ok(s.ports.includes('scope'))
		assert.ok(s.ports.includes('speaker'))
		assert.deepEqual(Object.keys(def.ports.in).sort(), ['scope', 'speaker'])
		assert.deepEqual(Object.keys(def.ports.out).sort(), ['exclusions', 'main'])
	})
})

type Wiring = 'none' | 'direct' | 'list' | 'junction'

const build = (wiring: Wiring) => {
	let b: any = spec('acme.unknown:reply', { version: '1.0.0' })
		.inlet('input', C.userMessage.v1(), {
			genre: use('core:genre/story'),
			event: sessionEvents.messageRespond,
		})
		.query('unknown', ($: any) =>
			C.unknownEntries.v1({ scope: $.input.sessionScope, speaker: $.input.speaker }),
		)
		.query('world', ($: any) => C.worldLore.v1({ scope: $.input.sessionScope }))
	const eligible = ($: any) =>
		C.eligibility.v1({
			candidates: $.world.main,
			...(wiring === 'direct' ? { exclusions: $.unknown.exclusions } : {}),
			...(wiring === 'list' || wiring === 'junction'
				? { exclusions: [$.world.exclusions, $.unknown.exclusions] as any }
				: {}),
		})
	if (wiring === 'junction')
		b = b.junction('retrieval', { on: ($: any) => $.input.characterId }, (j: any) =>
			j.otherwise('on', (x: any) => x.task('eligible', eligible)),
		)
	else b = b.task('eligible', eligible)
	return compile(b.build())
}

const warned = (w: Wiring) => validate(build(w)).filter((f) => f.law === LAW)

describe('unknown entries · the exclusions reach eligibility', () => {
	test('placed and unwired: one warning', () => {
		const w = warned('none')
		assert.equal(w.length, 1)
		assert.equal(w[0]!.severity, 'warning')
		assert.equal(w[0]!.nodeKey, 'unknown')
	})
	test('wired straight into eligibility: none', () => {
		assert.equal(warned('direct').length, 0)
	})
	test('wired as one element of a nested list: none', () => {
		assert.equal(warned('list').length, 0)
	})
	test('eligibility inside a junction branch: none', () => {
		assert.equal(warned('junction').length, 0)
	})
	test('wired into a node that is not eligibility: warning', () => {
		const doc: any = build('none')
		doc.edges.push({
			from: 'unknown',
			fromPort: 'exclusions',
			to: 'world',
			toPort: 'exclusions',
		})
		assert.equal(validate(doc).filter((f) => f.law === LAW).length, 1)
	})
})
