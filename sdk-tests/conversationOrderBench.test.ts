import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowOnListedChannels } from '@serene-pub/core-catalog/conversation'
import {
	anyGenerating,
	indexRowsById,
} from '../core-catalog/components/shared/messages/rowFacts.js'
import {
	anchorOf,
	interleaveByAnchor,
	isInterleavedRow,
	rowKindOf,
	rowsByKind,
} from '../core-catalog/components/shared/messages/interleave.js'

// Measure, do not optimise: what the conversation reruns per streamed frame,
// when `componentWire` hands over a copied array with one new streaming row.

interface Row {
	id: number
	channel: string
	role: string
	content: string
	isHidden: boolean
	isGenerating: boolean
	metadata: Record<string, unknown>
	parts: unknown[]
}

const ROWS = 500
const FRAMES = 50
const WARMUP = 20
const GATE_MS = 0.25

const STREAM_INDEX = ROWS - 1

/** A window of rows; `channelOf` / `anchorFor` shape the case. The last row is the streaming one. */
function makeWindow(
	channelOf: (i: number) => string,
	anchorFor: (i: number) => number | undefined,
): Row[] {
	const rows: Row[] = []
	for (let i = 0; i < ROWS; i++) {
		const metadata: Record<string, unknown> = { swipes: 1, author: `a${i % 7}` }
		const anchor = anchorFor(i)
		if (anchor !== undefined) metadata.anchorMessageId = anchor
		rows.push({
			id: i + 1,
			channel: channelOf(i),
			role: i % 2 ? 'assistant' : 'user',
			content: 'x'.repeat(400),
			isHidden: i % 25 === 0,
			isGenerating: i === STREAM_INDEX,
			metadata,
			parts: [],
		})
	}
	return rows
}

/** What `componentWire` produces: a new array, every row the same object but the streaming one (same id, channel, isHidden, metadata; longer content). */
function nextFrame(prev: Row[], frame: number): Row[] {
	const next = prev.slice()
	const old = prev[STREAM_INDEX]
	next[STREAM_INDEX] = { ...old, content: old.content + 'y'.repeat(frame + 1) }
	return next
}

function frames(first: Row[], n: number): Row[][] {
	const out = [first]
	for (let f = 1; f < n; f++) out.push(nextFrame(out[f - 1], f))
	return out
}

test('bench frame builder keeps every row but the streaming one by reference, ids and order', () => {
	const first = makeWindow(
		() => 'main',
		() => undefined,
	)
	const fs = frames(first, 5)
	for (let f = 1; f < fs.length; f++) {
		const prev = fs[f - 1]
		const cur = fs[f]
		assert.notEqual(cur, prev)
		assert.equal(cur.length, prev.length)
		assert.deepEqual(
			cur.map((r) => r.id),
			prev.map((r) => r.id),
		)
		for (let i = 0; i < cur.length; i++) {
			if (i === STREAM_INDEX) {
				assert.notEqual(cur[i], prev[i])
				assert.ok(cur[i].content.length > prev[i].content.length)
				assert.equal(cur[i].channel, prev[i].channel)
				assert.equal(cur[i].isHidden, prev[i].isHidden)
				assert.equal(cur[i].metadata, prev[i].metadata)
			} else assert.equal(cur[i], prev[i])
		}
	}
})

interface Case {
	name: string
	channels: string[] | null
	interleave: string
	rowKinds: string[]
	rows: Row[]
}

function cases(): Case[] {
	return [
		{
			name: '1 default copy (main, no interleave)',
			channels: ['main'],
			interleave: '',
			rowKinds: [],
			rows: makeWindow(
				() => 'main',
				() => undefined,
			),
		},
		{
			name: '2 two channels (main + sanctum)',
			channels: ['main', 'sanctum'],
			interleave: '',
			rowKinds: [],
			rows: makeWindow(
				(i) => (i % 2 ? 'sanctum' : 'main'),
				() => undefined,
			),
		},
		{
			name: '3 interleave (table, ~10% anchored)',
			channels: ['main'],
			interleave: 'table',
			rowKinds: [],
			rows: makeWindow(
				(i) => (i % 10 === 5 ? 'table' : 'main'),
				// anchored to the previous main row (id = i, a main row at i-1 when i % 10 === 5)
				(i) => (i % 10 === 5 ? i : undefined),
			),
		},
	]
}

