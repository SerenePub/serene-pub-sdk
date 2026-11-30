/**
 * `RunOptions.writeAfter` (RG3, RN1): promises the host hands a run so that
 * every write-class outlet of that run waits until all of them have settled.
 * Reads, prompts and model calls do not wait; the wait is not execution.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { spec, run, ok, S, pin, describeOutletDefinition, describeTaskDefinition } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import { publish, bindings, world } from './helpers.js'

const delay = pin(
	describeTaskDefinition({
		id: 'wa:task/delay@1',
		timeoutMs: 5000,
		ports: { in: { ms: S.json, tag: S.json }, out: { main: S.json } },
	}),
)
/** A write whose own timeout is far shorter than the wait on `writeAfter`. */
const quickWrite = pin(
	describeOutletDefinition({
		id: 'wa:outlet/quick-write@1',
		effects: 'write',
		review: { fields: ['value'] },
		timeoutMs: 50,
		ports: { in: { value: S.json }, out: { main: S.writeResult } },
	}),
)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const setup = () => {
	const log: string[] = []
	const b = bindings({
		'wa:task/delay@1': async (i: any) => {
			if (i.tag) log.push(String(i.tag))
			await sleep(Number(i.ms ?? 0))
			return ok({ main: i.ms })
		},
		'wa:outlet/quick-write@1': async (i: any, ctx: any) => {
			const r = await ctx.commit({ value: i.value })
			return ok({ main: r })
		},
	} as never)
	const host = {
		commit: async (p: any) => {
			log.push(String(p.value))
			return { id: log.length, written: true }
		},
	} as any
	return { log, b, host }
}

/** A slow task, then a write of `'A'`. */
const runASpec = () =>
	publish(
		spec('wa:spec/run-a', { version: '1.0.0' })
			.inlet('input', C.userMessage.v1())
			.task('think', () => delay.v1({ ms: 150 } as never))
			.outlet('write', () => quickWrite.v1({ value: 'A' } as never)),
	)
/** A fast read, then a write of `'B'`. */
const runBSpec = () =>
	publish(
		spec('wa:spec/run-b', { version: '1.0.0' })
			.inlet('input', C.userMessage.v1())
			.task('read', () => delay.v1({ ms: 0, tag: 'B-read' } as never))
			.outlet('write', () => quickWrite.v1({ value: 'B' } as never)),
	)
/** The same write inside a parallel clause. */
const runBClauseSpec = () =>
	publish(
		spec('wa:spec/run-b-clause', { version: '1.0.0' })
			.inlet('input', C.userMessage.v1())
			.gather('g', { mode: 'parallel' }, (g) =>
				g
					.chain('one', (c) =>
						c.task('read', () => delay.v1({ ms: 0, tag: 'B-read' } as never)).outlet('write', () => quickWrite.v1({ value: 'B' } as never)),
					)
					.chain('two', (c) => c.task('idle', () => delay.v1({ ms: 0 } as never))),
			),
	)

const start = (doc: any, s: ReturnType<typeof setup>, extra: Record<string, unknown> = {}): Promise<any> =>
	run(doc, { world, input: { text: 'hi' }, seed: 's', host: s.host, bindings: s.b, ...extra } as any)

const deferred = () => {
	let resolve!: () => void
	const promise = new Promise<void>((r) => (resolve = r))
	return { promise, resolve }
}

describe('RunOptions.writeAfter', () => {
	test('two runs write in order although the second one\'s model call ends first', async () => {
		const s = setup()
		const a = start(runASpec(), s)
		const bReceipt = await start(runBSpec(), s, { writeAfter: [a] })
		const aReceipt = await a
		assert.deepEqual(s.log, ['B-read', 'A', 'B'])
		assert.equal(aReceipt.outcome, 'ok')
		assert.equal(bReceipt.outcome, 'ok')
	})

	test('absent or empty writeAfter: no wait', async () => {
		for (const extra of [{}, { writeAfter: [] }]) {
			const s = setup()
			const a = start(runASpec(), s)
			const bReceipt = await start(runBSpec(), s, extra)
			await a
			assert.deepEqual(s.log, ['B-read', 'B', 'A'])
			assert.equal(bReceipt.outcome, 'ok')
		}
	})

	test('a rejected promise opens the gate', async () => {
		const s = setup()
		const earlier = Promise.reject(new Error('earlier failed'))
		earlier.catch(() => {})
		const receipt = await start(runBSpec(), s, { writeAfter: [earlier] })
		assert.equal(receipt.outcome, 'ok')
		assert.deepEqual(s.log, ['B-read', 'B'])
	})

	test('a promise not yet settled holds the write; settling it lets the write through', async () => {
		const s = setup()
		const gate = deferred()
		const running = start(runBSpec(), s, { writeAfter: [gate.promise] })
		await sleep(50)
		assert.deepEqual(s.log, ['B-read'])
		gate.resolve()
		const receipt = await running
		assert.equal(receipt.outcome, 'ok')
		assert.deepEqual(s.log, ['B-read', 'B'])
	})

	test('a run stopped while waiting ends cancelled once released, with no write', async () => {
		const s = setup()
		const gate = deferred()
		let stopped = false
		const running = start(runBSpec(), s, {
			writeAfter: [gate.promise],
			cancelSignal: () => (stopped ? { by: 'tester', reason: 'stopped' } : undefined),
		})
		await sleep(50)
		stopped = true
		gate.resolve()
		const receipt = await running
		assert.equal(receipt.outcome, 'cancelled')
		assert.deepEqual(s.log, ['B-read'])
	})

	test('a write inside a parallel clause waits too', async () => {
		const s = setup()
		const gate = deferred()
		const running = start(runBClauseSpec(), s, { writeAfter: [gate.promise] })
		await sleep(50)
		assert.deepEqual(s.log, ['B-read'])
		gate.resolve()
		const receipt = await running
		assert.equal(receipt.outcome, 'ok', JSON.stringify(receipt.nodes?.map((n: any) => [n.nodeKey, n.result, n.reason])))
		assert.deepEqual(s.log, ['B-read', 'B'])
	})

	test('the wait is not execution: a 50 ms write timeout survives a 150 ms wait (F36)', async () => {
		const s = setup()
		const receipt = await start(runBSpec(), s, { writeAfter: [sleep(150)] })
		const write = receipt.nodes.find((n: any) => n.nodeKey.endsWith('write'))
		assert.equal(write.result, 'ok', JSON.stringify(write))
		assert.equal(receipt.outcome, 'ok')
	})
})
