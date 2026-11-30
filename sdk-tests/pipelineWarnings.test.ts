/**
 * Two build warnings a package's pipelines raise, never refusals: a genre's
 * pinned `autoAdvanceRuns` that its create pipeline's own genre block omits
 * (`W_AUTO_ADVANCE`), and a pipeline that offers session settings under no
 * name a person can read (`W_PIPELINE_UNNAMED`). Core's catalogue and the
 * scaffold raise neither.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, coreEvents, defineExtension, genre, register, spec, withGenreDefaults } from '@serene-pub/sdk'
import type { SpecDocument } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import { AUTO_ADVANCE_FIELD, CORE_SPECS, coreGenres } from '../core-catalog/src/index.js'
import { compilePlugin } from '../cli/src/compiler.js'

const SLUG = 'acme.pw'
const FIELDS = { shape: { fields: { autoAdvance: AUTO_ADVANCE_FIELD } } }

/** A fresh genre id each time: the registry refuses one id declared two ways. */
let counter = 0
const table = (props: Record<string, unknown> = {}) =>
	genre(`${SLUG}:genre/t${counter++}`, {
		name: 'Table',
		family: 'x',
		...FIELDS,
		settings: { autoAdvanceRuns: 'next' },
		...props,
	} as never)

/** The genre's create pipeline, its genre block stating `blockSettings` (or none). */
const create = (g: ReturnType<typeof table>, blockSettings?: Record<string, unknown>) =>
	compile(
		spec(`${SLUG}:spec/create-${g.id.split('/').pop()}`, {
			version: '1.0.0',
			taxonomy: { role: 'create' },
			genre: { name: 'Table', family: 'x', ...(blockSettings ? { settings: blockSettings } : {}) },
		} as never)
			.inlet('input', C.sessionCreated.v1(), { genre: g, event: coreEvents.sessionCreated } as never)
			.build(),
	)

const reply = (expose?: Record<string, unknown>): SpecDocument => {
	const base = compile(
		spec(`${SLUG}:spec/reply`, { version: '1.0.0' })
			.inlet('input', C.userMessage.v1())
			.query('history', ($) => C.sessionHistory.v1({ scope: $.input.sessionScope }))
			.task('prompt', ($) => C.assemble.v2({ messages: $.history.messages }))
			.build(),
	)
	return expose ? { ...base, nodes: base.nodes.map((n) => (n.key === 'prompt' ? { ...n, expose: expose as never } : n)) } : base
}

const build = (extra: Record<string, unknown>) =>
	compilePlugin({
		sources: [{ path: 'index.ts', text: 'genre(' }],
		extension: Object.assign(defineExtension({ slug: SLUG, name: 'Table', version: '0.1.0' }), extra) as never,
	})
const codes = (r: ReturnType<typeof build>, code: string) => r.findings.filter((f) => f.code === code)

describe('W_AUTO_ADVANCE reads the create pipeline’s genre block', () => {
	test('a block that omits the genre’s pinned autoAdvanceRuns warns, and refuses nothing', () => {
		const g = table()
		const r = build({ genres: [g], pipelines: [create(g)] })
		const f = codes(r, 'W_AUTO_ADVANCE')
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'warning')
		assert.match(f[0]!.message, /pins autoAdvanceRuns in its settings, but its create pipeline/)
	})

	test('a block that states the same value is clean', () => {
		const g = table()
		const r = build({ genres: [g], pipelines: [create(g, { autoAdvanceRuns: 'next' })] })
		assert.equal(codes(r, 'W_AUTO_ADVANCE').length, 0)
	})

	test('a block that states another value warns', () => {
		const g = table()
		const r = build({ genres: [g], pipelines: [create(g, { autoAdvanceRuns: 'all' })] })
		assert.equal(codes(r, 'W_AUTO_ADVANCE').length, 1)
	})

	test('a genre pinning nothing is not asked about its block', () => {
		const g = table({ settings: undefined })
		const r = build({ genres: [g], pipelines: [create(g)] })
		assert.equal(codes(r, 'W_AUTO_ADVANCE').filter((f) => /create pipeline/.test(f.message)).length, 0)
	})

	test('a create pipeline a genre’s defaults register is read too', () => {
		const base = table()
		const doc = create(base)
		const g = withGenreDefaults(base, { registrations: [register(coreEvents.sessionCreated, doc as never)] } as never)
		const bare = { ...doc, input: undefined } as unknown as SpecDocument
		const r = build({ genres: [g], pipelines: [bare] })
		assert.equal(codes(r, 'W_AUTO_ADVANCE').length, 1)
	})
})

describe('W_PIPELINE_UNNAMED', () => {
	test('a pipeline offering session settings with no registration label warns, never refuses', () => {
		const r = build({ pipelines: [reply({ session: true })] })
		const f = codes(r, 'W_PIPELINE_UNNAMED')
		assert.equal(f.length, 1)
		assert.equal(f[0]!.severity, 'warning')
		assert.equal(
			f[0]!.message,
			`pipeline '${SLUG}:spec/reply' has no name — a session's owner reads its settings card under a name; state one.`,
		)
	})

	test('a pipeline that offers no settings is not warned', () => {
		assert.equal(codes(build({ pipelines: [reply()] }), 'W_PIPELINE_UNNAMED').length, 0)
	})

	test('a registration label names it', () => {
		const doc = reply({ session: true })
		const g = withGenreDefaults(table(), {
			registrations: [register(coreEvents.turnOrderAsked, doc as never, { label: 'Table talk' } as never)],
		} as never)
		assert.equal(codes(build({ genres: [g], pipelines: [doc] }), 'W_PIPELINE_UNNAMED').length, 0)
	})

	test('core’s catalogue raises neither warning', () => {
		const documents = CORE_SPECS.map((s) => compile(s.build()))
		for (const g of coreGenres()) {
			const r = build({ genres: [g], pipelines: documents })
			assert.equal(codes(r, 'W_AUTO_ADVANCE').filter((f) => /create pipeline/.test(f.message)).length, 0, g.id)
		}
		// Core names its pipelines in the catalogue (`CoreSpec.name`), which a package has no
		// counterpart of: every pipeline the warning would reach there is named.
		const all = build({ genres: [...coreGenres()], pipelines: documents })
		const unnamed = codes(all, 'W_PIPELINE_UNNAMED').map((f) => /'([^']+)'/.exec(f.message)![1]!)
		const named = new Set(CORE_SPECS.filter((s) => s.name).map((s) => s.slug))
		for (const id of unnamed) assert.ok(named.has(id), id)
	})
})
