/**
 * 🚧 The turn line's background runs (owner 2026-11-15): the list with Stop,
 * *waiting for review*, the count that expands, the reply's Stop and Continue
 * as the Composer's Send comes and goes; and the Composer's Show the Send
 * button. Assertions stay on strings and booleans.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
	runElapsedWords,
	runItemText,
	runItemWords,
	runTickMs,
	rewindStripState,
	coreVerbState,
	type ConversationDossierV1,
} from '../core-catalog/src/shared/ui/conversation/index.js'
import { composerSendShown } from '../core-catalog/components/shared/composer/target.js'
import { mountComponent } from './harnessGuard.js'
import type { RunInProgressV1 } from '@serene-pub/sdk'

const CORE_CATALOG = resolve(import.meta.dirname, '..', 'core-catalog')
const part = (name: string) => `[data-widget-part~="${name}"]`

const line = (name: string) => ({
	controllable: true,
	speaker: { name, ref: null, face: null, sprite: null },
	swipes: { show: false, right: false },
	embedding: 'hidden' as const,
})
const dossier = (extra: Record<string, unknown> = {}, composer: Record<string, unknown> = {}): ConversationDossierV1 =>
	({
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
			...composer,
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
		...extra,
	}) as ConversationDossierV1

const rows = (generating = false) => [
	{ id: 1, role: 'user', content: 'We go north.', channel: 'main', characterId: null, personaId: 9, createdAt: '2026-11-05T10:00:00Z' },
	{ id: 2, role: 'assistant', content: 'The road narrows.', channel: 'main', characterId: 3, personaId: null, createdAt: '2026-11-05T10:00:01Z', isGenerating: generating },
]
const run = (id: string, over: Partial<RunInProgressV1> = {}): RunInProgressV1 => ({
	id,
	kind: 'routine',
	name: `Routine ${id}`,
	mayStop: true,
	...over,
})
const mountTurn = (settings: Record<string, unknown>, d: ConversationDossierV1, generating = false, tier?: string) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/turn-line/turn-line.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: rows(generating),
			settings,
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			...(tier ? { layout: { tier } as never } : {}),
			scoped: { session_full: d },
		},
	})
const text = (view: Awaited<ReturnType<typeof mountTurn>>, sel: string) => view.query(part(sel))?.textContent?.replace(/\s+/g, ' ').trim() ?? null
const texts = (view: Awaited<ReturnType<typeof mountTurn>>, sel: string) =>
	view.queryAll(part(sel)).map((n) => n.textContent?.replace(/\s+/g, ' ').trim())

test('the item words: status, waiting for review, reading the speaker’s reply; elapsed words; tick rate', () => {
	assert.deepEqual(runItemWords({}), [])
	assert.deepEqual(runItemWords({ status: 'Step 2 of 3', readsReplyOf: 'Wren' }), ['Step 2 of 3', "reading Wren's reply"])
	assert.deepEqual(runItemWords({ parked: true }), ['waiting for review'])
	assert.equal(runItemText({ name: 'Rest', status: 'Working', parked: true }), 'Rest · Working · waiting for review')
	assert.equal(runElapsedWords(undefined, 5000), '')
	assert.equal(runElapsedWords(1000, 13_000), '12 s')
	assert.equal(runElapsedWords(0, 180_000), '3 min')
	assert.equal(runElapsedWords(0, 3_900_000), '1 h 5 min')
	assert.equal(runElapsedWords(10_000, 1_000), '0 s')
	assert.equal(runTickMs(false), 1000)
	assert.equal(runTickMs(true), 60_000, 'reduced motion: at most once a minute')
})

test('waitFor greys Back only, and swipe, retry, delete — never edit, branch, hide, extend or stop', () => {
	const sentence = 'Wait for Rest to finish, or stop it first.'
	const back = rewindStripState({ rewind: { ahead: 1, back: null, forward: null }, isOwner: true, generating: false, story: true, waitFor: sentence })
	assert.equal(back.back.reason, sentence)
	assert.equal(back.forward.disabled, false)
	const gen = rewindStripState({ rewind: { ahead: 0, back: null, forward: null }, isOwner: true, generating: true, story: true, waitFor: sentence })
	assert.equal(gen.back.reason, 'Wait for the reply to finish.', 'the reply’s own word first')
	const member = rewindStripState({ rewind: { ahead: 0, back: null, forward: null }, isOwner: false, generating: false, story: true, waitFor: sentence })
	assert.equal(member.back.reason, "Only the session's owner can go back or forward.")
	const ctx = {
		msg: { id: 2, characterId: 3, content: 'hi', role: 'assistant', metadata: { swipes: { currentIdx: 0, history: ['a', 'b'] } } },
		isLastMessage: true,
		editing: false,
		hasGeneratingMessage: false,
		canControl: true,
		canAct: true,
		action: { name: 'x', act: ['owner'] },
		waitFor: sentence,
	}
	for (const key of ['swipe', 'retry', 'delete']) {
		const s = coreVerbState(key, ctx)
		assert.equal(s.disabled, true, key)
		assert.equal(s.reason, sentence, key)
	}
	for (const key of ['edit', 'branch', 'hide', 'extend', 'stop']) assert.equal(coreVerbState(key, ctx).reason === sentence, false, key)
	assert.equal(coreVerbState('retry', { ...ctx, waitFor: undefined }).disabled, false)
})

test('lists the runs: name, status words, elapsed, Stop — and Stop asks stop-run with the id', { timeout: 120_000 }, async () => {
	const since = Date.now() - 12_000
	const view = await mountTurn({}, dossier({ runsInProgress: [run('a', { name: 'Rest', status: 'Working', since }), run('b', { kind: 'summary', name: 'Summarizing the session' })] }))
	try {
		assert.deepEqual(view.refused, [])
		assert.deepEqual(texts(view, 'turn-line.run-name'), ['Rest', 'Summarizing the session'])
		assert.deepEqual(texts(view, 'turn-line.run-status'), ['Working'])
		assert.match(text(view, 'turn-line.run-since') ?? '', /^1[2-9] s$/)
		const live = view.query(part('turn-line.runs'))!
		assert.equal(live.getAttribute('aria-live'), 'polite')
		const stops = view.queryAll(part('turn-line.run-stop'))
		assert.equal(stops.length, 2)
		assert.equal(stops[0]!.localName, 'button')
		assert.equal(stops[0]!.getAttribute('aria-label'), 'Stop Rest')
		await view.click(part('turn-line.run-stop'))
		assert.deepEqual(view.requested.filter((r) => r.kind === ('stop-run' as never)).at(-1)?.params, { id: 'a' })
		assert.equal(view.query(part('turn-line.notice')) === null, true, 'the reserved notice place is empty and not drawn')
	} finally {
		await view.unmount()
	}
})

test('no Stop when the viewer may not stop it or it is parked; parked reads waiting for review; a reply’s run says whose', { timeout: 120_000 }, async () => {
	const view = await mountTurn(
		{},
		dossier({
			runsInProgress: [
				run('a', { name: 'Theirs', mayStop: false }),
				run('b', { name: 'Gate', parked: true }),
				run('c', { name: 'Recap', readsReplyOf: 'Wren' }),
			],
		}),
	)
	try {
		assert.deepEqual(view.queryAll(part('turn-line.run-stop')).map((n) => n.getAttribute('aria-label')), ['Stop Recap'])
		assert.deepEqual(texts(view, 'turn-line.run-status'), ['waiting for review', "reading Wren's reply"])
	} finally {
		await view.unmount()
	}
})

test('more than three collapse to a count button that expands in place', { timeout: 120_000 }, async () => {
	const runs = ['a', 'b', 'c', 'd', 'e'].map((id) => run(id))
	const view = await mountTurn({}, dossier({ runsInProgress: runs }))
	try {
		assert.equal(view.queryAll(part('turn-line.run-item')).length, 3)
		const more = view.query(part('turn-line.runs-more'))!
		assert.equal(more.localName, 'button')
		assert.equal(more.getAttribute('aria-expanded'), 'false')
		assert.equal(more.textContent?.trim(), '2 more')
		await view.click(part('turn-line.runs-more'))
		assert.equal(view.query(part('turn-line.runs-more'))!.getAttribute('aria-expanded'), 'true')
		assert.equal(view.queryAll(part('turn-line.run-item')).length, 5)
	} finally {
		await view.unmount()
	}
})

test('a finished run stays a moment as “finished”, without Stop, then goes', { timeout: 120_000 }, async () => {
	const view = await mountTurn({}, dossier({ runsInProgress: [run('a', { name: 'Rest' })] }))
	try {
		await view.push('scoped', { session_full: dossier({ runsInProgress: [] }) })
		assert.deepEqual(texts(view, 'turn-line.run-item'), ['Rest finished'])
		assert.equal(view.queryAll(part('turn-line.run-stop')).length, 0)
		await new Promise((r) => setTimeout(r, 4500))
		await view.push('scoped', { session_full: dossier({ runsInProgress: [] }) })
		assert.equal(view.queryAll(part('turn-line.run-item')).length, 0)
	} finally {
		await view.unmount()
	}
})

/** The live region's text without the `aria-hidden="true"` subtrees: what a screen reader is told. */
const announced = (node: Node): string => {
	if (node.nodeType === 3) return node.textContent ?? ''
	if (node.nodeType !== 1 || (node as Element).getAttribute('aria-hidden') === 'true') return ''
	return Array.from(node.childNodes).map(announced).join(' ')
}

