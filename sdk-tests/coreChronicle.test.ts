/**
 * The plain-TypeScript half of core's Chronicle widget
 * (`@serene-pub/core-catalog/chronicle`, PLAN-core-widgets W3): its
 * declaration, its settings, the clock's step and *Move the clock…* form,
 * and the one view it draws from a `history-entries` answer — the clock
 * head, Now, the scenes, Earlier — with the owner's writes and a guest's
 * reading.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
	WIDGET_EVENT_SCOPES,
	WIDGET_REQUEST_APIS,
	WIDGET_REQUEST_ASKERS,
	widgetEventHeard,
	type HistoryEntriesV1,
	type HistoryEntryV1,
	type HistorySceneV1,
	type ViewerV1,
} from '@serene-pub/sdk'
import {
	CHRONICLE_DEFAULTS,
	CHRONICLE_SWATCHES,
	chronicleClockDraft,
	chronicleClockFromDraft,
	chronicleStep,
	chronicleView,
	readChronicleSettings,
} from '../core-catalog/src/shared/ui/chronicle/index.js'
import { CORE_COMPONENTS, CORE_WIDGETS, coreWidgets } from '../core-catalog/src/index.js'
import { resolve } from 'node:path'
import { mountComponent } from '../cli/src/testing.js'

const CORE_CATALOG = resolve(import.meta.dirname, '..', 'core-catalog')

const OWNER: ViewerV1 = { userId: 10, isAdmin: false, isGuest: false }
const GUEST: ViewerV1 = { userId: 11, isAdmin: false, isGuest: true }
const t = (s: string) => s

const entry = (id: number, year: number, over: Partial<HistoryEntryV1> = {}): HistoryEntryV1 => ({
	id,
	date: { year, month: 3, day: 5 },
	label: `5 March, Year ${year}`,
	firstLine: `What happened in ${year}`,
	sceneCount: 0,
	...over,
})

const answer = (over: Partial<HistoryEntriesV1> = {}): HistoryEntriesV1 => ({
	lorebookId: 4,
	ownerOnly: false,
	clock: {
		present: { year: 412, month: 3, day: 5 },
		label: '5 March, Year 412',
		own: false,
		linePresent: { year: 412, month: 3, day: 5 },
		linePresentLabel: '5 March, Year 412',
		behind: false,
	},
	current: entry(9, 412, { sceneCount: 2 }),
	scenes: [
		{ id: 1, name: 'The duel', lineCount: 6, order: 0, summarized: true, graphed: false },
		{ id: 2, name: null, lineCount: 1, order: 9, summarized: false, graphed: false },
	],
	earlier: [entry(8, 411), entry(7, 410, { firstLine: '' })],
	earlierTotal: 2,
	ungraphedScenes: 2,
	opensScenes: true,
	...over,
})

describe('the declaration', () => {
	test('chronicle: the lore grant, the four sections it reads, a span of one', () => {
		const decl = CORE_WIDGETS.find((w) => w.id === 'chronicle')!
		assert.ok(decl)
		assert.equal(coreWidgets.chronicle, decl)
		assert.equal(decl.title, 'Chronicle')
		assert.equal(decl.icon, 'Calendar', "the history door's glyph (NOMENCLATURE §22)")
		assert.equal(decl.genres, undefined)
		assert.deepEqual(decl.scopes, ['lore'])
		assert.deepEqual(decl.reads, ['settings', 'viewer', 'session'])
		assert.deepEqual(decl.layout, { span: { ideal: 1 }, minInline: 260 })
		assert.ok(
			CORE_COMPONENTS.some(
				(c) =>
					c.slug === 'chronicle' &&
					c.entry === 'components/shared/chronicle/chronicle.ts',
			),
		)
	})

	test("the declared defaults and bounds are the reader's", () => {
		const decl = CORE_WIDGETS.find((w) => w.id === 'chronicle')!
		const s = decl.settings as Record<
			string,
			{ type: string; default: unknown; min?: number; max?: number; group?: string }
		>
		assert.equal(s.clock!.type, 'boolean')
		assert.equal(s.earlierCount!.type, 'integer')
		assert.equal(s.earlierCount!.group, undefined, 'a section of one field is no section')
		assert.deepEqual(CHRONICLE_DEFAULTS, {
			clock: s.clock!.default,
			earlierCount: s.earlierCount!.default,
		})
		assert.deepEqual([s.earlierCount!.min, s.earlierCount!.max], [5, 50])
		assert.deepEqual(readChronicleSettings(undefined), CHRONICLE_DEFAULTS)
		assert.deepEqual(
			readChronicleSettings({ clock: 'no', earlierCount: 7.5 }),
			CHRONICLE_DEFAULTS,
		)
		assert.deepEqual(readChronicleSettings({ clock: false, earlierCount: 2 }), {
			clock: false,
			earlierCount: 5,
		})
		assert.deepEqual(readChronicleSettings({ earlierCount: 99 }).earlierCount, 50)
	})

	test('its requests: the read is the lore scope’s, the writes core’s; story:moved is scoped like lore:ranked', () => {
		assert.deepEqual(WIDGET_REQUEST_ASKERS['history-entries'], { scope: 'lore' })
		for (const kind of [
			'set-story-clock',
			'start-history-entry',
			'extend-graph',
			'summarize',
		] as const)
			assert.equal(WIDGET_REQUEST_ASKERS[kind], 'core', kind)
		assert.equal(WIDGET_EVENT_SCOPES['story:moved'], 'lore')
		assert.equal(widgetEventHeard('story:moved', { owner: 'acme.dice' }), false)
		assert.equal(
			widgetEventHeard('story:moved', { owner: 'acme.dice', grants: ['lore'] }),
			true,
		)
		assert.equal(widgetEventHeard('story:moved', { owner: 'core' }), true)
	})
})

describe('the clock', () => {
	test('Next steps as precisely as the date: a day, a month, else a year; nothing with no present', () => {
		assert.deepEqual(chronicleStep({ year: 3, month: 2, day: 9 }), {
			by: 1,
			unit: 'days',
			label: 'Next day',
		})
		assert.deepEqual(chronicleStep({ year: 3, month: 2 }), {
			by: 1,
			unit: 'months',
			label: 'Next month',
		})
		assert.deepEqual(chronicleStep({ year: 3 }), { by: 1, unit: 'years', label: 'Next year' })
		assert.equal(chronicleStep(null), null)
	})

	test('Move the clock… starts from the present and reads back its shape, never the calendar', () => {
		const draft = chronicleClockDraft({ year: 412, month: 3, day: 5, hour: 22, minute: 30 })
		assert.deepEqual(draft, { year: '412', month: '3', day: '5', hour: '22', minute: '30' })
		assert.deepEqual(chronicleClockFromDraft(draft), {
			to: { year: 412, month: 3, day: 5, hour: 22, minute: 30 },
		})
		assert.deepEqual(chronicleClockDraft(null), {
			year: '',
			month: '',
			day: '',
			hour: '',
			minute: '',
		})
		assert.deepEqual(chronicleClockFromDraft({ ...draft, minute: '' }).to, {
			year: 412,
			month: 3,
			day: 5,
			hour: 22,
			minute: 0,
		})
		assert.deepEqual(
			chronicleClockFromDraft({ year: '-12', month: '', day: '', hour: '', minute: '' }),
			{ to: { year: -12 } },
		)
		assert.equal(
			chronicleClockFromDraft({ ...draft, year: ' ' }).problem,
			'A date needs a year.',
		)
		assert.equal(
			chronicleClockFromDraft({ ...draft, month: '3.5' }).problem,
			'Write each part as a whole number.',
		)
		assert.equal(
			chronicleClockFromDraft({ ...draft, month: '' }).problem,
			'A day needs a month.',
		)
		assert.equal(
			chronicleClockFromDraft({ ...draft, hour: '' }).problem,
			'A minute needs an hour.',
		)
		// Month 13 is the calendar's to refuse (the page's), not the form's.
		assert.deepEqual(
			chronicleClockFromDraft({ year: '1', month: '13', day: '', hour: '', minute: '' }),
			{ to: { year: 1, month: 13 } },
		)
	})
})

describe('the view', () => {
	test('before an answer it waits; with no lorebook it says so in one line', () => {
		assert.equal(chronicleView(null, CHRONICLE_DEFAULTS, OWNER, t).state, 'loading')
		const none = chronicleView(answer({ lorebookId: null }), CHRONICLE_DEFAULTS, OWNER, t)
		assert.equal(none.state, 'no-book')
		assert.equal(none.empty, 'This session reads no lorebook.')
		assert.equal(none.clock, null)
	})

	test("the owner's clock head: following the line, with Next and Move, no Follow", () => {
		const v = chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t)
		assert.equal(v.clock!.date, '5 March, Year 412')
		assert.equal(v.clock!.note, "Following the line's present")
		assert.equal(v.clock!.behind, null)
		assert.deepEqual(v.clock!.step, { by: 1, unit: 'days', label: 'Next day' })
		assert.equal(v.clock!.canMove, true)
		assert.equal(v.clock!.canFollow, false)
	})

	test("an own clock before the line's present: the chip names where the line is, and Follow is offered", () => {
		const v = chronicleView(
			answer({
				clock: {
					present: { year: 410 },
					label: 'Year 410',
					own: true,
					linePresent: { year: 412, month: 3, day: 5 },
					linePresentLabel: '5 March, Year 412',
					behind: true,
				},
			}),
			CHRONICLE_DEFAULTS,
			OWNER,
			t,
		)
		assert.equal(v.clock!.note, "This session's own clock")
		assert.equal(v.clock!.behind, 'The line is at 5 March, Year 412')
		assert.ok(v.clock!.behindTitle)
		assert.deepEqual(v.clock!.step, { by: 1, unit: 'years', label: 'Next year' })
		assert.equal(v.clock!.canFollow, true)
	})

	test('no present at all: no date, no step, still Move', () => {
		const v = chronicleView(
			answer({
				clock: {
					present: null,
					label: '',
					own: false,
					linePresent: null,
					linePresentLabel: '',
					behind: false,
				},
				current: null,
				scenes: [],
				earlier: [],
				earlierTotal: 0,
			}),
			CHRONICLE_DEFAULTS,
			OWNER,
			t,
		)
		assert.equal(v.clock!.date, 'No date yet')
		assert.equal(v.clock!.step, null)
		assert.equal(v.clock!.canMove, true)
		assert.equal(v.now, null)
		assert.equal(v.nowEmpty, 'No history entries yet. Open the lorebook to write the first.')
		assert.equal(v.earlierHead, null)
	})

	test('Now, its scenes in colour order, Summarize and Extend graph — the owner’s', () => {
		const v = chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t)
		assert.deepEqual(v.now, {
			id: 9,
			date: '5 March, Year 412',
			firstLine: 'What happened in 412',
			blank: false,
			scenes: '2 scenes',
		})
		assert.deepEqual(
			v.scenes.map((s) => [s.name, s.span, s.swatch]),
			[
				['The duel', '6 lines', 0],
				['Untitled scene', '1 line', 9 % CHRONICLE_SWATCHES],
			],
		)
		assert.equal(v.canWrite, true)
		assert.equal(v.canSummarize, true)
		assert.deepEqual(v.extend && [v.extend.count, v.extend.label], [2, 'Extend graph (2)'])
		assert.equal(
			chronicleView(answer({ ungraphedScenes: 0 }), CHRONICLE_DEFAULTS, OWNER, t).extend,
			null,
		)
		assert.equal(
			chronicleView(answer({ opensScenes: false }), CHRONICLE_DEFAULTS, OWNER, t)
				.canSummarize,
			false,
		)
		assert.equal(
			chronicleView(answer({ scenes: [] }), CHRONICLE_DEFAULTS, OWNER, t).scenesEmpty,
			'No scenes from this session under it yet.',
		)
	})

	test('Earlier: newest first, cut at earlierCount, with how many more the lorebook holds', () => {
		const many = Array.from({ length: 12 }, (_, i) => entry(100 - i, 411 - i))
		const v = chronicleView(
			answer({ earlier: many, earlierTotal: 30 }),
			{ clock: true, earlierCount: 5 },
			OWNER,
			t,
		)
		assert.equal(v.earlierHead, 'Earlier (30)')
		assert.deepEqual(
			v.earlier.map((e) => e.id),
			[100, 99, 98, 97, 96],
		)
		assert.equal(v.earlierMore, '25 more in the lorebook')
		const blank = chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t).earlier[1]!
		assert.deepEqual(
			[blank.firstLine, blank.blank, blank.scenes],
			['Nothing written yet', true, '0 scenes'],
		)
		assert.equal(chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t).earlierMore, null)
	})

	test('a guest seat reads, never writes: no step, no Move, no Start, no Summarize, no Extend', () => {
		const v = chronicleView(answer(), CHRONICLE_DEFAULTS, GUEST, t)
		assert.equal(v.clock!.date, '5 March, Year 412')
		assert.equal(v.clock!.step, null)
		assert.equal(v.clock!.canMove, false)
		assert.equal(v.canWrite, false)
		assert.equal(v.canSummarize, false)
		assert.equal(v.extend, null)
	})

	test("not the lorebook's owner: the clock alone, and one line where the history would be", () => {
		const v = chronicleView(
			answer({
				ownerOnly: true,
				current: null,
				scenes: [],
				earlier: [],
				earlierTotal: 0,
				ungraphedScenes: 0,
			}),
			CHRONICLE_DEFAULTS,
			OWNER,
			t,
		)
		assert.equal(v.state, 'ready')
		assert.equal(v.clock!.canMove, false)
		assert.match(v.ownerOnly!, /lorebook owner's/)
		assert.equal(v.now, null)
		assert.equal(v.nowEmpty, null)
	})

	test('clock off: no head, the rest as before', () => {
		const v = chronicleView(answer(), { clock: false, earlierCount: 10 }, OWNER, t)
		assert.equal(v.clock, null)
		assert.equal(v.now!.id, 9)
	})
})

describe('🚧 live scenes (PROPOSAL-live-scenes §7, lane D)', () => {
	const open = {
		id: 3,
		name: 'Scene 3 · Day 12',
		channel: 'main',
		since: 'Day 12',
		lineCount: 9,
		order: 2,
		cast: [
			{ name: 'Vell', evidence: 'spoke 4 times' },
			{ name: 'Mara', evidence: 'named twice' },
		],
	}
	const live = (over: Partial<HistoryEntriesV1> = {}) =>
		answer({
			scenes: [
				{ id: 1, name: 'The duel', lineCount: 6, order: 0, summarized: true, graphed: false, summaryStatus: 'done' },
				{ id: 2, name: 'Scene 2', lineCount: 4, order: 1, summarized: false, graphed: false, summaryStatus: 'failed' },
				{ id: 3, name: 'Scene 3 · Day 12', lineCount: 9, order: 2, summarized: false, graphed: false, summaryStatus: 'none' },
			],
			openScene: open,
			summaryMode: 'onRequest',
			unsummarizedScenes: 1,
			...over,
		})

	test('the Open scene card: name, since when, its lines, the proposed cast with evidence, Close and Close and summarize', () => {
		const v = chronicleView(live(), CHRONICLE_DEFAULTS, OWNER, t)
		assert.deepEqual(v.openScene, {
			id: 3,
			name: 'Scene 3 · Day 12',
			since: 'since Day 12',
			span: '9 lines',
			swatch: 2,
			cast: open.cast,
			canClose: true,
			canCloseAndSummarize: true,
			note: null,
		})
		assert.equal(chronicleView(live({ openScene: null }), CHRONICLE_DEFAULTS, OWNER, t).openScene, null)
		assert.equal(chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t).openScene, null, 'a host from before the field')
	})

	test('each row: its dot, and Summarize only where the summary is not written, not running and the scene is closed', () => {
		const v = chronicleView(live(), CHRONICLE_DEFAULTS, OWNER, t)
		assert.deepEqual(
			v.scenes.map((s) => [s.id, s.status, s.statusLabel, s.open, s.canSummarize]),
			[
				[1, 'done', 'Summarized', false, false],
				[2, 'failed', 'The summary failed', false, true],
				[3, 'none', 'Not summarized', true, false],
			],
		)
		assert.equal(
			chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t).scenes[0]!.status,
			'done',
			'a summary written before the status existed reads done',
		)
		assert.deepEqual(v.summarizeAll && [v.summarizeAll.count, v.summarizeAll.label], [1, 'Summarize all (1)'])
		assert.equal(chronicleView(live({ unsummarizedScenes: 0 }), CHRONICLE_DEFAULTS, OWNER, t).summarizeAll, null)
	})

	test("🚧 a scene's applied summary says what it was written up to (sprint 2)", () => {
		const base = { name: 'S', lineCount: 3, order: 0, summarized: true, graphed: false }
		const v = chronicleView(
			live({
				scenes: [
					{ id: 1, ...base, loreSources: { fromMessageId: 1, throughMessageId: 4, throughLabel: '3 Oct, 14:20' } },
					{ id: 2, ...base },
					{ id: 3, ...base, loreSources: { fromMessageId: 1, throughMessageId: 4, throughLabel: '  ' } },
				],
			}),
			CHRONICLE_DEFAULTS,
			OWNER,
			t,
		)
		assert.deepEqual(
			v.scenes.map((s) => s.writtenFrom),
			['Written from the story up to 3 Oct, 14:20', null, null],
		)
	})

	test('🚧 a finished run waiting for review (§15 G8): its own dot and Ready to review, never Summarize', () => {
		const reviewing = live({
			scenes: [
				{ id: 4, name: 'Scene 4', lineCount: 3, order: 0, summarized: true, graphed: false, summaryStatus: 'review' },
				{ id: 5, name: 'Scene 5', lineCount: 2, order: 1, summarized: false, graphed: false, summaryStatus: 'failed' },
			],
			openScene: null,
		})
		const v = chronicleView(reviewing, CHRONICLE_DEFAULTS, OWNER, t)
		assert.deepEqual(
			v.scenes.map((s) => [s.id, s.status, s.statusLabel, s.canSummarize, s.canReview]),
			[
				[4, 'review', 'Ready to review', false, true],
				[5, 'failed', 'The summary failed', true, false],
			],
		)
	})

	test('On close: Close summarizes by itself, so no Close and summarize — and the card says so', () => {
		const v = chronicleView(live({ summaryMode: 'onClose' }), CHRONICLE_DEFAULTS, OWNER, t)
		assert.equal(v.openScene!.canClose, true)
		assert.equal(v.openScene!.canCloseAndSummarize, false)
		assert.equal(v.openScene!.note, 'Its summary runs when it closes.')
	})

	test('Never: no Summarize anywhere — not on a row, not all, not with the close', () => {
		const v = chronicleView(live({ summaryMode: 'never' }), CHRONICLE_DEFAULTS, OWNER, t)
		assert.equal(v.summarizeAll, null)
		assert.ok(v.scenes.every((s) => !s.canSummarize))
		assert.equal(v.openScene!.canCloseAndSummarize, false)
		assert.equal(v.openScene!.note, null)
		assert.equal(v.openScene!.canClose, true)
	})

	test('a guest reads the card and the dots, and presses nothing', () => {
		const v = chronicleView(live(), CHRONICLE_DEFAULTS, GUEST, t)
		assert.equal(v.openScene!.canClose, false)
		assert.equal(v.openScene!.canCloseAndSummarize, false)
		assert.equal(v.summarizeAll, null)
		assert.ok(v.scenes.every((s) => !s.canSummarize))
	})

	test('its two new requests are core’s alone', () => {
		assert.equal(WIDGET_REQUEST_ASKERS['summarize-scenes'], 'core')
		assert.equal(WIDGET_REQUEST_ASKERS['decide-scene-cue'], 'core')
	})
})

describe('🚧 ★S2-1b: Not yet compiled', () => {
	const sc = (id: number, over: Partial<HistorySceneV1> = {}): HistorySceneV1 => ({
		id,
		name: `Scene ${id}`,
		lineCount: 3,
		order: id,
		summarized: false,
		graphed: false,
		...over,
	})
	const days = [
		{ date: { year: 412, month: 3, day: 6 }, label: '6 March, Year 412', scenes: [sc(10), sc(11)] },
		{ date: { year: 413 }, label: '', scenes: [sc(12)] },
		{ date: null, label: '', scenes: [sc(13, { name: null })] },
	]
	const view = (over: Partial<HistoryEntriesV1> = {}, viewer: ViewerV1 = OWNER) =>
		chronicleView(answer({ unfiledDays: days, ...over }), CHRONICLE_DEFAULTS, viewer, t)

	test('days in the answer’s order with their label, Undated for a null date, and the count words', () => {
		const v = view()
		assert.deepEqual(
			v.unfiled.map((d) => [d.key, d.date, d.count, d.scenes.map((s) => s.id)]),
			[
				['412-3-6', '6 March, Year 412', '2 scenes', [10, 11]],
				['413--', '413', '1 scene', [12]],
				['undated', 'Undated', '1 scene', [13]],
			],
		)
	})

	test('each row is what the same scene gives under Scenes: its dot and Summarize', () => {
		const same = sc(20, { summaryStatus: 'failed' })
		const v = view({ scenes: [same], unfiledDays: [{ date: null, label: '', scenes: [same, sc(21, { name: null })] }] })
		assert.deepEqual(v.unfiled[0]!.scenes[0], v.scenes[0])
		assert.equal(v.unfiled[0]!.scenes[0]!.canSummarize, true)
		assert.equal(v.unfiled[0]!.scenes[0]!.statusLabel, 'The summary failed')
		assert.equal(v.unfiled[0]!.scenes[1]!.name, 'Untitled scene')
	})

	test('a day with no scenes is dropped; an older host’s answer gives none', () => {
		assert.deepEqual(
			view({ unfiledDays: [{ date: null, label: '', scenes: [] }, days[1]!] }).unfiled.map((d) => d.key),
			['413--'],
		)
		assert.deepEqual(chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t).unfiled, [])
	})

	test('drawn while loading, with no lorebook or owner-only: nothing', () => {
		assert.deepEqual(chronicleView(null, CHRONICLE_DEFAULTS, OWNER, t).unfiled, [])
		assert.deepEqual(view({ lorebookId: null }).unfiled, [])
		assert.deepEqual(view({ ownerOnly: true }).unfiled, [])
	})

	test('filled when no history entry is current', () => {
		const v = view({ current: null, scenes: [] })
		assert.equal(v.now, null)
		assert.equal(v.unfiled.length, 3)
	})
})

describe('🚧 ★S6-1: Compile per day', () => {
	const sc = (id: number): HistorySceneV1 => ({
		id,
		name: `Scene ${id}`,
		lineCount: 3,
		order: id,
		summarized: false,
		graphed: false,
	})
	const dated = { year: 412, month: 3, day: 6 }
	const days = [
		{ date: dated, label: '6 March, Year 412', scenes: [sc(10)] },
		{ date: null, label: '', scenes: [sc(13)] },
	]
	const view = (viewer: ViewerV1, over: Partial<HistoryEntriesV1> = {}) =>
		chronicleView(answer({ unfiledDays: days, ...over }), CHRONICLE_DEFAULTS, viewer, t)

	test('the owner’s day carries its own date, the word Compile and the day’s title', () => {
		const v = view(OWNER)
		assert.deepEqual(v.unfiled[0]!.compile, {
			date: dated,
			label: 'Compile',
			title:
				"Compile this day's scenes into the history entry of 6 March, Year 412, making it if there is none",
		})
		assert.deepEqual(v.unfiled[1]!.compile, {
			date: null,
			label: 'Compile',
			title: 'Compile the undated scenes into the newest dated history entry, making one if there is none',
		})
	})

	test('a guest sees the days without a Compile; owner-only has no days', () => {
		assert.deepEqual(
			view(GUEST).unfiled.map((d) => d.compile),
			[null, null],
		)
		assert.deepEqual(view(OWNER, { ownerOnly: true }).unfiled, [])
	})

	test('the request is core’s to ask and rides the session’s API', () => {
		assert.equal(WIDGET_REQUEST_ASKERS['compile-history-entry'], 'core')
		assert.equal(WIDGET_REQUEST_APIS['compile-history-entry'], 'session')
	})
})

/** Mount a core widget from source with nothing to show (owner R10, 2026-11-05: an empty widget draws no placeholder text). */
async function mountEmpty(slug: string, requests?: (kind: string) => unknown, settings: Record<string, unknown> = {}) {
	return mountComponent({
		root: CORE_CATALOG,
		entry: `components/shared/${slug}/${slug}.ts`,
		owner: 'core',
		timeoutMs: 60_000,
		context: { session: { id: 1, name: 'Proof' }, settings, viewer: { userId: 1, isAdmin: false, isGuest: false } },
		...(requests ? { requests: requests as never } : {}),
	})
}

