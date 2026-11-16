/**
 * The harness posts a streamed update as the page does: one `{ t: 'message' }`
 * for exactly one held, generating row with ids, order and lanes unchanged;
 * every other change as the full `messages` / `channel` list.
 */
import { after } from 'node:test'
import assert from 'node:assert/strict'
import { MessagePort } from 'node:worker_threads'
import { mkdtemp, rm, symlink, writeFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { mountComponent, test, type MountedComponent } from './harnessGuard.js'

const dirs: string[] = []
async function pkg(source: string): Promise<string> {
	const base = resolve(import.meta.dirname, '..', 'node_modules', '.cache')
	await mkdir(base, { recursive: true })
	const dir = await mkdtemp(join(base, 'sp-harness-message-'))
	dirs.push(dir)
	await writeFile(
		join(dir, 'package.json'),
		JSON.stringify({ name: 'harness-message-fixture', type: 'module' }),
	)
	await symlink(resolve(import.meta.dirname, '..', 'node_modules'), join(dir, 'node_modules'))
	await writeFile(join(dir, 'c.ts'), source)
	return dir
}
after(async () => {
	for (const d of dirs) await rm(d, { recursive: true, force: true })
})

/** Renders each held message as `id:content`, and each channel list as `name=id:content,…`. */
const LISTER = `import { defineComponent } from '@serene-pub/component-client'
export default defineComponent((root, ctx) => {
	const m = document.createElement('p'); m.className = 'm'; root.append(m)
	const c = document.createElement('p'); c.className = 'c'; root.append(c)
	const draw = () => {
		m.textContent = (ctx.messages ?? []).map((r) => r.id + ':' + r.content).join(',')
		c.textContent = Object.entries(ctx.channels).map(([k, l]) => k + '=' + l.map((r) => r.id + ':' + r.content).join(',')).join(';')
	}
	draw()
	return ctx.subscribe(draw)
})
`

type Posted = { t?: string; message?: Record<string, unknown> }
const posted: Posted[] = []
const original = MessagePort.prototype.postMessage
MessagePort.prototype.postMessage = function (this: MessagePort, value: unknown, ...rest: never[]) {
	if (value && typeof value === 'object' && 't' in value) posted.push(value as Posted)
	return (original as (...a: unknown[]) => void).call(this, value, ...rest)
} as typeof original
after(() => {
	MessagePort.prototype.postMessage = original
})

const row = (id: number, content: string, extra: Record<string, unknown> = {}) => ({
	id,
	content,
	...extra,
})
const kinds = (from: number) =>
	posted
		.slice(from)
		.map((p) => p.t)
		.filter((t) => t === 'message' || t === 'messages' || t === 'channel')

async function withView(
	context: Record<string, unknown>,
	run: (view: MountedComponent) => Promise<void>,
) {
	const view = await mountComponent({
		root: await pkg(LISTER),
		entry: 'c.ts',
		timeoutMs: 60_000,
		context: context as never,
	})
	try {
		await run(view)
	} finally {
		await view.unmount()
	}
}
const text = (view: MountedComponent, sel: string) => view.query(sel)?.textContent

const BASE = () => [row(1, 'a'), row(2, 'b', { isGenerating: false })]

test('a streamed update to a held, generating row posts one message and the DOM follows', async () => {
	await withView({ messages: BASE() }, async (view) => {
		await view.push('messages', [row(1, 'a'), row(2, 'b', { isGenerating: true })] as never)
		const from = posted.length
		await view.push('messages', [row(1, 'a'), row(2, 'bc', { isGenerating: true })] as never)
		assert.deepEqual(kinds(from), ['message'])
		assert.equal(text(view, '.m'), '1:a,2:bc')
	})
})

test('five streamed frames post five messages', async () => {
	await withView(
		{ messages: [row(1, 'a'), row(2, '', { isGenerating: true })] },
		async (view) => {
			const from = posted.length
			let content = ''
			for (let i = 0; i < 5; i++) {
				content += 'x'
				await view.push('messages', [
					row(1, 'a'),
					row(2, content, { isGenerating: true }),
				] as never)
			}
			assert.deepEqual(kinds(from), ['message', 'message', 'message', 'message', 'message'])
			assert.equal(text(view, '.m'), '1:a,2:xxxxx')
		},
	)
})

test('the settled row posts the full list', async () => {
	await withView(
		{ messages: [row(1, 'a'), row(2, 'b', { isGenerating: true })] },
		async (view) => {
			const from = posted.length
			await view.push('messages', [
				row(1, 'a'),
				row(2, 'bc', { isGenerating: false }),
			] as never)
			assert.deepEqual(kinds(from), ['messages'])
			assert.equal(text(view, '.m'), '1:a,2:bc')
		},
	)
})

test('an add, a remove, an id change and two rows changed at once post full lists', async () => {
	const gen = (id: number, content: string) => row(id, content, { isGenerating: true })
	await withView({ messages: [gen(1, 'a'), gen(2, 'b')] }, async (view) => {
		for (const next of [
			[gen(1, 'a'), gen(2, 'b'), gen(3, 'c')],
			[gen(1, 'a'), gen(2, 'b')],
			[gen(1, 'a'), gen(9, 'b')],
			[gen(1, 'A'), gen(9, 'B')],
		]) {
			const from = posted.length
			await view.push('messages', next as never)
			assert.deepEqual(kinds(from), ['messages'], JSON.stringify(next))
		}
	})
})

test('channels: a streamed update posts one message; a lane move posts full channel lists', async () => {
	const gen = (id: number, content: string, channel: string) =>
		row(id, content, { isGenerating: true, channel })
	await withView({ messages: [row(1, 'a')] }, async (view) => {
		await view.push('channels', {
			main: [gen(1, 'a', 'main')],
			side: [gen(2, 'b', 'side')],
		} as never)
		let from = posted.length
		await view.push('channels', {
			main: [gen(1, 'a', 'main')],
			side: [gen(2, 'bc', 'side')],
		} as never)
		assert.deepEqual(kinds(from), ['message'])
		assert.equal(text(view, '.c'), 'main=1:a;side=2:bc')
		from = posted.length
		await view.push('channels', {
			main: [gen(1, 'a', 'main'), gen(2, 'bc', 'main')],
			side: [],
		} as never)
		assert.deepEqual(kinds(from), ['channel', 'channel'])
		assert.equal(text(view, '.c'), 'main=1:a,2:bc;side=')
	})
})

test('a posted message row is projected: host bookkeeping is absent', async () => {
	await withView({ messages: [row(1, 'a', { isGenerating: true })] }, async (view) => {
		const from = posted.length
		await view.push('messages', [
			row(1, 'ab', { isGenerating: true, userId: 5, queueItemId: 8, version: 3 }),
		] as never)
		const sent = posted.slice(from).find((p) => p.t === 'message')
		assert.ok(sent?.message)
		for (const field of ['userId', 'queueItemId', 'version'])
			assert.equal(field in sent.message, false, field)
		assert.equal(sent.message.content, 'ab')
	})
})
