/**
 * 🚧 **Genre provisos** (owner ruling G3D, 2026-11-18: a rule like honour mode is a genre
 * setting its pipelines can reference).
 *
 * Purpose: say which of a genre's OWN fields (or pinned settings) carries each rule core
 * enforces — keeping every turn, sheet latitude, item-move latitude, the tool kinds — and read
 * that answer back, so core never looks for a field by a spelling of its own.
 *
 * Why it exists: a rule read from a field by core's own spelling (`keepEveryTurn`,
 * `ownerSheetLatitude` …) reaches a genre only by an accident of spelling: a field spelled
 * otherwise is silently ignored, and one spelled so by chance silently becomes a rule. A genre
 * names the field; core reads the name.
 *
 * Owns: the proviso names, the shape of `SessionShape.provisos`, its validation at `genre()`,
 * the reader (`provisoFieldOf`), the warnings, and the ⏳ legacy spellings (read only while a
 * genre declares no `provisos`).
 *
 * Does NOT own: what a rule does or its sentences (the host's gates and the SDK's
 * `sheetLatitudeAllows`); the field's label, default or members (the genre's); the value in
 * force (the host resolves the cascade and passes the value in).
 *
 * ⚠ Not a ruleset's rules (a ruleset is the game's maths; a proviso is the table's permission
 * a genre exposes); not a setting (the field or pin is the setting — the proviso only names it).
 *
 * Pure: no I/O, never throws except `assertProvisos` — it runs in the browser too.
 */
import { ITEM_MOVE_LATITUDES, SHEET_LATITUDES } from './sheetLatitude.js'

/**
 * 🚧 The rules core enforces from a genre's own fields, by the name a genre uses to point at
 * one. The names differ from the field keys deliberately: the proviso is the rule, the field is
 * the genre's.
 * @experimental
 */
export const GENRE_PROVISOS = Object.freeze([
	'turnKeeping',
	'sheetLatitude',
	'itemMoveLatitude',
	'toolKinds',
] as const)
/** @experimental */
export type GenreProviso = (typeof GENRE_PROVISOS)[number]

/**
 * 🚧 The side a per-side proviso speaks for: the session owner or a player.
 * @experimental
 */
export type ProvisoSide = 'owner' | 'player'

/**
 * 🚧 `SessionShape.provisos`: for each rule core enforces, the key of the genre's own field in
 * `shape.fields` (or of a value the genre pins in `settings`) that carries it. A genre that
 * names none of a rule has none of it.
 * @experimental
 */
export interface GenreProvisos {
	/** A boolean field (or a pinned boolean): on = nobody deletes the latest turn (Keep every turn). */
	turnKeeping?: string
	/** Per side role, an enum field over `SHEET_LATITUDES` (or a pinned level). */
	sheetLatitude?: { owner?: string; player?: string }
	/** Per side role, an enum field over `ITEM_MOVE_LATITUDES` (or a pinned level). */
	itemMoveLatitude?: { owner?: string; player?: string }
	/** A string[] field of tool kinds (or a pinned string[]). */
	toolKinds?: string
}

const SIDES = ['owner', 'player'] as const

/** ⏳ Core's own spellings of the fields: read only while a genre's `provisos` is absent. */
const LEGACY_SPELLINGS = {
	turnKeeping: 'keepEveryTurn',
	sheetLatitude: { owner: 'ownerSheetLatitude', player: 'playerSheetLatitude' },
	itemMoveLatitude: { owner: 'ownerItemMoves', player: 'playerItemMoves' },
	toolKinds: 'tools',
} as const

const SIDED: readonly GenreProviso[] = ['sheetLatitude', 'itemMoveLatitude']

