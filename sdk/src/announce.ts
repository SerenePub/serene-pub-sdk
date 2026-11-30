/**
 * announce() — the serializer behind `defineExtension()`. A package
 * is authored with `defineExtension()`; `announcementOf()` compiles that to the
 * announcement document this builder produces. Kept exported for core's and
 * the CLI's use, and for one release of packages still exporting a builder.
 *
 * Was: "the ONE authoring surface".
 *
 * A package is an announcement: identity first, then everything it declares —
 * genres, hook declarations, pipelines, configs, presets. Plugins compile the
 * announcement via the CLI (the announcement IS the manifest); SP core
 * authors the same announcement in-repo and compiles it at boot/seed. One
 * validator, one document shape, one hash discipline.
 *
 * The builder hands authors a **context-bound toolkit**: value kinds, genres
 * and hooks minted through it are namespaced under the package id, so
 * collision with core or another package is impossible by construction.
 *
 * Cross-package references are ids with the referenced thing's owner in them
 * (`use()` handles compile down to these). Referencing something external is
 * allowed and recorded; what the instance enforces at install is the
 * requirement, not the bundle.
 * @ruling R48, T1b, 24 §6, 24 §10
 */
import type { BuiltSpec } from './builder.js'
import { compile, type SpecDocument } from './document.js'

/** announce() accepts pipelines built or already compiled — one shape lands. @experimental */
export type AnnouncedSpec = BuiltSpec | SpecDocument

const isDocument = (s: AnnouncedSpec): s is SpecDocument => 'schemaVersion' in s

/**
 * A reference to something another package ships: an id plus an
 * optional semver range. `use()` handles compile to references in the
 * document and requirements in the manifest — never a bundle. The
 * fully-typed form (option autocomplete off the published declaration
 * artifact's generated .d.ts) rides the artifact work; this is the
 * reference primitive both share.
 * @experimental
 * @ruling 24 §10
 */
export interface ExternalRef {
	readonly kind: 'external-ref'
	/** The referenced id, range stripped — what documents store. */
	readonly id: string
	/** The semver range the manifest requires, e.g. '^2'. */
	readonly range?: string
}

/**
 * An external reference carrying its target's option space in the type —
 * what the generated typings (`serene-pub types`) produce, so a config over
 * another package's pipeline autocompletes node → slot → field.
 * The phantom never exists at runtime; the document still stores the id.
 * @experimental
 * @ruling 24 T7b
 */
export interface TypedExternalRef<T> extends ExternalRef {
	readonly __options?: T
}

/** Three-level partial: node → slot → fields, all optional — deltas only. @experimental */
export type PartialValues<T> = {
	[N in keyof T]?: {
		[S in keyof T[N]]?: T[N][S] extends Record<string, unknown> ? Partial<T[N][S]> : T[N][S]
	}
}

/** @public */
export function use(ref: string): ExternalRef {
	const m = /^(.*?)@([~^]?\d[^@]*)$/.exec(ref)
	return Object.freeze(
		m
			? { kind: 'external-ref' as const, id: m[1]!, range: m[2] }
			: { kind: 'external-ref' as const, id: ref },
	)
}

/**
 * A spec as a declaration names it: one this package ships, built or
 * compiled, or another package's, through `use()`. Never a bare id — a string
 * is a typo waiting for an install to find it.
 * @experimental
 */
export type SpecRef = AnnouncedSpec | ExternalRef

const isExternalRef = (v: unknown): v is ExternalRef =>
	!!v && typeof v === 'object' && (v as ExternalRef).kind === 'external-ref'

/** The id a `SpecRef` names; a bare string is refused with the fix. @experimental */
export function specIdOf(v: unknown, where: string): string {
	if (typeof v === 'string')
		throw new Error(
			`${where} names the spec '${v}' as a string — pass the spec value you built, ` +
				`or use('${v}') for another package's`,
		)
	if (!v || typeof v !== 'object' || typeof (v as { id?: unknown }).id !== 'string')
		throw new Error(
			`${where} names no spec — pass the spec value you built, or use('<spec id>') for another package's`,
		)
	return (v as { id: string }).id
}

/** The events a spec's inlet lock answers; undefined for another package's (`use()`). */
const lockEventsOf = (v: SpecRef): string[] | undefined => {
	if (isExternalRef(v)) return undefined
	const lock = (v as { input?: { event?: string; events?: string[] } }).input
	return lock?.events ? [...lock.events] : lock?.event ? [lock.event] : []
}

/** The action keys a spec contributes; undefined for another package's (`use()`). */
const actionKeysOf = (v: SpecRef): string[] | undefined => {
	if (isExternalRef(v)) return undefined
	const contributes = 'meta' in v ? v.meta.contributes : (v as SpecDocument).contributes
	return actionsOf({ id: v.id, contributes }).map((a) => a.key)
}
import { genre as makeGenre, genreIdOf, sessionEvents, type GenreDecl, type GenreProps } from './genres.js'
import {
	registrationRange,
	type PresetRegistrationChanges,
	type RegistrationChange,
	type RegistrationDecl,
	type RoutineGroupChange,
	type RoutineGroupDecl,
} from './registrations.js'
import type { SettingValue } from './exposure.js'
import type { VariableId } from './variables.js'
import { parseVariableLayoutReference, variableIdParts } from './variableLayouts.js'
import { eventById, isEventId, isSessionEventDecl, type SessionEventDecl } from './events.js'
import { makeValueToolkit, type ValueToolkit } from './values.js'
import { SAVE_MESSAGE_SPEC_ID } from './descriptors.js'
import { ACTION_IDENTITY, actionsOf } from './actions.js'
import type { ComponentDecl, Extension } from './extension.js'
import type { SurfacesDecl } from './surfaces.js'
import { i18nFindings, type I18n } from './i18n.js'
import {
	declarationFindings,
	labelFindings,
	storedSwap,
	subjectsOf,
	swapInputFindings,
	type StoredSwapContribution,
	type SwapContribution,
} from './declarations.js'

/** @experimental */
export interface PackageIdentity {
	/** The package namespace every declared id lives under — `core`, `acme.dice`. */
	ns: string
	author: string
	/**
	 * What the package is called where it is listed — a string or a locale map with `en`.
	 * @ruling R-20
	 */
	title: I18n
	repo?: string
	summary?: I18n
	description?: I18n
}

/**
 * A hook *declaration*: identity, event, contract, ordering. The
 * implementation lives with its capabilities — core's in core, a plugin's in
 * its sandboxed bundle — and boot/install binds implementation to declared id
 * with a completeness check.
 * @experimental
 * @ruling 24 §11
 */
export interface HookDeclaration {
	event: string
	description?: unknown
	/** Ordering constraints against other hook ids. */
	before?: string[]
	after?: string[]
}

/**
 * A shipped prompt: authored prose for one NODE's prompts slot,
 * selectable wherever that node is used. The slug is the stable identity an
 * instance's seed pass matches on; the label is display.
 *
 * Keyed by the node rather than by a spec, because a prompt follows the node it
 * was written for: a pipeline that reuses somebody's summarize step inherits
 * the prompts written for it, and one built from other nodes is offered none of
 * them. Spec scoping said the same thing less precisely and cost the reuse.
 * @experimental
 * @ruling 24 T6b
 */