test('a Chronicle with no lorebook draws nothing (owner R10)', { timeout: 120_000 }, async () => {
	const view = await mountEmpty('chronicle', () => answer({ lorebookId: null }))
	try {
		await view.settle()
		assert.ok(view.query('[data-widget-part~="chronicle.root"]'), 'the root still mounts')
		assert.equal(view.query('[data-widget-part~="chronicle.empty"]') === null, true)
		assert.equal((view.root.textContent ?? '').trim(), '')
	} finally {
		await view.unmount()
	}
})

describe('🚧 a lorebook with no timeline', () => {
	const sc = (id: number, order: number): HistorySceneV1 => ({
		id,
		name: `Scene ${id}`,
		lineCount: 3,
		order,
		summarized: false,
		graphed: false,
	})
	const group = [{ date: null, label: '', scenes: [sc(5, 2), sc(3, 0), sc(4, 1)] }]
	const open = {
		id: 5,
		name: null,
		since: 'Friday, 2 March, Year 1',
		lineCount: 2,
		order: 2,
		cast: [],
	} as unknown as NonNullable<HistoryEntriesV1['openScene']>
	const timeless = (over: Partial<HistoryEntriesV1> = {}) =>
		answer({ timeline: false, unfiledDays: group, openScene: open, ...over })

	test('the owner reads the session’s scenes in the answer’s order, and nothing dated', () => {
		const v = chronicleView(timeless(), CHRONICLE_DEFAULTS, OWNER, t)
		assert.equal(v.clock, null)
		assert.equal(v.now, null)
		assert.deepEqual(v.earlier, [])
		assert.equal(v.earlierHead, null)
		assert.equal(v.earlierMore, null)
		assert.deepEqual(v.unfiled, [])
		assert.equal(v.nowEmpty, null)
		assert.equal(v.scenesEmpty, null)
		assert.deepEqual(
			v.scenes.map((s) => s.id),
			[5, 3, 4],
		)
		assert.equal(v.openScene!.since, '')
		assert.equal(v.canSummarize, true)
		assert.notEqual(v.extend, null)
	})

	test('no clock whether the clock setting is on or off', () => {
		for (const clock of [true, false])
			assert.equal(
				chronicleView(timeless(), { ...CHRONICLE_DEFAULTS, clock }, OWNER, t).clock,
				null,
			)
	})

	test('a guest gets no clock and the sentence without history entries', () => {
		const v = chronicleView(timeless({ ownerOnly: true }), CHRONICLE_DEFAULTS, GUEST, t)
		assert.equal(v.clock, null)
		assert.equal(v.ownerOnly, "This session's scenes are its lorebook owner's to read.")
	})

	test('timeline true and absent read as a timeline: the same view as today', () => {
		assert.deepEqual(
			chronicleView(answer({ timeline: true }), CHRONICLE_DEFAULTS, OWNER, t),
			chronicleView(answer(), CHRONICLE_DEFAULTS, OWNER, t),
		)
		const guest = chronicleView(
			answer({ timeline: true, ownerOnly: true }),
			CHRONICLE_DEFAULTS,
			GUEST,
			t,
		)
		assert.equal(
			guest.ownerOnly,
			"This session's history entries and scenes are its lorebook owner's to read.",
		)
		assert.equal(
			chronicleView(answer({ ownerOnly: true }), CHRONICLE_DEFAULTS, GUEST, t).ownerOnly,
			guest.ownerOnly,
		)
	})

	test('mounted: a note in the clock’s place, no Now, the scenes with Open in lorebook', { timeout: 120_000 }, async () => {
		const view = await mountEmpty('chronicle', () =>
			timeless({ unfiledDays: [{ date: null, label: '', scenes: [sc(3, 0), sc(4, 1)] }], openScene: null }),
		)
		try {
			await view.settle()
			assert.equal(view.query('[data-widget-part~="chronicle.clock"]') === null, true)
			assert.equal(view.query('[data-widget-part~="chronicle.now"]') === null, true)
			const note = view.query('[data-widget-part~="chronicle.note"]')
			assert.equal(note === null, false)
			assert.equal(
				note?.textContent?.trim(),
				'This lorebook keeps no timeline, so there are no story dates here.',
			)
			const scenes = view.query('[data-widget-part~="chronicle.scenes"]')
			assert.equal(scenes === null, false)
			assert.equal(
				scenes?.querySelector('[data-widget-part~="chronicle.heading"]')?.textContent?.trim(),
				'Scenes',
			)
			assert.equal(scenes?.querySelectorAll('[data-widget-part~="chronicle.scene"]').length, 2)
			assert.equal(scenes?.querySelector('[data-widget-part~="chronicle.open"]') === null, false)
		} finally {
			await view.unmount()
		}
	})
})

