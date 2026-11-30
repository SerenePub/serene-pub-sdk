/**
 * What a routine-log line's outcome reads as, shared by While you were away
 * (`routine-log`) and the Runs widget (`session-runs`): the kind's word, then
 * the line's sentence, once. Reached through `@serene-pub/core-catalog/session-runs`.
 *
 * 🚧 Provisional with both widgets.
 */
import type { RoutineLogEntryV1 } from '@serene-pub/sdk'

const OUTCOME: Record<RoutineLogEntryV1['kind'], string> = {
	ran: 'Ran',
	skipped: 'Skipped',
	paused: 'Paused',
	failed: 'Failed',
	stopped: 'Stopped',
	remarked: 'Note',
}

/** A routine-log line's outcome in words: the kind's word, or the line's sentence when it already says it ("Skipped: …", "Paused …"), a note's sentence, or an unknown kind's reason. @experimental */
export function routineLogOutcomeWords(kind: string, reason?: string | null): string {
	const known = Object.hasOwn(OUTCOME, kind) ? OUTCOME[kind as RoutineLogEntryV1['kind']] : undefined
	const base = known ?? kind
	const text = reason?.trim()
	if (!text) return base
	if (kind === 'remarked' || known === undefined) return text
	if (/^(skipped|paused)\b/i.test(text)) return text
	return `${base}: ${text}`
}
