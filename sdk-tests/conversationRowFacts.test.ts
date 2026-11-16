import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDiceLine, type DiceLineRow } from '@serene-pub/core-catalog/conversation'
import {
	anyGenerating,
	indexRowsById,
	rowWithId,
	scenedSetOf,
} from '../core-catalog/components/shared/messages/rowFacts.js'

const rollRow = (id: number, blockId = 'b1', kind = 'roll'): DiceLineRow => ({
	id,
	parts: [{ data: { blocks: [{ kind: 'group', blocks: [{ kind, id: blockId }] }] } }],
})
const plain = (id: number, extra: Partial<DiceLineRow> = {}): DiceLineRow => ({
	id,
	parts: [],
	...extra,
})
const answers = (id: number, messageId: unknown, blockId: unknown = 'b1'): DiceLineRow =>
	plain(id, { metadata: { answersForm: { messageId, blockId } } })

test('rowWithId equals find, first row wins on a duplicate id', () => {
	const a = { id: 1, tag: 'a' }
	const b = { id: 2, tag: 'b' }
	const dup = { id: 1, tag: 'dup' }
	const rows = [a, b, dup, null, undefined, { id: Number.NaN }]
	const index = indexRowsById(rows)
	for (const id of [1, 2, 3, 0, -0, Number.NaN, undefined, null, '1', 1.5]) {
		assert.equal(
			rowWithId(index, id),
			rows.find((m) => m?.id === id),
			`id ${String(id)}`,
		)
	}
	assert.equal(rowWithId(index, 1), a)
})

test('isDiceLine with only the asked row equals isDiceLine with every row', () => {
	const all: DiceLineRow[] = [
		plain(1),
		rollRow(2),
		rollRow(3, 'b9', 'form'),
		plain(4),
		rollRow(2, 'b1'), // a duplicate id: the first holds
		rollRow(5, 'x1'),
	]
	const index = indexRowsById(all)
	const subjects: DiceLineRow[] = [
		rollRow(10), // own dice block
		plain(11), // nothing
		answers(12, 2), // answers a roll on another row
		answers(13, 3, 'b9'), // answers a non-roll
		answers(14, 4), // asked row has no blocks
		answers(15, 99), // a missing row
		answers(16, 'nope'), // a bad id
		answers(17, 2, 'zzz'), // block not on the asked row
		answers(18, 2, null), // no block id
		answers(19, '2'), // numeric string
		answers(20, 1.5),
		answers(21, undefined),
		plain(22, { metadata: null }),
		plain(23, { metadata: { answersForm: null } }),
	]
	for (const row of subjects) {
		const asked = rowWithId(
			index,
			Number(
				(row.metadata?.answersForm as { messageId?: unknown } | null | undefined)
					?.messageId,
			),
		)
		assert.equal(isDiceLine(row, asked ? [asked] : []), isDiceLine(row, all), `row ${row.id}`)
	}
	assert.equal(isDiceLine(answers(12, 2), [rowWithId(index, 2)!]), true)
})

test('the scened set answers what includes answers', () => {
	const scened = [3, 5, 8]
	const set = scenedSetOf(scened)
	for (const id of [0, 3, 4, 5, 8, 9, Number.NaN]) assert.equal(set.has(id), scened.includes(id))
	assert.equal(scenedSetOf(undefined).has(1), false)
	assert.equal(scenedSetOf(null).size, 0)
})

test('anyGenerating equals some', () => {
	for (const rows of [
		[],
		[{ isGenerating: false }],
		[{}, { isGenerating: true }],
		[{ isGenerating: 0 }],
	])
		assert.equal(
			anyGenerating(rows),
			rows.some((m: { isGenerating?: unknown }) => m.isGenerating),
		)
})
