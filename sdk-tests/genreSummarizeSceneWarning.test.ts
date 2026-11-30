/**
 * `genreWarnings` on a genre that declares `summarize.scene` and registers
 * nothing on the summarize-scene action (CP6, owner 2026-11-20).
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { genreWarnings, type GenreDecl } from '@serene-pub/sdk'
import { coreGenres } from '@serene-pub/core-catalog'

const SPEC = 'acme:spec/summarize-scene'
const warning = (id: string) =>
	`genre '${id}': summarize.scene is read for one more release, then retired — register your pipeline on the summarize-scene action instead.`
const about = (lines: string[]) => lines.filter((l) => l.includes('summarize.scene is read'))

const fixture = (extra: Record<string, unknown>) => ({ id: 'acme:genre/x', ...extra }) as any

describe('summarize.scene warning', () => {
	test('declared, no defaults: warned once, exactly', () => {
		assert.deepEqual(about(genreWarnings(fixture({ summarize: { scene: SPEC } }))), [warning('acme:genre/x')])
	})
	test('declared, a summarize-scene action registration in the defaults: no warning', () => {
		const decl = fixture({
			summarize: { scene: SPEC },
			defaults: {
				registrations: [
					{ key: 'summarize-scene→s', trigger: { family: 'action', action: `${SPEC}#summarize-scene` }, pipeline: SPEC },
				],
			},
		})
		assert.deepEqual(about(genreWarnings(decl)), [])
	})
	test('no summarize declared: no warning', () => {
		assert.deepEqual(about(genreWarnings(fixture({}))), [])
	})
	test('the shipped genres that declare summarize.scene are not warned', () => {
		const declared = (coreGenres() as readonly GenreDecl[]).filter((g) => g.summarize?.scene)
		assert.deepEqual(
			declared.map((g) => g.id).sort(),
			['core:genre/dungeon-crawler', 'core:genre/guide', 'core:genre/lair', 'core:genre/story'],
		)
		for (const g of declared) assert.deepEqual(about(genreWarnings(g)), [], g.id)
	})
})
