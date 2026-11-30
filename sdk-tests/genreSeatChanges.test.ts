/**
 * A genre shape that still carries `turnSeatChanges` builds and loads; `genreWarnings`
 * names the key once (owner CP7 2026-11-20).
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import { genre, genreWarnings } from '@serene-pub/sdk'

const base = (shape: unknown) => ({ name: { en: 'X' }, family: 'test', shape }) as any

const line = (id: string) => `genre '${id}': \`turnSeatChanges\` has no effect and can be removed.`
const naming = (lines: string[]) => lines.filter((l) => l.includes('turnSeatChanges'))

describe('a genre’s shape.turnSeatChanges', () => {
	for (const [label, value] of [
		['true', true],
		['false', false],
		['a string', 'yes'],
	] as const) {
		test(`${label} builds and is warned once`, () => {
			const id = `test.seats:genre/${label.replace(/ /g, '-')}`
			const g = genre(id, base({ turnSeatChanges: value }))
			assert.deepEqual(naming(genreWarnings(g as any)), [line(id)])
		})
	}
	test('a raw declaration carrying the key is warned once', () => {
		const warnings = genreWarnings({ id: 'test.seats:genre/raw', shape: { turnSeatChanges: true } } as any)
		assert.deepEqual(naming(warnings), [line('test.seats:genre/raw')])
	})
	test('a genre without the key has no such warning', () => {
		const g = genre('test.seats:genre/none', base({}))
		assert.deepEqual(naming(genreWarnings(g as any)), [])
	})
})
