/**
 * Core's conversation as the component it ships as (C7): built by the CLI's
 * component bundler from `core-catalog/components/shared/messages/`, run in
 * a worker and mirrored through the host-element vocabulary — rendering the
 * log, following a streamed reply, editing a line through the `edit` verb —
 * and its block renderer's three form states (plans/29 R-15 *Forms*;
 * plans/30 U5d, U5f). Moved from the app with the source.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import type { ConversationDossierV1 } from '../core-catalog/src/shared/ui/conversation/index.js'
import type { MessageV1 } from '@serene-pub/sdk'
import { CORE_WIDGETS } from '@serene-pub/core-catalog'
import type { WidgetAction } from '@serene-pub/sdk'
import { mountComponent } from './harnessGuard.js'

const CORE_CATALOG = resolve(import.meta.dirname, '..', 'core-catalog')

const row = (id: number, role: string, content: string, extra: Record<string, unknown> = {}) => ({
	id,
	role,
	content,
	channel: 'main',
	characterId: role === 'assistant' ? 3 : null,
	personaId: role === 'user' ? 9 : null,
	createdAt: '2026-09-24T10:00:00Z',
	...extra,
})
const line = (name: string) => ({
	controllable: true,
	speaker: { name, ref: null, face: null, sprite: null },
	swipes: { show: false, right: false },
	embedding: 'hidden' as const,
})
const dossier: ConversationDossierV1 = {
	sessionId: 1,
	lines: { 1: line('You'), 2: line('Mira'), 3: line('Mira') },
	scenes: [],
	scened: [],
	hasOlder: false,
	loadingOlder: false,
	isOwner: true,
	cast: { sessionPersonas: [], sessionCharacters: [] },
	writes: { scenes: true, lore: true },
	debugPrompts: false,
	selectForSummary: 0,
	summaryEnded: 0,
	composer: {
		draft: { content: '', write: 0 },
		personas: [{ personaId: 9, name: 'You' }],
		personaId: 9,
		addPersona: false,
		hidden: false,
		channels: ['main'],
		usage: null,
		tabs: [],
		actions: false,
		notice: false,
		overflow: [],
		palette: [],
		newest: null,
		sendTonal: false,
	},
	turn: { order: [], candidates: [], show: false, canChoose: false },
	readOnly: null,
	state: { ledgers: {}, pending: {}, waiting: [] },
	appBackground: false,
}
const edit: WidgetAction = {
	key: 'edit',
	specSlug: 'core',
	name: 'Edit',
	icon: 'pencil',
	slash: 'edit',
	audience: { see: ['participant'], act: ['item'] },
	venue: 'message',
	origin: 'core',
	floor: false,
	canAct: true,
	itemGated: true,
	isNew: false,
	enabled: true,
	quick: true,
}

test("core's conversation component renders, streams and edits", { timeout: 120_000 }, async () => {
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		// Core's box, as the page mounts it: its host views and its focus are core's to place,
		// and its ids its native copy's (the page navigates by `#message-<id>`).
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), row(2, 'assistant', 'Hi! *waves*')],
			settings: {},
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(
			view.queryAll('[data-widget-part~="messages.message-name"]').map((n) => n.textContent?.trim()),
			['You', 'Mira'],
		)
		assert.deepEqual(
			view.queryAll('sp-message-body').map((b) => b.getAttribute('text')),
			['Hello there', 'Hi! *waves*'],
		)

		// A reply streaming in: it arrives generating, grows, and settles.
		await view.push('messages', [
			row(1, 'user', 'Hello there'),
			row(2, 'assistant', 'Hi! *waves*'),
			row(3, 'assistant', 'Once upon', { isGenerating: true }),
		])
		const last = () => view.queryAll('sp-message-body').at(-1)!
		assert.equal(last().getAttribute('text'), 'Once upon')
		assert.equal(last().hasAttribute('streaming'), true)
		await view.push('messages', [
			row(1, 'user', 'Hello there'),
			row(2, 'assistant', 'Hi! *waves*'),
			row(3, 'assistant', 'Once upon a time.'),
		])
		assert.equal(last().getAttribute('text'), 'Once upon a time.')
		assert.equal(last().hasAttribute('streaming'), false)

		// Editing a line: its quick Edit, change the text, Save — the widget's
		// own edit mode, committed through the `edit` verb.
		const second = view.queryAll('[data-widget-part~="messages.message"]')[1]!
		/** Open the line's editor by its quick Edit; its field, marked for the harness. */
		const openEdit = async () => {
			await view.click(second.querySelector('button[aria-label="Edit"]')!)
			const field = second.querySelector('sp-composer-field')
			assert.ok(field, 'the editor opens with its field')
			field.setAttribute('data-proof', 'field')
			return field
		}
		const editing = () => second.querySelector('sp-composer-field') !== null
		const key = (k: string, held: { ctrl?: boolean; meta?: boolean } = {}) =>
			view.dispatch('[data-proof="field"]', 'key', { key: k, shift: false, ctrl: false, meta: false, ...held })
		// The page's field: it opens holding the line, takes the caret, and keeps
		// the edit's keys — Esc, and Ctrl/Cmd+Enter (Enter itself is a newline).
		const field = await openEdit()
		assert.equal(field.getAttribute('value'), 'Hi! *waves*')
		assert.equal(field.hasAttribute('autofocus'), true)
		assert.equal(field.getAttribute('keys'), 'Escape Control+Enter Meta+Enter')
		assert.equal(field.getAttribute('submit-on'), 'none')
		// Esc cancels, saving nothing.
		await key('Escape')
		assert.equal(editing(), false)
		assert.deepEqual(view.invoked, [])
		// Save, by the button…
		await openEdit()
		await view.dispatch('[data-proof="field"]', 'input', { value: 'Hi, friend!' })
		const save = view.queryAll('button').find((b) => /save/i.test(b.textContent ?? ''))!
		save.setAttribute('data-proof', 'save')
		await view.click('[data-proof="save"]')
		assert.deepEqual(view.invoked, [{ key: 'edit', messageId: 2, payload: { content: 'Hi, friend!' } }])
		assert.equal(editing(), false)
		// …and by Ctrl+Enter or Cmd+Enter; a bare Enter never saves.
		for (const held of [{ ctrl: true }, { meta: true }]) {
			await openEdit()
			await view.dispatch('[data-proof="field"]', 'input', { value: 'Hi, pal!' })
			await key('Enter')
			assert.equal(editing(), true)
			await key('Enter', held)
			assert.deepEqual(view.invoked.at(-1), { key: 'edit', messageId: 2, payload: { content: 'Hi, pal!' } })
			assert.equal(editing(), false)
		}
		assert.equal(view.invoked.length, 3)
	} finally {
		await view.unmount()
	}
})

/* ── 🚧 a copy's emptyState and timeFormat (owner ruling 2026-10-15) ─── */

test("a copy's emptyState is its empty log's words, and its timeFormat spells the change lines' story times", { timeout: 120_000 }, async () => {
	const head = [
		{
			ownerKey: 'world',
			ownerLabel: 'Proof',
			lines: [
				{
					key: 'c7',
					text: 'Time passes: 30 minutes (Year 1, Mo. 1, Day 1, 08:00 → Year 1, Mo. 1, Day 1, 08:30)',
					updatedBy: 'run:1',
					// The parts beside the words (core-catalog's `LedgerStoryTime`).
					storyTime: {
						kind: 'clock',
						head: 'Time passes: 30 minutes',
						from: { year: 1, month: 1, day: 1, hour: 8, minute: 0 },
						to: { year: 1, month: 1, day: 1, hour: 8, minute: 30 },
					},
				},
			],
		},
	]
	const mount = (settings: Record<string, unknown>) =>
		mountComponent({
			root: CORE_CATALOG,
			entry: 'components/shared/messages/messages.ts',
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			context: {
				session: { id: 1, name: 'Proof' },
				messages: [],
				settings,
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: { ...dossier, state: { ...dossier.state, head } } as ConversationDossierV1 },
			},
		})
	const floor = (view: { queryAll(s: string): Element[] }) =>
		view.queryAll('[data-widget-part~="messages.log-floor-text"]')[0]?.textContent?.trim()
	const headText = (view: { queryAll(s: string): Element[] }) =>
		view.queryAll('[data-widget-part~="messages.ledger-change"]').map((n) => n.textContent?.replace(/\s+/g, ' ').trim())

	const plain = await mount({})
	try {
		assert.equal(floor(plain), 'Send a message to start')
		assert.deepEqual(headText(plain), ['Time passes: 30 minutes (Year 1, Mo. 1, Day 1, 08:00 → Year 1, Mo. 1, Day 1, 08:30)'])
	} finally {
		await plain.unmount()
	}
	const pinned = await mount({
		emptyState: 'Your journal fills as the story unfolds.',
		timeFormat: 'Day {day}, {hh}:{mm}',
	})
	try {
		assert.equal(floor(pinned), 'Your journal fills as the story unfolds.')
		assert.deepEqual(headText(pinned), ['Time passes: 30 minutes (Day 1, 08:00 → Day 1, 08:30)'])
	} finally {
		await pinned.unmount()
	}
})

/* ── the ledger head (live scenes §15 G13) ───────────────────────────── */

test('time moved before anything was said is the ledger head: drawn on the empty log, then above the first line', { timeout: 120_000 }, async () => {
	const head = [
		{
			ownerKey: 'world',
			ownerLabel: 'Proof',
			lines: [{ key: 'c7', text: 'Time passes: 3 hours (Day 4, 09:00 → Day 4, 12:00)', updatedBy: 'run:1' }],
		},
	]
	const withHead = { ...dossier, state: { ...dossier.state, head } }
	const mount = (messages: ReturnType<typeof row>[], d: ConversationDossierV1) =>
		mountComponent({
			root: CORE_CATALOG,
			entry: 'components/shared/messages/messages.ts',
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			context: {
				session: { id: 1, name: 'Proof' },
				messages,
				settings: {},
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: d },
			},
		})
	const headText = (view: { queryAll(s: string): Element[] }) =>
		view.queryAll('[data-ledger-head]').map((n) => n.textContent?.replace(/\s+/g, ' ').trim())

	const empty = await mount([], withHead)
	try {
		assert.deepEqual(empty.refused, [])
		assert.deepEqual(headText(empty), ['Proof Time passes: 3 hours (Day 4, 09:00 → Day 4, 12:00)'])
		assert.ok(empty.queryAll('[data-ledger-head]')[0]!.closest('[data-widget-part~="messages.log-empty"]'))
	} finally {
		await empty.unmount()
	}

	const talking = await mount([row(1, 'user', 'Hello there'), row(2, 'assistant', 'Hi!')], withHead)
	try {
		const [drawn] = talking.queryAll('[data-ledger-head]')
		assert.ok(drawn, 'the head stays above the first line once there is one')
		const list = talking.queryAll('[data-widget-part~="messages.message-list"]')[0]!
		assert.equal(drawn!.compareDocumentPosition(list) & 4, 4, 'before the list (oldest first)')
		// Nothing waits on a line that does not exist: no proposals, no Review.
		assert.equal(drawn!.querySelector('[data-widget-part~="messages.ledger-review"]'), null)
	} finally {
		await talking.unmount()
	}

	// Older lines still to load: the head is not the conversation's head yet.
	const paged = await mount([row(5, 'user', 'Later')], { ...withHead, hasOlder: true })
	try {
		assert.deepEqual(headText(paged), [])
	} finally {
		await paged.unmount()
	}

	// No head sent — a host that predates it — draws nothing.
	const none = await mount([], dossier)
	try {
		assert.deepEqual(headText(none), [])
	} finally {
		await none.unmount()
	}
})

/* ── a line's time is the story's (owner 2026-11-06) ─────────────────── */

test('a stamped line shows its story time with the real time on hover; an unstamped line keeps the real one', { timeout: 120_000 }, async () => {
	const stamped = row(1, 'user', 'Morning', { storyClockYear: 412, storyClockMonth: 3, storyClockDay: 5, storyClockHour: 8, storyClockMinute: 30 })
	const old = row(2, 'assistant', 'Hi', { createdAt: '2026-09-24T10:00:00Z' })
	const mount = (settings: Record<string, unknown>) =>
		mountComponent({
			root: CORE_CATALOG,
			entry: 'components/shared/messages/messages.ts',
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			context: {
				session: { id: 1, name: 'Proof' },
				messages: [stamped, old],
				settings,
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: dossier },
			},
		})
	const times = (view: { queryAll(s: string): Element[] }) =>
		view.queryAll('[data-widget-part~="messages.message-time"]')
	const view = await mount({})
	try {
		assert.deepEqual(view.refused, [])
		const [first, second] = times(view)
		assert.equal(first?.textContent?.trim(), '08:30')
		assert.equal(first?.hasAttribute('data-story-time'), true)
		assert.equal(first?.getAttribute('title')?.startsWith('Year 412, Mo. 3, Day 5, 08:30 · written '), true)
		assert.equal(second?.hasAttribute('data-story-time'), false)
		assert.equal(second?.textContent?.trim() === '08:30', false)
		assert.equal((second?.getAttribute('title') ?? '').length > 0, true)
	} finally {
		await view.unmount()
	}
	const formatted = await mount({ timeFormat: '{day}/{month}' })
	try {
		assert.equal(times(formatted)[0]?.textContent?.trim(), '5/3')
	} finally {
		await formatted.unmount()
	}
})

/* ── folded sections (B4; D5, 2026-09-27) ─────────────────────────────── */

test('a reply\'s folded sections render collapsed above the body, and expand', { timeout: 120_000 }, async () => {
	const part = (id: number, ordinal: number, type: string, content: string, data: Record<string, unknown> | null = null) => ({
		id,
		messageId: 2,
		step: 0,
		revision: 0,
		ordinal,
		type,
		content,
		data,
	})
	const reply = row(2, 'assistant', 'The goblin bolts.', {
		activeRevisions: { '0': 0 },
		parts: [
			part(21, 1, 'core:section', '- Wren — draws her blade\n- The goblin — flees', {
				title: 'Plan',
				kind: 'plan',
				items: ['Wren — draws her blade', 'The goblin — flees'],
			}),
			part(22, 2, 'core:reasoning', 'It is cornered.'),
			part(23, 3, 'core:markdown', 'The goblin bolts.'),
		],
	})
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), reply],
			settings: {},
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		const msg = view.queryAll('[data-widget-part~="messages.message"]')[1]!
		const toggles = () =>
			[...msg.querySelectorAll('button[aria-expanded]')].map((b) => [
				b.textContent?.replace(/\s+/g, ' ').trim(),
				b.getAttribute('aria-expanded'),
			])
		// Both folds, Plan first, both collapsed; the body is the reply alone.
		assert.deepEqual(toggles(), [
			['Plan', 'false'],
			['Reasoning', 'false'],
		])
		const bodies = [...msg.querySelectorAll('sp-message-body')].map((b) => b.getAttribute('text'))
		assert.equal(bodies.at(-1), 'The goblin bolts.')
		// A collapsed fold's panel is not expanded, and is named by its button.
		const planButton = msg.querySelector('button[aria-expanded]')!
		const panelId = planButton.getAttribute('aria-controls')!
		const panel = () => view.root.querySelector(`[id="${panelId}"]`)!
		assert.equal(panel().hasAttribute('data-expanded'), false)
		// The plan is a list, item by item — never raw JSON.
		assert.deepEqual(
			[...panel().querySelectorAll('li')].map((li) => li.textContent?.trim()),
			['Wren — draws her blade', 'The goblin — flees'],
		)
		assert.doesNotMatch(panel().textContent ?? '', /[{[]/)
		// Expanding the Plan leaves Reasoning folded.
		planButton.setAttribute('data-proof', 'plan')
		await view.click('[data-proof="plan"]')
		assert.deepEqual(toggles(), [
			['Plan', 'true'],
			['Reasoning', 'false'],
		])
		assert.equal(panel().hasAttribute('data-expanded'), true)
	} finally {
		await view.unmount()
	}
})

