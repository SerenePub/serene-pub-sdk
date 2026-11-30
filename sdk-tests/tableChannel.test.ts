/**
 * The table channel is a declaration marker (`table: true`), read with
 * `tableChannelOf`; the SDK owns the constants core's catalogue re-exports.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import {
	TABLE_CHANNEL,
	TABLE_CHANNEL_DECL,
	assertChannelDecls,
	channelDecls,
	tableChannelOf,
} from '@serene-pub/sdk'
import * as catalogue from '../core-catalog/src/shared/ui/conversation/tableChannel.js'

describe('the table channel constants', () => {
	test('the slug and declaration', () => {
		assert.equal(TABLE_CHANNEL, 'table')
		assert.deepEqual(TABLE_CHANNEL_DECL, {
			slug: 'table',
			label: { en: 'Dice' },
			role: 'folio',
			voice: 'none',
			table: true,
		})
		assert.ok(Object.isFrozen(TABLE_CHANNEL_DECL))
	})

	test("the catalogue's names are the SDK's", () => {
		assert.strictEqual(catalogue.TABLE_CHANNEL_DECL, TABLE_CHANNEL_DECL)
		assert.strictEqual(catalogue.TABLE_CHANNEL, TABLE_CHANNEL)
	})
})

describe('tableChannelOf', () => {
	test('the declared table', () => {
		assert.equal(tableChannelOf({ channels: [TABLE_CHANNEL_DECL] }), 'table')
	})

	test('a marked channel under another slug', () => {
		const dice = { slug: 'dice', role: 'folio', voice: 'none', table: true }
		assert.equal(tableChannelOf({ channels: [dice] }), 'dice')
		assert.equal(
			tableChannelOf({
				channels: [dice, { slug: 'table', role: 'folio', voice: 'none' }],
			}),
			'dice',
		)
	})

	test('⏳ an unmarked folio `table` with voice none still answers', () => {
		assert.equal(
			tableChannelOf({ channels: [{ slug: 'table', role: 'folio', voice: 'none' }] }),
			'table',
		)
	})

	test('an unmarked `table` that is not a voiceless folio answers nothing', () => {
		assert.equal(tableChannelOf({ channels: [{ slug: 'table', voice: 'none' }] }), undefined)
		assert.equal(
			tableChannelOf({ channels: [{ slug: 'table', role: 'folio', voice: 'narrator' }] }),
			undefined,
		)
	})

	test('two marked, or one marked with a voice, answer nothing', () => {
		const a = { slug: 'a', role: 'folio', voice: 'none', table: true }
		const b = { slug: 'b', role: 'folio', voice: 'none', table: true }
		assert.equal(tableChannelOf({ channels: [a, b] }), undefined)
		assert.equal(tableChannelOf({ channels: [{ ...a, voice: 'narrator' }] }), undefined)
	})

	test('unreadable shapes answer nothing and never throw', () => {
		for (const shape of [{}, null, 'x', { channels: 'x' }])
			assert.equal(tableChannelOf(shape), undefined)
	})
})

describe('channelDecls carries the marker', () => {
	test('only `table: true` is carried', () => {
		const shape = {
			channels: [
				{ slug: 'dice', role: 'folio', voice: 'none', table: true },
				{ slug: 'plain' },
				{ slug: 'off', table: false } as any,
			],
		}
		const decls = channelDecls(shape)
		assert.equal(decls.find((d) => d.slug === 'dice')?.table, true)
		assert.ok(!('table' in decls.find((d) => d.slug === 'plain')!))
		assert.ok(!('table' in decls.find((d) => d.slug === 'off')!))
	})
})

describe('assertChannelDecls and the table marker', () => {
	test('the declaration passes', () => {
		assert.doesNotThrow(() => assertChannelDecls({ channels: [TABLE_CHANNEL_DECL] }, 'g'))
	})

	test('two marked channels are refused', () => {
		assert.throws(
			() =>
				assertChannelDecls(
					{
						channels: [
							TABLE_CHANNEL_DECL,
							{ slug: 'dice', role: 'folio', voice: 'none', table: true },
						],
					},
					'g',
				),
			/marks two table channels/,
		)
	})

	test("a marked channel without voice 'none' is refused", () => {
		assert.throws(
			() =>
				assertChannelDecls(
					{ channels: [{ slug: 'dice', role: 'folio', table: true }] },
					'g',
				),
			/without voice 'none'/,
		)
		assert.throws(
			() =>
				assertChannelDecls(
					{
						channels: [
							{ slug: 'dice', role: 'folio', voice: 'narrator', table: true } as any,
						],
					},
					'g',
				),
			/without voice 'none'/,
		)
	})
})