test('the elapsed time is not announced: the live region’s text holds still across a tick', { timeout: 120_000 }, async () => {
	const view = await mountTurn({}, dossier({ runsInProgress: [run('a', { name: 'Rest', since: Date.now() - 5000 })] }))
	try {
		const region = view.query(part('turn-line.runs'))!
		const since = view.query(part('turn-line.run-since'))!
		assert.ok(since.closest('[aria-hidden="true"]'), 'the elapsed words are aria-hidden')
		const before = announced(region).replace(/\s+/g, ' ').trim()
		assert.match(before, /Rest/)
		await new Promise((r) => setTimeout(r, 1200))
		assert.equal(announced(region).replace(/\s+/g, ' ').trim(), before)
	} finally {
		await view.unmount()
	}
})

test('composerSendShown: the setting, absent as shown, and always at the compact width', () => {
	assert.equal(composerSendShown(undefined, 'wide'), true)
	assert.equal(composerSendShown(false, 'wide'), false)
	assert.equal(composerSendShown(false, 'compact'), true)
	assert.equal(composerSendShown(true, 'compact'), true)
})

test('at the compact width the Turn line treats Send as shown whatever the setting says', { timeout: 120_000 }, async () => {
	const generating = await mountTurn({}, dossier({}, { sendShown: false }), true, 'compact')
	try {
		assert.equal(generating.query(part('turn-line.stop')) === null, true, 'no second Stop')
	} finally {
		await generating.unmount()
	}
	const hidden = await mountTurn({ nextUp: 'hidden' }, dossier({}, { sendShown: false }), false, 'compact')
	try {
		assert.equal(hidden.query(part('turn-line.continue')) === null, true)
	} finally {
		await hidden.unmount()
	}
	const shown = await mountTurn({}, dossier({}, { sendShown: false }), false, 'compact')
	try {
		assert.equal(shown.query(part('turn-line.continue')) !== null, true)
	} finally {
		await shown.unmount()
	}
})