function isPlain(v: unknown): v is Record<string, unknown> {
	return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function has(o: unknown, key: string): boolean {
	return isPlain(o) && Object.prototype.hasOwnProperty.call(o, key)
}

function legacyKey(proviso: GenreProviso, side?: ProvisoSide): string | null {
	const spelled = LEGACY_SPELLINGS[proviso]
	if (typeof spelled === 'string') return spelled
	return side ? spelled[side] : null
}

/**
 * 🚧 The key of the genre's own field (or pinned setting) that carries a proviso, or `null` when
 * the genre names none.
 *
 * A genre that declares `shape.provisos` is read from it alone: a proviso it does not name is
 * `null`. ⏳ A genre with no `shape.provisos` (an undeclared or stored genre written before
 * provisos) answers the core spelling — `keepEveryTurn`, `ownerSheetLatitude` /
 * `playerSheetLatitude`, `ownerItemMoves` / `playerItemMoves`, `tools` — whether or not it holds
 * that key: the value is then whatever the session's cascade carries under it (its fields, its
 * settings, a preset's pin), absent when nothing does. `sheetLatitude` and `itemMoveLatitude`
 * need a `side`; without one the answer is `null`. Pure, never throws.
 * @experimental
 */
export function provisoFieldOf(
	genre: { shape?: unknown; settings?: unknown } | null | undefined,
	proviso: GenreProviso,
	side?: ProvisoSide,
): string | null {
	const shape = isPlain(genre?.shape) ? genre.shape : undefined
	const sided = SIDED.includes(proviso)
	if (sided && !side) return null
	const declared = shape?.provisos
	if (declared === undefined) return legacyKey(proviso, side)
	if (!isPlain(declared)) return null
	const named = declared[proviso]
	const value = sided ? (isPlain(named) && side ? named[side] : undefined) : named
	return typeof value === 'string' && value !== '' ? value : null
}

const SHAPE_SENTENCE =
	"provisos is { turnKeeping?, sheetLatitude?: { owner?, player? }, itemMoveLatitude?: { owner?, player? }, toolKinds? } — each names one of this genre's fields or settings"

const EXPECTED_FIELD: Record<GenreProviso, string> = {
	turnKeeping: 'a boolean field',
	sheetLatitude: `an enum field of ${SHEET_LATITUDES.join(', ')}`,
	itemMoveLatitude: `an enum field of ${ITEM_MOVE_LATITUDES.join(', ')}`,
	toolKinds: 'a string[] field',
}

const EXPECTED_FIELD_TYPE: Record<GenreProviso, string> = {
	turnKeeping: 'boolean',
	sheetLatitude: 'enum',
	itemMoveLatitude: 'enum',
	toolKinds: 'string[]',
}

const EXPECTED_PIN: Record<GenreProviso, string> = {
	turnKeeping: 'a boolean',
	sheetLatitude: `one of ${SHEET_LATITUDES.join(', ')}`,
	itemMoveLatitude: `one of ${ITEM_MOVE_LATITUDES.join(', ')}`,
	toolKinds: 'a list of strings',
}

function levelsOf(proviso: GenreProviso): readonly string[] | null {
	if (proviso === 'sheetLatitude') return SHEET_LATITUDES
	if (proviso === 'itemMoveLatitude') return ITEM_MOVE_LATITUDES
	return null
}

/** A pinned value read through a `{ value, lock? }` wrapper when the genre stated one. */
function pinnedValue(v: unknown): unknown {
	if (isPlain(v) && 'value' in v && Object.keys(v).every((k) => k === 'value' || k === 'lock' || k === 'askAtStart'))
		return v.value
	return v
}

function pinFits(proviso: GenreProviso, value: unknown): boolean {
	const levels = levelsOf(proviso)
	if (levels) return typeof value === 'string' && levels.includes(value)
	if (proviso === 'turnKeeping') return typeof value === 'boolean'
	return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

function checkNamed(
	proviso: GenreProviso,
	path: string,
	key: unknown,
	fields: unknown,
	settings: unknown,
	problems: string[],
): void {
	if (typeof key !== 'string' || key === '') {
		problems.push(`provisos.${path}: the key of one of this genre's fields or settings, as a string`)
		return
	}
	if (has(fields, key)) {
		const decl = (fields as Record<string, unknown>)[key]
		const type = isPlain(decl) && typeof decl.type === 'string' ? decl.type : 'unknown'
		if (type !== EXPECTED_FIELD_TYPE[proviso]) {
			const article = /^[aeiou]/.test(type) ? 'an' : 'a'
			problems.push(
				`provisos.${path}: names the field '${key}', which is ${article} ${type} field — ${proviso} needs ${EXPECTED_FIELD[proviso]}`,
			)
			return
		}
		const levels = levelsOf(proviso)
		if (levels && isPlain(decl)) {
			const offered: string[] = Array.isArray(decl.of) && decl.of.length
				? (decl.of as unknown[]).filter((v): v is string => typeof v === 'string')
				: Array.isArray(decl.members)
					? (decl.members as unknown[]).flatMap((m) => (isPlain(m) && typeof m.key === 'string' ? [m.key] : []))
					: []
			const stray = offered.find((v) => !levels.includes(v))
			if (stray !== undefined)
				problems.push(
					`provisos.${path}: the field '${key}' offers '${stray}', which is not one of ${levels.join(', ')}`,
				)
		}
		return
	}
	if (has(settings, key)) {
		const value = pinnedValue((settings as Record<string, unknown>)[key])
		if (!pinFits(proviso, value))
			problems.push(
				`provisos.${path}: names the setting '${key}', pinned to ${JSON.stringify(value)} — ${proviso} needs ${EXPECTED_PIN[proviso]}`,
			)
		return
	}
	problems.push(
		`provisos.${path}: names '${key}', which is neither one of this genre's fields (shape.fields) nor one of its settings — declare the field, or pin the value in settings`,
	)
}

/**
 * 🚧 A `provisos` declaration's faults, refused at the declaration: not an object, a name that
 * is no proviso, a side that is not owner or player, a value that is not the key of one of the
 * genre's fields or settings, a field of the wrong kind or offering a level outside the
 * levels, a pinned setting of the wrong value. Throws one error, one sentence a fault, each
 * prefixed with `who`. `settings` is the genre's `settings`.
 * @experimental
 */
export function assertProvisos(shape: unknown, settings: unknown, who: string): void {
	const raw = isPlain(shape) ? shape.provisos : undefined
	if (raw === undefined) return
	const problems: string[] = []
	const fields = isPlain(shape) ? shape.fields : undefined
	if (!isPlain(raw)) {
		problems.push(SHAPE_SENTENCE)
	} else {
		for (const [k, v] of Object.entries(raw)) {
			if (!(GENRE_PROVISOS as readonly string[]).includes(k)) {
				problems.push(`provisos.${k}: not a proviso core enforces — one of ${GENRE_PROVISOS.join(', ')}`)
				continue
			}
			const proviso = k as GenreProviso
			if (!SIDED.includes(proviso)) {
				checkNamed(proviso, k, v, fields, settings, problems)
				continue
			}
			if (!isPlain(v)) {
				problems.push(`provisos.${k}: { owner?, player? } — each names one of this genre's fields or settings`)
				continue
			}
			for (const [side, key] of Object.entries(v)) {
				if (!(SIDES as readonly string[]).includes(side)) {
					problems.push(`provisos.${k}.${side}: not a side — owner or player`)
					continue
				}
				checkNamed(proviso, `${k}.${side}`, key, fields, settings, problems)
			}
		}
	}
	if (problems.length) throw new Error(`${who}: ${problems.join('\n')}`)
}

const RULE_WORDS: Record<GenreProviso, string | Record<ProvisoSide, string>> = {
	turnKeeping: 'Keep every turn',
	sheetLatitude: { owner: "the session owner's sheet editing", player: "players' sheet editing" },
	itemMoveLatitude: { owner: "the session owner's item moves", player: "players' item moves" },
	toolKinds: 'the tools a session may use',
}

function snippetOf(proviso: GenreProviso, side: ProvisoSide | undefined, spelling: string): string {
	return side
		? `${proviso}: { ${side}: '${spelling}' }`
		: `${proviso}: '${spelling}'`
}

/**
 * 🚧 What a genre leaves unsaid about the rules core enforces: for each proviso (and side) whose
 * core spelling is a key of the genre's `shape.fields` or `settings`, a warning when `provisos`
 * is absent (core reads the spelling for now) or when `provisos` is present and does not name
 * that key (core does not enforce the rule from that field). Never a refusal: a genre expects,
 * it never locks. Pure, never throws.
 * @experimental
 */
export function provisoWarnings(decl: {
	readonly id: string
	readonly shape?: unknown
	readonly settings?: unknown
}): string[] {
	const shape = isPlain(decl.shape) ? decl.shape : undefined
	const absent = shape?.provisos === undefined
	const out: string[] = []
	for (const proviso of GENRE_PROVISOS) {
		const sides: readonly (ProvisoSide | undefined)[] = SIDED.includes(proviso) ? SIDES : [undefined]
		for (const side of sides) {
			const spelling = legacyKey(proviso, side)
			if (spelling === null) continue
			if (!has(shape?.fields, spelling) && !has(decl.settings, spelling)) continue
			const words = RULE_WORDS[proviso]
			const rule = typeof words === 'string' ? words : words[side as ProvisoSide]
			const snippet = snippetOf(proviso, side, spelling)
			if (absent)
				out.push(
					`genre '${decl.id}': '${spelling}' is spelled like a rule core enforces (${rule}), and provisos names no field for it — core reads it by that spelling for now. Name it: provisos: { ${snippet} }.`,
				)
			else if (provisoFieldOf(decl, proviso, side) !== spelling)
				out.push(
					`genre '${decl.id}': '${spelling}' is spelled like a rule core enforces (${rule}), and provisos does not name it, so core does not enforce it from that field. Name it: provisos: { ${snippet} }, or rename the field.`,
				)
		}
	}
	return out
}

/**
 * 🚧 A preset's pins a genre does not read: for each setting the preset pins whose key is
 * spelled like a core proviso key (`keepEveryTurn`, the sheet and item-move latitude keys,
 * `tools`) while its genre declares `provisos` and names no such field, a warning — the value
 * is not read. A genre with no `provisos` reads the spelling, so says nothing; an unknown genre
 * (`null`) says nothing. Never a refusal. Pure, never throws.
 * @experimental
 */
export function presetProvisoWarnings(
	preset: { readonly slug: string; readonly genre: string; readonly settings?: unknown },
	genre: { readonly shape?: unknown; readonly settings?: unknown } | null | undefined,
): string[] {
	if (!genre || !isPlain(preset.settings)) return []
	const out: string[] = []
	for (const proviso of GENRE_PROVISOS) {
		const sides: readonly (ProvisoSide | undefined)[] = SIDED.includes(proviso) ? SIDES : [undefined]
		for (const side of sides) {
			const spelling = legacyKey(proviso, side)
			if (spelling === null || !has(preset.settings, spelling)) continue
			if (provisoFieldOf(genre, proviso, side) === spelling) continue
			out.push(
				`preset '${preset.slug}': it sets '${spelling}', which its genre '${preset.genre}' does not name as a proviso, so the setting is not read. Name the field in the genre's provisos, or remove it from the preset.`,
			)
		}
	}
	return out
}
