/**
 * Story's turn order options on Turn order asked: round robin (the default),
 * round robin by user, random, narrator replies and a model that decides —
 * each `turnOrderSpec` (`factories/turnOrder.ts`) with its own pool and
 * mention settings. Scripted and Manual are not options.
 */

import * as C from '@serene-pub/contracts'
import { eventIdOf, sessionEvents } from '@serene-pub/sdk'
import { storyGenre } from '../../registry/genres.js'
import {
	type TurnOrderHandle,
	byUserTurnOrder,
	modelTurnOrder,
	narratorTurnOrder,
	randomTurnOrder,
	roundRobinTurnOrder,
} from '../../factories/turnOrder.js'
import { once } from '../../factories/once.js'
import { narrateSpec } from './narrate.js'

/** @experimental */
export const STORY_TURN_ORDER_SPEC_ID = 'core:spec/story-turn-order'
/** @experimental */
export const STORY_TURN_ORDER_BY_USER_SPEC_ID = 'core:spec/story-turn-order-by-user'
/** @experimental */
export const STORY_TURN_ORDER_RANDOM_SPEC_ID = 'core:spec/story-turn-order-random'
/** @experimental */
export const STORY_TURN_ORDER_NARRATOR_SPEC_ID = 'core:spec/story-turn-order-narrator'
/** @experimental */
export const STORY_TURN_ORDER_MODEL_SPEC_ID = 'core:spec/story-turn-order-model'

/**
 * 🚧 What Story's composer says while nobody is seated who could reply
 * (owner ruling 2026-11-08: refuse the line, never answer it with silence).
 * Set by the turn order (`emptyCast`) and at create (`createStorySpec`);
 * lifted by the turn order once a character, persona or envoy is seated.
 * @experimental
 */
export const STORY_NOBODY_TO_REPLY = 'No one is here to reply yet. Add a character or a persona to the session first.'

/** The nine causes every Story option answers: a row landing, leaving or changing, the cast, the settings, a branch's birth. */
const CAUSES = [
	sessionEvents.messageCompleted,
	sessionEvents.messageEdited,
	sessionEvents.messageDeleted,
	sessionEvents.messageHidden,
	sessionEvents.memberAdded,
	sessionEvents.memberRemoved,
	sessionEvents.castChanged,
	sessionEvents.sessionUpdated,
	sessionEvents.sessionBranched,
].map(eventIdOf)

const WHEN = { on: 'event.asked', in: CAUSES } as const

/**
 * What every Story option shares: the voices group (lane 2) — *Let others
 * speak up* and *Narrator's turn*, after the round; the narrator's line is
 * Narrate — the composer gate, and the session's turn controls.
 */
const shared = () => ({
	unprompted: { narrate: narrateSpec().actions.narrate.identity },
	emptyCast: { reason: STORY_NOBODY_TO_REPLY },
	sessionSettings: true as const,
})

const OPTIONS: TurnOrderHandle['options'] = [
	{
		spec: STORY_TURN_ORDER_SPEC_ID,
		build: once(() => roundRobinTurnOrder(storyGenre, { id: STORY_TURN_ORDER_SPEC_ID, ...shared() })),
		label: 'Round robin',
		strategy: C.turnRoundRobin.id,
		when: WHEN,
		default: true,
	},
	{
		spec: STORY_TURN_ORDER_BY_USER_SPEC_ID,
		build: once(() => byUserTurnOrder(storyGenre, { id: STORY_TURN_ORDER_BY_USER_SPEC_ID, ...shared() })),
		label: 'Round robin by user',
		strategy: C.turnUserSplit.id,
		when: WHEN,
	},
	{
		spec: STORY_TURN_ORDER_RANDOM_SPEC_ID,
		build: once(() => randomTurnOrder(storyGenre, { id: STORY_TURN_ORDER_RANDOM_SPEC_ID, ...shared() })),
		label: 'Random',
		strategy: C.turnRandom.id,
		when: WHEN,
	},
	{
		spec: STORY_TURN_ORDER_NARRATOR_SPEC_ID,
		build: once(() => narratorTurnOrder(storyGenre, { id: STORY_TURN_ORDER_NARRATOR_SPEC_ID, ...shared() })),
		label: 'Narrator replies',
		strategy: C.turnNarrator.id,
		when: WHEN,
	},
	{
		spec: STORY_TURN_ORDER_MODEL_SPEC_ID,
		build: once(() => modelTurnOrder(storyGenre, { id: STORY_TURN_ORDER_MODEL_SPEC_ID, ...shared() })),
		label: 'Model decides who speaks',
		strategy: C.turnAdvise.id,
		when: WHEN,
	},
]

/** Story's turn order, by value: its five options, round robin the default. @experimental */
export const storyTurnOrder: TurnOrderHandle = {
	genre: storyGenre,
	spec: OPTIONS[0]!.spec,
	build: OPTIONS[0]!.build,
	options: OPTIONS,
}