test('Continue stays reachable with Send hidden, even under nextUp hidden; with Send shown, hidden hides it', { timeout: 120_000 }, async () => {
	const hiddenSend = await mountTurn({ nextUp: 'hidden' }, dossier({}, { sendShown: false }))
	try {
		assert.equal(hiddenSend.query(part('turn-line.continue')) !== null, true)
	} finally {
		await hiddenSend.unmount()
	}
	const shownSend = await mountTurn({ nextUp: 'hidden' }, dossier({}, { sendShown: true }))
	try {
		assert.equal(shownSend.query(part('turn-line.continue')) === null, true)
	} finally {
		await shownSend.unmount()
	}
})

test('the reply’s Stop shows here when the Composer beside shows no Send, and not when it does', { timeout: 120_000 }, async () => {
	for (const [sendShown, expected] of [[false, true], [true, false], [undefined, false]] as const) {
		const view = await mountTurn({}, dossier({}, sendShown === undefined ? {} : { sendShown }), true)
		try {
			assert.equal(view.query(part('turn-line.stop')) !== null, expected, `sendShown ${String(sendShown)}`)
		} finally {
			await view.unmount()
		}
	}
})

test('an older host (no runsInProgress) reads the old background line', { timeout: 120_000 }, async () => {
	const view = await mountTurn({}, dossier({ runningRoutineNames: ['Rest'] }))
	try {
		assert.equal(view.query(part('turn-line.runs')) === null, true)
		assert.equal(text(view, 'turn-line.status-text'), 'Rest is running')
	} finally {
		await view.unmount()
	}
})

const mountComposer = (settings: Record<string, unknown>, tier?: string) =>
	mountComponent({
		root: CORE_CATALOG,
		entry: 'components/shared/composer/composer.ts',
		owner: 'core',
		coreConversation: true,
		timeoutMs: 60_000,
		requests: () => undefined,
		context: {
			session: { id: 1, name: 'Proof' },
			messages: rows(),
			settings,
			viewer: { userId: 1, isAdmin: false, isGuest: false },
			...(tier ? { layout: { tier } as never } : {}),
			scoped: { session_full: dossier() },
		},
	})

test('Show the Send button off hides Send where Enter sends, and shows it at the compact width', { timeout: 120_000 }, async () => {
	for (const [settings, tier, shown] of [
		[{}, 'wide', true],
		[{ showSend: true }, 'wide', true],
		[{ showSend: false }, 'wide', false],
		[{ showSend: false }, 'compact', true],
	] as const) {
		const view = await mountComposer(settings, tier)
		try {
			assert.equal(view.query(part('composer.send')) !== null, shown, `${JSON.stringify(settings)} ${tier}`)
		} finally {
			await view.unmount()
		}
	}
})

test('the notice place shows Time limits off while the dossier says so, and nothing otherwise', { timeout: 120_000 }, async () => {
	const off = await mountTurn({}, dossier({ stepTimeLimitsOff: true }))
	try {
		assert.equal(off.query(part('turn-line.limits-off')) !== null, true)
		assert.equal(String(text(off, 'turn-line.limits-off')).includes('Time limits off'), true)
	} finally {
		await off.unmount()
	}
	const on = await mountTurn({}, dossier({}))
	try {
		assert.equal(on.query(part('turn-line.limits-off')) === null, true)
	} finally {
		await on.unmount()
	}
})