export interface PromptDecl {
	/**
	 * The pool: an UNVERSIONED node type id (`core:task/build-template-context`),
	 * which may belong to another package. Unversioned so a node's @1 → @2 does
	 * not strand the prose written for it.
	 */
	nodeType: string
	/**
	 * The pool's second half — which prompts slot on that node. A type may
	 * declare more than one, each with its own field set.
	 */
	slot: string
	slug: string
	/**
	 * The name a picker lists it by — a string or a locale map with `en`.
	 * @ruling R-20
	 */
	label: I18n
	/** Field name → prose, exactly as that slot declares them. */
	fields: Record<string, string>
	/**
	 * The pipeline this prompt is filed under: the spec's `id`
	 * (`<owner>:spec/<name>`, versionless). Session owners are offered the prompt
	 * on that pipeline's steps, and every other pipeline stops offering it.
	 * Absent: administrators only.
	 *
	 * It may name another package's pipeline. That is accepted: on a pub where
	 * that pipeline is not installed it resolves to nothing, and the prompt is
	 * offered to administrators only.
	 *
	 * ⚠ Not `defaultForSpecs` — that says which pipelines' shipped configuration
	 * *starts* on a row, a different claim.
	 * @experimental
	 * @ruling PR3
	 */
	forPipeline?: string
}

/**
 * A named configuration: a typed delta over a spec's author defaults.
 * @experimental
 * @ruling 24 §7
 */
export interface ConfigDecl {
	/** The spec it configures — may be external (another package's id). */
	spec: string
	slug: string
	/**
	 * The name a picker lists it by — a string or a locale map with `en`.
	 * @ruling R-20
	 */
	label: I18n
	description?: I18n
	/** nodeKey → slot → value. Only deviations; everything else inherits. */
	values: Record<string, Record<string, unknown>>
}

/**
 * A config as authored: the spec it configures is a value, so a
 * preset binding can check that the config it names was made for the spec
 * it binds. `config()` makes one; the entry stores it as a `ConfigDecl`.
 * @experimental
 */
export interface ConfigInput<T = Record<string, Record<string, unknown>>> {
	readonly spec: SpecRef | TypedExternalRef<T>
	slug: string
	label: I18n
	description?: I18n
	values: PartialValues<T>
}

/**
 * Author a config against a spec value, or another package's through `use()`.
 * With a spec value the node keys are checked at build; through `use()` they
 * are recorded and checked by the instance that has the spec.
 * @experimental
 */
export function config<T = Record<string, Record<string, unknown>>>(
	spec: SpecRef | TypedExternalRef<T>,
	slug: string,
	meta: { label: I18n; description?: I18n },
	values: PartialValues<T>,
): ConfigInput<T> {
	assertDisplayText(`config '${slug}'`, meta)
	specIdOf(spec, `config '${slug}'`)
	return { spec, slug, label: meta.label, description: meta.description, values }
}

/** The stored form of a config — the spec read down to its id. @experimental */
export function storedConfig(c: ConfigInput<any>): ConfigDecl {
	return {
		spec: specIdOf(c?.spec, `config '${c?.slug}'`),
		slug: c.slug,
		label: c.label,
		...(c.description !== undefined ? { description: c.description } : {}),
		values: c.values as Record<string, Record<string, unknown>>,
	}
}

/**
 * The display text rule as a throw for `config()` / `preset()`, where
 * the author is. `build()` collects the same findings instead, through the
 * shared declaration pass.
 * @ruling R-20
 */
function assertDisplayText(at: string, meta: { label?: unknown; description?: unknown }): void {
	const findings = labelFindings(at, meta)
	if (findings.length)
		throw new Error(`${at} declares display text a publish refuses (R-20):\n · ${findings.join('\n · ')}`)
}

/** One event slot's binding: which pipeline answers, with which config. @experimental */
export interface PresetBinding {
	spec: string
	/** A config slug of that spec. Absent = the spec's shipped default. */
	config?: string
}

/**
 * What a preset pre-fills the creation form with.
 *
 * Every key optional and every key advisory: the form applies the ones it
 * recognises, type-checks each, and ignores the rest — so a preset written
 * against a newer genre than the instance has can still be started, and a
 * genre's own fields ride along in `genreFields` rather than growing this
 * shape a key at a time. The exception is `timeline`: a genre that requires a
 * timeline (`GenreDecl.timeline`) refuses `timeline: false` at declaration.
 * @experimental
 * @ruling 23 §9
 */
export interface PresetDefaults {
	name?: string
	scenario?: string
	/**
	 * Swaps to seat the session with: for each, a definition the named
	 * spec offers on the named node — its pin or one of its `expose.swaps`,
	 * or an enabled contribution. The same shape a package contributes with
	 * (`SwapContribution`), stored with ids:
	 * `{ spec: chatTurnOrder, node: 'decide.rules.strategy', definition: C.turnManual }`.
	 * Written as the session's rebinds at create; an entry the node does not
	 * offer is refused there, logged, and the session starts on the pin.
	 * Replaced `speakerStrategy` (2026-09-23), which named one node.
	 * @ruling R40
	 */
	swaps?: StoredSwapContribution[]
	lorebookId?: number | null
	tags?: string[]
	/** The genre's declared fields, by key. */
	genreFields?: Record<string, unknown>
	/**
	 * Envoys to seat on creation, by slug — beside the genre's
	 * `default: true` ones, which are seated with no choice. A slug the
	 * genre (or an installed action) does not declare is ignored, on the
	 * same advisory terms as every other key here.
	 * @ruling R-18, U5g
	 */
	envoys?: string[]
	/**
	 * 🚧 A preset's timeline default: whether a new session's lorebook starts
	 * with a timeline when the session starts on its own notes. Left out = none,
	 * unless the genre requires one (`GenreDecl.timeline`). A genre
	 * that requires a timeline (`GenreDecl.timeline`) refuses `false` at
	 * declaration. Only a default for a new session's lorebook; the lorebook
	 * decides whether story time moves.
	 */
	timeline?: boolean
}

/**
 * A preset populates a genre's event slots: for each event the genre
 * declares, which pipeline variant answers it, with which config.
 * @experimental
 * @ruling 24 §1
 */