const assetPart = (id: number, ordinal: number, type: string, content: string | null, data: Record<string, unknown> | null = null) => ({
	id,
	messageId: 2,
	step: 0,
	revision: 0,
	ordinal,
	type,
	content,
	data,
})

/** Core's conversation with one reply carrying `parts`; `editing` opens it in the editor. */
async function mountWithParts(parts: unknown[], opts: { requests?: (kind: string) => unknown; editable?: boolean } = {}) {
	const reply = row(2, 'assistant', 'The map.', { activeRevisions: { '0': 0 }, parts })
	return mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: (opts.requests ?? (() => undefined)) as never,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), reply],
			settings: {},
			...(opts.editable ? { actions: { message: { primary: [edit], overflow: [] } } } : {}),
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
}

const parts = (view: { queryAll(s: string): Element[] }, part: string) => view.queryAll(`[data-widget-part~="${part}"]`)

test("a reply's media draw in core's box: the media strip below the card as square tiles, a block's image where its plugin put it", { timeout: 120_000 }, async () => {
	const view = await mountWithParts([
		assetPart(21, 1, 'core:image', null, { assetId: 41, alt: 'A map of the Undercroft', width: 1600, height: 900 }),
		assetPart(22, 2, 'core:file', null, { assetId: 42, name: 'notes.txt', mime: 'text/plain', bytes: 2048 }),
		assetPart(23, 3, 'acme:card', null, { blocks: [{ kind: 'image', assetId: 43, alt: 'A sketch' }] }),
		assetPart(24, 4, 'core:markdown', 'The map.'),
	])
	try {
		// Nothing refused: the receiver takes the strip's media as the app's own files.
		assert.deepEqual(view.refused, [])
		const src = (part: string) => parts(view, part).map((n) => n.getAttribute('src'))
		// One image is a square tile too (note 40, 2026-10-03): the `thumb`
		// variant, cropped to fill the card — never a full-width preview.
		assert.deepEqual(src('messages.media-tile-img'), ['/media/41?v=thumb'])
		const [img] = parts(view, 'messages.media-tile-img')
		assert.equal(img?.getAttribute('alt'), 'A map of the Undercroft')
		assert.equal(img?.getAttribute('loading'), 'lazy')
		assert.equal(parts(view, 'messages.media-tile')[0]?.getAttribute('aria-label'), 'Open image A map of the Undercroft')
		assert.deepEqual(parts(view, 'messages.media-preview'), [])
		// Not drawn inline any more, and never as the unknown-type fold.
		assert.deepEqual(parts(view, 'messages.part-image-img'), [])
		assert.doesNotMatch(view.html(), /core:image|core:file/)
		// The block tree's image stays where its plugin put it.
		assert.deepEqual(src('messages.block-image'), ['/session-assets/43'])
		// A file is a square tile: its name, its size, a download link.
		const [file] = parts(view, 'messages.media-file')
		assert.equal(file?.getAttribute('href'), '/media/42?download=1')
		assert.equal(file?.getAttribute('download'), 'notes.txt')
		assert.equal(file?.getAttribute('rel'), 'noopener noreferrer')
		assert.equal(parts(view, 'messages.media-file-size')[0]?.textContent?.trim(), '2 KB')
		// BELOW the card, not in it (note 40): a cell of the message itself,
		// after its content — outside the body and the content a pack draws
		// its card on.
		const [strip] = parts(view, 'messages.media-strip')
		assert.equal(strip?.closest('[data-widget-part~="messages.message-content"]'), null)
		assert.ok(strip?.parentElement?.matches('[data-widget-part~="messages.message"]'))
		assert.ok(strip?.previousElementSibling?.matches('[data-widget-part~="messages.message-content"]'))
	} finally {
		await view.unmount()
	}
})

test('three images are square tiles, each named by its place, and a tile opens the lightbox on the message\'s images', { timeout: 120_000 }, async () => {
	const view = await mountWithParts([
		assetPart(21, 10, 'core:image', null, { assetId: 41, filename: 'a.png' }),
		assetPart(22, 11, 'core:image', null, { assetId: 42, filename: 'b.png' }),
		assetPart(23, 12, 'core:image', null, { assetId: 43, alt: 'The third' }),
	])
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(
			parts(view, 'messages.media-tile-img').map((n) => n.getAttribute('src')),
			['/media/41?v=thumb', '/media/42?v=thumb', '/media/43?v=thumb'],
		)
		assert.deepEqual(
			parts(view, 'messages.media-tile').map((n) => n.getAttribute('aria-label')),
			['Open image a.png, 1 of 3', 'Open image b.png, 2 of 3', 'Open image The third, 3 of 3'],
		)
		parts(view, 'messages.media-tile')[1]!.setAttribute('data-proof', 'tile')
		await view.click('[data-proof="tile"]')
		const asked = view.requested.filter((r) => r.kind === 'view-image')
		assert.deepEqual(asked.at(-1)?.params, {
			src: '/media/42',
			gallery: { srcs: ['/media/41', '/media/42', '/media/43'], index: 1, captions: ['a.png', 'b.png', 'The third'] },
		})
	} finally {
		await view.unmount()
	}
})

test('past six images the rest fold into a count chip that opens where the tiles stop', { timeout: 120_000 }, async () => {
	const view = await mountWithParts(
		Array.from({ length: 8 }, (_, i) => assetPart(30 + i, 10 + i, 'core:image', null, { assetId: 60 + i, filename: `p${i}.png` })),
	)
	try {
		assert.equal(parts(view, 'messages.media-tile').length, 5)
		const [more] = parts(view, 'messages.media-more')
		assert.equal(more?.textContent?.trim(), '+3')
		assert.equal(more?.getAttribute('aria-label'), 'Show 3 more images')
		more!.setAttribute('data-proof', 'more')
		await view.click('[data-proof="more"]')
		const asked = view.requested.filter((r) => r.kind === 'view-image').at(-1)
		assert.equal((asked?.params as { src: string }).src, '/media/65')
		assert.equal((asked?.params as { gallery: { index: number } }).gallery.index, 5)
	} finally {
		await view.unmount()
	}
})

test('an image whose file is gone says so instead of a broken image, and leaves the gallery', { timeout: 120_000 }, async () => {
	const view = await mountWithParts([
		assetPart(21, 10, 'core:image', null, { assetId: 41, filename: 'a.png' }),
		assetPart(22, 11, 'core:image', null, { assetId: 42, filename: 'gone.png' }),
	])
	try {
		parts(view, 'messages.media-tile-img')[1]!.setAttribute('data-proof', 'gone')
		await view.dispatch('[data-proof="gone"]', 'error')
		const [missing] = parts(view, 'messages.media-missing')
		assert.equal(missing?.textContent?.replace(/\s+/g, ' ').trim(), 'File no longer available')
		assert.equal(missing?.getAttribute('aria-label'), 'gone.png: file no longer available')
		assert.deepEqual(
			parts(view, 'messages.media-tile').map((n) => n.getAttribute('aria-label')),
			['Open image a.png'],
		)
	} finally {
		await view.unmount()
	}
})

test('the strip stays under a line being edited, and its ✕ asks the host to take that attachment off (D9)', { timeout: 120_000 }, async () => {
	const view = await mountWithParts([assetPart(21, 10, 'core:image', null, { assetId: 41, filename: 'a.png' })], { editable: true })
	try {
		// Read, not edited: no ✕.
		assert.deepEqual(parts(view, 'messages.media-remove'), [])
		const msg = parts(view, 'messages.message')[1]!
		await view.click(msg.querySelector('button[aria-label="Edit"]')!)
		assert.ok(msg.querySelector('sp-composer-field'), 'the line is in its editor')
		assert.equal(parts(view, 'messages.media-tile').length, 1)
		// D9 is remove-only: a line its viewer may edit offers ✕ on each attachment.
		const [remove] = parts(view, 'messages.media-remove')
		assert.equal(remove?.getAttribute('aria-label'), 'Remove a.png')
		remove!.setAttribute('data-proof', 'remove')
		await view.click('[data-proof="remove"]')
		assert.deepEqual(
			view.requested.filter((r) => r.kind === 'remove-attachment').map((r) => r.params),
			[{ messageId: 2, partId: 21 }],
		)
	} finally {
		await view.unmount()
	}
})

test('a row that arrives without its parts still folds its sections, from metadata', { timeout: 120_000 }, async () => {
	const reply = row(2, 'assistant', 'The goblin bolts.', {
		metadata: {
			reasoning: 'It is cornered.',
			swipes: {
				currentIdx: 1,
				history: ['First.', 'The goblin bolts.'],
				sectionsHistory: [null, [{ kind: 'plan', label: 'Plan', items: ['Wren — draws her blade'] }]],
			},
		},
	})
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), reply],
			settings: {},
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		const msg = view.queryAll('[data-widget-part~="messages.message"]')[1]!
		const toggles = () =>
			[...msg.querySelectorAll('button[aria-expanded]')].map((b) => [
				b.textContent?.replace(/\s+/g, ' ').trim(),
				b.getAttribute('aria-expanded'),
			])
		assert.deepEqual(toggles(), [
			['Plan', 'false'],
			['Reasoning', 'false'],
		])
		const button = msg.querySelector('button[aria-expanded]')!
		const panel = () => view.root.querySelector(`[id="${button.getAttribute('aria-controls')}"]`)!
		assert.deepEqual(
			[...panel().querySelectorAll('li')].map((li) => li.textContent?.trim()),
			['Wren — draws her blade'],
		)
		button.setAttribute('data-proof', 'plan')
		await view.click('[data-proof="plan"]')
		assert.equal(panel().hasAttribute('data-expanded'), true)
		assert.deepEqual(toggles()[0], ['Plan', 'true'])
	} finally {
		await view.unmount()
	}
})

/* ── the block renderer's form states ─────────────────────────────────── */

const choices = (over: Record<string, unknown> = {}) => ({
	kind: 'choices',
	id: 'q1',
	head: 47,
	addressee: 'character:12',
	question: 'Will you come to the festival?',
	actions: [
		{ fn: 'answer', action: 'core:spec/ask#answer', label: 'Yes', choice: 'yes' },
		{ fn: 'answer', action: 'core:spec/ask#answer', label: 'No', choice: 'no' },
	],
	...over,
})
const form = (over: Record<string, unknown> = {}) => ({
	kind: 'form',
	id: 'f1',
	head: 47,
	fn: 'rsvp',
	action: 'core:spec/ask#rsvp',
	addressee: 'character:12',
	question: 'How many are coming?',
	fields: { count: { type: 'integer', min: 0 } },
	...over,
})

/**
 * The renderer alone, drawn from `blocks`; `stale` names the blocks a verdict
 * calls superseded, and `asked` is every id the verdict was asked about, in order.
 */
async function drawBlocks(blocks: unknown[], stale?: string[]): Promise<{ html: string; asked: string[] }> {
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: resolve(import.meta.dirname, 'fixtures', 'core-blocks-view', 'blocks-view.ts'),
		owner: 'core',
		timeoutMs: 60_000,
		context: { props: { blocks, ...(stale ? { stale } : {}) } },
	})
	try {
		assert.deepEqual(view.refused, [])
		return { html: view.html(), asked: JSON.parse(view.query('.asked')?.textContent ?? 'null') }
	} finally {
		await view.unmount()
	}
}
const blocksHtml = async (blocks: unknown[], stale?: string[]) => (await drawBlocks(blocks, stale)).html

test('a live form shows its buttons', { timeout: 120_000 }, async () => {
	const out = await blocksHtml([choices()])
	assert.match(out, /Yes/)
	assert.match(out, /<button/)
	assert.doesNotMatch(out, /data-superseded="true"/)
	assert.doesNotMatch(out, /Superseded/)
})

test('a superseded form collapses to one quiet line, with no question and no buttons', { timeout: 120_000 }, async () => {
	const out = await blocksHtml([choices()], ['q1'])
	assert.match(out, /data-superseded="true"/)
	assert.match(out, /Superseded — the conversation moved on/)
	assert.doesNotMatch(out, /Will you come to the festival\?/)
	assert.doesNotMatch(out, /<button/)
	assert.doesNotMatch(out, /role="group"/)
	// The same for a `form` block.
	const f = await blocksHtml([form()], ['f1'])
	assert.match(f, /data-superseded="true"/)
	assert.match(f, /Superseded — the conversation moved on/)
	assert.doesNotMatch(f, /How many are coming\?/)
	assert.doesNotMatch(f, /<button/)
	assert.doesNotMatch(f, /<input/)
})

test('answered beats stale: an answered form stays answered when the channel has moved on', { timeout: 120_000 }, async () => {
	const out = await blocksHtml(
		[choices({ answered: { by: 'character:12', at: '2026-09-17T00:00:00Z', choice: 'yes' } })],
		['q1'],
	)
	assert.match(out, /data-answered="true"/)
	assert.match(out, /Answered/)
	assert.doesNotMatch(out, /data-superseded="true"/)
	assert.doesNotMatch(out, /<button/)
})

test('an answered text form shows its answer beside Answered, as a choice shows its option', { timeout: 120_000 }, async () => {
	const out = await blocksHtml([
		form({ answered: { by: 'character:12', at: '2026-10-15T00:00:00Z', value: 'Ann' } }),
	])
	assert.match(out, /data-answered="true"/)
	assert.match(out, /Answered<\/span>[^·]{0,40}· Ann/)
	assert.doesNotMatch(out, /<input/)
	// Answered before the value was stamped: the bare word, no dangling dot.
	const bare = await blocksHtml([form({ answered: { by: 'character:12', at: '2026-10-15T00:00:00Z' } })])
	assert.match(bare, /Answered/)
	assert.doesNotMatch(bare, /· /)
})

