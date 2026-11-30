/**
 * `SessionShape.provisos`: which of a genre's own fields carries each rule core enforces —
 * refused at `genre()`, read with `provisoFieldOf`, warned by `genreWarnings` (cpl-H1).
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import { declarationFindings, genre, genreWarnings, presetProvisoWarnings, provisoFieldOf } from '@serene-pub/sdk'
import {
	corePresets,
	chatGenre,
	dungeonCrawlerGenre,
	guideGenre,
	lairGenre,
	storyGenre,
} from '@serene-pub/core-catalog'

let n = 0
const make = (shape: unknown, settings?: unknown) => {
	const id = `test.provisos:genre/g${++n}`
	return { id, build: () => genre(id, { name: { en: 'X' }, family: 'test', shape, ...(settings ? { settings } : {}) } as any) }
}
const refused = (shape: unknown, settings: unknown, pattern: RegExp) =>
	assert.throws(() => make(shape, settings).build(), pattern)

const LEVELS = [{ key: 'as-ruled' }, { key: 'no-edits' }, { key: 'all-own' }, { key: 'all-any' }]
const levelField = { type: 'enum', label: { en: 'L' }, members: LEVELS, default: 'as-ruled' }
const boolField = { type: 'boolean', label: { en: 'B' }, default: false }
const listField = { type: 'string[]', label: { en: 'T' }, of: ['web'], default: [] }

describe('provisos refused at genre()', () => {
	test('1 not a plain object', () => {
		refused({ provisos: 'keepEveryTurn' }, undefined, /provisos is \{ turnKeeping\?, sheetLatitude\?: \{ owner\?, player\? \}, itemMoveLatitude\?: \{ owner\?, player\? \}, toolKinds\? \} — each names one of this genre's fields or settings/)
		refused({ provisos: ['a'] }, undefined, /provisos is \{ turnKeeping\?/)
		refused({ provisos: null }, undefined, /provisos is \{ turnKeeping\?/)
	})
	test('2 unknown proviso', () => {
		refused({ provisos: { honor: 'x' } }, undefined, /provisos\.honor: not a proviso core enforces — one of turnKeeping, sheetLatitude, itemMoveLatitude, toolKinds/)
	})
	test('3 sided proviso not { owner?, player? }, or a stray side', () => {
		refused({ provisos: { sheetLatitude: 'x' } }, undefined, /provisos\.sheetLatitude: \{ owner\?, player\? \} — each names one of this genre's fields or settings/)
		refused({ provisos: { itemMoveLatitude: { gm: 'x' } } }, undefined, /provisos\.itemMoveLatitude\.gm: not a side — owner or player/)
	})
	test('4 value not a non-empty string', () => {
		refused({ provisos: { turnKeeping: '' } }, undefined, /provisos\.turnKeeping: the key of one of this genre's fields or settings, as a string/)
		refused({ provisos: { sheetLatitude: { owner: 3 } } }, undefined, /provisos\.sheetLatitude\.owner: the key of one of this genre's fields or settings, as a string/)
	})
	test('5 key in neither fields nor settings', () => {
		refused({ provisos: { toolKinds: 'tools' } }, undefined, /provisos\.toolKinds: names 'tools', which is neither one of this genre's fields \(shape\.fields\) nor one of its settings — declare the field, or pin the value in settings/)
	})
	test('6 field of the wrong kind', () => {
		refused({ fields: { k: listField }, provisos: { turnKeeping: 'k' } }, undefined, /provisos\.turnKeeping: names the field 'k', which is a string\[\] field — turnKeeping needs a boolean field/)
		refused({ fields: { k: boolField }, provisos: { sheetLatitude: { owner: 'k' } } }, undefined, /provisos\.sheetLatitude\.owner: names the field 'k', which is a boolean field — sheetLatitude needs an enum field of as-ruled, no-edits, all-own, all-any/)
		refused({ fields: { k: boolField }, provisos: { itemMoveLatitude: { player: 'k' } } }, undefined, /itemMoveLatitude needs an enum field of follow-sheet, no-moves, own-items, any-items/)
		refused({ fields: { k: boolField }, provisos: { toolKinds: 'k' } }, undefined, /toolKinds needs a string\[\] field/)
	})
	test('6 an enum offering a value outside the levels', () => {
		const k = { type: 'enum', label: { en: 'L' }, of: ['as-ruled', 'sometimes'], default: 'as-ruled' }
		refused({ fields: { k }, provisos: { sheetLatitude: { player: 'k' } } }, undefined, /provisos\.sheetLatitude\.player: the field 'k' offers 'sometimes', which is not one of as-ruled, no-edits, all-own, all-any/)
		const m = { type: 'enum', label: { en: 'L' }, members: [{ key: 'follow-sheet' }, { key: 'wild' }], default: 'follow-sheet' }
		refused({ fields: { m }, provisos: { itemMoveLatitude: { owner: 'm' } } }, undefined, /the field 'm' offers 'wild', which is not one of follow-sheet, no-moves, own-items, any-items/)
	})
	test('7 a pinned setting of the wrong value', () => {
		refused({ provisos: { turnKeeping: 'k' } }, { k: 'yes' }, /provisos\.turnKeeping: names the setting 'k', pinned to "yes" — turnKeeping needs a boolean/)
		refused({ provisos: { sheetLatitude: { owner: 'k' } } }, { k: 'everything' }, /provisos\.sheetLatitude\.owner: names the setting 'k', pinned to "everything" — sheetLatitude needs one of as-ruled, no-edits, all-own, all-any/)
		refused({ provisos: { toolKinds: 'k' } }, { k: [1] }, /names the setting 'k', pinned to \[1\] — toolKinds needs a list of strings/)
	})
	test('the error is prefixed with the genre id and faults are joined by newline', () => {
		const g = make({ provisos: { a: 'x', b: 'y' } })
		assert.throws(g.build, (e: Error) => e.message.startsWith(`${g.id}: provisos.a:`) && e.message.includes('\nprovisos.b:'))
	})
})

describe('provisos accepted', () => {
	test('a boolean field under another key names turnKeeping', () => {
		const g = make({ fields: { hardcore: boolField }, provisos: { turnKeeping: 'hardcore' } }).build()
		assert.equal(provisoFieldOf(g, 'turnKeeping'), 'hardcore')
		assert.deepEqual((g.shape as any).provisos, { turnKeeping: 'hardcore' })
	})
	test('a pinned level names sheetLatitude.owner', () => {
		const g = make({ provisos: { sheetLatitude: { owner: 'strictness' } } }, { strictness: 'all-any' }).build()
		assert.equal(provisoFieldOf(g, 'sheetLatitude', 'owner'), 'strictness')
	})
	test('a pinned wrapped level is accepted', () => {
		make({ provisos: { sheetLatitude: { owner: 'strictness' } } }, { strictness: { value: 'no-edits', lock: true } }).build()
	})
})

describe('provisoFieldOf', () => {
	const declared = { shape: { provisos: { turnKeeping: 'a', sheetLatitude: { owner: 'b' } }, fields: { keepEveryTurn: boolField } } }
	test('declared: the named key', () => {
		assert.equal(provisoFieldOf(declared, 'turnKeeping'), 'a')
		assert.equal(provisoFieldOf(declared, 'sheetLatitude', 'owner'), 'b')
	})
	test('declared but unnamed: null, with no fallback to the core spelling', () => {
		assert.equal(provisoFieldOf(declared, 'toolKinds'), null)
		assert.equal(provisoFieldOf(declared, 'sheetLatitude', 'player'), null)
		assert.equal(provisoFieldOf({ shape: { provisos: {}, fields: { keepEveryTurn: boolField } } }, 'turnKeeping'), null)
	})
	test('absent: the core spelling when it is a field', () => {
		const g = { shape: { fields: { keepEveryTurn: boolField, playerItemMoves: levelField, tools: listField } } }
		assert.equal(provisoFieldOf(g, 'turnKeeping'), 'keepEveryTurn')
		assert.equal(provisoFieldOf(g, 'itemMoveLatitude', 'player'), 'playerItemMoves')
		assert.equal(provisoFieldOf(g, 'toolKinds'), 'tools')
	})
	test('absent: the core spelling when it is a setting', () => {
		const g = { shape: {}, settings: { ownerSheetLatitude: 'all-any', ownerItemMoves: 'any-items' } }
		assert.equal(provisoFieldOf(g, 'sheetLatitude', 'owner'), 'ownerSheetLatitude')
		assert.equal(provisoFieldOf(g, 'itemMoveLatitude', 'owner'), 'ownerItemMoves')
	})
	test('absent: the core spelling even where the genre holds no such key (the cascade decides)', () => {
		assert.equal(provisoFieldOf({ shape: { fields: {} } }, 'turnKeeping'), 'keepEveryTurn')
		assert.equal(provisoFieldOf({ shape: { fields: { ownerSheetLatitude: levelField } } }, 'sheetLatitude', 'player'), 'playerSheetLatitude')
		assert.equal(provisoFieldOf(null, 'toolKinds'), 'tools')
		assert.equal(provisoFieldOf(undefined, 'toolKinds'), 'tools')
		assert.equal(provisoFieldOf({}, 'toolKinds'), 'tools')
	})
	test('side missing: null, declared or not', () => {
		assert.equal(provisoFieldOf(declared, 'sheetLatitude'), null)
		assert.equal(provisoFieldOf({ shape: { fields: { ownerSheetLatitude: levelField } } }, 'sheetLatitude'), null)
		assert.equal(provisoFieldOf({ shape: { fields: { ownerItemMoves: levelField } } }, 'itemMoveLatitude'), null)
	})
})

describe('proviso warnings', () => {
	const about = (lines: string[]) => lines.filter((l) => l.includes('is spelled like a rule core enforces'))
	test('provisos absent and a core spelling present', () => {
		assert.deepEqual(about(genreWarnings({ id: 'acme:genre/x', shape: { fields: { keepEveryTurn: boolField } } } as any)), [
			"genre 'acme:genre/x': 'keepEveryTurn' is spelled like a rule core enforces (Keep every turn), and provisos names no field for it — core reads it by that spelling for now. Name it: provisos: { turnKeeping: 'keepEveryTurn' }.",
		])
	})
	test('provisos absent, a sided spelling in settings', () => {
		assert.deepEqual(about(genreWarnings({ id: 'acme:genre/x', shape: {}, settings: { playerSheetLatitude: 'no-edits' } } as any)), [
			"genre 'acme:genre/x': 'playerSheetLatitude' is spelled like a rule core enforces (players' sheet editing), and provisos names no field for it — core reads it by that spelling for now. Name it: provisos: { sheetLatitude: { player: 'playerSheetLatitude' } }.",
		])
	})
	test('provisos present and not naming the core spelling', () => {
		const decl = {
			id: 'acme:genre/x',
			shape: { fields: { tools: listField, hardcore: boolField }, provisos: { turnKeeping: 'hardcore' } },
		} as any
		assert.deepEqual(about(genreWarnings(decl)), [
			"genre 'acme:genre/x': 'tools' is spelled like a rule core enforces (the tools a session may use), and provisos does not name it, so core does not enforce it from that field. Name it: provisos: { toolKinds: 'tools' }, or rename the field.",
		])
	})
	test('provisos naming the core spelling: no warning', () => {
		const decl = { id: 'acme:genre/x', shape: { fields: { tools: listField }, provisos: { toolKinds: 'tools' } } } as any
		assert.deepEqual(about(genreWarnings(decl)), [])
	})
	test('no spelling: no warning', () => {
		assert.deepEqual(about(genreWarnings({ id: 'acme:genre/x', shape: { fields: {} } } as any)), [])
	})
})

describe('the five core genres', () => {
	const warned = (g: unknown) => genreWarnings(g as any).filter((l) => l.includes('is spelled like a rule core enforces'))
	for (const [name, g] of [
		['story', storyGenre],
		['chat', chatGenre],
		['guide', guideGenre],
		['lair', lairGenre],
		['dungeon-crawler', dungeonCrawlerGenre],
	] as const)
		test(`${name} draws no proviso warning`, () => assert.deepEqual(warned(g), []))

	const answers = (g: unknown) => ({
		turnKeeping: provisoFieldOf(g as any, 'turnKeeping'),
		sheetOwner: provisoFieldOf(g as any, 'sheetLatitude', 'owner'),
		sheetPlayer: provisoFieldOf(g as any, 'sheetLatitude', 'player'),
		moveOwner: provisoFieldOf(g as any, 'itemMoveLatitude', 'owner'),
		movePlayer: provisoFieldOf(g as any, 'itemMoveLatitude', 'player'),
		toolKinds: provisoFieldOf(g as any, 'toolKinds'),
	})
	const none = { turnKeeping: null, sheetOwner: null, sheetPlayer: null, moveOwner: null, movePlayer: null, toolKinds: null }
	test('provisoFieldOf answers what each relies on', () => {
		assert.deepEqual(answers(storyGenre), { ...none, sheetOwner: 'ownerSheetLatitude' })
		assert.deepEqual(answers(chatGenre), { ...none, toolKinds: 'tools' })
		assert.deepEqual(answers(guideGenre), none)
		assert.deepEqual(answers(lairGenre), { ...none, sheetOwner: 'ownerSheetLatitude' })
		assert.deepEqual(answers(dungeonCrawlerGenre), {
			...none,
			turnKeeping: 'keepEveryTurn',
			sheetOwner: 'ownerSheetLatitude',
			sheetPlayer: 'playerSheetLatitude',
			movePlayer: 'playerItemMoves',
		})
	})
	test('the guide names none, by declaring provisos: {}', () => {
		assert.deepEqual((guideGenre as any).shape?.provisos, {})
	})
})

describe('a preset pinning a core-spelled key its genre does not name', () => {
	const sentence = (slug: string, key: string, genreId: string) =>
		`preset '${slug}': it sets '${key}', which its genre '${genreId}' does not name as a proviso, so the setting is not read. Name the field in the genre's provisos, or remove it from the preset.`
	const decl = (provisos: unknown) => ({
		id: 'acme:genre/g',
		shape: { fields: { keepEveryTurn: boolField, keep: boolField }, ...(provisos === undefined ? {} : { provisos }) },
	})

	test('a declaring genre that names another field: warned', () => {
		const out = presetProvisoWarnings(
			{ slug: 'p', genre: 'acme:genre/g', settings: { keepEveryTurn: true } },
			decl({ turnKeeping: 'keep' }) as any,
		)
		assert.deepEqual(out, [sentence('p', 'keepEveryTurn', 'acme:genre/g')])
	})
	test('a declaring genre that names none: warned, a sided key too', () => {
		const out = presetProvisoWarnings(
			{ slug: 'p', genre: 'acme:genre/g', settings: { playerSheetLatitude: 'no-edits', tools: ['web'], other: 1 } },
			decl({}) as any,
		)
		assert.deepEqual(out, [
			sentence('p', 'playerSheetLatitude', 'acme:genre/g'),
			sentence('p', 'tools', 'acme:genre/g'),
		])
	})
	test('a genre that names the key: no warning', () => {
		assert.deepEqual(
			presetProvisoWarnings(
				{ slug: 'p', genre: 'acme:genre/g', settings: { keepEveryTurn: true } },
				decl({ turnKeeping: 'keepEveryTurn' }) as any,
			),
			[],
		)
	})
	test('a genre with no provisos (core reads the spelling), an unknown genre, no pins: nothing', () => {
		const preset = { slug: 'p', genre: 'acme:genre/g', settings: { keepEveryTurn: true } }
		assert.deepEqual(presetProvisoWarnings(preset, decl(undefined) as any), [])
		assert.deepEqual(presetProvisoWarnings(preset, undefined), [])
		assert.deepEqual(presetProvisoWarnings({ slug: 'p', genre: 'x' }, decl({}) as any), [])
	})
	test('declarationFindings carries it for a package genre, and says nothing for an unknown genre', () => {
		const g = genre('acme.pp:genre/g', {
			name: { en: 'G' },
			family: 'test',
			shape: { fields: { keepEveryTurn: boolField }, provisos: {} },
		} as any)
		const mk = (genreId: string) =>
			declarationFindings({
				ns: 'acme.pp',
				genres: [g],
				presets: [{ slug: 'p', genre: genreId, label: 'P', bindings: {}, settings: { keepEveryTurn: true } }],
			} as any).warnings.filter((l) => l.startsWith("preset 'p'"))
		assert.deepEqual(mk('acme.pp:genre/g'), [sentence('p', 'keepEveryTurn', 'acme.pp:genre/g')])
		assert.deepEqual(mk('other.pkg:genre/unknown'), [])
	})
	test('no core preset draws it', () => {
		const genres = new Map(
			[storyGenre, chatGenre, guideGenre, lairGenre, dungeonCrawlerGenre].map((g: any) => [g.id, g]),
		)
		for (const p of corePresets()) assert.deepEqual(presetProvisoWarnings(p, genres.get(p.genre) as any), [], p.slug)
	})
})