export interface PresetDecl {
	slug: string
	genre: string
	/**
	 * The name the picker lists it by — a string or a locale map with `en`.
	 * @ruling R-20
	 */
	label: I18n
	description?: I18n
	/**
	 * ⏳ Which spec answers each event, keyed by event id.
	 * @deprecated An alias to 0.7 (PLAN-layering D4): a preset is **changes
	 * on the genre's defaults** — `registrations`. `presetChangesOf(decl)`
	 * reads these as registrations. A preset declared with `register` /
	 * `drop` / `change` stores `{}` here.
	 */
	bindings: Record<string, PresetBinding>
	/**
	 * 🚧 This preset's **changes on the genre's defaults** (R2, PLAN-layering
	 * D4): registrations it adds, the keys it drops, and changes to the rest.
	 * Present only when declared with `register` / `drop` / `change`; a
	 * preset still on `bindings` is read through `presetChangesOf`.
	 * @ruling R2, R3, R22
	 */
	registrations?: PresetRegistrationChanges
	/**
	 * 🚧 The genre's **default preset** (R22, A18): marked here, by the
	 * preset itself, never by a slug on the genre. Absent: not the default.
	 */
	default?: true
	/**
	 * 🚧 What this preset builds on beyond its own package (A16, R6): package
	 * requirements with version ranges — `acme.dice@^1.2`. Collected from
	 * `use('…@range')` pipelines and stated ones; the host withdraws the preset
	 * when one is disabled or missing, and deletes nothing. Absent when none.
	 * @ruling A16
	 */
	requires?: string[]
	/**
	 * For the open `session-action` slot: which actions come along, each by
	 * its **identity** — `<spec slug>#<key>`. A preset
	 * curates declarations, never functions: two specs contributing one
	 * function are two entries, and including one says nothing about the
	 * other. Absent means the host's companion rule (every action from the
	 * genre owner's own namespace).
	 * @deprecated ⏳ An alias to 0.7 (PLAN-layering D4): an action is offered
	 * by an action registration — `register(spec.actions.<key>, spec)` in the
	 * genre's defaults or a preset's `register`. `presetChangesOf` reads the
	 * include list as action registrations.
	 * @ruling U5c review, W-A
	 */
	actions?: { include: string[] }
	/** What starting from this preset pre-fills the creation form with. */
	defaults?: PresetDefaults
	/**
	 * 🚧 Model calls one turn costs on this preset, as the card prints it (PLAN-genre-restructure §3, 2026-10-19); the host's parity test measures a real turn against it. Absent means "as the genre".
	 * @deprecated ⏳ Accepted and kept as stated until calls per turn are derived from what is registered (PLAN-layering D4).
	 */
	callsPerTurn?: number
	/** 🚧 The cast floor this preset lowers (never raises) the shape's to — `{ characters: 0 }` lets a Minimal story start with nobody in it. */
	cast?: { characters?: number; personas?: number }
	/**
	 * 🚧 Values this preset sets, keyed by setting key — the preset layer of
	 * the cascade: `session > preset > genre > core`. Each a plain value, or
	 * `{ value, lock?, askAtStart? }` (`SettingValue`, A10): lock it for the
	 * layers below, or place it on the start form. Never stored per session.
	 */
	settings?: Readonly<Record<string, SettingValue>>
	/**
	 * 🚧 Variable id → layout reference (`{ 'core:var/characters@1': 'core/json@1' }`):
	 * this preset's sessions write that variable out with that layout instead of
	 * the pub's. A reference to a layout that isn't installed is accepted; the
	 * host skips it, renders the pub's layout and says so. ⚠ Not a genre's
	 * `layouts` (session layouts) and not `settings`.
	 */
	variableLayouts?: Readonly<Record<VariableId, string>>
	/**
	 * @deprecated ⏳ Ignored. The instance offers a plugin's presets as soon as
	 * the plugin is enabled; an administrator may hide one afterwards, and that
	 * choice survives upgrades. Kept so existing packages still compile;
	 * removing it is the owner's call.
	 */
	enabled?: boolean
}

/**
 * One binding in a preset: a spec value, bound on every event its inlet
 * lock answers, or `{ spec, config?, events? }`. `events` narrows a lock over
 * several events, and is required for another package's spec (`use()`),
 * whose lock this build cannot read. The stored form is keyed by event.
 * @experimental
 */
export type BindingEntry =
	| AnnouncedSpec
	| { spec: SpecRef; config?: ConfigInput<any>; events?: string[] }

/**
 * An action a preset brings along: a spec value, for every action it
 * contributes, or `{ spec, key }` for one of them. Stored as the action
 * identity, `<spec slug>#<key>`.
 * @experimental
 */
export type ActionPick = AnnouncedSpec | { spec: SpecRef; key: string }

/**
 * Who may record a package's event, as authored: a binding subject — an
 * event id of the genre (`sessionEvents.messageRespond`), an action pick
 * (`{ spec, key }`), or a spec value, which stands for every subject its
 * inlet lock serves.
 * @experimental
 */
export type RecordedByEntry = string | ActionPick

/** A package's event and its recording scope, as authored in `defineExtension({ events })`. @experimental */
export interface EventDeclarationInput {
	event: SessionEventDecl
	genre: GenreDecl | ExternalRef
	/** The subjects whose pipelines may record it, or `'any'` for every spec. */
	recordedBy: readonly RecordedByEntry[] | 'any'
}

/** An event declaration as stored in the manifest and the announcement: ids throughout. @experimental */
export interface StoredEventDeclaration {
	event: string
	payload: string
	name: I18n
	description: I18n
	domain: 'session'
	genre: string
	/** Event ids and action identities (`<spec slug>#<key>`), or `'any'`. */
	recordedBy: string[] | 'any'
}

/** The stored form of an event declaration; throws the first mistake, with the fix. @experimental */
export function storedEventDeclaration(d: EventDeclarationInput): StoredEventDeclaration {
	const where = `event '${(d?.event as { id?: string } | undefined)?.id ?? '?'}'`
	if (!isSessionEventDecl(d?.event))
		throw new Error(`${where}: 'event' is the value defineSessionEvent() returned, not an id`)
	if (typeof d.genre === 'string')
		throw new Error(`${where} names its genre as a string — pass the genre value, or use('${d.genre}')`)
	const genre = isExternalRef(d.genre) ? d.genre.id : genreIdOf(d.genre)
	let recordedBy: string[] | 'any'
	if (d.recordedBy === 'any') recordedBy = 'any'
	else {
		if (!Array.isArray(d.recordedBy) || !d.recordedBy.length)
			throw new Error(
				`${where} names nothing that may record it — list the subjects whose pipelines record it, or 'any'`,
			)
		recordedBy = d.recordedBy.flatMap((entry, n): string[] => {
			const at = `${where} recordedBy ${n + 1}`
			if (typeof entry === 'string') {
				if (!isEventId(entry) || !eventById(entry))
					throw new Error(`${at}: '${entry}' is not a declared event id — pass an event of the genre, a spec, or { spec, key }`)
				if (entry === sessionEvents.sessionAction)
					throw new Error(
						`${at}: the action event serves each action on its own — pick the action: { spec, key }, or pass the spec`,
					)
				return [entry]
			}
			if (isBindingObject(entry)) {
				const { spec: ref, key } = entry as { spec: SpecRef; key?: unknown }
				const id = specIdOf(ref, at)
				if (typeof key !== 'string') throw new Error(`${at} picks from '${id}' without a key — { spec, key }`)
				const keys = actionKeysOf(ref)
				if (keys && !keys.includes(key))
					throw new Error(`${at} picks '${key}' from '${id}', which contributes ${keys.map((k) => `'${k}'`).join(', ') || 'no actions'}`)
				return [`${id}#${key}`]
			}
			specIdOf(entry, at)
			const subjects = subjectsOf(entry as AnnouncedSpec)
			if (!subjects.length) throw new Error(`${at}: '${(entry as AnnouncedSpec).id}' has no inlet lock — it serves no subject`)
			return subjects
		})
	}
	return {
		event: d.event.id,
		payload: d.event.payload,
		name: d.event.name,
		description: d.event.description,
		domain: d.event.domain,
		genre,
		recordedBy,
	}
}