test('the verdict is asked per block, a block inside a group too', { timeout: 120_000 }, async () => {
	const { html: out, asked } = await drawBlocks(
		[
			choices({ id: 'a' }),
			{ kind: 'group', blocks: [choices({ id: 'b' })] },
			{ kind: 'kv', rows: [{ label: 'Where', value: 'the square' }] },
		],
		['b'],
	)
	// Once for each form block, the grouped one too, and never for the kv block.
	assert.deepEqual(asked, ['a', 'b'])
	// Only the grouped block is superseded; the first keeps its buttons.
	assert.equal(out.split('data-superseded="true"').length, 2)
	assert.match(out, /<button/)
})

test('with no verdict handed down, nothing is superseded', { timeout: 120_000 }, async () => {
	const out = await blocksHtml([choices()])
	assert.doesNotMatch(out, /Superseded/)
})

/* ── the view state the conversation keeps across mounts ──────────────── */

test('what the conversation saves comes back as its state on the next mount', { timeout: 120_000 }, async () => {
	const entry = resolve(import.meta.dirname, 'fixtures', 'core-widget-ref', 'saved.ts')
	const first = await mountComponent({ root: CORE_CATALOG, entry, owner: 'core', timeoutMs: 60_000, context: {} })
	let saved: unknown
	try {
		assert.equal(first.query('.held')?.textContent, 'null')
		await first.click('.save')
		assert.deepEqual(first.saved, [{ enterHint: 'seen' }])
		saved = first.saved.at(-1)
	} finally {
		await first.unmount()
	}
	const second = await mountComponent({ root: CORE_CATALOG, entry, owner: 'core', timeoutMs: 60_000, context: { state: saved } })
	try {
		assert.equal(second.query('.held')?.textContent, JSON.stringify({ enterHint: 'seen' }))
	} finally {
		await second.unmount()
	}
})

test("a clone of the conversation in a box not granted `session:full` says so — never 'Loading session…' forever", { timeout: 120_000 }, async () => {
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		timeoutMs: 60_000,
		grants: [],
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there')],
			settings: {},
			scoped: { session_full: dossier },
		},
	})
	try {
		assert.equal(view.query('[data-scope-not-granted]')?.getAttribute('data-scope-not-granted'), 'session:full')
		assert.match(view.query('[data-scope-not-granted]')?.textContent ?? '', /not been granted/)
		assert.doesNotMatch(view.root.textContent ?? '', /Loading session/)
		// Granted at runtime: the notice goes; the dossier, once posted, draws the log.
		await view.setGrants(['session:full'])
		assert.equal(view.query('[data-scope-not-granted]') === null, true)
		await view.push('scoped', { session_full: dossier })
		assert.deepEqual(view.queryAll('sp-message-body').map((b) => b.getAttribute('text')), ['Hello there'])
	} finally {
		await view.unmount()
	}
})

/* ── a request in flight at unmount is declined, and that is not a failure ─ */

/**
 * Mount the conversation, let the composer's debounced `draft` go out, and
 * unmount — returning what reached stderr meanwhile (the worker's console
 * rides the parent's `process.stderr`).
 */
async function stderrAcrossDraft(requests: (kind: string) => unknown): Promise<string> {
	const written: string[] = []
	const write = process.stderr.write.bind(process.stderr)
	process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => {
		written.push(String(chunk))
		return (write as (...a: unknown[]) => boolean)(chunk, ...rest)
	}) as typeof process.stderr.write
	try {
		const view = await mountComponent({
			root: CORE_CATALOG,
			entry: 'components/shared/composer/composer.ts',
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			requests: requests as never,
			context: {
				session: { id: 1, name: 'Proof' },
				messages: [row(1, 'user', 'Hello there')],
				settings: {},
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: dossier },
			},
		})
		try {
			// The composer tells the host its draft 150ms after it settles.
			const deadline = Date.now() + 10_000
			while (!view.requested.some((r) => r.kind === 'draft') && Date.now() < deadline)
				await new Promise((r) => setTimeout(r, 50))
			assert.ok(view.requested.some((r) => r.kind === 'draft'), 'the composer sent its draft')
			await view.settle()
		} finally {
			await view.unmount()
		}
		// The worker's stderr is forwarded asynchronously.
		await new Promise((r) => setTimeout(r, 300))
	} finally {
		process.stderr.write = write
	}
	return written.join('')
}

test('a draft still pending at unmount is declined quietly — nothing on stderr', { timeout: 120_000 }, async () => {
	const out = await stderrAcrossDraft(() => new Promise(() => {}))
	assert.doesNotMatch(out, /conversation: draft/)
	assert.doesNotMatch(out, /unmounted before it answered/)
})

test('a draft the host really declines is still logged', { timeout: 120_000 }, async () => {
	const out = await stderrAcrossDraft((kind) => {
		if (kind === 'draft') throw new Error('the draft store is full')
		return new Promise(() => {})
	})
	assert.match(out, /conversation: draft — the draft store is full/)
})

/* ── the host's draft writes (lair pass D1) ─────────────────────────────── */

/**
 * The composer owns the draft between the host's writes, and takes every
 * write — whatever its field holds — once: a spent action's clear reaches a
 * field that still says what was sent, and a dossier re-posted for anything
 * else leaves the person's typing alone. Compared as text: the field's
 * written value and the draft the composer reports (`draft`), which is what
 * the host saves and a reload opens with.
 */
test("a host write replaces the composer's draft; the same write re-posted does not", { timeout: 120_000 }, async () => {
	const withDraft = (content: string, write: number) => ({ ...dossier, composer: { ...dossier.composer, draft: { content, write } } })
	const mount = (d: ConversationDossierV1) =>
		mountComponent({
			root: CORE_CATALOG,
			entry: 'components/shared/composer/composer.ts',
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			requests: () => undefined,
			context: {
				session: { id: 1, name: 'Proof' },
				messages: [row(1, 'user', 'Hello there')],
				settings: {},
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: d },
			},
		})
	const FIELD = '[data-widget-part~="messages.composer"] sp-composer-field, sp-composer-field'
	/** The draft the composer last reported, once its 150ms debounce has gone out. */
	const reported = async (view: Awaited<ReturnType<typeof mount>>) => {
		await new Promise((r) => setTimeout(r, 400))
		await view.settle()
		return view.requested.filter((r) => r.kind === 'draft').at(-1)?.params.content
	}
	const view = await mount(withDraft('go north', 1))
	let saved: unknown
	try {
		const field = () => view.query(FIELD)!.getAttribute('value')
		// Opened with the kept draft.
		assert.equal(field(), 'go north')
		assert.equal(await reported(view), 'go north')
		// The person types on; the dossier is re-posted with the same write (a run erred: nothing spent).
		await view.dispatch(FIELD, 'input', { value: 'sneak past' })
		await view.push('scoped', { session_full: withDraft('go north', 1) })
		assert.equal(await reported(view), 'sneak past')
		// A spent action: the host writes an empty draft, and the field empties.
		await view.push('scoped', { session_full: withDraft('', 2) })
		assert.equal(field(), '')
		assert.equal(await reported(view), '')
		saved = await reported(view)
	} finally {
		await view.unmount()
	}
	// A reload opens with what the host saved: the same empty field.
	const again = await mount(withDraft(String(saved), 1))
	try {
		assert.equal(again.query(FIELD)!.getAttribute('value'), '')
		assert.equal(await reported(again), '')
	} finally {
		await again.unmount()
	}
})

/* ── the legend's half on a message (2026-09-28) ──────────────────────── */

test("a message's icon-only quick actions are named: iconAlt, else the name; the tooltip says what it does", { timeout: 120_000 }, async () => {
	const retry = {
		...edit,
		key: 'retry',
		name: 'Regenerate',
		icon: 'refresh-cw',
		slash: 'retry',
		description: 'Write the newest reply again, in place of the one there.',
		iconAlt: 'Regenerate this reply',
	}
	const described = { ...edit, description: 'Change the text of this message.' }
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), row(2, 'assistant', 'Hi! *waves*')],
			settings: {},
			actions: { message: { primary: [described, retry], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		const reply = view.queryAll('[data-widget-part~="messages.message"]')[1]!
		const quick = [...reply.querySelectorAll('[data-widget-part~="messages.message-actions"] button')].map((b) => ({
			name: b.getAttribute('aria-label'),
			title: b.getAttribute('title'),
			text: b.textContent?.trim() ?? '',
		}))
		assert.deepEqual(quick, [
			{ name: 'Edit', title: 'Edit — Change the text of this message.', text: '' },
			{
				name: 'Regenerate this reply',
				title: 'Regenerate — Write the newest reply again, in place of the one there.',
				text: '',
			},
		])
	} finally {
		await view.unmount()
	}
})

/* ── a copy pinned to one channel (lair re-plan S1) ──────────────────────── */

/**
 * The Lair's Sanctum panel is a second copy of this component, pinned to the
 * `sanctum` channel by its `channel` setting; the host narrows each copy's
 * dossier (`composer.channels`) to the channels it shows. A copy draws its own
 * channels' rows and no others — never merely hidden, so two copies never hold
 * one line — writes on its channel, names it by its declared label, and its
 * host views and ready line say which channel they are for.
 */
const sanctumRows = [
	row(1, 'user', 'We go north.'),
	row(4, 'assistant', 'I am the Castellan, steward of this dungeon.', { channel: 'sanctum', characterId: null }),
	row(5, 'user', 'What waits in the vault?', { channel: 'sanctum' }),
]
const channelDossier = (
	channels: string[],
	turn: Partial<ConversationDossierV1['turn']> = {},
): ConversationDossierV1 => ({
	...dossier,
	lines: { 1: line('You'), 4: line('Castellan'), 5: line('You') },
	composer: {
		...dossier.composer,
		channels,
		channelLabels: { main: 'Story', sanctum: 'Sanctum' },
		tabs: [{ view: 'session-controls', title: 'Turn controls', icon: 'message-square' }],
	},
	turn: { ...dossier.turn, ...turn },
})
const mountCopy = (settings: Record<string, unknown>, d: ConversationDossierV1) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: sanctumRows,
			settings,
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: d },
		},
	})
const bodies = (view: Awaited<ReturnType<typeof mountCopy>>) =>
	view.queryAll('sp-message-body').map((b) => b.getAttribute('text'))

/**
 * The Composer and the Turn line are widgets beside the log (owner R8
 * 2026-11-05): the host gives each its target Messages copy's dossier plus,
 * under `composer`, the copy it follows (`target`) and — when that panel shows
 * a tab that is not a Messages tab — `writingTo`.
 */
type Target = {
	instance: string
	channel: string
	label: string
	lineWidth?: 'column' | 'full' | 'comfortable'
	presentation?: 'rows' | 'folio'
}
const withTarget = (
	d: ConversationDossierV1,
	target: Target | undefined,
	writingTo?: { channel: string; label: string },
): ConversationDossierV1 =>
	({ ...d, composer: { ...d.composer, ...(target ? { target } : {}), ...(writingTo ? { writingTo } : {}) } }) as ConversationDossierV1
const sanctumTarget: Target = { instance: 'messages#sanctum', channel: 'sanctum', label: 'Sanctum' }
const mountWidget = (
	entry: 'composer/composer.ts' | 'turn-line/turn-line.ts',
	settings: Record<string, unknown>,
	d: ConversationDossierV1,
) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: `components/shared/${entry}`,
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: sanctumRows,
			settings,
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: d },
		},
	})

test('a copy pinned to the Sanctum draws the Sanctum alone, names it, and writes, continues and lists there', { timeout: 120_000 }, async () => {
	const sanctum = channelDossier(['sanctum'], {
		order: [{ ref: null, channel: 'sanctum' }] as ConversationDossierV1['turn']['order'],
		show: true,
		canChoose: false,
		ownVoiceName: 'Castellan',
	})
	const view = await mountCopy({ channel: 'sanctum' }, sanctum)
	try {
		assert.deepEqual(view.refused, [])
		// Its head names the channel by its declared label, never the slug.
		assert.equal(view.query('[data-widget-part~="messages.channel-title"]')?.textContent?.trim(), 'Sanctum')
		assert.equal(view.query('[data-widget-part~="messages.root"]')?.getAttribute('data-channel'), 'sanctum')
		// Only the Sanctum's rows, and none of the story's — not even hidden.
		assert.deepEqual(bodies(view), ['I am the Castellan, steward of this dungeon.', 'What waits in the vault?'])
		assert.equal(view.queryAll('[data-widget-part~="messages.message"]').length, 2)
		// One channel: no tabs to choose from.
		assert.equal(view.query('[data-widget-part~="messages.channel-tabs"]') === null, true)
		// It tells the host which channel it shows; the Composer and the Turn line follow.
		assert.deepEqual(view.requested.filter((r) => r.kind === 'show-channel').map((r) => r.params), [{ channel: 'sanctum' }])
		// …and draws neither itself (owner R8 2026-11-05).
		assert.equal(view.query('[data-widget-part~="messages.composer"]') === null, true)
		assert.equal(view.query('[data-widget-part~="messages.turn-line"]') === null, true)
	} finally {
		await view.unmount()
	}
	// The Turn line beside it: the ready line's Continue fires ITS log's channel (R5's follow-up).
	const turn = await mountWidget('turn-line/turn-line.ts', {}, withTarget(sanctum, sanctumTarget))
	try {
		await turn.click('[data-widget-part~="messages.next-up-continue"]')
		assert.deepEqual(turn.requested.filter((r) => r.kind === 'fire-turn').at(-1)?.params, { channel: 'sanctum' })
	} finally {
		await turn.unmount()
	}
	// The Composer beside it, the pill its copy chose.
	const composer = await mountWidget('composer/composer.ts', { composer: 'minimal' }, withTarget(sanctum, sanctumTarget))
	try {
		assert.deepEqual(composer.refused, [])
		// The turn controls and the chips are the Sanctum's listing.
		await composer.click('[data-widget-part~="messages.composer-actions-toggle"]')
		assert.equal(composer.query('sp-host-view[name="session-controls"]')?.getAttribute('channel'), 'sanctum')

		// A line sent here is sent on the Sanctum.
		const FIELD = 'sp-composer-field'
		await composer.dispatch(FIELD, 'input', { value: 'Build me a vault.' })
		await composer.click('[data-widget-part~="messages.composer-send"]')
		assert.equal(composer.requested.filter((r) => r.kind === 'send').at(-1)?.params.channel, 'sanctum')
	} finally {
		await composer.unmount()
	}
})

