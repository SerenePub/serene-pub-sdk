/**
 * Facts every conversation row reads off the whole message list, worked out
 * once per list change (by the conversation) instead of once per row per
 * streamed token. Pure, so a test reads each equivalence without a mount.
 */

/** A row as far as these facts read it. */
export interface FactRow {
	id?: unknown
	isGenerating?: unknown
}

/** Whether any row is being written: what `rows.some((m) => m.isGenerating)` answers. */
export function anyGenerating(rows: ReadonlyArray<FactRow>): boolean {
	return rows.some((m) => m.isGenerating)
}

/**
 * Each row by its id, for a read that answers what
 * `rows.find((m) => m?.id === id)` answers: on a duplicate id the first row
 * stays. Hold it, then read with {@link rowWithId}.
 */
export function indexRowsById<T extends FactRow | null | undefined>(
	rows: ReadonlyArray<T>,
): Map<unknown, T> {
	const out = new Map<unknown, T>()
	for (const m of rows) {
		const id = m?.id
		// `===` never matches NaN; a Map would.
		if (typeof id === 'number' && Number.isNaN(id)) continue
		if (!out.has(id)) out.set(id, m)
	}
	return out
}

/** The row `find((m) => m?.id === id)` would return, from an {@link indexRowsById} index. */
export function rowWithId<T>(index: ReadonlyMap<unknown, T>, id: unknown): T | undefined {
	return index.get(id)
}

/** The ids a scene has already captured, as a Set; `has` answers what `includes` does. */
export function scenedSetOf(scened: ReadonlyArray<number> | null | undefined): Set<number> {
	return new Set(scened ?? [])
}