const PIECES = [
	'msgOrderKey',
	'laneKey',
	'rows',
	'anyGenerating',
	'indexRowsById',
	'shapeCheck',
] as const
type Piece = (typeof PIECES)[number]

function stats(xs: number[]): { med: number; p95: number } {
	const s = xs.slice().sort((a, b) => a - b)
	return {
		med: s[Math.floor(s.length / 2)],
		p95: s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)],
	}
}

let sink: unknown

function runCase(c: Case): Record<Piece | 'sum', number[]> {
	const total = WARMUP + FRAMES + 1
	const fs = frames(c.rows, total)
	const interleave = c.interleave
	// `conv.isInterleaved` as conversation.svelte.ts reads it: `isInterleavedRow(row, interleave)`.
	const conv = { isInterleaved: (m: Row) => isInterleavedRow(m, interleave) }
	const out: Record<string, number[]> = { sum: [] }
	for (const p of PIECES) out[p] = []
	for (let f = 1; f < total; f++) {
		const messages = fs[f]
		const prev = fs[f - 1]
		const t: Record<string, number> = {}
		let t0 = performance.now()
		// Mirrors SessionContainer.svelte:164-166 (msgOrderKey).
		sink = messages.map((m) => (m.isHidden ? `${m.id}h` : m.id)).join(',')
		t.msgOrderKey = performance.now() - t0

		t0 = performance.now()
		// Mirrors SessionContainer.svelte:177-181 (laneKey); anchorOf is the real one from interleave.ts.
		sink = messages
			.map(
				(m) =>
					`${m.id}|${m.channel ?? ''}|${conv.isInterleaved(m) ? 1 : 0}|${anchorOf(m) ?? ''}`,
			)
			.join(',')
		t.laneKey = performance.now() - t0

		t0 = performance.now()
		// Mirrors conversation.svelte.ts:178-194 (the per-channel rows filter).
		{
			const all = messages
			const listed = c.channels
			const mine = listed
				? all.filter(
						(m) =>
							rowOnListedChannels(listed, (m as { channel?: unknown }).channel) ||
							isInterleavedRow(m as { id: number; channel?: unknown }, interleave),
					)
				: all
			const anchored = interleave ? interleaveByAnchor(mine, interleave) : mine
			sink = rowsByKind(anchored, c.rowKinds)
		}
		t.rows = performance.now() - t0

		t0 = performance.now()
		sink = anyGenerating(messages)
		t.anyGenerating = performance.now() - t0

		t0 = performance.now()
		sink = indexRowsById(messages)
		t.indexRowsById = performance.now() - t0

		t0 = performance.now()
		// The alternative: an exact shape check, old vs new row by row —
		// id, channel, isHidden, anchorMessageId, round, kind. Round reads
		// `metadata.round` here (interleave.ts roundOf is private; its anchor
		// half is the anchorMessageId compared already).
		{
			let same = messages.length === prev.length
			for (let i = 0; same && i < messages.length; i++) {
				const a = prev[i]
				const b = messages[i]
				if (a === b) continue
				same =
					a.id === b.id &&
					a.channel === b.channel &&
					a.isHidden === b.isHidden &&
					a.metadata?.anchorMessageId === b.metadata?.anchorMessageId &&
					a.metadata?.round === b.metadata?.round &&
					rowKindOf(a) === rowKindOf(b)
			}
			sink = same
		}
		t.shapeCheck = performance.now() - t0

		if (f <= WARMUP) continue
		for (const p of PIECES) out[p].push(t[p])
		out.sum.push(t.msgOrderKey + t.laneKey + t.rows + t.anyGenerating + t.indexRowsById)
	}
	return out as Record<Piece | 'sum', number[]>
}

test(
	`conversation order work per streamed frame (${ROWS} rows, ${FRAMES} frames, ${WARMUP} warm-up)`,
	{ skip: !process.env.PERF_BENCH },
	() => {
		for (const c of cases()) {
			const r = runCase(c)
			console.log(
				`\n## ${c.name}  (ms per frame; gate ${GATE_MS} ms for the sum of the five pieces)`,
			)
			for (const p of [...PIECES, 'sum'] as const) {
				const { med, p95 } = stats(r[p])
				console.log(`${p.padEnd(14)} median ${med.toFixed(4)}  p95 ${p95.toFixed(4)}`)
			}
		}
		assert.ok(sink !== undefined)
	},
)
