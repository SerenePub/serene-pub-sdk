/**
 * `{ t: 'message' }` replaces one held row by id — in `messages` and in any
 * `channel` list — in a new array, never mutating the old one.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createComponentContext, type ComponentPort } from '../sdk/src/componentWire.js'

function fakePort(): ComponentPort & { deliver(msg: unknown): void } {
	const port = {
		onmessage: null as ((e: never) => void) | null,
		postMessage() {},
		close() {},
		deliver(msg: unknown) {
			;(port.onmessage as unknown as (e: { data: unknown }) => void)({ data: msg })
		},
	}
	return port
}

const row = (id: number, content: string, channel?: string) => ({ id, content, ...(channel ? { channel } : {}) })

function open() {
	const port = fakePort()
	const ctx = createComponentContext(port)
	const heard: string[] = []
	ctx.subscribe((s) => heard.push(s))
	return { port, ctx, heard }
}

test('one row replaced in messages, in a new array', () => {
	const { port, ctx, heard } = open()
	const rows = [row(1, 'a'), row(2, 'b'), row(3, 'c')]
	port.deliver({ t: 'messages', messages: rows })
	const before = ctx.messages!
	heard.length = 0
	const next = row(2, 'B')
	port.deliver({ t: 'message', message: next })
	const after = ctx.messages!
	assert.notEqual(after, before)
	assert.equal(after[1], next)
	assert.equal(after[0], rows[0])
	assert.equal(after[2], rows[2])
	assert.equal(before[1], rows[1])
	assert.deepEqual(heard, ['messages'])
	ctx.close()
})

test('only the channel holding the row is replaced', () => {
	const { port, ctx, heard } = open()
	port.deliver({ t: 'channel', channel: 'main', messages: [row(1, 'a')] })
	port.deliver({ t: 'channel', channel: 'side', messages: [row(2, 'b'), row(3, 'c')] })
	const main = ctx.channels.main
	const side = ctx.channels.side
	heard.length = 0
	const next = row(3, 'C')
	port.deliver({ t: 'message', message: next })
	assert.equal(ctx.channels.main, main)
	assert.notEqual(ctx.channels.side, side)
	assert.equal(ctx.channels.side[1], next)
	assert.equal(side[1].content, 'c')
	assert.deepEqual(heard, ['channels'])
	ctx.close()
})

test('an unknown id changes and notifies nothing', () => {
	const { port, ctx, heard } = open()
	port.deliver({ t: 'messages', messages: [row(1, 'a')] })
	port.deliver({ t: 'channel', channel: 'main', messages: [row(1, 'a')] })
	const m = ctx.messages
	const c = ctx.channels
	heard.length = 0
	port.deliver({ t: 'message', message: row(9, 'x') })
	assert.equal(ctx.messages, m)
	assert.equal(ctx.channels, c)
	assert.deepEqual(heard, [])
	ctx.close()
})

test('a malformed message frame is ignored', () => {
	const { port, ctx, heard } = open()
	port.deliver({ t: 'messages', messages: [row(1, 'a')] })
	heard.length = 0
	port.deliver({ t: 'message' })
	port.deliver({ t: 'message', message: {} })
	port.deliver({ t: 'message', message: { id: 'x' } })
	port.deliver({ t: 'message', message: null })
	assert.deepEqual(heard, [])
	ctx.close()
})
