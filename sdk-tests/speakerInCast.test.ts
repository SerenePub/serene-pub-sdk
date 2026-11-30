/**
 * 🚧 `speakerInCast` (name provisional): `earlier-scenes@1` and every read that
 * carries `knownToSpeaker` declare the param, default on, the same label; only
 * `session-history@1` of the lore reads does not. (wt-1b-fix2: was the first two.)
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

describe('speakerInCast · declaration', () => {
	for (const [name, id] of DECLARES) {
		test(`${id} declares it, right before speakerMemory`, () => {
			assert.equal((C as any)[name].descriptor.id, id)
			const schema = schemaOf(name)
			const f = schema.speakerInCast
			assert.ok(f, 'declared')
			assert.equal(f.type, 'boolean')
			assert.equal(f.default, true)
			assert.deepEqual(f.label, { en: 'Only scenes the speaker was in' })
			assert.equal(typeof f.description, 'string')
			assert.ok(f.description.length > 0)
			const keys = Object.keys(schema)
			// (cm-1-w4: was last; `speakerMemory` follows it)
			assert.equal(keys[keys.length - 2], 'speakerInCast')
		})
	}

	test('every read that carries knownToSpeaker declares speakerInCast right after it', () => {
		for (const [name] of DECLARES) {
			const keys = Object.keys(schemaOf(name))
			if (!keys.includes('knownToSpeaker')) continue
			assert.equal(keys[keys.indexOf('knownToSpeaker') + 1], 'speakerInCast', name)
		}
		// and none carries knownToSpeaker without it
		for (const name of Object.keys(C)) {
			const keys = Object.keys(schemaOf(name))
			if (keys.includes('knownToSpeaker')) assert.ok(keys.includes('speakerInCast'), name)
		}
	})

	test('earlier-scenes keeps share just before it', () => {
		const keys = Object.keys(schemaOf('earlierScenes'))
		// (cm-1-w4: was ['share', 'speakerInCast'])
		assert.deepEqual(keys, ['share', 'speakerInCast', 'speakerMemory'])
	})

	for (const [name, id] of [['sessionHistory', 'core:query/session-history@1']]) {
		test(`${id} does not declare it`, () => {
			assert.equal((C as any)[name].descriptor.id, id)
			assert.equal(schemaOf(name).speakerInCast, undefined)
		})
	}
})