/** `PresetDefaults` as authored: swaps name their spec by value. @experimental */
export type PresetDefaultsInput = Omit<PresetDefaults, 'swaps'> & { swaps?: SwapContribution[] }

/**
 * A preset as authored: the genre, the bound specs, their configs and
 * the included actions are values. The entry (`defineExtension`,
 * `announce().presets`) stores it as a `PresetDecl`, which is unchanged.
 * @experimental
 */
export interface PresetInput {
	slug: string
	genre: GenreDecl | ExternalRef
	/**
	 * The name the picker lists it by — a string or a locale map with `en`.
	 * @ruling R-20
	 */
	label: I18n
	description?: I18n
	/**
	 * 🚧 This is the genre's **default preset** (R22) — marked here, never by
	 * a slug on the genre (A18).
	 */
	default?: true
	/** 🚧 Registrations this preset adds to the genre's defaults — `register(…)` values (R2). */
	register?: readonly RegistrationDecl[]
	/** 🚧 Registrations of the genre's defaults this preset drops — the registration objects, never keys. */
	drop?: readonly RegistrationDecl[]
	/**
	 * 🚧 Changes to registrations of the genre's defaults — `{ of: reckoning, mode: 'review' }`:
	 * the registration object, and the fields that differ.
	 */
	change?: ReadonlyArray<
		{ of: RegistrationDecl; group?: RoutineGroupDecl } & Partial<
			Pick<RegistrationDecl, 'values' | 'mode' | 'when' | 'allowStacking' | 'caps' | 'order' | 'label'>
		>
	>
	/** 🚧 Routine groups this preset declares — `routineGroup(cadence, { key })` values. */
	groups?: readonly RoutineGroupDecl[]
	/** 🚧 Changes to routine groups of the genre's defaults — `{ of: scenes, run: 'parallel' }`: the routine group object, and the fields that differ. */
	changeGroups?: ReadonlyArray<
		{ of: RoutineGroupDecl } & Partial<Pick<RoutineGroupDecl, 'cadence' | 'label' | 'when' | 'allowStacking' | 'caps' | 'run'>>
	>
	/** 🚧 Package requirements with version ranges — `acme.dice@^1.2` (A16). `use('…@range')` pipelines add their own. */
	requires?: readonly string[]
	/**
	 * ⏳ Which spec answers which event.
	 * @deprecated An alias to 0.7 — state `register` / `drop` / `change` on the genre's defaults.
	 */
	bindings?: BindingEntry[]
	/**
	 * ⏳ Which actions come along. Absent means the host's companion rule — see `PresetDecl.actions`.
	 * @deprecated An alias to 0.7 — register each action: `register(spec.actions.<key>, spec)`.
	 */
	actions?: { include: ActionPick[] }
	defaults?: PresetDefaultsInput
	/**
	 * 🚧 See `PresetDecl.callsPerTurn`.
	 * @deprecated ⏳ Accepted; derived from what is registered later (PLAN-layering D4).
	 */
	callsPerTurn?: number
	/** 🚧 See `PresetDecl.cast`. */
	cast?: { characters?: number; personas?: number }
	/** 🚧 See `PresetDecl.settings` — each a value, or `{ value, lock?, askAtStart? }`. */
	settings?: Readonly<Record<string, SettingValue>>
	/** 🚧 See `PresetDecl.variableLayouts`. */
	variableLayouts?: Readonly<Record<VariableId, string>>
	/** @deprecated ⏳ Ignored — presets are offered once the plugin is enabled. See `PresetDecl.enabled`. */
	enabled?: boolean
}

/**
 * Keys that would make a preset build on another preset — refused (R2).
 * @experimental
 * @ruling R2
 */
export const PRESET_PARENT_KEYS: readonly string[] = Object.freeze(['extends', 'base', 'parent', 'from', 'preset', 'inherits'])

/** The one sentence for a preset that names a parent — the builder's refusal and C37's. */
const presetParentSentence = (where: string, k: string): string =>
	`${where} names '${k}' — a preset never builds on another preset (R2): it is one set of changes on ` +
	`the genre's defaults. To start from another preset, copy its register / drop / change / settings`

/**
 * 🚧 **One level**, judged on a STORED preset (R2, R3) — the verdict the
 * builder's refusal gives at `preset()`, for a preset that arrives as data (an
 * announcement, a manifest, a row): it names a parent (`extends`, `base`, …),
 * it belongs to no genre, or it drops or changes a registration that neither
 * its genre's defaults nor its own `register` list holds (a change on a
 * change). As sentences; empty when it is one set of changes on one genre's
 * defaults. Conformance C37 reads it; a host's install may too.
 * @experimental
 * @ruling R2, R3, R22
 */
export function presetLevelFindings(
	preset: { slug?: string; genre?: unknown; registrations?: PresetRegistrationChanges } | null | undefined,
	genreDefaults?: readonly RegistrationDecl[],
	genreGroups?: readonly RoutineGroupDecl[],
): string[] {
	if (!preset || typeof preset !== 'object') return ['a preset is an object — make it with preset({ … })']
	const where = `preset '${preset.slug ?? '?'}'`
	const out: string[] = []
	for (const k of PRESET_PARENT_KEYS)
		if ((preset as Record<string, unknown>)[k] !== undefined) out.push(presetParentSentence(where, k))
	if (typeof preset.genre !== 'string' || !preset.genre)
		out.push(`${where} names no genre — a preset belongs to one genre (R3) and changes that genre's defaults`)
	const changes = preset.registrations
	if (changes && genreDefaults) {
		const held = new Set<string>([...genreDefaults.map((r) => r.key), ...(changes.register ?? []).map((r) => r.key)])
		for (const key of changes.drop ?? [])
			if (!held.has(key))
				out.push(`${where} drops '${key}', which its genre's defaults do not register — a preset changes the genre's defaults, never another preset's changes (R2)`)
		for (const c of changes.change ?? [])
			if (!held.has(c.key))
				out.push(`${where} changes '${c.key}', which its genre's defaults do not register — a preset changes the genre's defaults, never another preset's changes (R2)`)
	}
	if (changes && genreGroups) {
		const held = new Set<string>([...genreGroups.map((g) => g.key), ...(changes.groups ?? []).map((g) => g.key)])
		for (const c of changes.changeGroups ?? [])
			if (!held.has(c.key))
				out.push(`${where} changes routine group '${c.key}', which its genre's defaults do not declare — a preset changes the genre's defaults, never another preset's changes (R2)`)
	}
	return out
}

const isRoutineGroupShaped = (v: unknown): v is RoutineGroupDecl =>
	!!v &&
	typeof v === 'object' &&
	typeof (v as RoutineGroupDecl).key === 'string' &&
	!!(v as RoutineGroupDecl).cadence &&
	typeof (v as RoutineGroupDecl).cadence.id === 'string'

