/**
 * `session-history@1`'s `outcomeNumbers`: the in-port a genre wires from its own Show outcomes
 * field, the Lair's wiring of it on every history read, and the build warning for a genre whose
 * `showDice` field has a registered pipeline that reads history unwired.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { compile, coreEvents, declarationFindings, genre, getDefinition, register, spec, withGenreDefaults } from '@serene-pub/sdk'
import type { SpecDocument } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import { CORE_SPECS, SHOW_OUTCOMES_FIELD, coreGenres } from '../core-catalog/src/index.js'

const HISTORY = 'core:query/session-history'

/** Every history read of a document: its node and whether it wires `outcomeNumbers`. */
const readsOf = (d: SpecDocument) =>
	d.nodes
		.filter((n) => n.definitionId === HISTORY)
		.map((n) => ({ key: n.key, wired: Object.prototype.hasOwnProperty.call(n.config ?? {}, 'outcomeNumbers') }))

const OWN_WARNING = (genreId: string, pipelineId: string) =>
	`genre '${genreId}': pipeline '${pipelineId}' reads the session history without wiring outcomeNumbers, so core keeps outcome numbers out of that read's prompt by the field's spelling 'showDice' until 0.7. Wire session-history's outcomeNumbers from the field.`

const ours = (warnings: readonly string[]) => warnings.filter((w) => w.includes('without wiring outcomeNumbers'))

/** A fresh genre id each time: the registry refuses one id declared two ways. */
let counter = 0
const table = (fields: Record<string, unknown>) =>
	genre(`acme.ow:genre/t${counter++}`, { name: 'Table', family: 'x', shape: { fields } } as never)

const reply = (id: string, wired: boolean): SpecDocument =>
	compile(
		spec(id, { version: '1.0.0' })
			.inlet('input', C.userMessage.v1())
			.query('history', ($) =>
				C.sessionHistory.v1({
					scope: $.input.sessionScope,
					...(wired ? { outcomeNumbers: $.input.fields } : {}),
				}),
			)
			.task('prompt', ($) => C.assemble.v2({ messages: $.history.messages }))
			.build(),
	)

/** The genre, with `doc` registered on Message respond. */
const registered = (base: ReturnType<typeof table>, doc: SpecDocument) =>
	withGenreDefaults(base, { registrations: [register(coreEvents.messageRespond, doc as never)] } as never)

describe('session-history@1 outcomeNumbers', () => {
	test('is an in-port of the query', () => {
		const def = getDefinition('core:query/session-history@1')
		assert.ok(def, 'session-history@1 is registered')
		assert.ok('outcomeNumbers' in (def.ports.in ?? {}))
	})
})

describe('the build warning', () => {
	test('fires for a genre with a showDice field whose registered pipeline reads history unwired', () => {
		const doc = reply('acme.ow:spec/unwired', false)
		const g = registered(table({ showDice: SHOW_OUTCOMES_FIELD }), doc)
		const { warnings } = declarationFindings({ ns: 'acme.ow', genres: [g], pipelines: [doc] })
		assert.deepEqual(ours(warnings), [OWN_WARNING(g.id, doc.id)])
	})

	test('is silent when the read wires outcomeNumbers', () => {
		const doc = reply('acme.ow:spec/wired', true)
		const g = registered(table({ showDice: SHOW_OUTCOMES_FIELD }), doc)
		const { warnings } = declarationFindings({ ns: 'acme.ow', genres: [g], pipelines: [doc] })
		assert.deepEqual(ours(warnings), [])
	})

	test('is silent for a genre with no showDice field', () => {
		const doc = reply('acme.ow:spec/other', false)
		const g = registered(table({ rolls: SHOW_OUTCOMES_FIELD }), doc)
		const { warnings } = declarationFindings({ ns: 'acme.ow', genres: [g], pipelines: [doc] })
		assert.deepEqual(ours(warnings), [])
	})

	test('is silent for a registered pipeline this package does not ship', () => {
		const doc = reply('acme.ow:spec/elsewhere', false)
		const g = registered(table({ showDice: SHOW_OUTCOMES_FIELD }), doc)
		const { warnings } = declarationFindings({ ns: 'acme.ow', genres: [g], pipelines: [] })
		assert.deepEqual(ours(warnings), [])
	})

	test('the core catalogue draws none', () => {
		const pipelines = CORE_SPECS.map((s) => compile(s.build()))
		const { warnings } = declarationFindings({ ns: 'core', genres: [...coreGenres()], pipelines })
		assert.deepEqual(ours(warnings), [])
	})
})

describe('who wires it', () => {
	const specsOf = (prefix: RegExp) => CORE_SPECS.filter((s) => prefix.test(s.slug)).map((s) => ({ slug: s.slug, doc: s.build() }))

	test('every history read of every Lair spec wires it', () => {
		const lair = specsOf(/^core:spec\/lair-/)
		const reads = lair.flatMap(({ slug, doc }) => readsOf(doc).map((r) => ({ slug, ...r })))
		assert.ok(reads.length > 0, 'the Lair reads history')
		assert.deepEqual(
			reads.filter((r) => !r.wired).map((r) => `${r.slug}#${r.key}`),
			[],
		)
	})

	test('the other genres’ specs wire none', () => {
		const others = specsOf(/^core:spec\/(story|assistant|guide|dungeon-crawler)-/)
		assert.ok(others.length > 0)
		const wired = others.flatMap(({ slug, doc }) => readsOf(doc).filter((r) => r.wired).map((r) => `${slug}#${r.key}`))
		assert.deepEqual(wired, [])
	})
})
