/**
 * `genreWarnings` on a default registration that reads the round of a channel
 * that is not one of the genre's story channels (CP1, owner 2026-11-20).
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import { genre, genreWarnings, gte, sessionOf } from '@serene-pub/sdk'

const g = genre('test.rounds:genre/two', {
	name: { en: 'X' },
	family: 'test',
	shape: { channels: [{ slug: 'side', lore: 'story' }, 'notes'] },
} as any)

const withWhen = (when: unknown) =>
	({
		id: g.id,
		shape: g.shape,
		defaults: {
			registrations: [{ key: 'tick→p', trigger: { family: 'event', event: 'e' }, pipeline: 'p', when }],
		},
	}) as any

const aboutRounds = (lines: string[]) => lines.filter((l) => l.includes('reads the round of'))

describe('a registration reading session.rounds.<name>', () => {
	const s = sessionOf(g as any)
	test('a story channel warns nothing', () => {
		assert.deepEqual(aboutRounds(genreWarnings(withWhen(gte(s.rounds('side'), 2)))), [])
		assert.deepEqual(aboutRounds(genreWarnings(withWhen(gte(s.rounds('main'), 2)))), [])
	})
	test('a channel that is not a story channel warns once, naming the story channels', () => {
		assert.deepEqual(aboutRounds(genreWarnings(withWhen(gte(s.rounds('elsewhere'), 2)))), [
			`genre '${g.id}': registration 'tick→p' reads the round of 'elsewhere', which is not one of this genre's story channels (main, side) — it reads as absent, so the condition is false. Name a story channel, or declare 'elsewhere' with lore: 'story'.`,
		])
	})
	test('a channel that declares lore never is not a story channel', () => {
		assert.equal(aboutRounds(genreWarnings(withWhen(gte(s.rounds('notes'), 2)))).length, 1)
	})
})
