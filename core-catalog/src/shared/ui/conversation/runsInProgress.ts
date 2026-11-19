/**
 * 🚧 The turn line's list of background runs: the words one item says and the
 * elapsed words. Pure, so the wording is tested without a page. Names and
 * status words only — never a run id, a model or a connection.
 */
import type { RunInProgressV1 } from '@serene-pub/sdk'

/** Where a parked run reads. @experimental */
export const RUN_WAITING_FOR_REVIEW = 'waiting for review'

/**
 * The words after the name, in order: the status, *waiting for review* when
 * parked, and *reading ‹speaker›'s reply* when a reply caused the run.
 * @experimental
 */
export function runItemWords(run: Pick<RunInProgressV1, 'status' | 'parked' | 'readsReplyOf'>): string[] {
	const words: string[] = []
	const status = run.status?.trim()
	if (status) words.push(status)
	if (run.parked) words.push(RUN_WAITING_FOR_REVIEW)
	const speaker = run.readsReplyOf?.trim()
	if (speaker) words.push(`reading ${speaker}'s reply`)
	return words
}

/** The item as one line: `<name> · <word> · <word>`. @experimental */
export const runItemText = (run: Pick<RunInProgressV1, 'name' | 'status' | 'parked' | 'readsReplyOf'>): string =>
	[run.name, ...runItemWords(run)].join(' · ')

/**
 * How long a run has lasted: *12 s*, *3 min*, *1 h 5 min*. Empty when `since`
 * is absent. A clock set back reads as 0 s.
 * @experimental
 */
export function runElapsedWords(since: number | undefined, now: number): string {
	if (since === undefined || !Number.isFinite(since)) return ''
	const s = Math.max(0, Math.floor((now - since) / 1000))
	if (s < 60) return `${s} s`
	const min = Math.floor(s / 60)
	if (min < 60) return `${min} min`
	const h = Math.floor(min / 60)
	const m = min % 60
	return m ? `${h} h ${m} min` : `${h} h`
}

/** How many items the list shows before the count button. @experimental */
export const RUNS_SHOWN_BEFORE_COUNT = 3

/**
 * How often the elapsed words tick: once a second, once a minute under
 * `prefers-reduced-motion: reduce`. @experimental
 */
export const runTickMs = (reducedMotion: boolean): number => (reducedMotion ? 60_000 : 1000)