test('the primary log draws the channels no copy claims; 🚧 its tabs name each channel by its label (lair fix 2)', { timeout: 120_000 }, async () => {
	// The Lair's story log: the Sanctum is claimed, so only `main` is left.
	const storyDossier = channelDossier(['main'], {
		order: [{ ref: null }] as ConversationDossierV1['turn']['order'],
		show: true,
		canChoose: false,
		ownVoiceName: 'Castellan',
	})
	const story = await mountCopy({}, storyDossier)
	try {
		assert.deepEqual(bodies(story), ['We go north.'])
		assert.equal(story.query('[data-widget-part~="messages.channel-head"]'), null)
		assert.equal(story.query('[data-widget-part~="messages.channel-tabs"]'), null)
		assert.deepEqual(story.requested.filter((r) => r.kind === 'show-channel').map((r) => r.params), [{ channel: 'main' }])
	} finally {
		await story.unmount()
	}
	const storyTurn = await mountWidget(
		'turn-line/turn-line.ts',
		{},
		withTarget(storyDossier, { instance: 'messages', channel: 'main', label: 'Story' }),
	)
	try {
		await storyTurn.click('[data-widget-part~="messages.next-up-continue"]')
		assert.deepEqual(storyTurn.requested.filter((r) => r.kind === 'fire-turn').at(-1)?.params, { channel: 'main' })
	} finally {
		await storyTurn.unmount()
	}
	// Nothing claimed: one log over both, a tab each above it, by label (the
	// Lair's Story · Sanctum) — the composer's old switch is gone.
	const whole = await mountCopy({}, channelDossier(['main', 'sanctum']))
	const shownChannels = () => whole.requested.filter((r) => r.kind === 'show-channel').map((r) => r.params.channel)
	try {
		// The host's tabs (`sp-tabs`): the page draws the tablist, its roving
		// focus and its arrows; the copy names the tabs and hears `change`.
		const STRIP = '[data-widget-part~="messages.channel-tabs"]'
		const strip = () => whole.query(STRIP)
		assert.equal(strip()?.localName, 'sp-tabs')
		assert.equal(strip()?.getAttribute('label'), 'Conversations')
		const tabs = () => whole.queryAll('[data-widget-part~="messages.channel-tab"]')
		assert.deepEqual(
			tabs().map((t) => [t.localName, t.getAttribute('value'), t.getAttribute('label')]),
			[
				['sp-tab', 'main', 'Story'],
				['sp-tab', 'sanctum', 'Sanctum'],
			],
		)
		assert.equal(strip()?.getAttribute('value'), 'main')
		// The log shows the lane it writes on; the other lane's rows stay hidden, as before.
		assert.equal(whole.queryAll('[data-widget-part~="messages.message"]').length, 3)
		const shown = () =>
			whole
				.queryAll('[data-widget-part~="messages.message-row"]')
				.filter((li) => !li.hasAttribute('hidden'))
				.map((li) => li.querySelector('sp-message-body')?.getAttribute('text'))
		assert.deepEqual(shown(), ['We go north.'])
		// 🚧 A line's accessible name counts the lines on its lane, never every
		// channel's rows (PLAN-dc-after-walk2 Q3-6, the walk's #49).
		const main = whole.query('#message-1')
		assert.match(main?.getAttribute('aria-label') ?? '', /^Message 1 of 1 from /)
		// The copy told the host it shows the story; the composer is not its own.
		assert.deepEqual(shownChannels(), ['main'])
		assert.equal(whole.query('[data-widget-part~="messages.composer"]'), null)

		// A Castellan line lands on the Sanctum while the story is shown: a dot on
		// its tab, and its name says so to a screen reader.
		assert.equal(whole.query('[data-widget-part~="messages.channel-tab-dot"]'), null)
		await whole.push('messages', [
			...sanctumRows,
			row(6, 'assistant', 'The vault holds a sleeping wyrm.', { channel: 'sanctum', characterId: null }),
		])
		assert.ok(tabs()[1]!.querySelector('[data-widget-part~="messages.channel-tab-dot"]'), 'the Sanctum tab has news')
		assert.equal(tabs()[1]!.getAttribute('label'), 'Sanctum (new lines)')
		assert.equal(tabs()[0]!.querySelector('[data-widget-part~="messages.channel-tab-dot"]'), null)

		// The Sanctum's tab: its rows, the host told (the Composer follows it) — and the dot read.
		await whole.dispatch(STRIP, 'change', { value: 'sanctum' })
		assert.equal(strip()?.getAttribute('value'), 'sanctum')
		assert.deepEqual(shownChannels(), ['main', 'sanctum'])
		assert.deepEqual(shown(), [
			'I am the Castellan, steward of this dungeon.',
			'What waits in the vault?',
			'The vault holds a sleeping wyrm.',
		])
		assert.equal(whole.query('[data-widget-part~="messages.channel-tab-dot"]'), null)
		assert.equal(tabs()[1]!.getAttribute('label'), 'Sanctum')

		// Back to the story: the host is told again, once.
		await whole.dispatch(STRIP, 'change', { value: 'main' })
		assert.equal(strip()?.getAttribute('value'), 'main')
		assert.deepEqual(shownChannels(), ['main', 'sanctum', 'main'])
		assert.deepEqual(shown(), ['We go north.'])
		// A story with nothing in it yet reads as an empty log, whatever the Sanctum holds.
		assert.equal(whole.query('[data-widget-part~="messages.log-empty"]'), null)
		await whole.push('messages', sanctumRows.filter((r) => r.channel === 'sanctum'))
		assert.ok(whole.query('[data-widget-part~="messages.log-empty"]'), 'the empty story says so')
		await whole.dispatch(STRIP, 'change', { value: 'sanctum' })
		assert.equal(whole.query('[data-widget-part~="messages.log-empty"]'), null)
	} finally {
		await whole.unmount()
	}
	// The Composer beside that copy writes on the lane the copy shows — the Lair's
	// Sanctum pill under the story's card (`otherTabsComposer`) — and follows it live.
	const both = channelDossier(['main', 'sanctum'])
	const storyTarget: Target = { instance: 'messages', channel: 'main', label: 'Story' }
	const writer = await mountWidget('composer/composer.ts', { otherTabsComposer: 'minimal' }, withTarget(both, storyTarget))
	try {
		const root = () => writer.query('[data-widget-part~="composer.root"]')
		assert.equal(writer.query('[data-widget-part~="messages.composer-channels"]'), null)
		assert.equal(root()?.getAttribute('data-composer-skin'), 'classic')
		await writer.push('scoped', { session_full: withTarget(both, { instance: 'messages', channel: 'sanctum', label: 'Sanctum' }) })
		assert.equal(root()?.getAttribute('data-composer-skin'), 'minimal')
		await writer.dispatch('sp-composer-field', 'input', { value: 'Wake it slowly.' })
		await writer.click('[data-widget-part~="messages.composer-send"]')
		assert.equal(writer.requested.filter((r) => r.kind === 'send').at(-1)?.params.channel, 'sanctum')
		await writer.push('scoped', { session_full: withTarget(both, storyTarget) })
		assert.equal(root()?.getAttribute('data-composer-skin'), 'classic')
	} finally {
		await writer.unmount()
	}
})

test('the log tells the host the channel it shows — on mount, and on each change of lane, never twice in a row — and draws neither the composer nor the turn line (owner R8 2026-11-05)', { timeout: 120_000 }, async () => {
	const both = channelDossier(['main', 'sanctum'])
	const view = await mountCopy({}, both)
	const shown = () => view.requested.filter((r) => r.kind === 'show-channel').map((r) => r.params)
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(shown(), [{ channel: 'main' }])
		// A dossier re-posted with nothing new changes no lane: nothing is said again.
		await view.push('scoped', { session_full: { ...both } })
		assert.deepEqual(shown(), [{ channel: 'main' }])
		// The Sanctum's tab chosen.
		await view.dispatch('[data-widget-part~="messages.channel-tabs"]', 'change', { value: 'sanctum' })
		assert.deepEqual(shown(), [{ channel: 'main' }, { channel: 'sanctum' }])
		// The same tab chosen again says nothing.
		await view.dispatch('[data-widget-part~="messages.channel-tabs"]', 'change', { value: 'sanctum' })
		assert.deepEqual(shown(), [{ channel: 'main' }, { channel: 'sanctum' }])
		// The channels list moving which lane is current is a change too.
		await view.push('scoped', { session_full: channelDossier(['main']) })
		assert.deepEqual(shown(), [{ channel: 'main' }, { channel: 'sanctum' }, { channel: 'main' }])
		assert.equal(view.query('[data-widget-part~="messages.composer"]') === null, true)
		assert.equal(view.query('[data-widget-part~="messages.turn-line"]') === null, true)
		assert.equal(view.query('[data-widget-part~="messages.compose-area"]') === null, true, 'no compose block until a selection')
		assert.equal(view.query('[data-widget-part~="messages.root"]')?.hasAttribute('data-composer-skin'), false)
		assert.equal(view.query('[data-widget-part~="messages.root"]')?.hasAttribute('data-composer-position'), false)
		assert.equal(view.query('[data-widget-part~="messages.root"]')?.hasAttribute('data-show-messages'), false)
	} finally {
		await view.unmount()
	}
})

/**
 * 🚧 Take a seat (Lair rewrite D5, lane L5): a guest who plays, in a genre of
 * player seats, with no seat yet, is offered one on the story in place of
 * the field — a name and Take a seat, or one of their personas — never on
 * another lane, and never over a closed composer's reason.
 */
const seatDossier = (channels: string[], closed?: Record<string, { reason?: string }>): ConversationDossierV1 => {
	const d = channelDossier(channels)
	return {
		...d,
		isOwner: false,
		composer: { ...d.composer, personas: [], personaId: null, takeSeat: true, ...(closed ? { closed } : {}) },
	}
}

test('a seatless guest who plays is offered a seat on the story: a name, Take a seat, or a persona', { timeout: 120_000 }, async () => {
	const view = await mountWidget('composer/composer.ts', {}, seatDossier(['main']))
	try {
		assert.deepEqual(view.refused, [])
		const card = view.query('[data-widget-part~="messages.join"]')
		assert.equal(card?.getAttribute('data-join'), 'seat')
		assert.match(card?.textContent ?? '', /Take a seat/)
		assert.match(card?.textContent ?? '', /Name the character you'll play\. What you write is their turn\./)
		// No field to write in until there is a seat.
		assert.equal(view.queryAll('[data-widget-part~="messages.composer-field"]').length, 0)
		const go = view.query<HTMLButtonElement>('[data-widget-part~="messages.join-button"]')!
		assert.ok(go.hasAttribute('disabled'), 'no name, no seat')
		await view.input('[data-widget-part~="messages.join-name"]', '  Maren Holt ')
		assert.equal(go.hasAttribute('disabled'), false)
		await view.click(go)
		await view.settle()
		assert.deepEqual(view.requested.filter((r) => r.kind === 'take-seat').at(-1)?.params, { name: 'Maren Holt' })
		await view.click('[data-widget-part~="messages.join-alternative"]')
		assert.deepEqual(view.requested.filter((r) => r.kind === 'add-persona').at(-1)?.params, {})
	} finally {
		await view.unmount()
	}
})

test("the seat offer is the story's alone, and a closed composer's reason wins", { timeout: 120_000 }, async () => {
	// A copy pinned to another lane (a Planner's, a Sanctum) never offers it.
	const pinned = await mountWidget('composer/composer.ts', {}, withTarget(seatDossier(['sanctum']), sanctumTarget))
	try {
		assert.equal(pinned.queryAll('[data-widget-part~="messages.join"]').length, 0)
	} finally {
		await pinned.unmount()
	}
	// The genre closed the story's composer (Dungeon Crawler's interview first).
	const closed = await mountWidget('composer/composer.ts', {}, seatDossier(['main'], { main: { reason: 'Make your character on the Planner tab first.' } }))
	try {
		assert.equal(closed.queryAll('[data-widget-part~="messages.join"]').length, 0)
	} finally {
		await closed.unmount()
	}
})

test('Line width is a declared setting, Full by default (2026-11-04 §0-G) — never a hidden cap', async () => {
	const decl = CORE_WIDGETS.find((w) => w.id === 'messages')?.settings?.lineWidth as
		| { type: string; label: string; of: string[]; default: string; members: Array<{ key: string; label: string; description?: string }> }
		| undefined
	assert.ok(decl, 'messages declares lineWidth')
	assert.equal(decl.type, 'enum')
	assert.equal(decl.label, 'Line width')
	assert.deepEqual(decl.of, ['column', 'full', 'comfortable'])
	assert.equal(decl.default, 'full')
	// Each value says what it does, in one line, under its label.
	assert.deepEqual(decl.members.map((m) => m.label), ['Column', 'Full', 'Comfortable'])
	for (const m of decl.members) assert.ok(m.description, `${m.key} says what it does`)
})

test('the widget root carries its Line width: Full unless the settings say Column or Comfortable', { timeout: 120_000 }, async () => {
	const lineWidthOf = async (settings: Record<string, unknown>) => {
		const view = await mountCopy(settings, dossier)
		try {
			assert.deepEqual(view.refused, [])
			return view.query('[data-widget-part~="messages.root"]')?.getAttribute('data-line-width')
		} finally {
			await view.unmount()
		}
	}
	assert.equal(await lineWidthOf({}), 'full')
	// A stored Column stays Column.
	assert.equal(await lineWidthOf({ lineWidth: 'column' }), 'column')
	assert.equal(await lineWidthOf({ lineWidth: 'comfortable' }), 'comfortable')
	// An unknown value reads as the default, never as no width at all.
	assert.equal(await lineWidthOf({ lineWidth: 'narrow' }), 'full')
})

/* ── Folio (PLAN-core-widgets §3.7) ─────────────────────────────────────── */

/**
 * A copy whose Presentation is Folio reads its lines as one block of prose:
 * each line's body a paragraph in reading order, a thin rule naming the
 * speaker where the speaker changes, no avatar, name row, time or swipes —
 * not rendered, never merely hidden — while every line keeps its row and its
 * `#message-<id>`, so packs, j/k and anchors hold. Unset, it follows the
 * claimed channel's role; a stored value wins.
 */
const manuscriptRows = [
	row(10, 'user', 'The rain had not stopped for three days.', { channel: 'manuscript' }),
	row(11, 'user', 'Nobody in the village remembered why.', { channel: 'manuscript' }),
	row(12, 'assistant', 'Except the miller.', { channel: 'manuscript' }),
	row(13, 'user', 'And he was not talking.', { channel: 'manuscript' }),
]
const speakerLine = (name: string, ref: string) => ({
	...line(name),
	speaker: { name, ref, face: null, sprite: null },
	swipes: { show: true, right: true },
})
const manuscriptDossier = (roles: Record<string, 'conversation' | 'folio'> | undefined): ConversationDossierV1 => ({
	...dossier,
	lines: {
		10: speakerLine('Ada', 'persona:9'),
		11: speakerLine('Ada', 'persona:9'),
		12: speakerLine('Scribe', 'character:3'),
		13: speakerLine('Ada', 'persona:9'),
	},
	composer: {
		...dossier.composer,
		channels: ['manuscript'],
		channelLabels: { manuscript: 'Manuscript' },
		...(roles ? { channelRoles: roles } : {}),
	},
})
const mountManuscript = (settings: Record<string, unknown>, d: ConversationDossierV1) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: manuscriptRows,
			settings,
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: d },
		},
	})
