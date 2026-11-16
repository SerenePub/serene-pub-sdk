/**
 * 🚧 What a lore-writing step shows the model of what the session already keeps: the seeded script
 * `core:script/entries-named-brief`, and the sweep's and Remember things's wiring of the
 * `core:query/entries-named@1` query and the `shown` in-port of `create-lore-entry@1`.
 *
 * Scripts run as plain functions (the app runs them in QuickJS).
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import * as cat from '../core-catalog/src/index.js'

const row = cat.CORE_SCRIPTS.find((s) => s.seedKey === 'core:script/entries-named-brief')!
const run = (value: unknown) =>
	// eslint-disable-next-line no-new-func
	JSON.parse(JSON.stringify(new Function('value', row.source)(JSON.parse(JSON.stringify(value)))))

const BRIEF = 'Look for lore.\nAnd people.'
const BLOCK_HEAD =
	'The story already keeps the entries below. For each one: if these lines changed it or added a fact about it, return it under exactly the same name, with its whole text rewritten to include the change. If nothing about it changed, leave it out. Never put a change to one of them under another name; a new name is only for something that has no entry yet.\n\nAlready kept:\n'

describe('core:script/entries-named-brief', () => {
	test('is seeded', () => {
		assert.ok(row)
		assert.equal(row.name, 'Show the model what is already kept')
	})

	test('an empty or absent list leaves the brief byte for byte', () => {
		assert.equal(run({ brief: BRIEF, entries: [] }).brief, BRIEF)
		assert.equal(run({ brief: BRIEF }).brief, BRIEF)
		assert.equal(run({ brief: BRIEF, entries: 'nope' }).brief, BRIEF)
	})

	test('renders the block exactly, marking only an entry a person wrote', () => {
		const out = run({
			brief: BRIEF,
			entries: [
				{ entryId: 1, name: 'Mara', content: 'A "smith".\nShe limps.', byPerson: false },
				{ entryId: 2, name: 'Oak Hall', content: 'Old hall.', byPerson: true },
			],
		})
		assert.equal(
			out.brief,
			BRIEF +
				'\n\n' +
				BLOCK_HEAD +
				'- {"name":"Mara","content":"A \\"smith\\".\\nShe limps."}\n' +
				'- {"name":"Oak Hall","content":"Old hall."} (written by a person: keep its facts and wording unless these lines changed them)',
		)
	})

	test('with lists, an entry whose duty is off is left out and each line names its list', () => {
		const entries = [
			{ entryId: 1, entryType: 'core:entry/world-lore@1', name: 'Oak Hall', content: 'Old hall.', byPerson: false },
			{ entryId: 2, entryType: 'core:entry/character-lore', name: 'Mara', content: 'Smith.', byPerson: false },
		]
		const lists = { 'core:entry/world-lore': 'lore', 'core:entry/character-lore': 'cast' }
		const both = run({ brief: BRIEF, entries, modes: { lore: 'full', cast: 'review' }, duties: ['lore', 'cast'], lists }).brief
		assert.ok(both.includes(' Return each one in the list named before it.\n\nAlready kept:\n'))
		assert.ok(both.endsWith('- (lore) {"name":"Oak Hall","content":"Old hall."}\n- (cast) {"name":"Mara","content":"Smith."}'))
		const loreOnly = run({ brief: BRIEF, entries, modes: { lore: 'full', cast: 'off' }, duties: ['lore', 'cast'], lists }).brief
		assert.ok(loreOnly.endsWith('Already kept:\n- (lore) {"name":"Oak Hall","content":"Old hall."}'))
		assert.ok(!loreOnly.includes('Mara'))
		// Only people named, and people off: nothing to show, so the brief is unchanged.
		assert.equal(run({ brief: BRIEF, entries: [entries[1]], modes: { lore: 'full', cast: 'off' }, duties: ['lore', 'cast'], lists }).brief, BRIEF)
	})

	test('every named duty off leaves the brief; one on shows the block; an absent duty is off', () => {
		const entries = [{ entryId: 1, name: 'Mara', content: 'Smith.', byPerson: false }]
		assert.equal(
			run({
				brief: BRIEF,
				entries,
				modes: { lore: 'off', cast: 'off' },
				duties: ['lore', 'cast'],
			}).brief,
			BRIEF,
		)
		assert.notEqual(
			run({
				brief: BRIEF,
				entries,
				modes: { lore: 'off', cast: 'full' },
				duties: ['lore', 'cast'],
			}).brief,
			BRIEF,
		)
		assert.equal(
			run({ brief: BRIEF, entries, modes: { lore: 'off' }, duties: ['lore', 'cast'] }).brief,
			BRIEF,
		)
		assert.notEqual(
			run({ brief: BRIEF, entries, modes: { lore: 'off', cast: 'review' }, duties: ['lore', 'cast'] }).brief,
			BRIEF,
		)
		assert.notEqual(run({ brief: BRIEF, entries, modes: { lore: 'off' } }).brief, BRIEF)
	})
})

const nodeKeys = (doc: any) => doc.nodes.map((n: any) => n.key) as string[]
const wired = (doc: any, to: string, toPort: string) =>
	doc.edges.some((e: any) => e.to === to && e.toPort === toPort)
const writes = (doc: any) => nodeKeys(doc).filter((k) => /\.write$/.test(k) && k.includes('item'))
const paramsOf = (doc: any, key: string) =>
	(doc.presets?.[0]?.values ?? [])
		.filter((v: any) => v.nodeKey === key && v.slot === 'params')
		.map((v: any) => v.value)

describe('the sweep and Remember things show what is kept', () => {
	const sweep: any = cat.storySweepSpec()
	const memory: any = cat.assistantMemorySpec()

	test('the sweep reads the entries the lines name, of world lore and character lore', () => {
		assert.ok(nodeKeys(sweep).includes('sweep.due.named'))
		assert.ok(nodeKeys(sweep).includes('sweep.due.contextBudget'))
		assert.ok(wired(sweep, 'sweep.due.named', 'budget'))
		assert.ok(wired(sweep, 'sweep.due.named', 'messages'))
		assert.deepEqual(paramsOf(sweep, 'sweep.due.named'), [
			{ entryTypes: ['core:entry/world-lore', 'core:entry/character-lore'] },
		])
		assert.ok(wired(sweep, 'sweep.due.briefShown', 'input.brief'))
	})

	test('lore and cast writes match by name and carry what was shown; the scenes write neither', () => {
		const w = writes(sweep)
		const of = (k: string) => w.filter((x) => x.startsWith(`sweep.due.${k}.`))
		for (const k of ['lore', 'cast']) {
			assert.ok(of(k).length >= 2, `${k} writes`)
			for (const x of of(k)) {
				assert.ok(wired(sweep, x, 'match.name'), `${x} match`)
				assert.ok(wired(sweep, x, 'shown'), `${x} shown`)
			}
		}
		assert.ok(of('scenes').length >= 2)
		for (const x of of('scenes')) {
			assert.equal(wired(sweep, x, 'match.name'), false)
			assert.equal(wired(sweep, x, 'shown'), false)
		}
	})

	test('Remember things reads world lore and its write carries match and shown', () => {
		assert.ok(nodeKeys(memory).includes('memory.due.named'))
		assert.deepEqual(paramsOf(memory, 'memory.due.named'), [
			{ entryTypes: ['core:entry/world-lore'] },
		])
		assert.ok(wired(memory, 'memory.due.named', 'budget'))
		const w = writes(memory)
		assert.ok(w.length >= 2)
		for (const x of w) {
			assert.ok(wired(memory, x, 'match.name'), `${x} match`)
			assert.ok(wired(memory, x, 'shown'), `${x} shown`)
		}
	})
})