const isRegistrationShaped = (v: unknown): v is RegistrationDecl =>
	!!v &&
	typeof v === 'object' &&
	typeof (v as RegistrationDecl).key === 'string' &&
	!!(v as RegistrationDecl).trigger &&
	typeof (v as RegistrationDecl).pipeline === 'string'

const isPresetShaped = (v: unknown): boolean =>
	!!v && typeof v === 'object' && typeof (v as { slug?: unknown }).slug === 'string' && ('bindings' in (v as object) || 'genre' in (v as object))

/** The fields a preset's `change` may state beside `of`. */
const PRESET_CHANGE_KEYS = ['values', 'mode', 'when', 'allowStacking', 'caps', 'order', 'label', 'group'] as const

/** The fields a preset's `changeGroups` may state beside `of`. */
const PRESET_GROUP_CHANGE_KEYS = ['cadence', 'label', 'when', 'allowStacking', 'caps', 'run'] as const

/** `<package>@<range>` — a package requirement with a semver range (A16). */
const PACKAGE_REQUIREMENT = /^([a-z0-9]+(?:[.-][a-z0-9]+)*)@([~^<>=]*\s*\d[\w.+\-<>=|^~* ]*)$/

/**
 * 🚧 One `requires` entry read (A16): a package with a version range
 * (`acme.dice@^1.2`), or a declared id (`acme:spec/x`, `core:event/x@1` — the
 * `@1` of an event is its version, part of the id) with an optional range
 * written after it (`acme:spec/x@^2`). `undefined` when it is neither.
 * @experimental
 * @ruling A16
 */
export function parseRequirement(entry: string): { requirement: string; package: string; id?: string; range?: string } | undefined {
	if (typeof entry !== 'string' || !entry) return undefined
	if (!entry.includes(':')) {
		const m = PACKAGE_REQUIREMENT.exec(entry)
		if (m) return { requirement: entry, package: m[1]!, range: m[2]!.trim() }
		return /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(entry) ? { requirement: entry, package: entry } : undefined
	}
	const pkg = entry.slice(0, entry.indexOf(':'))
	const at = entry.lastIndexOf('@')
	if (at > entry.indexOf(':')) {
		const tail = entry.slice(at + 1)
		// A whole number is a declared id's version (`core:event/x@1`), not a range.
		if (!/^\d+$/.test(tail)) return { requirement: entry, package: pkg, id: entry.slice(0, at), range: tail }
	}
	return { requirement: entry, package: pkg, id: entry }
}

/**
 * 🚧 The version ranges a manifest's (or an announcement's) `requires`
 * names (A16) — one per entry that carries a range. The host enforces them
 * at install (lane 5b); a preset whose requirement is missing or disabled is
 * withdrawn, and nothing is deleted.
 * @experimental
 * @ruling A16
 */
export function requirementRanges(manifest: { requires?: readonly string[] } | null | undefined): Array<{ requirement: string; package: string; id?: string; range: string }> {
	const out: Array<{ requirement: string; package: string; id?: string; range: string }> = []
	for (const entry of manifest?.requires ?? []) {
		const r = parseRequirement(entry)
		if (r?.range) out.push({ requirement: r.requirement, package: r.package, ...(r.id ? { id: r.id } : {}), range: r.range })
	}
	return out
}

const isBindingObject = (v: unknown): v is { spec: SpecRef; config?: ConfigInput<any>; events?: string[] } =>
	!!v && typeof v === 'object' && 'spec' in v

/**
 * What is wrong with a preset's `variableLayouts`, as sentences — the one
 * statement of the rule, for a preset that arrives as data (a manifest, a row)
 * and for `preset()`. Empty when it is clean or absent.
 * @experimental
 */
export function presetVariableLayoutFindings(
	preset: { slug?: string; variableLayouts?: unknown } | null | undefined,
): string[] {
	const where = `preset '${preset?.slug ?? '?'}'`
	const map = preset?.variableLayouts
	if (map === undefined) return []
	if (!map || typeof map !== 'object' || Array.isArray(map))
		return [
			`${where}.variableLayouts is a map from variable id to layout reference — ` +
				`{ 'core:var/characters@1': 'core/json@1' }`,
		]
	const findings: string[] = []
	for (const [key, value] of Object.entries(map)) {
		if (!variableIdParts(key))
			findings.push(`${where}.variableLayouts: '${key}' is not a variable id — it reads 'core:var/characters@1'`)
		else if (!parseVariableLayoutReference(value))
			findings.push(
				`${where}.variableLayouts: '${key}' is given '${String(value)}', which is not a layout reference — ` +
					`it reads '<owner>/<slug>@<major>', such as 'core/json@1'`,
			)
	}
	return findings
}

/**
 * The stored form of a preset. Every reference is read down to its id and
 * checked against what the value says: a binding's events against its spec's
 * lock, a config against the spec it was made for, an action key against
 * the keys the spec declares. Throws the first mistake, with the fix.
 * @experimental
 */