type Manuscript = Awaited<ReturnType<typeof mountManuscript>>
const part = (name: string) => `[data-widget-part~="${name}"]`
/** The log's items in the order drawn: a rule by its name, a line by its anchor. */
const folioSequence = (view: Manuscript) =>
	view
		.queryAll(`${part('messages.message-list')} > li`)
		.map((li) =>
			li.matches(part('messages.folio-rule'))
				? `rule:${li.querySelector(part('messages.folio-rule-name'))?.textContent?.trim()}`
				: `line:${li.querySelector(part('messages.message'))?.id}`,
		)
const presentationOf = (view: Manuscript) =>
	view.query(part('messages.root'))?.getAttribute('data-presentation')

test('Presentation is a declared setting whose default is Follow the channel (`auto`)', () => {
	const decl = CORE_WIDGETS.find((w) => w.id === 'messages')?.settings?.presentation as
		| { type: string; label: string; of: string[]; members: Array<{ key: string; label: string }>; default?: unknown; group?: string }
		| undefined
	assert.ok(decl, 'messages declares presentation')
	assert.equal(decl.type, 'enum')
	assert.equal(decl.label, 'Presentation')
	assert.deepEqual(decl.of, ['auto', 'rows', 'folio'])
	assert.deepEqual(
		decl.members.map((m) => m.label),
		['Follow the channel', 'Rows', 'Folio'],
	)
	// Settings arrive complete, so the default must not be one of the two
	// drawings: `auto` says "unset" out loud, and the select is never empty.
	assert.equal(decl.default, 'auto')
	assert.equal(decl.group, undefined)
})

test('a Folio copy reads its lines as one block of prose, a rule wherever the speaker changes', { timeout: 120_000 }, async () => {
	const view = await mountManuscript({ channel: 'manuscript', presentation: 'folio' }, manuscriptDossier(undefined))
	try {
		assert.deepEqual(view.refused, [])
		assert.equal(presentationOf(view), 'folio')
		assert.ok(view.query(`${part('messages.stage')}${part('messages.folio')}`), 'the stage says Folio')
		// One paragraph per line, in reading order, each its own row and anchor.
		assert.deepEqual(bodies(view), manuscriptRows.map((r) => r.content))
		assert.deepEqual(folioSequence(view), [
			'rule:Ada',
			'line:message-10',
			'line:message-11',
			'rule:Scribe',
			'line:message-12',
			'rule:Ada',
			'line:message-13',
		])
		assert.equal(view.queryAll(part('messages.message-row')).length, 4)
		// No avatar, name row, controls cell, time or swipes — not rendered at all.
		for (const gone of [
			'messages.message-avatar',
			'messages.message-identity',
			'messages.message-name',
			'messages.message-controls',
			'messages.message-time',
			'messages.message-swipes',
		])
			assert.equal(view.queryAll(part(gone)).length, 0, `${gone} is not drawn`)
		// Each paragraph keeps its menu, at its edge.
		assert.equal(view.queryAll(`${part('messages.folio-controls')} ${part('messages.message-menu')}`).length, 4)
		// Scene markers off (the composer's page line is the Composer's: see below).
		const root = view.query(part('messages.root'))!
		assert.equal(root.getAttribute('data-show-scene-markers'), 'false')
	} finally {
		await view.unmount()
	}
})

test('a Folio paragraph is still the line: its Edit opens the editor, Save and Cancel at its edge', { timeout: 120_000 }, async () => {
	const view = await mountManuscript({ channel: 'manuscript', presentation: 'folio' }, manuscriptDossier(undefined))
	try {
		const third = view.query('#message-12')!
		await view.click(third.querySelector('button[aria-label="Edit"]')!)
		assert.ok(third.querySelector('sp-composer-field'), 'the editor opens in the paragraph')
		const controls = third.querySelector(part('messages.folio-controls'))!
		assert.ok(controls.querySelector(part('messages.message-save')))
		assert.ok(controls.querySelector(part('messages.message-cancel')))
		assert.equal(third.getAttribute('data-msg-state'), 'editing')
	} finally {
		await view.unmount()
	}
})

test('a Folio copy read newest-first keeps the order, and its rules follow the reading order', { timeout: 120_000 }, async () => {
	const view = await mountManuscript(
		{ channel: 'manuscript', presentation: 'folio', order: 'newest-first' },
		manuscriptDossier(undefined),
	)
	try {
		assert.deepEqual(bodies(view), [...manuscriptRows].reverse().map((r) => r.content))
		assert.deepEqual(folioSequence(view), [
			'rule:Ada',
			'line:message-13',
			'rule:Scribe',
			'line:message-12',
			'rule:Ada',
			'line:message-11',
			'line:message-10',
		])
	} finally {
		await view.unmount()
	}
})

test("a Folio page announces no envoy either: the Dungeon Crawler's Journal opens on its prose, no NARRATOR rule", { timeout: 120_000 }, async () => {
	// The genre's Narrator writes the journal as an envoy (\`envoy:narrator\`):
	// a reply with no card and no narrator flag, which the page names with no
	// reference. Round 2's screenshot had it open under a NARRATOR rule.
	const envoy = { channel: 'travelogue', characterId: null, metadata: { speaker: 'envoy:narrator' } }
	const journal = [
		row(30, 'assistant', 'Ann went up the wall.', envoy),
		row(31, 'assistant', 'The party rests. Day 1, 16:30 → Day 2, 00:30.', envoy),
	]
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: journal,
			settings: { channel: 'travelogue', presentation: 'auto' },
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: {
				session_full: {
					...dossier,
					lines: { 30: line('Narrator'), 31: line('Narrator') },
					composer: {
						...dossier.composer,
						// The host tells a copy pinned to a channel that channel alone
						// (`channelClaims`); 🚧 since lair fix 2 a lane with no row of its
						// own reads as an empty log, so the fixture says what the host says.
						channels: ['travelogue'],
						channelLabels: { travelogue: 'Journal' },
						channelRoles: { travelogue: 'folio' },
					},
				},
			},
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		assert.equal(presentationOf(view), 'folio', 'the folio channel reads as Folio under auto')
		assert.deepEqual(folioSequence(view), ['line:message-30', 'line:message-31'])
		assert.equal(view.queryAll(part('messages.folio-rule')).length, 0)
	} finally {
		await view.unmount()
	}
})

test('a Folio page announces no narrator: its lines open no rule, but end the run before them', { timeout: 120_000 }, async () => {
	const journal = [
		row(20, 'assistant', 'You wake in the dark.', { channel: 'manuscript', isNarratorResponse: true }),
		row(21, 'assistant', 'Water drips somewhere.', { channel: 'manuscript', isNarratorResponse: true }),
		row(22, 'user', 'I listen.', { channel: 'manuscript' }),
		row(23, 'assistant', 'Silence answers.', { channel: 'manuscript', isNarratorResponse: true }),
		row(24, 'user', 'I listen again.', { channel: 'manuscript' }),
	]
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: journal,
			settings: { channel: 'manuscript' },
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: {
				session_full: {
					...manuscriptDossier({ manuscript: 'folio' }),
					lines: {
						20: line('Narrator'),
						21: line('Narrator'),
						22: speakerLine('Ann', 'persona:9'),
						23: line('Narrator'),
						24: speakerLine('Ann', 'persona:9'),
					},
				},
			},
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		assert.equal(presentationOf(view), 'folio')
		assert.deepEqual(folioSequence(view), [
			'line:message-20',
			'line:message-21',
			'rule:Ann',
			'line:message-22',
			'line:message-23',
			'rule:Ann',
			'line:message-24',
		])
	} finally {
		await view.unmount()
	}
})

test('unset, Presentation follows the claimed channel; a stored value wins', { timeout: 120_000 }, async () => {
	const drawn = async (settings: Record<string, unknown>, roles?: Record<string, 'conversation' | 'folio'>) => {
		const view = await mountManuscript(settings, manuscriptDossier(roles))
		try {
			assert.deepEqual(view.refused, [])
			return {
				presentation: presentationOf(view),
				rules: view.queryAll(part('messages.folio-rule')).length,
				avatars: view.queryAll(part('messages.message-avatar')).length,
			}
		} finally {
			await view.unmount()
		}
	}
	// A folio channel, nothing stored: Folio.
	assert.deepEqual(await drawn({ channel: 'manuscript' }, { manuscript: 'folio' }), {
		presentation: 'folio',
		rules: 3,
		avatars: 0,
	})
	// A stored Rows wins over the channel.
	assert.deepEqual(await drawn({ channel: 'manuscript', presentation: 'rows' }, { manuscript: 'folio' }), {
		presentation: 'rows',
		rules: 0,
		avatars: 4,
	})
	// The host says nothing of roles, or the channel is a conversation: Rows.
	assert.equal((await drawn({ channel: 'manuscript' })).presentation, 'rows')
	assert.equal((await drawn({ channel: 'manuscript' }, { manuscript: 'conversation' })).presentation, 'rows')
	// `auto` — the declared default, Follow the channel — is unset said out loud.
	assert.equal((await drawn({ channel: 'manuscript', presentation: 'auto' }, { manuscript: 'folio' })).presentation, 'folio')
	assert.equal((await drawn({ channel: 'manuscript', presentation: 'auto' }, { manuscript: 'conversation' })).presentation, 'rows')
})

test("the Composer's skin follows its target's Folio rule: the page line, unless the copy chose another skin", { timeout: 120_000 }, async () => {
	const manuscript: Target = { instance: 'messages#manuscript', channel: 'manuscript', label: 'Manuscript' }
	const drawn = async (
		settings: Record<string, unknown>,
		target: Target,
		roles?: Record<string, 'conversation' | 'folio'>,
	) => {
		const view = await mountWidget('composer/composer.ts', settings, withTarget(manuscriptDossier(roles), target))
		try {
			assert.deepEqual(view.refused, [])
			const root = view.query(part('composer.root'))!
			return [root.getAttribute('data-composer-skin'), root.getAttribute('data-presentation')]
		} finally {
			await view.unmount()
		}
	}
	// The target says Folio: the page line, and the presentation said on the root.
	assert.deepEqual(await drawn({}, { ...manuscript, presentation: 'folio' }), ['quill', 'folio'])
	// The target says Rows, whatever its channel is: the card.
	assert.deepEqual(await drawn({}, { ...manuscript, presentation: 'rows' }, { manuscript: 'folio' }), ['classic', 'rows'])
	// The target says nothing of it: its channel's role decides.
	assert.deepEqual(await drawn({}, manuscript, { manuscript: 'folio' }), ['quill', null])
	assert.deepEqual(await drawn({}, manuscript, { manuscript: 'conversation' }), ['classic', null])
	assert.deepEqual(await drawn({}, manuscript), ['classic', null])
	// A Folio copy that chose a composer skin keeps it.
	assert.deepEqual(await drawn({ composer: 'writer' }, { ...manuscript, presentation: 'folio' }), ['writer', 'folio'])
})

/* ── the turn line (PLAN-core-widgets §3.16) ────────────────────────────── */

/**
 * Beside the log and the composer (a widget of its own, owner R8 2026-11-05),
 * ONE row: what the last run is doing on
 * the left (a status pill read off the newest reply while it streams or
 * after it failed, Review N changes when proposals wait — nothing at rest,
 * polish parity L1: *Wren replied · 6.2 s* and Inspect run are the newest
 * reply's ⋮ menu's), who is next on the right (who is typing, then the
 * order's head with Someone else and Continue — or Stop while the reply
 * streams, or Try again after it failed). `nextUp: hidden` drops the right
 * half only.
 */
const turnRows = (reply: Record<string, unknown> = {}) => [
	row(1, 'user', 'We go north.'),
	row(2, 'assistant', 'The road narrows.', reply),
]
const turnDossier = (extra: Partial<ConversationDossierV1> = {}): ConversationDossierV1 => ({
	...dossier,
	lines: { 1: line('You'), 2: line('Wren') },
	turn: {
		order: [{ ref: 'character:3' }] as ConversationDossierV1['turn']['order'],
		candidates: [{ ref: 'character:3', kind: 'character', name: 'Wren' }],
		show: true,
		canChoose: true,
	},
	...extra,
})
/** The turn line's own widget by default; `entry` mounts the log or the composer on the same data. */
const mountTurnLine = (
	opts: {
		reply?: Record<string, unknown>
		settings?: Record<string, unknown>
		d?: ConversationDossierV1
		admin?: boolean
		entry?: 'turn-line' | 'messages' | 'composer'
		tier?: string
	} = {},
) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: `components/shared/${opts.entry ?? 'turn-line'}/${opts.entry ?? 'turn-line'}.ts`,
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: turnRows(opts.reply),
			settings: opts.settings ?? {},
			viewer: { userId: 1, isAdmin: !!opts.admin, isGuest: false },
			...(opts.tier ? { layout: { tier: opts.tier } as never } : {}),
			scoped: { session_full: opts.d ?? turnDossier() },
		},
	})
type TurnView = Awaited<ReturnType<typeof mountTurnLine>>
const text = (view: TurnView, name: string) => view.query(part(name))?.textContent?.replace(/\s+/g, ' ').trim()

test('the turn line is one row: at rest, who is next, and nothing about the run that finished', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine()
	try {
		assert.deepEqual(view.refused, [])
		assert.equal(view.queryAll(part('messages.turn-line')).length, 1)
		const line = view.query(part('messages.turn-line'))!
		const run = line.querySelector(part('messages.turn-line-run'))
		const next = line.querySelector(part('messages.turn-line-next'))
		assert.ok(next, 'who is next')
		assert.equal(run, null, 'a finished run says nothing here: its reply\'s menu says it')
		assert.equal(view.query(part('messages.turn-line-status')) === null, true)
		// The right half: who is typing (the page's view, placed once), then who is due.
		assert.ok(next.querySelector(`${part('messages.turn-line-typing')} sp-host-view[name="session-banners"]`))
		assert.equal(view.queryAll('sp-host-view[name="session-banners"]').length, 1)
		assert.equal(text(view, 'messages.turn-line-text'), 'Wren is ready to continue')
		// The ⏳ aliases ride on the same elements.
		const go = next.querySelector(part('messages.turn-line-continue'))!
		assert.ok(go.matches(part('messages.next-up-continue')))
		assert.ok(next.querySelector(part('messages.turn-line-pick')))
		// A member is offered no Inspect run, and nothing waits: no links.
		assert.equal(view.query(part('messages.turn-line-links')) === null, true)
		await view.click(go)
		assert.deepEqual(view.requested.filter((r) => r.kind === 'fire-turn').at(-1)?.params, { channel: 'main' })
	} finally {
		await view.unmount()
	}
})

