/**
 * 🚧 Chat's turn order — `core:spec/assistant-turn-order` (2026-10-19): one
 * round robin option on Turn order asked, over a pool of the genre's one
 * in-turn envoy, the Assistant, and no characters — the Guide's shape. One
 * speaker: the order is written once and kept (canon A9), never re-decided.
 */

import * as C from '@serene-pub/contracts'
import { eventIdOf, sessionEvents } from '@serene-pub/sdk'
import { chatGenre } from '../../registry/genres.js'
import { type TurnPoolParams, type TurnOrderHandle, roundRobinTurnOrder } from '../../factories/turnOrder.js'
import { once } from '../../factories/once.js'

/** @experimental */
export const ASSISTANT_TURN_ORDER_SPEC_ID = 'core:spec/assistant-turn-order'

/** The Assistant alone: no characters sit here. */
const ASSISTANT_ONLY: TurnPoolParams = { characters: 'none', envoys: 'in-turn' }

/** The nine causes: a row landing, leaving or changing, the cast, the settings, a branch's birth. */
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

const build = once(() =>
	roundRobinTurnOrder(chatGenre, { id: ASSISTANT_TURN_ORDER_SPEC_ID, pool: ASSISTANT_ONLY }),
)

/** Chat's turn order, by value (R26). @experimental */
export const assistantTurnOrder: TurnOrderHandle = {
	genre: chatGenre,
	spec: ASSISTANT_TURN_ORDER_SPEC_ID,
	build,
	options: [
		{
			spec: ASSISTANT_TURN_ORDER_SPEC_ID,
			build,
			label: 'Round robin',
			strategy: C.turnRoundRobin.id,
			when: { on: 'event.asked', in: CAUSES },
			default: true,
		},
	],
}
