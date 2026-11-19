/**
 * 🚧 `knownToSpeaker` (kn-2a, 2026-11-16; name provisional): every read that
 * returns lore entries declares the param, default on; the opt-in node it
 * replaced is gone.
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { compile, ok, run, slot, spec } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import { world } from './helpers.js'

const READS: Array<[string, string]> = [
	['worldLore', 'core:query/world-lore@1'],
	['characterLore', 'core:query/character-lore@1'],
	['historyEntries', 'core:query/history-entries@1'],
	['lorebookTriggers', 'core:query/lorebook-triggers@1'],
	['lorebookEntries', 'core:query/lorebook-entries@1'],
	['vectorSearch', 'core:query/vector-search@1'],
	['entitySearch', 'core:query/entity-search@1'],
	['entityLink', 'core:query/entity-link@1'],
	['relationshipSearch', 'core:query/relationship-search@1'],
	['entriesNamed', 'core:query/entries-named@1'],
]

const schemaOf = (name: string) => (C as any)[name].descriptor.slots.params.schema

describe('knownToSpeaker · declaration', () => {
	for (const [name, id] of READS) {
		test(`${id} declares it`, () => {
			assert.equal((C as any)[name].descriptor.id, id)
			const f = schemaOf(name).knownToSpeaker
			assert.ok(f, 'declared')
			assert.equal(f.type, 'boolean')
			assert.equal(f.default, true)
			assert.ok(f.label?.en?.length > 0)
			assert.ok(f.description?.length > 0)
		})
	}

	test('mention-spans does not declare it', () => {
		const s = (C as any).mentionSpans.descriptor.slots?.params?.schema ?? {}
		assert.equal(s.knownToSpeaker, undefined)
	})

	test('unknown-entries is not in the catalogue', () => {
		assert.equal((C as any).unknownEntries, undefined)
		const ids = Object.values(C as any)
			.map((v: any) => v?.descriptor?.id)
			.filter(Boolean)
		assert.ok(!ids.includes('core:query/unknown-entries@1'))
	})
})

describe('knownToSpeaker · switching it off reaches the read', () => {
	const KEY = 'lore'

	/** One world-lore read, its params slot taken from the pipeline's declared defaults. */
	const build = (configure: (b: any) => any, config: Record<string, unknown> = {}) =>
		compile(
			configure(
				spec('test:spec/known-to-speaker', { version: '1.0.0' })
					.inlet('input', C.userMessage.v1())
					.query(KEY, ($: any) =>
						C.worldLore.v1({
							scope: $.input.sessionScope,
							params: slot.params(),
							...config,
						} as any),
					),
			).build(),
		)

	/** What the read's binding receives as `params` when the document runs. */
	const seenParams = async (doc: any) => {
		let seen: any
		// The default preset's `params` rows, projected into `world.authorDefaults` as the host does.
		const authorDefaults: Record<string, Record<string, unknown>> = {}
		for (const p of doc.presets ?? [])
			if (p.default)
				for (const v of p.values ?? []) (authorDefaults[v.nodeKey] ??= {})[v.slot] = v.value
		const receipt: any = await run(doc, {
			world: { ...world, authorDefaults } as any,
			input: { text: 'hi' },
			seed: 'kts',
			triggerSource: 'ui',
			bindings: {
				'core:inlet/user-message@1': async (i: any) => ok(i),
				'core:query/world-lore@1': async (i: any) => {
					seen = i
					return ok({ main: [] })
				},
			},
		})
		assert.equal(receipt.outcome, 'ok')
		return seen
	}

	test('the pipeline default sets it, and the other params keep their defaults', async () => {
		const doc = build((b) => b.defaults((d: any) => d.params(KEY, { knownToSpeaker: false })))
		const seen = await seenParams(doc)
		assert.equal(seen?.params?.knownToSpeaker, false)
		for (const [k, f] of Object.entries(schemaOf('worldLore') as Record<string, any>))
			if (k !== 'knownToSpeaker' && 'default' in f)
				assert.deepEqual(seen.params[k], f.default, k)
	})

	test('with no default it is on', async () => {
		assert.equal((await seenParams(build((b) => b)))?.params?.knownToSpeaker, true)
	})

	test('a top-level knownToSpeaker on the node does nothing', async () => {
		const seen = await seenParams(build((b) => b, { knownToSpeaker: false }))
		assert.equal(seen?.params?.knownToSpeaker, true)
	})
})