test('while the reply streams the line says nothing on its left, and the one Stop is the composer\'s', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ reply: { isGenerating: true, content: '' } })
	try {
		// The row says *Wren is typing* beside the name and the run's card says
		// it above the composer: no third copy here (owner, 2026-11-13).
		assert.equal(view.query(part('messages.turn-line-status')), null)
		assert.ok(!view.query(part('messages.turn-line-continue')), 'no Continue while the reply streams')
		// 🚧 One Stop per run (2026-10-18, the 100-turn walk #28): the composer
		// right under the line already offers it, so the line does not.
		assert.ok(!view.query(part('messages.turn-line-stop')), 'no second Stop on the turn line')
	} finally {
		await view.unmount()
	}
	const composer = await mountTurnLine({ entry: 'composer', reply: { isGenerating: true, content: '' } })
	try {
		await composer.click(part('messages.composer-stop'))
		assert.equal(composer.invoked.at(-1)?.key, 'stop')
	} finally {
		await composer.unmount()
	}
})

test('a streaming newest row draws no Stop only when the host says a composer shows Send; missing or false keeps it', { timeout: 120_000 }, async () => {
	const reply = { isGenerating: true, content: '' }
	const base = turnDossier()
	const shown = await mountTurnLine({
		entry: 'messages',
		reply,
		d: { ...base, composer: { ...base.composer, sendShown: true } },
	})
	try {
		assert.equal(shown.queryAll(part('messages.message-stop')).length, 0)
	} finally {
		await shown.unmount()
	}
	// No answer (no composer placed, or the host says nothing): the pill stays.
	const unknown = await mountTurnLine({ entry: 'messages', reply })
	try {
		assert.equal(unknown.queryAll(part('messages.message-stop')).length, 1)
	} finally {
		await unknown.unmount()
	}
	const hidden = await mountTurnLine({
		entry: 'messages',
		reply,
		d: { ...base, composer: { ...base.composer, sendShown: false } },
	})
	try {
		assert.equal(hidden.queryAll(part('messages.message-stop')).length, 1)
	} finally {
		await hidden.unmount()
	}
})

test('the waiting line reads short on a phone and in full elsewhere', { timeout: 120_000 }, async () => {
	const phone = await mountTurnLine({ d: standstillDossier(undefined, false), tier: 'compact' })
	try {
		assert.equal(text(phone, 'messages.turn-line-text'), 'Your move, or pick who speaks')
	} finally {
		await phone.unmount()
	}
	const wide = await mountTurnLine({ d: standstillDossier(undefined, false), tier: 'expanded' })
	try {
		assert.equal(text(wide, 'messages.turn-line-text'), 'Waiting for a message — or pick who speaks next')
	} finally {
		await wide.unmount()
	}
})

test('after a failure the pill says why and the right half is Try again', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ reply: { error: { message: 'connection timed out' }, content: '' } })
	try {
		assert.equal(text(view, 'messages.turn-line-status'), 'Last run failed')
		assert.equal(view.query(part('messages.turn-line-status'))?.getAttribute('title'), 'connection timed out')
		assert.equal(view.query(part('messages.turn-line-status'))?.getAttribute('data-turn-state'), 'failed')
		assert.equal(text(view, 'messages.turn-line-retry'), 'Try again')
		assert.equal(view.query(part('messages.turn-line-continue')) === null, true)
		await view.click(part('messages.turn-line-retry'))
		const last = view.invoked.at(-1) as { key: string; messageId?: number }
		assert.equal(last.key, 'retry')
		assert.equal(last.messageId, 2)
	} finally {
		await view.unmount()
	}
})

test('Retry and Try again are absent for a viewer who may not rerun the failed reply, present for one who may', { timeout: 120_000 }, async () => {
	const reply = { error: { message: 'connection timed out' }, content: '' }
	const dossierFor = (rerunnable: boolean) =>
		turnDossier({ lines: { 1: line('You'), 2: { ...line('Wren'), controllable: rerunnable, rerunnable } } })
	const guestTurn = await mountTurnLine({ reply, d: dossierFor(false) })
	try {
		assert.equal(guestTurn.query(part('messages.turn-line-retry')) === null, true)
		assert.equal(guestTurn.query(part('messages.turn-line-continue')) === null, true)
	} finally {
		await guestTurn.unmount()
	}
	const guestLog = await mountTurnLine({ reply, d: dossierFor(false), entry: 'messages' })
	try {
		assert.equal(guestLog.query(part('messages.message-retry')) === null, true)
	} finally {
		await guestLog.unmount()
	}
	const ownerTurn = await mountTurnLine({ reply, d: dossierFor(true) })
	try {
		assert.equal(ownerTurn.query(part('messages.turn-line-retry')) === null, false)
	} finally {
		await ownerTurn.unmount()
	}
	const ownerLog = await mountTurnLine({ reply, d: dossierFor(true), entry: 'messages' })
	try {
		assert.equal(ownerLog.query(part('messages.message-retry')) === null, false)
	} finally {
		await ownerLog.unmount()
	}
})

test('Who is due next: Nothing hides the right half only', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ settings: { nextUp: 'hidden' } })
	try {
		assert.equal(view.query(part('messages.turn-line-next')) === null, true)
		assert.equal(view.query(part('messages.turn-line-continue')) === null, true)
		assert.equal(view.query(part('messages.turn-line-status')) === null, true, 'nothing at rest on the left either')
		// Who is typing still has its place.
		assert.ok(view.query(`${part('messages.turn-line-typing')} sp-host-view[name="session-banners"]`))
	} finally {
		await view.unmount()
	}
})

/**
 * 🚧 Continue moves past a waiting player (Lair rewrite D5, lane L5): a
 * planned turn a person plays at the head waits for them. The owner gets
 * Continue there with the sentence saying what it does; a guest waits; the
 * player's own turn is theirs to write.
 */
const waitingDossier = (isOwner: boolean, ownerUserId = 2): ConversationDossierV1 =>
	turnDossier({
		isOwner,
		turn: {
			order: [
				{ ref: 'player-seat:4', via: 'plan' },
				{ ref: 'character:3', via: 'plan' },
			] as ConversationDossierV1['turn']['order'],
			candidates: [
				{ ref: 'player-seat:4', kind: 'persona', name: 'Maren', ownerUserId },
				{ ref: 'character:3', kind: 'character', name: 'Wren' },
			],
			show: true,
			canChoose: false,
		},
	})

test("the owner's Continue moves past a waiting player, and says so", { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ d: waitingDossier(true) })
	try {
		assert.deepEqual(view.refused, [])
		assert.equal(text(view, 'messages.turn-line-text'), 'Waiting for Maren')
		assert.equal(text(view, 'messages.turn-line-skip'), 'Continue moves past Maren: their turn is skipped this round.')
		const go = view.query(part('messages.turn-line-continue'))!
		assert.ok(go, 'Continue')
		assert.equal(go.getAttribute('aria-label'), 'Continue without Maren')
		assert.ok(go.hasAttribute('data-skips'))
		await view.click(go)
		assert.deepEqual(view.requested.filter((r) => r.kind === 'fire-turn').at(-1)?.params, { channel: 'main' })
	} finally {
		await view.unmount()
	}
})

test('a guest waits for the player, and the player reads Your turn — neither moves past', { timeout: 120_000 }, async () => {
	const guest = await mountTurnLine({ d: waitingDossier(false) })
	try {
		assert.equal(text(guest, 'messages.turn-line-text'), 'Waiting for Maren')
		assert.equal(guest.queryAll(part('messages.turn-line-continue')).length, 0)
		assert.equal(guest.queryAll(part('messages.turn-line-skip')).length, 0)
	} finally {
		await guest.unmount()
	}
	// The viewer (user 1) plays the seat: their own turn, taken by writing.
	const player = await mountTurnLine({ d: waitingDossier(false, 1) })
	try {
		assert.equal(text(player, 'messages.turn-line-text'), 'Your turn')
		assert.equal(player.queryAll(part('messages.turn-line-continue')).length, 0)
	} finally {
		await player.unmount()
	}
})

/** The turn line says why nothing starts by itself: in place of the waiting sentence with no head, a muted second sentence with one. */
const standstillDossier = (standstill: 'no-turn-order' | 'no-auto-advance' | 'no-extent' | undefined, head: boolean) =>
	turnDossier({
		turn: {
			order: head ? ([{ ref: 'character:3' }] as ConversationDossierV1['turn']['order']) : [],
			candidates: [{ ref: 'character:3', kind: 'character', name: 'Wren' }],
			show: true,
			canChoose: true,
			...(standstill ? { standstill } : {}),
		},
	})

test('no turn order replaces the waiting sentence; the Pick button stays', { timeout: 120_000 }, async () => {
	const plain = await mountTurnLine({ d: standstillDossier(undefined, false) })
	try {
		assert.equal(text(plain, 'messages.turn-line-text'), 'Waiting for a message — or pick who speaks next')
		assert.equal(plain.queryAll(part('messages.turn-line-standstill')).length, 0)
	} finally {
		await plain.unmount()
	}
	const view = await mountTurnLine({ d: standstillDossier('no-turn-order', false) })
	try {
		assert.equal(text(view, 'messages.turn-line-text'), 'This genre sets no turn order. Pick who speaks, or press Continue.')
		assert.ok(view.query(part('messages.turn-line-pick')), 'Pick stays')
		assert.equal(view.queryAll(part('messages.turn-line-standstill')).length, 0)
	} finally {
		await view.unmount()
	}
	// With a head it draws nothing.
	const headed = await mountTurnLine({ d: standstillDossier('no-turn-order', true) })
	try {
		assert.equal(headed.queryAll(part('messages.turn-line-standstill')).length, 0)
		assert.equal(text(headed, 'messages.turn-line-text'), 'Wren is ready to continue')
	} finally {
		await headed.unmount()
	}
})

test('the Auto-advance standstills are a second muted sentence after the head line, and nothing without a head', { timeout: 120_000 }, async () => {
	const words = {
		'no-auto-advance': 'This genre sets no Auto-advance, so nothing starts by itself. Press Continue.',
		'no-extent': 'Auto-advance is on, but this genre does not say how far it runs, so nothing starts by itself. Press Continue.',
	} as const
	for (const key of ['no-auto-advance', 'no-extent'] as const) {
		const view = await mountTurnLine({ d: standstillDossier(key, true) })
		try {
			assert.equal(text(view, 'messages.turn-line-text'), 'Wren is ready to continue')
			assert.equal(text(view, 'messages.turn-line-standstill'), words[key])
		} finally {
			await view.unmount()
		}
		const bare = await mountTurnLine({ d: standstillDossier(key, false) })
		try {
			assert.equal(bare.queryAll(part('messages.turn-line-standstill')).length, 0)
			assert.equal(text(bare, 'messages.turn-line-text'), 'Waiting for a message — or pick who speaks next')
		} finally {
			await bare.unmount()
		}
	}
	const none = await mountTurnLine({ d: standstillDossier(undefined, true) })
	try {
		assert.equal(none.queryAll(part('messages.turn-line-standstill')).length, 0)
	} finally {
		await none.unmount()
	}
})

test('Review N changes is the pill when proposals wait; an administrator inspects the run from its reply\'s menu', { timeout: 120_000 }, async () => {
	const proposal = (id: number) => ({ id, status: 'pending', messageId: 2, text: `hp 20 → ${id}`, proposedBy: 'Wren', moved: null })
	const view = await mountTurnLine({
		admin: true,
		d: turnDossier({ state: { ledgers: {}, pending: {}, waiting: [proposal(14), proposal(12)] } }),
	})
	try {
		// At rest the pill IS Review, a button opening its panel — one Review, none beside it.
		assert.equal(text(view, 'messages.turn-line-status'), 'Review 2 changes')
		assert.equal(view.query(part('messages.turn-line-status'))?.tagName.toLowerCase(), 'button')
		assert.equal(view.query(part('messages.turn-line-review')) === null, true)
		// No Inspect run on the turn line; the reply's ⋮ menu (the log's) has it.
		assert.equal(view.query(part('messages.turn-line-inspect')) === null, true)
	} finally {
		await view.unmount()
	}
	const log = await mountTurnLine({
		entry: 'messages',
		admin: true,
		d: turnDossier({ state: { ledgers: {}, pending: {}, waiting: [proposal(14), proposal(12)] } }),
	})
	try {
		const reply = log.queryAll(part('messages.message'))[1]!
		const inspect = [...reply.querySelectorAll(part('messages.message-option'))].find(
			(b) => b.textContent?.trim() === 'Inspect run',
		)!
		assert.ok(inspect, 'Inspect run in the reply\'s menu')
		await log.click(inspect)
		assert.deepEqual(log.requested.filter((r) => r.kind === 'inspect-run').at(-1)?.params, { messageId: 2 })
	} finally {
		await log.unmount()
	}
})

test('one proposal is ONE Review on screen: none under each ledger, none beside a pill that already says it (DC walk 6)', { timeout: 120_000 }, async () => {
	const proposal = { id: 14, status: 'pending', messageId: 2, text: 'Ann Health → -2', proposedBy: 'Narrator', moved: null }
	const ledger = [{ ownerKey: 'seat:1', ownerLabel: 'Ann', lines: [{ key: 'h', text: 'Health 12 → 10', updatedBy: 'run:1' }] }]
	const reviews = (view: TurnView) =>
		view.queryAll('button').filter((b) => /^Review \d+ changes?$/.test(b.textContent?.replace(/\s+/g, ' ').trim() ?? ''))
	const d = turnDossier({ state: { ledgers: { 1: ledger, 2: ledger }, pending: { 2: [proposal] }, waiting: [proposal] } })
	// On screen are the log and the turn line: Review is said once between them.
	const log = await mountTurnLine({ d, entry: 'messages' })
	const replied = await mountTurnLine({ d })
	try {
		assert.equal(view_count(log, 'messages.ledger'), 2, 'both ledgers drawn')
		assert.equal(log.query(part('messages.ledger-review')), null, 'no Review under a ledger')
		assert.equal(reviews(log).length + reviews(replied).length, 1)
		assert.equal(text(replied, 'messages.turn-line-status'), 'Review 1 change')
	} finally {
		await replied.unmount()
		await log.unmount()
	}
	// No reply yet: the pill itself says it, and nothing repeats it beside.
	const quiet = await mountTurnLine({ d, reply: { metadata: { isGreeting: true } } })
	try {
		assert.equal(reviews(quiet).length, 1)
		assert.equal(text(quiet, 'messages.turn-line-status'), 'Review 1 change')
		assert.equal(quiet.query(part('messages.turn-line-review')), null)
	} finally {
		await quiet.unmount()
	}
})
const view_count = (view: TurnView, name: string) => view.queryAll(part(name)).length

