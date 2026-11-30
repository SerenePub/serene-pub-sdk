/**
 * The guide's turn order: one round robin option on Turn order asked
 * (`factories/turnOrder.ts`) for the guide genre.
 */

import * as C from '@serene-pub/contracts'
import { eventIdOf, sessionEvents } from '@serene-pub/sdk'
import { guideGenre } from '../../registry/genres.js'
import { type TurnPoolParams, type TurnOrderHandle, roundRobinTurnOrder } from '../../factories/turnOrder.js'
import { once } from '../../factories/once.js'

/** @experimental */
export const GUIDE_TURN_ORDER_SPEC_ID = 'core:spec/guide-turn-order'

/** Guide: its one in-turn envoy is the whole order. */
const ENVOY_ONLY: TurnPoolParams = { characters: 'none', envoys: 'in-turn' }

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

const build = once(() => roundRobinTurnOrder(guideGenre, { id: GUIDE_TURN_ORDER_SPEC_ID, pool: ENVOY_ONLY }))

/** Guide's turn order, by value (R26). @experimental */
export const guideTurnOrder: TurnOrderHandle = {
	genre: guideGenre,
	spec: GUIDE_TURN_ORDER_SPEC_ID,
	build,
	options: [
		{
			spec: GUIDE_TURN_ORDER_SPEC_ID,
			build,
			label: 'Round robin',
			strategy: C.turnRoundRobin.id,
			when: { on: 'event.asked', in: CAUSES },
			default: true,
		},
	],
}
