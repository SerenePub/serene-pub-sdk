/**
 * The turn line's left half says what runs in the background (a scene's
 * summary, a routine's run) when no reply, failed run or Review holds it.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import type { ConversationDossierV1 } from '../core-catalog/src/shared/ui/conversation/index.js'
import { mountComponent } from './harnessGuard.js'

const CORE_CATALOG = resolve(import.meta.dirname, '..', 'core-catalog')
const part = (name: string) => `[data-widget-part~="${name}"]`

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
const base: ConversationDossierV1 = {
	sessionId: 1,
	lines: { 1: line('You'), 2: line('Wren') },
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
	turn: {
		order: [{ ref: 'character:3' }] as ConversationDossierV1['turn']['order'],
		candidates: [{ ref: 'character:3', kind: 'character', name: 'Wren' }],
		show: true,
		canChoose: true,
	},
	readOnly: null,
	state: { ledgers: {}, pending: {}, waiting: [] },
	appBackground: false,
}
const dossierWith = (extra: Record<string, unknown> = {}) =>
	({ ...base, ...extra }) as ConversationDossierV1
const scene = (name: string | null, summaryStatus: string) =>
	({
		id: 1,
		name,
		lorebookId: 1,
		historyEntryId: null,
		selectedMessageIds: [],
		historyEntry: null,
		summaryStatus,
	}) as unknown as ConversationDossierV1['scenes'][number]
const proposal = {
	id: 14,
	status: 'pending',
	messageId: 2,
	text: 'hp 20 → 14',
	proposedBy: 'Wren',
	moved: null,
}

const mount = (d: ConversationDossierV1, reply: Record<string, unknown> = {}) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/turn-line/turn-line.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: [
				row(1, 'user', 'We go north.'),
				row(2, 'assistant', 'The road narrows.', reply),
			],
			settings: {},
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			scoped: { session_full: d },
		},
	})
type View = Awaited<ReturnType<typeof mount>>
const text = (view: View, name: string) =>
	view.query(part(name))?.textContent?.replace(/\s+/g, ' ').trim()

test('nothing in the background: no left half', { timeout: 120_000 }, async () => {
	const view = await mount(dossierWith())
	try {
		assert.equal(view.query(part('turn-line.run')), null)
	} finally {
		await view.unmount()
	}
})

test('one routine: the line names it, with no popover', { timeout: 120_000 }, async () => {
	const view = await mount(dossierWith({ runningRoutineNames: ['Note what changed'] }))
	try {
		assert.equal(text(view, 'turn-line.status-text'), 'Note what changed is running')
		assert.equal(
			view.query(part('turn-line.status'))?.getAttribute('title'),
			'Note what changed is running',
		)
		assert.equal(view.query('sp-popover'), null)
		assert.equal(view.query(part('turn-line.status'))?.hasAttribute('data-turn-state'), false)
	} finally {
		await view.unmount()
	}
})

test(
	'one summary: the owner sees the scene named, or a scene unnamed',
	{ timeout: 120_000 },
	async () => {
		const named = await mount(dossierWith({ scenes: [scene('The vault', 'running')] }))
		try {
			assert.equal(text(named, 'turn-line.status-text'), 'Summarizing The vault')
		} finally {
			await named.unmount()
		}
		const unnamed = await mount(dossierWith({ scenes: [scene(null, 'running')] }))
		try {
			assert.equal(text(unnamed, 'turn-line.status-text'), 'Summarizing a scene')
		} finally {
			await unnamed.unmount()
		}
	},
)

test('a member sees no summary line', { timeout: 120_000 }, async () => {
	const view = await mount(
		dossierWith({ isOwner: false, scenes: [scene('The vault', 'running')] }),
	)
	try {
		assert.equal(view.query(part('turn-line.run')), null)
	} finally {
		await view.unmount()
	}
})

test(
	'several: a count, the list in the tooltip and in the opened panel',
	{ timeout: 120_000 },
	async () => {
		const view = await mount(
			dossierWith({
				scenes: [scene('The vault', 'running')],
				runningRoutineNames: ['Note what changed'],
			}),
		)
		try {
			assert.equal(
				text(view, 'turn-line.status-text'),
				'2 things are running in the background',
			)
			assert.equal(
				view.query(part('turn-line.status'))?.getAttribute('title'),
				'Summarizing The vault\nNote what changed is running',
			)
			await view.click(part('turn-line.status'))
			const items = view
				.queryAll(`${part('turn-line.background-list')} li`)
				.map((li) => li.textContent?.trim())
			assert.deepEqual(items, ['Summarizing The vault', 'Note what changed is running'])
		} finally {
			await view.unmount()
		}
	},
)

test(
	'a live reply keeps the left half quiet; a failed run and Review each win it',
	{ timeout: 120_000 },
	async () => {
		const names = { runningRoutineNames: ['Note what changed'] }
		const live = await mount(dossierWith(names), { isGenerating: true, content: '' })
		try {
			// The row and the run's card say who is writing; this line says
			// nothing while a reply streams, background work included.
			assert.equal(live.query(part('turn-line.status-text')), null)
		} finally {
			await live.unmount()
		}
		const failed = await mount(dossierWith(names), { error: { message: 'boom' }, content: '' })
		try {
			assert.equal(text(failed, 'turn-line.status-text'), 'Last run failed')
			assert.equal(failed.query(part('turn-line.status'))?.getAttribute('title'), 'boom')
		} finally {
			await failed.unmount()
		}
		const review = await mount(
			dossierWith({ ...names, state: { ledgers: {}, pending: {}, waiting: [proposal] } }),
		)
		try {
			assert.equal(text(review, 'turn-line.status-text'), 'Review 1 change')
		} finally {
			await review.unmount()
		}
	},
)

test(
	'the right half is the same with and without background items',
	{ timeout: 120_000 },
	async () => {
		const quiet = await mount(dossierWith())
		const busy = await mount(dossierWith({ runningRoutineNames: ['Note what changed'] }))
		try {
			const a = text(quiet, 'turn-line.next')
			assert.ok(a)
			assert.equal(text(busy, 'turn-line.next'), a)
		} finally {
			await quiet.unmount()
			await busy.unmount()
		}
	},
)

test('an equal dossier pushed again leaves the line as it was', { timeout: 120_000 }, async () => {
	const view = await mount(dossierWith({ runningRoutineNames: ['Note what changed'] }))
	try {
		const before = view.query(part('turn-line.status-text'))
		await view.push('scoped', {
			session_full: dossierWith({ runningRoutineNames: ['Note what changed'] }),
		})
		const after = view.query(part('turn-line.status-text'))
		assert.equal(text(view, 'turn-line.status-text'), 'Note what changed is running')
		assert.equal(after, before, 'the same element')
	} finally {
		await view.unmount()
	}
})