test('a greeting is no run: a log with only one has no left half', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ reply: { metadata: { isGreeting: true } } })
	try {
		assert.equal(view.query(part('messages.turn-line-run')) === null, true)
		assert.equal(text(view, 'messages.turn-line-text'), 'Wren is ready to continue')
	} finally {
		await view.unmount()
	}
})

test('a run this view saw start and end is timed in its reply\'s menu, never on the turn line', { timeout: 120_000 }, async () => {
	const view = await mountTurnLine({ entry: 'messages' })
	const turn = await mountTurnLine()
	try {
		assert.equal(view.query(part('messages.message-options-run')) === null, true, 'no time it did not see')
		for (const w of [view, turn]) {
			await w.event({ kind: 'generation:start', messageId: 2 })
			await w.event({ kind: 'generation:end', messageId: 2, aborted: false })
		}
		const reply = view.queryAll(part('messages.message'))[1]!
		assert.match(
			reply.querySelector(part('messages.message-options-run'))?.textContent?.trim() ?? '',
			/^Replied · \d+(\.\d)? s$/,
		)
		assert.equal(turn.query(part('messages.turn-line-status')), null)
	} finally {
		await turn.unmount()
		await view.unmount()
	}
})

/* ── 🚧 a table line (owner screenshot 2026-10-15) ───────────────────────── */

test('a table line — a roll line — is drawn in no voice: no face, no name, no controls; its own glyph the marker', { timeout: 120_000 }, async () => {
	const ROLL = '⚄ Jandir, Speak to the ghost: d20 9 + 0 = 9 vs DC 5 — success'
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [
				row(1, 'user', 'I greet the ghost.'),
				row(2, 'assistant', ROLL, { characterId: null, metadata: { speaker: 'envoy:narrator', tableLine: true } }),
				row(3, 'assistant', 'The ghost bows.'),
			],
			settings: {},
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		const lines = view.queryAll('[data-widget-part~="messages.message"]')
		assert.equal(lines.length, 3)
		const roll = lines[1]!
		assert.equal(roll.hasAttribute('data-msg-table-line'), true)
		assert.equal(lines[2]!.hasAttribute('data-msg-table-line'), false)
		// Content alone: no face, no name, no controls cell.
		for (const part of ['messages.message-avatar', 'messages.message-identity', 'messages.message-controls', 'messages.message-name'])
			assert.equal(roll.querySelector(`[data-widget-part~="${part}"]`) === null, true, part)
		assert.equal(roll.querySelector('sp-message-body')?.getAttribute('text'), ROLL)
		assert.match(roll.getAttribute('aria-label') ?? '', /from the table: ⚄ Jandir/)
		// The other lines keep their speakers.
		assert.deepEqual(
			view.queryAll('[data-widget-part~="messages.message-name"]').map((n) => n.textContent?.trim()),
			['You', 'Mira'],
		)
	} finally {
		await view.unmount()
	}
})

/* ── 🚧 interleave: the table channel under its anchors (PLAN-rulesets §30) ── */

test('interleave: the table channel’s rows are drawn under the line each belongs to, faceless; the composer never offers the channel', { timeout: 120_000 }, async () => {
	const ROLL = '⚄ Ann, climb the wall: d20 9 + 0 = 9 vs DC 10 — failure'
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			// The roll is written after the Narrator's row — and after the next
			// person's line here — yet it reads under the row it belongs to.
			messages: [
				row(1, 'user', 'I climb the wall.'),
				row(2, 'assistant', 'Loose stone bites your hands.'),
				row(3, 'user', 'I try again.'),
				row(4, 'assistant', ROLL, { channel: 'table', characterId: null, metadata: { anchorMessageId: 2 } }),
			],
			// Drawn open, a line as any line (`interleaveAs: open`); the fold is below.
			settings: { interleave: 'table', interleaveAs: 'open' },
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			// The primary log: no copy claims `table`, so it is listed.
			scoped: {
				session_full: {
					...dossier,
					lines: { ...dossier.lines, 4: line('') },
					composer: { ...dossier.composer, channels: ['main', 'table'], channelRoles: { table: 'folio' } },
				},
			},
		},
	})
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(
			view.queryAll('sp-message-body').map((b) => b.getAttribute('text')),
			['I climb the wall.', 'Loose stone bites your hands.', ROLL, 'I try again.'],
		)
		const lines = view.queryAll('[data-widget-part~="messages.message"]')
		const roll = lines[2]!
		// Faceless, as a table line is drawn, and shown on the anchor's lane.
		assert.equal(roll.hasAttribute('data-msg-table-line'), true)
		for (const part of ['messages.message-avatar', 'messages.message-name'])
			assert.equal(roll.querySelector(`[data-widget-part~="${part}"]`) === null, true, part)
		assert.equal(roll.closest('[data-widget-part~="messages.message-row"]')?.hasAttribute('hidden'), false)
		// The channel is drawn inline, never a lane to write on: no channel tabs.
		assert.equal(view.queryAll('[data-widget-part~="messages.channel-tabs"]').length, 0)

		// 🚧 As a fold (the default): one head line under its anchor, and opened, only the lines
		// after the head, one a line — never the head again (PLAN-dc-after-walk2 Q3-2, N14).
		await view.push('settings', { interleave: 'table' })
		assert.deepEqual(
			view.queryAll('sp-message-body').map((b) => b.getAttribute('text')),
			['I climb the wall.', 'Loose stone bites your hands.', 'I try again.'],
		)
		const rows = view.queryAll('[data-widget-part~="messages.message-row"]')
		assert.equal(rows[2]!.querySelector('[data-widget-part~="messages.table-fold-head"]')?.textContent?.trim(), ROLL)
		await view.click('[data-widget-part~="messages.table-fold-toggle"]')
		assert.equal(view.queryAll('[data-widget-part~="messages.table-fold-body"] li').length, 0)

		// Without the setting the row keeps its own place — and its own lane.
		await view.push('settings', {})
		assert.deepEqual(
			view.queryAll('sp-message-body').map((b) => b.getAttribute('text')),
			['I climb the wall.', 'Loose stone bites your hands.', 'I try again.', ROLL],
		)
	} finally {
		await view.unmount()
	}
})

/** A reply carrying `metadata` (and parts), under a dossier that may name live runs (speech follow-ups A4). */
async function mountSpoken(metadata: unknown, opts: { liveRunIds?: string[]; parts?: unknown[] } = {}) {
	const reply = row(2, 'assistant', 'Hello there.', { activeRevisions: { '0': 0 }, parts: opts.parts ?? [], metadata })
	return mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello'), reply],
			settings: {},
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: { ...dossier, readAloud: 'play', ...(opts.liveRunIds ? { liveRunIds: opts.liveRunIds } : {}) } },
		},
	})
}

test('a line whose speak run is live reads Speaking… with a Stop that names the run', { timeout: 120_000 }, async () => {
	const view = await mountSpoken(
		{ spoken: { pending: { runId: 'run-7', at: '2026-10-29T10:00:00Z' } } },
		{ liveRunIds: ['run-7'] },
	)
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(parts(view, 'messages.spoken-pending').map((n) => n.textContent?.trim()), ['Speaking…'])
		const [stop] = parts(view, 'messages.spoken-stop')
		assert.equal(stop?.textContent?.trim(), '', 'an icon-only Stop')
		assert.equal(stop?.getAttribute('aria-label'), 'Stop speaking this line')
		assert.equal(stop?.getAttribute('title'), 'Stop speaking this line')
		assert.equal(parts(view, 'messages.spoken-pending')[0]?.getAttribute('role'), 'status', 'a live region')
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'speaking')
		assert.equal(parts(view, 'messages.spoken-audio').length, 0)
		assert.equal(parts(view, 'messages.spoken-missing').length, 0)
		stop!.setAttribute('data-proof', 'stop-spoken')
		await view.click('[data-proof="stop-spoken"]')
		assert.deepEqual(view.invoked.at(-1), { key: 'stop', messageId: 2, payload: { runId: 'run-7' } })
	} finally {
		await view.unmount()
	}
})

test('a pending marker whose run the dossier never named is still believed; with no marker there is no spoken line', { timeout: 120_000 }, async () => {
	const queued = await mountSpoken({ spoken: { pending: { runId: 'run-8', at: '2026-10-29T10:00:00Z' } } }, { liveRunIds: [] })
	try {
		assert.equal(parts(queued, 'messages.spoken-pending').length, 1)
	} finally {
		await queued.unmount()
	}
	const plain = await mountSpoken({})
	try {
		assert.equal(parts(plain, 'messages.spoken-line').length, 0)
		assert.equal(parts(plain, 'messages.spoken-pending').length, 0)
	} finally {
		await plain.unmount()
	}
})

test('a spoken line with its audio shows the player, not Speaking…', { timeout: 120_000 }, async () => {
	const spoken = {
		spokenAs: { voice: 'bruno', model: 'Qwen3-TTS' },
		cueMap: { source: 'none', spans: [] },
		inflection: null,
		template: null,
		at: '2020-01-01T00:00:00Z',
	}
	const view = await mountSpoken({ spoken }, { parts: [assetPart(31, 1, 'core:audio', null, { assetId: 77, name: 'line.wav', mime: 'audio/wav' })] })
	try {
		assert.equal(parts(view, 'messages.spoken-audio').length, 1)
		assert.equal(parts(view, 'messages.spoken-pending').length, 0)
		assert.equal(parts(view, 'messages.spoken-stop').length, 0)
	} finally {
		await view.unmount()
	}
})

test('the strip: voice chip, mood, clock, the playing cue caption and the Say it as… menu', { timeout: 120_000 }, async () => {
	const spoken = {
		spokenAs: { voice: 'v-bruno', voiceName: 'Bruno', voiceFrom: 'voicebank-default', model: 'Qwen3-TTS', applied: [], ignored: [] },
		cueMap: {
			source: 'concatenated',
			spans: [
				{ cue: 0, startMs: 0, endMs: 1000, text: 'Hello there.' },
				{ cue: 1, startMs: 1000, endMs: 3000, text: 'Come in.' },
			],
		},
		inflection: { label: 'sadness' },
		template: null,
		at: '2020-01-01T00:00:00Z',
	}
	const view = await mountSpoken({ spoken }, { parts: [assetPart(31, 1, 'core:audio', null, { assetId: 77, name: 'line.wav', mime: 'audio/wav' })] })
	try {
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'ready')
		assert.equal(parts(view, 'messages.spoken-voice')[0]?.textContent?.includes('Bruno'), true)
		assert.equal(parts(view, 'messages.spoken-voice')[0]?.getAttribute('title'), 'Spoken as Bruno · Qwen3-TTS · said with sadness')
		assert.equal(parts(view, 'messages.spoken-face').length, 0, 'a default voice is a glyph, not a face')
		assert.deepEqual(parts(view, 'messages.spoken-mood').map((n) => n.textContent?.trim()), ['sadness'])
		assert.equal(parts(view, 'messages.spoken-time').length, 0, 'no clock before the player has said anything')
		assert.equal(parts(view, 'messages.spoken-caption').length, 0)
		assert.equal(parts(view, 'messages.spoken-menu').length, 0, 'no ⋯ unless the viewer may Say it as…')
		const [audio] = parts(view, 'messages.spoken-audio')
		audio!.setAttribute('data-proof', 'spoken-audio')
		await view.dispatch('[data-proof="spoken-audio"]', 'loadedmetadata', { currentTime: 0, duration: 3, paused: true })
		assert.equal(parts(view, 'messages.spoken-time')[0]?.textContent?.trim(), '0:00 / 0:03', 'the length shows at rest')
		assert.equal(parts(view, 'messages.spoken-caption').length, 0, 'no caption at rest')
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'ready')
		await view.dispatch('[data-proof="spoken-audio"]', 'play', { currentTime: 1.2, duration: 3, paused: false })
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'playing')
		assert.equal(parts(view, 'messages.spoken-time')[0]?.textContent?.trim(), '0:01 / 0:03')
		assert.equal(parts(view, 'messages.spoken-caption')[0]?.textContent?.trim(), 'Come in.')
		await view.dispatch('[data-proof="spoken-audio"]', 'pause', { currentTime: 1.2, duration: 3, paused: true })
		assert.equal(parts(view, 'messages.spoken-caption').length, 0, 'no caption on a paused line')
		await view.dispatch('[data-proof="spoken-audio"]', 'play', { currentTime: 1.2, duration: 3, paused: false })
		await view.dispatch('[data-proof="spoken-audio"]', 'timeupdate', { currentTime: 0.4, duration: 3, paused: false })
		assert.equal(parts(view, 'messages.spoken-caption')[0]?.textContent?.trim(), 'Hello there.')
		await view.dispatch('[data-proof="spoken-audio"]', 'ended', { currentTime: 3, duration: 3, paused: true })
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'ready')
		assert.equal(parts(view, 'messages.spoken-caption').length, 0)
	} finally {
		await view.unmount()
	}
})

test('a file that fails to load reads Not spoken yet, quietly', { timeout: 120_000 }, async () => {
	const spoken = {
		spokenAs: { voice: 'bruno', model: 'Qwen3-TTS', applied: [], ignored: [] },
		cueMap: { source: 'none', spans: [] },
		inflection: null,
		template: null,
		at: '2020-01-01T00:00:00Z',
	}
	const view = await mountSpoken({ spoken }, { parts: [assetPart(31, 1, 'core:audio', null, { assetId: 77, name: 'line.wav', mime: 'audio/wav' })] })
	try {
		const [audio] = parts(view, 'messages.spoken-audio')
		audio!.setAttribute('data-proof', 'spoken-gone')
		await view.dispatch('[data-proof="spoken-gone"]', 'error')
		assert.equal(parts(view, 'messages.spoken-line')[0]?.getAttribute('data-state'), 'missing')
		assert.deepEqual(parts(view, 'messages.spoken-missing').map((n) => n.textContent?.trim()), ['Not spoken yet'])
		assert.equal(parts(view, 'messages.spoken-audio').length, 0)
	} finally {
		await view.unmount()
	}
})