export function preset(input: PresetInput): PresetDecl {
	const where = `preset '${input?.slug}'`
	assertDisplayText(where, input)
	const layoutFindings = presetVariableLayoutFindings(input)
	if (layoutFindings.length) throw new Error(layoutFindings[0])
	if (typeof input.genre === 'string')
		throw new Error(
			`${where} names its genre as a string — pass the genre value (import it), or use('${input.genre}')`,
		)
	const genre = isExternalRef(input.genre) ? input.genre.id : genreIdOf(input.genre)

	// One level (R2): a preset is one set of changes on the genre's
	// defaults, never on another preset. Cloning copies the changes.
	for (const k of PRESET_PARENT_KEYS)
		if ((input as unknown as Record<string, unknown>)[k] !== undefined) throw new Error(presetParentSentence(where, k))
	if ((input as unknown as Record<string, unknown>).history !== undefined)
		throw new Error(
			`${where} sets history — when a session's history settles is its genre's to say (history.settle), never a preset's.`,
		)
	if (input.defaults?.timeline !== undefined && typeof input.defaults.timeline !== 'boolean')
		throw new Error(`${where}.defaults.timeline: true or false, or leave it out`)
	// 🚧 A genre named by `use(…)` is another package's and cannot be checked here; the host's resolver lets the mandate win.
	if (
		input.defaults?.timeline === false &&
		!isExternalRef(input.genre) &&
		(input.genre as { timeline?: unknown } | undefined)?.timeline === 'required'
	)
		throw new Error(
			`${where} sets defaults.timeline: false, but its genre '${genre}' requires a timeline — leave it out, or set it true`,
		)
	const registrations = presetRegistrationsOf(input, where)
	if (input.default !== undefined && input.default !== true)
		throw new Error(`${where}.default: true, or leave it out`)
	const requires = new Set<string>()
	for (const r of input.requires ?? []) {
		if (!parseRequirement(r))
			throw new Error(`${where}.requires: '${r}' is not a requirement — '<package>@<range>', such as 'acme.dice@^1.2'`)
		requires.add(r)
	}
	for (const d of [...(input.register ?? []), ...(input.change ?? []).map((c) => c.of)]) {
		const range = d ? registrationRange(d) : undefined
		if (range) requires.add(`${d.pipeline.slice(0, d.pipeline.indexOf(':'))}@${range}`)
	}

	const bindings: Record<string, PresetBinding> = {}
	// ⏳ The bindings alias (D4): kept exactly as it was, so a preset still
	// declared with it stores — and hashes — as it always did.
	const aliased = input.bindings !== undefined
	if (aliased && !Array.isArray(input.bindings))
		throw new Error(
			`${where}: bindings is a list of specs — [createSession, { spec: respond, config: tuned }]; ` +
				`each is bound on the events its inlet lock answers`,
		)
	for (const [i, raw] of (input.bindings ?? []).entries()) {
		const entry = isBindingObject(raw) ? raw : { spec: raw as SpecRef }
		const at = `${where} binding ${i + 1}`
		const id = specIdOf(entry.spec, at)
		const locked = lockEventsOf(entry.spec)
		let events = entry.events
		if (events === undefined) {
			if (!locked)
				throw new Error(
					`${at} binds '${id}', another package's spec — name the events it answers: ` +
						`{ spec: use('${id}'), events: [ … ] }`,
				)
			if (!locked.length)
				throw new Error(
					`${at} binds '${id}', which has no inlet lock — a preset binds a spec on the events its lock answers`,
				)
			events = locked
		} else if (!events.length) {
			throw new Error(`${at} binds '${id}' on no events — drop \`events\` to bind every event its lock answers`)
		} else if (locked) {
			const outside = events.filter((e) => !locked.includes(e))
			if (outside.length)
				throw new Error(
					`${at} binds '${id}' on ${outside.map((e) => `'${e}'`).join(', ')}, which its inlet lock ` +
						`does not answer (${locked.join(', ') || 'no lock'})`,
				)
		}
		let configSlug: string | undefined
		if (entry.config !== undefined) {
			const configured = specIdOf(entry.config?.spec, `${at} config`)
			if (configured !== id)
				throw new Error(
					`${at} binds '${id}' with config '${entry.config.slug}', which was made for '${configured}'`,
				)
			configSlug = entry.config.slug
		}
		for (const event of events) {
			if (bindings[event])
				throw new Error(`${where} binds '${event}' twice — to '${bindings[event]!.spec}' and to '${id}'`)
			bindings[event] = { spec: id, ...(configSlug !== undefined ? { config: configSlug } : {}) }
		}
	}

	/**
	 * 🚧 A person's message is always saved through a pipeline (owner ruling
	 * 2026-10-15). A preset that binds nothing on `message-offered` binds
	 * core's default save, `core:spec/save-message` — written into the
	 * stored preset here, so the preset shows what saves a message rather
	 * than a host deciding it out of sight. A preset that binds its own spec
	 * there (a genre that refuses, rewrites or routes a message) keeps it.
	 */
	if (aliased && !bindings[sessionEvents.messageOffered])
		bindings[sessionEvents.messageOffered] = { spec: SAVE_MESSAGE_SPEC_ID }

	const include = (pick: ActionPick, n: number): string[] => {
		const at = `${where} action ${n + 1}`
		if (typeof pick === 'string')
			throw new Error(
				`${at} names '${pick}' as a string — pass the spec value (every action it contributes) ` +
					`or { spec, key } for one`,
			)
		if (isBindingObject(pick)) {
			const { spec: ref, key } = pick as { spec: SpecRef; key?: unknown }
			const id = specIdOf(ref, at)
			if (typeof key !== 'string' || !ACTION_IDENTITY.test(`${id}#${key}`))
				throw new Error(`${at} picks from '${id}' without a valid key — { spec, key: '<action key>' }`)
			const keys = actionKeysOf(ref)
			if (keys && !keys.includes(key))
				throw new Error(
					`${at} picks '${key}' from '${id}', which contributes ${keys.length ? keys.map((k) => `'${k}'`).join(', ') : 'no actions'}`,
				)
			return [`${id}#${key}`]
		}
		const id = specIdOf(pick, at)
		const keys = actionKeysOf(pick as SpecRef)
		if (!keys)
			throw new Error(
				`${at} includes '${id}', another package's spec — name the action: { spec: use('${id}'), key: '<action key>' }`,
			)
		if (!keys.length)
			throw new Error(`${at} includes '${id}', which contributes no actions — nothing to bring along`)
		return keys.map((k) => `${id}#${k}`)
	}

	const swapsOf = (swaps: SwapContribution[]): StoredSwapContribution[] => {
		const faults = swapInputFindings(swaps)
		if (faults.length) throw new Error(`${where} defaults.swaps: ${faults.join('; ')}`)
		return swaps.map((c) => storedSwap(c))
	}

	return {
		slug: input.slug,
		genre,
		label: input.label,
		description: input.description,
		bindings,
		// 🚧 D4: present only when declared, so a preset on the aliases hashes as it did.
		...(registrations ? { registrations } : {}),
		...(input.default ? { default: true as const } : {}),
		...(requires.size ? { requires: [...requires].sort() } : {}),
		...(input.actions ? { actions: { include: input.actions.include.flatMap(include) } } : {}),
		...(input.defaults
			? {
					defaults: {
						...input.defaults,
						...(input.defaults.swaps ? { swaps: swapsOf(input.defaults.swaps) } : {}),
					} as PresetDefaults,
				}
			: {}),
		// Omitted rather than defaulted to `false`, so a declaration that says
		// nothing hashes as it always did — the announcement is content-hashed
		// like every other declaration here.
		...(input.enabled === undefined ? {} : { enabled: input.enabled }),
		...(input.callsPerTurn !== undefined ? { callsPerTurn: assertCallsPerTurn(input.callsPerTurn, where) } : {}),
		...(input.cast ? { cast: assertCastFloor(input.cast, where) } : {}),
		...(input.settings && Object.keys(input.settings).length ? { settings: { ...input.settings } } : {}),
		...(input.variableLayouts && Object.keys(input.variableLayouts).length ? { variableLayouts: { ...input.variableLayouts } } : {}),
	}
}

const assertCallsPerTurn = (v: unknown, where: string): number => {
	if (typeof v !== 'number' || !Number.isInteger(v) || v < 0)
		throw new Error(`${where}.callsPerTurn is a whole number of model calls (0 or more)`)
	return v
}

const assertCastFloor = (v: { characters?: number; personas?: number }, where: string) => {
	for (const k of ['characters', 'personas'] as const) {
		const n = v[k]
		if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 0))
			throw new Error(`${where}.cast.${k} is a whole number (0 or more)`)
	}
	return { ...(v.characters !== undefined ? { characters: v.characters } : {}), ...(v.personas !== undefined ? { personas: v.personas } : {}) }
}

/**
 * A preset's `register` / `drop` / `change`, read down to the stored changes
 * (keys for the dropped and changed, derived from the registrations handed
 * in). Throws the first mistake, with the fix.
 */
