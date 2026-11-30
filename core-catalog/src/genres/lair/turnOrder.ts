/**
 * The Lair's turn order: one narrator replies option on Turn order asked
 * (`factories/turnOrder.ts`) for the Lair.
 */

import * as C from '@serene-pub/contracts'
import { eventIdOf, sessionEvents } from '@serene-pub/sdk'
import { lairGenre } from '../../registry/genres.js'
import { type TurnPoolParams, type TurnOrderHandle, narratorTurnOrder } from '../../factories/turnOrder.js'
import { once } from '../../factories/once.js'
import { LAIR_SHOW_OUTCOMES_KEY } from './names.js'

/** @experimental */
export const LAIR_TURN_ORDER_SPEC_ID = 'core:spec/lair-turn-order'
/**
 * 🚧 The Lair: its active delvers are seated (owner ruling 2026-09-30, "they
 * are character turns"). The narrator strategy still seats nobody by rule;
 * what the pool admits is who a standing turn plan may prepare a character
 * turn for, since an entry naming somebody the pool did not admit is dropped
 * at the write. Envoys stay out: the Castellan's turns are the null entry's,
 * and the Oracle takes none.
 *
 * **Seated players wait** (rewrite D5, 2026-10-21): a delver a person plays
 * is their seat — a persona or a card-less seat — which the pool admits no
 * character turn for, so the AI never voices them; the plan row names them
 * (`turnPlan.waits`), and their turn is their own line. The order is the GM's
 * direction, then the plan's: the plan row hands on the turns, held while a
 * roll form on it is open (`turnPlan.rolls`) — the host's to honour.
 */
const PARTY: TurnPoolParams = { characters: 'active', envoys: 'none' }

/**
 * The four causes: a row landing, a row leaving (deleted, or hidden and shown
 * again), and a branch's birth. The order is one narrator entry or none —
 * decided by whether the newest visible row is a person's — so exactly the
 * events that change which row is newest move it. A cast change or a settings
 * save cannot, and recomputing on them would be reads for a document that
 * cannot differ.
 *
 * Delete and hide are here (lair pass F6/B9, 2026-09-27) so the order stays
 * honest after a person removes the narrator's last reply: the line they
 * wrote is newest again, and the narrator is ready. Both carry an `edit`
 * cause, which auto-advance never fires on.
 */
const CAUSES = [
	sessionEvents.messageCompleted,
	sessionEvents.messageDeleted,
	sessionEvents.messageHidden,
	sessionEvents.sessionBranched,
].map(eventIdOf)

const build = once(() =>
	narratorTurnOrder(lairGenre, {
		id: LAIR_TURN_ORDER_SPEC_ID,
		// The delvers its plans name take character turns.
		pool: PARTY,
		// Every channel (R6): a line on the Sanctum prepares the
		// Castellan's reply there, as a line on `main` prepares its turn.
		historyChannel: '*',
		outcomeNumbersFrom: LAIR_SHOW_OUTCOMES_KEY,
	}),
)

/** The Lair's turn order, by value (R26). @experimental */
export const lairTurnOrder: TurnOrderHandle = {
	genre: lairGenre,
	spec: LAIR_TURN_ORDER_SPEC_ID,
	build,
	options: [
		{
			spec: LAIR_TURN_ORDER_SPEC_ID,
			build,
			label: 'Narrator replies',
			strategy: C.turnNarrator.id,
			when: { on: 'event.asked', in: CAUSES },
			default: true,
		},
	],
}