describe('🚧 Move the clock, with the book’s month names', () => {
	// The host's vocabulary has no native select: the month is an `sp-combobox`.
	const MONTH = 'sp-combobox[data-widget-part~="chronicle.field-input"]'

	test('mounted: Month is a list of the names, Day appears with a month, Minute with an hour', { timeout: 120_000 }, async () => {
		const base = answer()
		const view = await mountEmpty('chronicle', () =>
			answer({
				clock: {
					...base.clock,
					present: { year: 412 },
					months: ['January', 'February', 'March'],
				},
			}),
		)
		try {
			await view.settle()
			await view.click('[data-widget-part~="chronicle.move"]')
			await view.settle()
			assert.equal(view.query(MONTH) === null, false)
			assert.equal(view.queryAll(`${MONTH} sp-option`).length, 4)
			// Year, Month and Hour: no Day without a month, no Minute without an hour.
			const parts = () => view.queryAll('[data-widget-part~="chronicle.field-input"]')
			assert.equal(parts().length, 3)
			await view.dispatch(MONTH, 'change', { value: '3' })
			await view.settle()
			assert.equal(parts().length, 4)
			// Year, Month, Day, Hour: the hour is the last.
			await view.input('[data-widget-part~="chronicle.fields"] label:last-of-type input', '9')
			await view.settle()
			assert.equal(parts().length, 5)
		} finally {
			await view.unmount()
		}
	})
})
