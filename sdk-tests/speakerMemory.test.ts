/**
 * 🚧 ★ `speakerMemory` (name provisional): every read that declares
 * `speakerInCast` declares `speakerMemory` right after it, boolean, default on;
 * the two relationship nodes declare it last, with no `speakerInCast`.
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import * as C from '@serene-pub/contracts'

const schemaOf = (name: string) => (C as any)[name]?.descriptor?.slots?.params?.schema ?? {}

const DECLARES: Array<[string, string]> = [
	['earlierScenes', 'core:query/earlier-scenes@1'],
	['historyEntries', 'core:query/history-entries@1'],
	['worldLore', 'core:query/world-lore@1'],
	['characterLore', 'core:query/character-lore@1'],
	['lorebookTriggers', 'core:query/lorebook-triggers@1'],
	['entriesNamed', 'core:query/entries-named@1'],
	['vectorSearch', 'core:query/vector-search@1'],
	['entitySearch', 'core:query/entity-search@1'],
	['entityLink', 'core:query/entity-link@1'],
	['relationshipSearch', 'core:query/relationship-search@1'],
	['lorebookEntries', 'core:query/lorebook-entries@1'],
]

const RELATIONSHIP_NODES: Array<[string, string]> = [
	['relationshipsPerspectives', 'core:query/relationships-perspectives@1'],
	['relationshipsKnown', 'core:query/relationships-known@1'],
]

describe('speakerMemory · declaration', () => {
	for (const [name, id] of DECLARES) {
		test(`${id} declares it, last, right after speakerInCast`, () => {
			assert.equal((C as any)[name].descriptor.id, id)
			const schema = schemaOf(name)
			const f = schema.speakerMemory
			assert.ok(f, 'declared')
			assert.equal(f.type, 'boolean')
			assert.equal(f.default, true)
			assert.deepEqual(f.label, { en: 'Read as the speaker remembers' })
			assert.equal(typeof f.description, 'string')
			assert.ok(f.description.length > 0)
			const keys = Object.keys(schema)
			assert.equal(keys[keys.indexOf('speakerInCast') + 1], 'speakerMemory')
			assert.equal(keys[keys.length - 1], 'speakerMemory')
		})
	}

	for (const [name, id] of RELATIONSHIP_NODES) {
		test(`${id} declares it, last, without speakerInCast`, () => {
			assert.equal((C as any)[name].descriptor.id, id)
			const schema = schemaOf(name)
			const f = schema.speakerMemory
			assert.ok(f, 'declared')
			assert.equal(f.type, 'boolean')
			assert.equal(f.default, true)
			assert.deepEqual(f.label, { en: 'Read as the speaker remembers' })
			assert.equal(typeof f.description, 'string')
			assert.ok(f.description.length > 0)
			const keys = Object.keys(schema)
			assert.equal(keys.includes('speakerInCast'), false)
			assert.equal(keys[keys.length - 1], 'speakerMemory')
		})
	}

	test('no read declares it without speakerInCast (bar the two relationship nodes), and none that declares speakerInCast lacks it', () => {
		const exceptions = new Set(RELATIONSHIP_NODES.map(([name]) => name))
		for (const name of Object.keys(C)) {
			if (exceptions.has(name)) continue
			const keys = Object.keys(schemaOf(name))
			assert.equal(keys.includes('speakerMemory'), keys.includes('speakerInCast'), name)
		}
	})

	test('session-history does not declare it', () => {
		assert.equal(schemaOf('sessionHistory').speakerMemory, undefined)
	})
})