function presetRegistrationsOf(input: PresetInput, where: string): PresetRegistrationChanges | undefined {
	if (
		input.register === undefined &&
		input.drop === undefined &&
		input.change === undefined &&
		input.groups === undefined &&
		input.changeGroups === undefined
	)
		return undefined
	const one = (v: unknown, at: string): RegistrationDecl => {
		if (isPresetShaped(v) && !isRegistrationShaped(v))
			throw new Error(`${at} names a preset — a preset never builds on another preset (R2); name registrations`)
		if (!isRegistrationShaped(v))
			throw new Error(`${at} is not a registration — make it with register(trigger, pipeline, { … })`)
		return v
	}
	const list = (v: unknown, name: string): unknown[] => {
		if (v === undefined) return []
		if (!Array.isArray(v)) throw new Error(`${where}.${name} is a list of registrations`)
		return v
	}
	const register = list(input.register, 'register').map((r, i) => one(r, `${where}.register[${i}]`))
	const drop = list(input.drop, 'drop').map((r, i) => one(r, `${where}.drop[${i}]`).key)
	const change: RegistrationChange[] = list(input.change, 'change').map((raw, i) => {
		const at = `${where}.change[${i}]`
		if (!raw || typeof raw !== 'object') throw new Error(`${at}: { of: registration, …changes }`)
		const c = raw as Record<string, unknown>
		const of = one(c.of, `${at}.of`)
		for (const k of Object.keys(c))
			if (k !== 'of' && !(PRESET_CHANGE_KEYS as readonly string[]).includes(k))
				throw new Error(`${at}: '${k}' is not something a preset changes — one of ${PRESET_CHANGE_KEYS.join(', ')}`)
		if (c.group !== undefined && !isRoutineGroupShaped(c.group))
			throw new Error(`${at}.group is not a routine group — pass routineGroup(…)`)
		return Object.freeze({
			key: of.key,
			...Object.fromEntries(
				PRESET_CHANGE_KEYS.filter((k) => c[k] !== undefined).map((k) => [
					k,
					k === 'group' ? (c.group as RoutineGroupDecl).key : c[k],
				]),
			),
		}) as RegistrationChange
	})
	if (input.groups !== undefined && !Array.isArray(input.groups))
		throw new Error(`${where}.groups is a list of routine groups`)
	const groups = (input.groups ?? []).map((g, i) => {
		if (!isRoutineGroupShaped(g))
			throw new Error(`${where}.groups[${i}] is not a routine group — make it with routineGroup(cadence, { key })`)
		return g
	})
	if (input.changeGroups !== undefined && !Array.isArray(input.changeGroups))
		throw new Error(`${where}.changeGroups is a list of routine group changes`)
	const changeGroups: RoutineGroupChange[] = (input.changeGroups ?? []).map((raw, i) => {
		const at = `${where}.changeGroups[${i}]`
		if (!raw || typeof raw !== 'object') throw new Error(`${at}: { of: routine group, …changes }`)
		const c = raw as Record<string, unknown>
		if (!isRoutineGroupShaped(c.of))
			throw new Error(`${at}.of is not a routine group — make it with routineGroup(cadence, { key })`)
		for (const k of Object.keys(c))
			if (k !== 'of' && !(PRESET_GROUP_CHANGE_KEYS as readonly string[]).includes(k))
				throw new Error(`${at}: '${k}' is not something a preset changes — one of ${PRESET_GROUP_CHANGE_KEYS.join(', ')}`)
		return Object.freeze({
			key: c.of.key,
			...Object.fromEntries(PRESET_GROUP_CHANGE_KEYS.filter((k) => c[k] !== undefined).map((k) => [k, c[k]])),
		}) as RoutineGroupChange
	})
	return Object.freeze({
		...(register.length ? { register: Object.freeze(register) } : {}),
		...(drop.length ? { drop: Object.freeze(drop) } : {}),
		...(change.length ? { change: Object.freeze(change) } : {}),
		...(groups.length ? { groups: Object.freeze(groups) } : {}),
		...(changeGroups.length ? { changeGroups: Object.freeze(changeGroups) } : {}),
	})
}

/**
 * The compiled announcement — the package's declaration artifact.
 * @experimental
 * @ruling 24 §10
 */
export interface AnnouncementDocument {
	schemaVersion: 1
	identity: PackageIdentity
	genres: GenreDecl[]
	/** Fully-qualified hook id → declaration. */
	hooks: Record<string, HookDeclaration>
	pipelines: SpecDocument[]
	prompts: PromptDecl[]
	configs: ConfigDecl[]
	presets: PresetDecl[]
	/**
	 * Frame surfaces this package ships — the documents an
	 * instance mounts in opaque-origin iframes. Absent means the package has
	 * no UI of its own, which is the common case.
	 * @ruling 20 §12, 21 §7
	 */
	surfaces?: SurfacesDecl
	/**
	 * In-document components (virtual tier).
	 * @ruling 10 §2
	 */
	components: ComponentDecl[]
	/**
	 * Definitions this package offers on other packages' swappable nodes,
	 * stored as ids. Absent when the package contributes none, so
	 * a package that declares no swap announces exactly what it did before.
	 * @ruling R29
	 */
	swaps?: StoredSwapContribution[]
	/**
	 * Events this package declares, with who may record them. Absent
	 * when it declares none, so a package without events announces exactly
	 * what it did before.
	 */
	events?: StoredEventDeclaration[]
	/** Ids referenced but not declared here — the instance enforces these at install. */
	requires: string[]
}

/**
 * One event slot's standing in a preset, for the coverage report.
 * @experimental
 * @ruling 24 §7
 */
export interface CoverageSlot {
	event: string
	required: boolean
	binding?: PresetBinding
	/**
	 * `bound` — filled and verified against the announced spec's input lock;
	 * `bound-external` — filled by a reference this package cannot verify
	 * (the instance will); `unbound` — an optional slot left empty;
	 * `MISSING` — a required slot left empty (also a build error).
	 */
	status: 'bound' | 'bound-external' | 'unbound' | 'MISSING'
}

/** @experimental */
export interface CoverageReport {
	presets: Array<{ preset: string; genre: string; slots: CoverageSlot[] }>
	/** Deliberate holes: `todo()` sentinels found in config values. */
	todos: Array<{ path: string; note: string }>
}

const NS = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/

/** @internal The builder behind `announcementOf()`; author a package with `defineExtension()`. */
export class AnnouncementBuilder {
	/** The context-bound value toolkit — custom kinds mint under this package. */
	readonly v: ValueToolkit

	private _genres = new Map<string, GenreDecl>()
	private _hooks: Record<string, HookDeclaration> = {}
	private _pipelines: AnnouncedSpec[] = []
	private _configs: ConfigDecl[] = []
	private _presets: PresetDecl[] = []
	private _prompts: PromptDecl[] = []
	private _surfaces: SurfacesDecl | undefined
	private _components: ComponentDecl[] = []
	private _swaps: Array<SwapContribution | StoredSwapContribution> = []
	private _events: StoredEventDeclaration[] = []

	constructor(readonly identity: PackageIdentity) {
		if (!NS.test(identity.ns))
			throw new Error(
				`'${identity.ns}' is not a valid package namespace — lowercase, digits, hyphens, dots`,
			)
		this.v = makeValueToolkit(identity.ns)
	}

	/** Context sugar: mints `${ns}:genre/${name}` so the id cannot be mistyped. */
	genre(name: string, props: GenreProps): GenreDecl {
		const decl = makeGenre(`${this.identity.ns}:genre/${name}`, props)
		this._genres.set(decl.id, decl)
		return decl
	}