test('a line of three files is one player with a playlist, a count, a per-file caption and a skip note (spk-1)', { timeout: 120_000 }, async () => {
	const spoken = {
		spokenAs: { voice: 'bruno', model: 'Qwen3-TTS', applied: [], ignored: [] },
		cueMap: {
			source: 'concatenated',
			spans: [
				{ cue: 0, startMs: 0, endMs: 1000, text: 'First.' },
				{ cue: 1, startMs: 0, endMs: 1000, text: 'Second.', assetIndex: 1 },
			],
		},
		inflection: null,
		template: null,
		at: '2020-01-01T00:00:00Z',
		assetIds: [77, 78, 79],
	}
	const take = [77, 78, 79].map((assetId, i) => assetPart(31 + i, i + 1, 'core:audio', null, { assetId, name: `l${i}.wav`, mime: 'audio/wav' }))
	const view = await mountSpoken({ spoken }, { parts: take })
	try {
		assert.equal(parts(view, 'messages.spoken-audio').length, 1, 'one player for the whole line')
		const [audio] = parts(view, 'messages.spoken-audio')
		assert.equal(audio!.getAttribute('playlist'), '/media/77 /media/78 /media/79')
		assert.equal(audio!.getAttribute('src'), null, 'the page owns src')
		audio!.setAttribute('data-proof', 'spoken-list')
		const stripCount = () =>
			parts(view, 'messages.spoken-line')[0]?.querySelector('[data-widget-part~="messages.spoken-count"]')?.textContent ?? ''
		assert.equal(stripCount().includes('1 of 3'), true)
		await view.dispatch('[data-proof="spoken-list"]', 'play', { currentTime: 0.5, duration: 1, paused: false, playlistIndex: 1, playlistLength: 3 })
		assert.equal(stripCount().includes('2 of 3'), true)
		assert.equal(stripCount().includes('Part 2 of 3'), true)
		assert.equal(parts(view, 'messages.spoken-caption')[0]?.textContent?.trim(), 'Second.')
		assert.equal(parts(view, 'messages.spoken-skipped').length, 0)
		await view.dispatch('[data-proof="spoken-list"]', 'error', { playlistIndex: 2, playlistLength: 3 })
		assert.deepEqual(parts(view, 'messages.spoken-skipped').map((n) => n.textContent?.trim()), ['A part of this line could not be played.'])
		assert.equal(parts(view, 'messages.spoken-missing').length, 0, 'some files still play')
		await view.dispatch('[data-proof="spoken-list"]', 'error', { playlistIndex: 0, playlistLength: 3 })
		await view.dispatch('[data-proof="spoken-list"]', 'error', { playlistIndex: 1, playlistLength: 3 })
		assert.deepEqual(parts(view, 'messages.spoken-missing').map((n) => n.textContent?.trim()), ['Not spoken yet'])
	} finally {
		await view.unmount()
	}
})

// ── heading audio control (owner 2026-10-29): one speech icon, ⋮ › Speech, one playing line ──

const SPOKEN_REC = {
	spokenAs: { voice: 'bruno', model: 'Qwen3-TTS', applied: [], ignored: [] },
	cueMap: { source: 'concatenated', spans: [{ cue: 0, startMs: 0, endMs: 1000, text: 'Hello there.' }] },
	inflection: null,
	template: null,
	at: '2020-01-01T00:00:00Z',
}
const audioPart = (id: number, assetId: number) =>
	assetPart(id, 1, 'core:audio', null, { assetId, name: 'line.wav', mime: 'audio/wav' })

/** Two spoken replies (ids 2 and 4), each with its audio, under a dossier. */
async function mountTwoSpoken(playback?: 'auto' | 'click' | 'never') {
	const reply = (id: number, part: number, asset: number) =>
		row(id, 'assistant', `Line ${id}.`, { activeRevisions: { '0': 0 }, parts: [audioPart(part, asset)], metadata: { spoken: SPOKEN_REC } })
	return mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello'), reply(2, 31, 77), row(3, 'user', 'Again'), reply(4, 32, 78)],
			settings: {},
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: {
				session_full: {
					...dossier,
					lines: { ...dossier.lines, 4: line('Mira') },
					readAloud: 'make',
					...(playback ? { spokenPlayback: playback } : {}),
				},
			},
		},
	})
}

test('the heading carries ONE speech icon for a line with audio; its name flips, it is not pressed', { timeout: 120_000 }, async () => {
	const view = await mountTwoSpoken()
	try {
		assert.deepEqual(view.refused.filter((r) => !/playing/.test(String(r))), [])
		const icons = parts(view, 'messages.message-speech')
		assert.equal(icons.length, 2, 'one per spoken line')
		const [first] = icons
		assert.equal(first?.getAttribute('data-state'), 'ready')
		assert.equal(first?.getAttribute('aria-label'), 'Play the spoken line')
		assert.equal(first?.hasAttribute('aria-pressed'), false)
		assert.equal(parts(view, 'messages.message-speak').length, 0, 'no second speaker glyph')
		first!.setAttribute('data-proof', 'speech-a')
		await view.click('[data-proof="speech-a"]')
		const now = parts(view, 'messages.message-speech')[0]
		assert.equal(now?.getAttribute('data-state'), 'playing')
		assert.equal(now?.getAttribute('aria-label'), 'Stop')
		assert.equal(parts(view, 'messages.message-actions')[0]?.hasAttribute('data-playing'), true)
		now!.setAttribute('data-proof', 'speech-a2')
		await view.click('[data-proof="speech-a2"]')
		assert.equal(parts(view, 'messages.message-speech')[0]?.getAttribute('data-state'), 'ready')
		assert.equal(parts(view, 'messages.message-actions')[0]?.hasAttribute('data-playing'), false)
	} finally {
		await view.unmount()
	}
})

test('playback never: the heading falls back to Read aloud, no menu player', { timeout: 120_000 }, async () => {
	const view = await mountTwoSpoken('never')
	try {
		assert.equal(parts(view, 'messages.message-speech').length, 0)
		assert.equal(parts(view, 'messages.message-speech-player').length, 0)
	} finally {
		await view.unmount()
	}
})

test('one playing line: starting another stops the first (its player is re-keyed), from heading or ⋮ player', { timeout: 120_000 }, async () => {
	const view = await mountTwoSpoken()
	try {
		const strips = () => parts(view, 'messages.spoken-audio')
		const playingOf = (i: number) => strips()[i]?.hasAttribute('playing')
		const [a0] = strips()
		const [headA, headB] = parts(view, 'messages.message-speech')
		headA!.setAttribute('data-proof', 'head-a')
		headB!.setAttribute('data-proof', 'head-b')
		await view.click('[data-proof="head-a"]')
		assert.equal(playingOf(0), true, 'A carries playing')
		await view.click('[data-proof="head-b"]')
		assert.equal(playingOf(0), false, 'A no longer carries playing')
		assert.equal(playingOf(1), true, 'B does')
		assert.equal(strips()[0] === a0, false, 'A was re-keyed: pause + rewind')
		// A native play on A's menu player hands off from B the same way.
		const b1 = strips()[1]
		const menus = parts(view, 'messages.message-speech-player')
		assert.equal(menus.length, 2, 'the menu player stays in the markup while closed')
		assert.equal(menus[0]?.getAttribute('preload'), 'none')
		assert.equal(menus[0]?.hasAttribute('data-widget-part') && (menus[0]?.getAttribute('data-widget-part') ?? '').includes('spoken-audio'), false)
		menus[0]!.setAttribute('data-proof', 'menu-a')
		await view.dispatch('[data-proof="menu-a"]', 'play', { currentTime: 0, duration: 3, paused: false })
		assert.equal(playingOf(1), false, 'B stopped')
		assert.equal(strips()[1] === b1, false, 'B re-keyed')
		assert.equal(parts(view, 'messages.message-speech-player')[0]?.hasAttribute('playing'), true, 'A menu player carries playing')
		assert.equal(parts(view, 'messages.message-speech')[0]?.getAttribute('data-state'), 'playing')
		// The caption follows the ⋮ player too.
		await view.dispatch('[data-proof="menu-a"]', 'timeupdate', { currentTime: 0.5, duration: 3, paused: false })
		assert.equal(parts(view, 'messages.spoken-caption')[0]?.textContent?.trim(), 'Hello there.')
	} finally {
		await view.unmount()
	}
})

test('live setting switches never throw: the log\'s presentation; the composer\'s skin (the log always shows, R8)', { timeout: 120_000 }, async () => {
	const mount = (entry: 'messages/messages.ts' | 'composer/composer.ts') =>
		mountComponent({
			root: CORE_CATALOG,
			entry: `components/shared/${entry}`,
			owner: 'core',
			coreConversation: true,
			timeoutMs: 60_000,
			context: {
				session: { id: 1, name: 'Proof' },
				messages: [row(1, 'user', 'Hello there'), row(2, 'assistant', 'Hi! *waves*')],
				settings: {},
				actions: { message: { primary: [edit], overflow: [] } },
				viewer: { userId: 1, isAdmin: false, isGuest: false },
				scoped: { session_full: dossier },
			},
		})
	const COMPOSER = '[data-widget-part~="messages.composer"]'
	const view = await mount('messages/messages.ts')
	try {
		const check = (step: string) => {
			assert.deepEqual(view.errors, [], `${step}: no error`)
			assert.deepEqual(view.refused, [], `${step}: nothing refused`)
			assert.equal(view.queryAll('sp-message-body').length, 2, `${step}: bodies`)
			assert.equal(view.queryAll(COMPOSER).length, 0, `${step}: the composer is not the log's`)
		}
		check('mounted')
		const steps: Array<[string, Record<string, unknown>]> = [
			['folio', { presentation: 'folio' }],
			['rows', { presentation: 'rows' }],
			['folio, old composer keys', { presentation: 'folio', composer: 'quill', showMessages: false, showComposer: false }],
			['everything default', {}],
		]
		for (const [step, settings] of steps) {
			await view.push('settings', settings)
			check(step)
		}
	} finally {
		await view.unmount()
	}
	const composer = await mount('composer/composer.ts')
	try {
		const check = (step: string) => {
			assert.deepEqual(composer.errors, [], `${step}: no error`)
			assert.deepEqual(composer.refused, [], `${step}: nothing refused`)
			assert.ok(composer.queryAll(COMPOSER).length > 0, `${step}: composer`)
		}
		check('mounted')
		const steps: Array<[string, Record<string, unknown>]> = [
			['quill', { composer: 'quill' }],
			['classic', { composer: 'classic' }],
			['writer, other tabs minimal', { composer: 'writer', otherTabsComposer: 'minimal' }],
			['no Actions label', { showActions: false }],
			['everything default', {}],
		]
		for (const [step, settings] of steps) {
			await composer.push('settings', settings)
			check(step)
		}
	} finally {
		await composer.unmount()
	}
})

test('a render that throws is said, fatally, and the boundary draws its sentence', { timeout: 120_000 }, async () => {
	const view = await mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [row(1, 'user', 'Hello there'), row(2, 'assistant', 'Hi! *waves*')],
			settings: {},
			actions: { message: { primary: [edit], overflow: [] } },
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: dossier },
		},
	})
	try {
		assert.equal(view.errors.length, 0)
		await view.push('scoped', { session_full: { ...dossier, writes: null as unknown as typeof dossier.writes } })
		assert.equal(view.errors.length, 1)
		assert.equal(view.errors[0]!.fatal, true)
		const alerts = view.queryAll('[role="alert"]')
		assert.equal(alerts.length, 1)
		assert.equal(alerts[0]!.textContent?.trim(), "This widget stopped and can't show anything.")
		assert.deepEqual(view.refused, [])
	} finally {
		await view.unmount()
	}
})

/* ── the message: failed detail, lone arrow, written time (owner 2026-11-30) ── */

const messageView = (
	messages: MessageV1[],
	opts: { isAdmin?: boolean; d?: ConversationDossierV1 } = {},
) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/messages/messages.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		context: {
			session: { id: 1, name: 'Proof' },
			messages,
			settings: {},
			viewer: { userId: 1, isAdmin: opts.isAdmin ?? true, isGuest: false },
			scoped: { session_full: opts.d ?? dossier },
		},
	})

test('a failed reply draws no connection detail; a failed line with no character and no Narrator still does', { timeout: 120_000 }, async () => {
	const error = { message: 'The service did not answer.', connection: { name: 'Local', model: 'm1', detail: 'timed out' } }
	const view = await messageView([
		row(1, 'user', 'Hello'),
		row(2, 'assistant', '', { error }),
		row(3, 'assistant', '', { error, characterId: null, isNarratorResponse: true }),
		row(4, 'assistant', '', { error, characterId: null, personaId: 9 }),
	])
	try {
		const details = view.queryAll('[data-widget-part~="messages.message-error-detail"]')
		assert.equal(details.length, 1)
		assert.equal(details[0]?.closest('#message-4') !== null, true)
	} finally {
		await view.unmount()
	}
})

test('the lone forward arrow says a version is kept; a wait sentence wins; versions keep Next swipe', { timeout: 120_000 }, async () => {
	const swipeDossier = (extra: Record<string, unknown> = {}): ConversationDossierV1 => ({
		...dossier,
		...extra,
		lines: { 1: line('You'), 2: { ...line('Mira'), swipes: { show: true, right: true } }, 3: line('Mira') },
	})
	const arrow = (view: { query(s: string): Element | null }) => view.query('[data-widget-part~="messages.message-swipe-next"]')
	const lone = await messageView([row(1, 'user', 'Hi'), row(2, 'assistant', 'Hello.')], { d: swipeDossier() })
	try {
		assert.equal(arrow(lone)?.getAttribute('title'), 'Write another version; this one is kept')
		assert.equal(arrow(lone)?.getAttribute('aria-label'), 'Write another version; this one is kept')
	} finally {
		await lone.unmount()
	}
	const waiting = await messageView([row(1, 'user', 'Hi'), row(2, 'assistant', 'Hello.')], {
		d: swipeDossier({ rerunWaitsFor: 'Wren is writing' }),
	})
	try {
		assert.equal(arrow(waiting)?.getAttribute('title'), 'Next swipe — Wren is writing')
		assert.equal(arrow(waiting)?.getAttribute('aria-label'), 'Write another version; this one is kept')
	} finally {
		await waiting.unmount()
	}
	const many = await messageView(
		[row(1, 'user', 'Hi'), row(2, 'assistant', 'B', { metadata: { swipes: { currentIdx: 1, history: ['A', 'B'] } } })],
		{ d: swipeDossier() },
	)
	try {
		assert.equal(arrow(many)?.getAttribute('aria-label'), 'Next swipe')
		assert.equal(arrow(many)?.hasAttribute('title'), false)
	} finally {
		await many.unmount()
	}
})

test('a reply shows the time it was written; a row without the stamp keeps its creation time', { timeout: 120_000 }, async () => {
	const written = '2026-11-30T14:03:11.123Z'
	const view = await messageView([
		row(1, 'user', 'Hi', { createdAt: '2026-09-24T10:00:00Z' }),
		row(2, 'assistant', 'Hello.', { createdAt: '2026-09-24T10:00:00Z', metadata: { replyWrittenAt: written } }),
		row(3, 'assistant', 'Again.', { createdAt: '2026-09-24T10:00:00Z' }),
	])
	try {
		const times = view.queryAll('[data-widget-part~="messages.message-time"]')
		const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
		const full = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
		assert.equal(times[1]?.textContent?.trim(), clock(written))
		assert.equal(times[1]?.getAttribute('title'), full(written))
		assert.equal(times[2]?.textContent?.trim(), clock('2026-09-24T10:00:00Z'))
		assert.equal(times[2]?.getAttribute('title'), full('2026-09-24T10:00:00Z'))
	} finally {
		await view.unmount()
	}
})