	genres(map: Record<string, GenreDecl>): this {
		for (const decl of Object.values(map)) {
			const owner = decl.id.slice(0, decl.id.indexOf(':'))
			if (owner !== this.identity.ns)
				throw new Error(
					`genre '${decl.id}' is owned by '${owner}' — a package declares only its own ` +
						`genres; referencing another's is done from a spec's input binding`,
				)
			this._genres.set(decl.id, decl)
		}
		return this
	}

	/**
	 * Declarations only — implementations bind by id per trust domain.
	 * @ruling 24 §11
	 */
	hooks(map: Record<string, HookDeclaration>): this {
		for (const [key, decl] of Object.entries(map))
			this._hooks[`${this.identity.ns}:hook/${key}`] = decl
		return this
	}

	pipelines(...specs: AnnouncedSpec[]): this {
		this._pipelines.push(...specs)
		return this
	}

	configs(...configs: ConfigInput<any>[]): this {
		this._configs.push(...configs.map(storedConfig))
		return this
	}

	prompts(...prompts: PromptDecl[]): this {
		this._prompts.push(...prompts)
		return this
	}

	presets(...presets: PresetInput[]): this {
		this._presets.push(...presets.map(preset))
		return this
	}

	/**
	 * The frame surfaces this package ships: documents mounted in
	 * opaque-origin iframes. Declared, never discovered — an instance renders
	 * what the manifest says and `serene-pub preview` renders the same list,
	 * so a surface a modder previewed is a surface an instance will offer.
	 * @ruling 20 §12
	 */
	surfaces(decl: SurfacesDecl): this {
		this._surfaces = { ...this._surfaces, ...decl }
		return this
	}

	/**
	 * In-document components (virtual tier) — code trust at install.
	 * @ruling 10 §2
	 */
	components(...components: ComponentDecl[]): this {
		this._components.push(...components)
		return this
	}

	/**
	 * Offer this package's definitions on another package's swappable nodes:
	 * `.swaps({ spec: chatTurnOrder, node: 'decide.rules.strategy', definition: myStrategy })`,
	 * the spec a value you imported, or `use('<spec id>')`. For a node of this package's own spec, list
	 * the swap on the node itself with `expose.swaps` instead.
	 */
	swaps(...contributions: SwapContribution[]): this {
		const faults = swapInputFindings(contributions)
		if (faults.length) throw new Error(`swaps:\n · ${faults.join('\n · ')}`)
		this._swaps.push(...contributions)
		return this
	}

	/**
	 * Validate the announcement as a whole and compile it to the document.
	 * Errors carry exact paths — the teaching-error pattern.
	 * @ruling 15 §1.3
	 */
	build(): { document: AnnouncementDocument; coverage: CoverageReport } {
		const errors: string[] = []
		const ns = this.identity.ns

		// The display text (R-20, U5i): the package's own title, summary and
		// description. Every prompt's, config's and preset's label is checked
		// by the shared declaration pass below, so a hand-built document gets
		// the same answer the constructor gives.
		errors.push(...i18nFindings(this.identity.title, 'identity.title', { required: true }))
		errors.push(...i18nFindings(this.identity.summary, 'identity.summary'))
		errors.push(...i18nFindings(this.identity.description, 'identity.description'))

		// Every announced id lives under the package namespace. Kept here rather
		// than in the shared pass because `defineExtension` refuses the same
		// thing in its own words, naming the plugin slug (D-1).
		for (const s of this._pipelines) {
			const owner = s.id.includes(':') ? s.id.slice(0, s.id.indexOf(':')) : undefined
			if (owner !== ns)
				errors.push(`pipeline '${s.id}' is not under this package's namespace '${ns}'`)
		}

		// Everything else a package declares — genres, the input lock, create
		// pipelines, actions, prompts, configs, presets, surfaces, components —
		// is checked by the pass `defineExtension` runs too (D-1), so one
		// mistake gets one sentence wherever it was written.
		const found = declarationFindings({
			ns,
			genres: [...this._genres.values()],
			pipelines: this._pipelines,
			prompts: this._prompts,
			configs: this._configs,
			presets: this._presets,
			surfaces: this._surfaces,
			components: this._components,
			swaps: this._swaps,
			events: this._events,
		})
		errors.push(...found.errors)
		const coverage = found.coverage

		if (errors.length) throw new AnnouncementError(errors, coverage)

		return {
			document: {
				schemaVersion: 1,
				identity: this.identity,
				genres: [...this._genres.values()],
				hooks: this._hooks,
				pipelines: this._pipelines.map((s) => (isDocument(s) ? s : compile(s))),
				prompts: this._prompts,
				configs: this._configs,
				presets: this._presets,
				...(this._surfaces ? { surfaces: this._surfaces } : {}),
				components: this._components,
				...(this._swaps.length ? { swaps: this._swaps.map(storedSwap) } : {}),
				...(this._events.length ? { events: this._events } : {}),
				requires: found.requires,
			},
			coverage,
		}
	}
}

/** Build refusal that still carries the coverage — the report is the error's context. @experimental */
export class AnnouncementError extends Error {
	constructor(
		readonly errors: string[],
		readonly coverage: CoverageReport,
	) {
		super(`announcement refused:\n  - ${errors.join('\n  - ')}`)
		this.name = 'AnnouncementError'
	}
}

/** @internal Author a package with `defineExtension()`; this is the serializer behind it. */
export function announce(identity: PackageIdentity): AnnouncementBuilder {
	return new AnnouncementBuilder(identity)
}

/**
 * The announcement document a `defineExtension()` declaration compiles to —
 * what a host syncs and what the coverage report reads. Core declares itself
 * with `defineExtension()` like any package and is announced through this.
 *
 * @internal Author a package with `defineExtension()`; this is the host's
 * view of it.
 */
export function announcementOf(e: Extension): { document: AnnouncementDocument; coverage: CoverageReport } {
	const builder = announce({
		ns: e.slug,
		author: e.author ?? e.slug,
		title: e.name,
		...(e.repo !== undefined ? { repo: e.repo } : {}),
		...(e.description !== undefined ? { summary: e.description } : {}),
	})
	if (e.hooks && Object.keys(e.hooks).length) builder.hooks(e.hooks)
	if (e.genres?.length) builder.genres(Object.fromEntries(e.genres.map((g) => [g.id, g])))
	if (e.pipelines?.length) builder.pipelines(...e.pipelines)
	if (e.prompts?.length) builder.prompts(...e.prompts)
	if (e.surfaces) builder.surfaces(e.surfaces)
	if (e.components?.length) builder.components(...e.components)
	// Already read down to ids by `defineExtension()`: the stored shapes go in as they are.
	const stored = builder as unknown as {
		_configs: ConfigDecl[]
		_presets: PresetDecl[]
		_swaps: Array<SwapContribution | StoredSwapContribution>
	}
	stored._configs.push(...(e.configs ?? []))
	stored._presets.push(...(e.presets ?? []))
	stored._swaps.push(...(e.swaps ?? []))
	;(builder as unknown as { _events: StoredEventDeclaration[] })._events.push(...(e.events ?? []))
	return builder.build()
}
