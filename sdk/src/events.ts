/**
 * The event registry.
 *
 * No node emits: a write causes the event its outlet declares. Core's events are a
 * closed set; a package declares its own with `defineSessionEvent()` and records one
 * with the `record-event` write. Both kinds live in this registry.
 *
 * Two things here are deliberate and both were rulings, not conveniences:
 *
 * 1. **`slug` is the stable reference, not the id.** The primary key differs between
 *    instances because it autoincrements; the slug is what lets a seeded row be
 *    identified, synced and updated across instances and upgrades. Same convention
 *    belongs on every core-seeded registry — types, surfaces, shapes — so there is
 *    one identity convention rather than four.
 *
 * 2. **Two families.** A *data* event says something changed and carries write-target
 *    mappings, so it participates in the write → event → subscription cycle check.
 *    An *action* event says someone asked — a click, a scheduler tick. It has no write
 *    targets, so it drops out of the cycle graph instead of needing an exception.
 *    Without the distinction, `ui-action` would either blur "occurrences core
 *    observes" or need a special case in the CTE.
 * @ruling 01 §8 / F8, 13 §7 and §7g
 */

import { refuseUnlessIdentical } from './hash.js'
import type { ShapeId } from './shapes.js'
import type { RunLineage } from './executor.js'
import type { TurnOrderV1 } from './turnOrder.js'
import { S, getShape } from './shapes.js'
import { i18nFindings, i18nText, type I18n } from './i18n.js'
import type { EntityKind } from './entities.js'

/** @experimental */
export type EventFamily = 'data' | 'action'

/** @experimental */
export interface EventDef {
	/** Autoincrement in core; opaque here. Never the reference used to sync. */
	id: number
	/**
	 * Unique, PK-agnostic, stable across instances and upgrades.
	 * @ruling 13 §7g
	 */
	slug: string
	version: number
	family: EventFamily
	/**
	 * Does firing this touch a user's account or assets? Drives consent.
	 * @ruling 11 §4
	 */
	affectsUser: boolean
	/** Data events only: the consumer targets whose writes cause this event. */
	causedBy?: string[]
	/**
	 * A **declared root**: the event starts from
	 * outside every pipeline — a person or the host does it — so it needs no
	 * `causedBy`. A genre may list an event only if it is caused or a declared
	 * root. Distinct from the event map's computed `root` (no `causes` edge
	 * in): `message-respond` is a declared root the auto-advance listener
	 * also causes.
	 * @ruling PLAN-turn-order §B3, C28
	 */
	declaredRoot?: true
	/**
	 * 🚧 **One registration runs** on this event: of the registrations a session's
	 * effective list holds on it, the host runs exactly one — the session's choice,
	 * else the one marked `default` (`RegistrationDecl.default`). Each registration
	 * is one option a session's owner may pick, named by its `label`. Absent: every
	 * registration on the event runs, in `order`.
	 * ⚠ Not a lock: a preset adds and drops options as on any event.
	 * @ruling programme 2.3, TC2 (owner 2026-11-18)
	 */
	runsOne?: true
	/**
	 * The shape of what a listener receives. A shape id,
	 * on the same terms as a port's: `pipeline_event_registry.payload_shape`
	 * projects it, and the field-by-field account lives on the payload
	 * interface the id names (`SessionChangePayload` for
	 * `core:shape/session-change@1`). Optional so an event whose payload is
	 * still the description's prose (`ui-action`, `schedule-tick`) registers
	 * as it always did.
	 * @ruling R-15 (2026-09-16)
	 */
	payload?: ShapeId
	/**
	 * What a person reads for this event where a screen names one — a
	 * preset's binding slots, a consent line. A locale map with `en`
	 * mandatory, like every other display string; the id
	 * (`core:event/message-respond@1`) is the address and is shown as the
	 * tooltip, never as the label. Optional so a declaration without one
	 * still registers; a host falls back to the humanised slug.
	 */
	name?: { en: string } & Record<string, string>
	description: string
	/**
	 * 🚧 What the event's body **carries** — the entities a pipeline
	 * registered on it may read (PLAN-layering D3, A1). Fit is computed
	 * against it: a pipeline whose steps read the speaker cannot be
	 * registered on an event that carries none. Every core event states it;
	 * absent means `['session']`. Display-adjacent, but contract for fit:
	 * stated truthfully from the payload the host emits, never hopefully.
	 * @ruling R4, A1
	 */
	carries?: readonly EntityKind[]
	/** Reserved, always null in 0.6. Reopening is a permission, not a migration. */
	ownerPluginId?: null
}

const bySlug = new Map<string, EventDef>()
let nextId = 1

/** @experimental */
export function defineEvent(def: Omit<EventDef, 'id' | 'ownerPluginId'>): EventDef {
	const existing = bySlug.get(def.slug)
	// Built against the id the slug already holds, so an identical re-declaration
	// compares like for like and — the part that matters here rather than in the
	// other registries — does not consume a second number from the sequence. The
	// id is local; the slug is what syncs the row across instances, and a module
	// re-evaluating must not renumber what it re-declares.
	const e: EventDef = { ...def, id: existing?.id ?? nextId, ownerPluginId: null }
	if (existing)
		refuseUnlessIdentical(
			existing,
			e,
			`duplicate event slug '${def.slug}' — slugs are unique because they are the ` +
				`reference used to sync seeded rows across pubs`,
		)
	if (def.family === 'action' && def.causedBy?.length) {
		throw new Error(
			`action event '${def.slug}' declares causedBy. Action events are requests, not ` +
				`consequences of a write — that is what keeps them out of the cycle graph`,
		)
	}
	if (def.carries !== undefined && (!Array.isArray(def.carries) || def.carries.some((k) => typeof k !== 'string' || !k)))
		throw new Error(
			`event '${def.slug}' declares carries that are not entity kinds — a list such as ['session', 'message']`,
		)
	if (def.runsOne !== undefined && def.runsOne !== true)
		throw new Error(
			`event '${def.slug}' declares runsOne as ${JSON.stringify(def.runsOne)} — it is true, or left out`,
		)
	if (def.declaredRoot && def.causedBy?.length) {
		throw new Error(
			`event '${def.slug}' is a declared root and declares causedBy — a root starts outside ` +
				`every pipeline, so nothing writes it. Drop one of the two`,
		)
	}
	if (!existing) nextId++
	bySlug.set(def.slug, e)
	return e
}

/** @internal */
export const getEvent = (slug: string) => bySlug.get(slug)

/**
 * The event an id names — core's (`core:event/message-completed@1`) or one a
 * package declared — or `undefined`. Core's are keyed by bare slug, so the
 * owner and version are checked here rather than trusted:
 * `acme:event/message-completed@1` is not core's event.
 * @experimental
 */
export function eventById(id: string): EventDef | undefined {
	const m = /^core:event\/([a-z0-9]+(?:-[a-z0-9]+)*)@(\d+)$/.exec(id)
	if (!m) return packageEventViews.get(id)
	const e = bySlug.get(m[1]!)
	// Compared as written: `@01` is not `@1`, and would match no binding key.
	return e && String(e.version) === m[2] ? e : undefined
}

/**
 * The sentence every door refuses an undeclared event with: a lock, a
 * `causesEvent`, a recording. One wording, so a modder meets the same fix
 * wherever the mistake was written.
 * @experimental
 */
export const notADeclaredEvent = (id: string): string =>
	`'${id}' is not a declared event — core defines its own, and a package declares one with ` +
	`defineSessionEvent({ id, payload, … }) and names it in defineExtension({ events }).`
/** @internal */
export const allEvents = () => [...bySlug.values()]

/**
 * `owner:event/name@N` — the grammar every event key wears: a
 * genre's event surface, a preset's `bindings` map and a spec's inlet lock
 * are keyed by this and nothing else. The owner segment matches the genre
 * id's (`core`, `acme.rp`); the name is lowercase-hyphenated; the version
 * is a whole number.
 * @experimental
 * @ruling R-4
 */
export const EVENT_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*:event\/[a-z0-9]+(?:-[a-z0-9]+)*@\d+$/

/**
 * Is this string an event id? A bare name (`message-respond`) is not, and a
 * host that stored bare keys before the fold migrates them once — it never
 * accepts a new one.
 * @internal
 * @ruling plans/30 §U3 review, W6
 */
export const isEventId = (id: string): boolean => EVENT_ID.test(id)

/**
 * The events the inter-spec cycle CTE reads. Action events are excluded by
 * construction rather than by an exception someone has to remember.
 * @experimental
 * @ruling F9
 */
export const cycleRelevantEvents = () => allEvents().filter((e) => e.family === 'data')

/** @experimental */
export function _clearEvents(): void {
	bySlug.clear()
	packageEvents.clear()
	packageEventViews.clear()
	nextId = 1
}

// ── Events a package declares ───────────────────────────────────────────────

/**
 * An event a package declares: something that happened, recorded by a
 * pipeline's `record-event` write and heard by anything in its scope — for a
 * session event, the session's bound pipelines, plugin listeners and widgets
 * Declared once, globally, and passed by value wherever it is recorded
 * or heard. Who may record it is the package entry's to say:
 * `defineExtension({ events })`.
 *
 * ⚠ An event is a happening, never a secret: everything in the session hears
 * its payload. Keep a secret in state, in a part whose audience is empty.
 * @experimental
 * @ruling R56
 */
export interface SessionEventDecl<Payload = unknown> {
	readonly __decl: 'session-event'
	/** `<package slug>:event/<name>@<version>`. */
	readonly id: string
	/** The shape of what the recording carries; a new shape is a new version. */
	readonly payload: ShapeId
	readonly name: I18n
	readonly description: I18n
	/** Which part of the app it happens in. Only `session` exists before SDK 1.0. */
	readonly domain: 'session'
	/** Phantom — carries the payload's type. Never populated. */
	readonly __payload?: Payload
}

const packageEvents = new Map<string, SessionEventDecl>()
const packageEventViews = new Map<string, EventDef>()

/** The shape every recorded event reaches a listener in (see `RecordedEventPayload`). @experimental */
export const RECORDED_EVENT_SHAPE = 'core:shape/recorded-event@1'

/** What a listener's inlet receives for a recorded event. @experimental */
export interface RecordedEventPayload<P = unknown> {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** What the recording pipeline wrote, in the event's declared payload shape. */
	payload: P
}

/**
 * Declare an event your package's pipelines record. The id is under
 * your package's slug; the payload is a shape id — one of core's, or one
 * under your own slug (`defineShape`), which your manifest carries — and a pipeline that records
 * the event is checked against it at publish. Registered on declaration, so a
 * spec's inlet may lock on it: `.inlet('e', C.sessionEvent.v1(), { genre,
 * events: [guessed] })`.
 * @experimental
 */
export function defineSessionEvent<Payload = unknown>(d: {
	id: string
	payload: ShapeId | { readonly id: ShapeId }
	name: I18n
	description: I18n
	/**
	 * 🚧 What the recording carries beyond its payload — the entities a
	 * registered pipeline may read (fit, R4). Absent: the session it was
	 * recorded in.
	 */
	carries?: readonly EntityKind[]
}): SessionEventDecl<Payload> {
	if (!EVENT_ID.test(d.id) || d.id.startsWith('core:') || /@0\d/.test(d.id))
		throw new Error(
			`'${d.id}' is not an event id a package may declare — '<your slug>:event/<name>@<version>', ` +
				`lowercase and hyphenated, the version a whole number; 'core:' is core's`,
		)
	const text = [...i18nFindings(d.name, 'name', { required: true }), ...i18nFindings(d.description, 'description')]
	if (text.length) throw new Error(`event '${d.id}': ${text.join('; ')}`)
	if ('delivery' in d)
		throw new Error(
			`event '${d.id}': an event has no 'delivery' — it is heard by everything in its scope. ` +
				`Remove it, and keep anything secret in state, not in the event`,
		)
	const payloadId = typeof d.payload === 'string' ? d.payload : d.payload?.id
	if (!payloadId || !getShape(payloadId))
		throw new Error(`event '${d.id}': payload '${String(payloadId)}' is not a registered shape — pass one of S.*`)
	// The declaration travels as data in the manifest, and so do the
	// package's own shapes (`manifest.shapes`): an instance registers those
	// first, then re-declares the event. Another package's shape travels in
	// nobody's manifest here, so an instance without it could not.
	const eventNs = d.id.slice(0, d.id.indexOf(':'))
	if (!payloadId.startsWith('core:') && !payloadId.startsWith(`${eventNs}:shape/`))
		throw new Error(
			`event '${d.id}': payload '${payloadId}' is another package's shape — an event's payload ` +
				`is one of core's shapes (S.*) or your own ('${eventNs}:shape/<name>@<version>'), which ` +
				`travels in your manifest`,
		)
	const decl: SessionEventDecl<Payload> = Object.freeze({
		__decl: 'session-event' as const,
		id: d.id,
		payload: payloadId,
		name: d.name,
		description: d.description,
		domain: 'session' as const,
	})
	const existing = packageEvents.get(d.id)
	if (existing) refuseUnlessIdentical(existing, decl, `event '${d.id}' is declared twice, differently`)
	packageEvents.set(d.id, decl)
	const [, version] = d.id.split('@')
	packageEventViews.set(d.id, {
		id: 0,
		slug: d.id,
		version: Number(version),
		family: 'data',
		affectsUser: false,
		causedBy: ['core:outlet/record-event'],
		...(d.carries?.length ? { carries: Object.freeze([...d.carries]) } : {}),
		payload: RECORDED_EVENT_SHAPE as ShapeId,
		name: typeof d.name === 'string' ? { en: d.name } : (d.name as { en: string } & Record<string, string>),
		description: i18nText(d.description) ?? '',
		ownerPluginId: null,
	})
	return decl
}

/** The most a recording's payload may weigh, serialized — it rides every listener's inlet and the ledger. @experimental */
export const MAX_RECORDED_PAYLOAD_BYTES = 64 * 1024

/**
 * What is wrong with a value recorded as an event's payload, or undefined.
 * The host's check at the write: plain JSON, within the size cap, and a
 * string where the declared shape is text. Publish checks the wiring; this
 * checks the value that actually arrived.
 * @experimental
 */
export function recordedPayloadFindings(shape: ShapeId, value: unknown): string | undefined {
	let json: string | undefined
	try {
		json = JSON.stringify(value ?? null)
	} catch {
		return 'the payload is not plain JSON (a cycle, or a value JSON cannot carry)'
	}
	if (json === undefined) return 'the payload is not plain JSON'
	const bytes = new TextEncoder().encode(json).length
	if (bytes > MAX_RECORDED_PAYLOAD_BYTES)
		return `the payload is ${bytes} bytes; a recording carries at most ${MAX_RECORDED_PAYLOAD_BYTES}`
	if (shape === 'core:shape/text@1' && typeof value !== 'string')
		return `the event's payload is text, and ${value === null || value === undefined ? 'nothing' : typeof value} arrived`
	return undefined
}

/**
 * Withdraw a package event, so an upgraded package may declare it again,
 * differently. The host's to call on uninstall and reinstall.
 * @internal
 */
export function _withdrawSessionEvent(id: string): void {
	packageEvents.delete(id)
	packageEventViews.delete(id)
}

/** A package event by id, or undefined. @experimental */
export const packageEventById = (id: string): SessionEventDecl | undefined => packageEvents.get(id)

/** Whether a value is an event declaration (so a literal can be written as its id). @experimental */
export const isSessionEventDecl = (v: unknown): v is SessionEventDecl =>
	!!v && typeof v === 'object' && (v as { __decl?: unknown }).__decl === 'session-event'

// ── The closed core set — THE ONE registry (R-4, ruled 2026-09-15) ──────────
//
// The genre's session events (24 §5) are core events, folded in here from
// `genres.ts` 2026-09-16 (09-B B5): `core:event/session-created@1`,
// `…/message-respond@1`, `…/session-action@1`, `…/member-added@1`,
// `…/member-removed@1`. A preset binds a spec to one of these by id; the
// spec's inlet lock (`.inlet(key, node, { genre, event })`) is the only
// subscription there is. The DATA events core's outlets cause are here too, so
// a host projecting this set projects the whole registry and keeps no copy.

/** @experimental */
export const CORE_EVENTS = {
	messageCreated: defineEvent({
		slug: 'message-created',
		name: { en: 'Message written' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/create-message', 'core:outlet/seed-greetings'],
		description: 'A message was written into a session.',
	}),
	/**
	 * A row was finished or rewritten by a pipeline's own write. A regenerate,
	 * a swipe's fresh alternative and an extend are THIS event with `verb`
	 * on the payload — `regenerate` · `swipe` · `extend` — rather than three
	 * events of their own: each is the genre's pipeline
	 * producing text plus core's rewrite of the row, and the rewrite is one
	 * outlet. A plain reply's finishing write carries no `verb`.
	 * @ruling R-15 (2026-09-16)
	 */
	messageUpdated: defineEvent({
		slug: 'message-updated',
		name: { en: 'Message changed' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: ['core:outlet/update-message', 'core:outlet/attach-image', 'core:outlet/attach-audio'],
		payload: S.sessionChange,
		description: 'An existing message was changed.',
	}),

	// ── The built-in writes (R-15, 2026-09-16) — DATA family, each caused ──
	// by the core outlet that performs it. Every one carries what changed
	// and what was lost, lands on the receipt as `emitted`, and is written to
	// the session's changes so the next reply's inlet publishes it.
	messageDeleted: defineEvent({
		slug: 'message-deleted',
		name: { en: 'Message deleted' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: ['core:outlet/delete-message'],
		payload: S.sessionChange,
		description:
			'A message was deleted. The payload carries what was lost — its content, role, speaker and metadata.',
	}),
	messageHidden: defineEvent({
		slug: 'message-hidden',
		name: { en: 'Message hidden or shown' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: ['core:outlet/hide-message'],
		payload: S.sessionChange,
		description:
			'A message was hidden from the prompt, or shown again. The payload says which.',
	}),
	messageEdited: defineEvent({
		slug: 'message-edited',
		name: { en: 'Message edited' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: ['core:outlet/edit-message'],
		payload: S.sessionChange,
		description:
			"A person rewrote a settled message. The payload carries the previous content.",
	}),
	messageSwiped: defineEvent({
		slug: 'message-swiped',
		name: { en: 'Message swiped' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: ['core:outlet/swipe-message'],
		payload: S.sessionChange,
		description:
			'A different alternative of a message was selected, or a new one recorded. The payload carries the alternative that was showing and the index now selected.',
	}),
	/**
	 * A line's **shown sprite** changed: a sprite picker
	 * chose one after a reply, or a person changed it from the message menu.
	 * The payload names the line, the speaker, the `{ set, label }` now shown
	 * (null for none) and `source` — `picker` or `person`. What TTS line
	 * direction and any face-driven widget listen for.
	 * @ruling DESIGN-sprites §5.2
	 */
	spriteShown: defineEvent({
		slug: 'sprite-shown',
		name: { en: 'Sprite shown' },
		version: 1,
		family: 'data',
		carries: ['session', 'message', 'speaker'],
		affectsUser: true,
		causedBy: ['core:outlet/show-sprite'],
		payload: S.sessionChange,
		description:
			"A line's sprite changed — chosen by a sprite picker after a reply, or by a person. The payload carries the set and label now shown and who chose it.",
	}),
	/**
	 * Stop is not a write outlet: it is the run-level guarantee —
	 * core finalises the row a cancelled run was filling — so it has no
	 * `causedBy`. Emitted by the host from that finalisation, and from the
	 * message's own Stop when it releases the row first.
	 * @ruling R-17
	 */
	messageStopped: defineEvent({
		slug: 'message-stopped',
		name: { en: 'Reply stopped' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		payload: S.sessionChange,
		description:
			'A reply was stopped while it was being written. The payload carries how much text had arrived.',
	}),
	sessionBranched: defineEvent({
		slug: 'session-branched',
		name: { en: 'Session branched' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/branch-session'],
		payload: S.sessionChange,
		description:
			'A session was branched at a message into a new session. The payload names the new session and the message it forked from.',
	}),

	// ── Turn order as event-driven state (PLAN-turn-order §4.1, 2026-09-21) ──
	// The four events the turn-order spec answers or causes. Every session
	// event's payload carries a `cause` (`EventCause`): who or what fired
	// it, which is what the auto-advance listener keys on.
	/**
	 * A row that is **not generating** landed: a user send, a seeded
	 * greeting, a finalised reply, a stopped reply. Never for a placeholder
	 * or a generating row — the reply's *completion* is the fact, not its
	 * opening. Distinct from `message-created` (which fires at the write,
	 * placeholder included) and `message-updated` (which also fires on an
	 * attach): this is the one event that means "there is a new settled
	 * turn to answer".
	 */
	messageCompleted: defineEvent({
		slug: 'message-completed',
		name: { en: 'Message completed' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: true,
		causedBy: [
			'core:outlet/create-message',
			'core:outlet/seed-greetings',
			'core:outlet/update-message',
		],
		payload: S.sessionChange,
		description:
			'A message finished landing — a send, a seeded greeting, a finished or stopped reply. Never a placeholder or a row still being written.',
	}),
	/**
	 * 🚧 **Message settled** (speech follow-ups, A1, 2026-10-29): ONE per line
	 * a run wrote, emitted by core after that run closed its receipt — the
	 * moment work that must never hold the line (reading it aloud) may start,
	 * as its own run.
	 *
	 * ⚠ Not `message-completed@1`, which fires per WRITE, during the run (a
	 * send, a seeded greeting, a finished or stopped reply). And not the
	 * session's **settle line** / `history-settled@1` (history fixed, Back no
	 * longer reaches it): always the qualified "message settled", never bare
	 * "settled". The payload is `MessageSettledPayload`.
	 *
	 * Off the ledger: it describes no write of its own (the line is already on
	 * record through `message-completed`), and a ledger row would reach every
	 * next reply's `sessionChanges` once per line saying nothing new. A
	 * declared root — no outlet causes it, so no spec bound here can loop on it.
	 */
	messageSettled: defineEvent({
		slug: 'message-settled',
		declaredRoot: true,
		name: { en: 'Message settled' },
		version: 1,
		family: 'data',
		carries: ['session', 'message'],
		affectsUser: false,
		payload: S.messageSettled,
		description:
			'A line a run wrote is settled: the run that wrote it has closed its receipt, so work that must not hold the line (reading it aloud) may start. One per line.',
	}),
	/**
	 * A seated participant's row changed — switched on or off (`active`),
	 * `position` or portrayal. Not add or remove: those stay
	 * `member-added` / `member-removed`. No `causedBy`: the cast toggles are
	 * socket writes, not an outlet's.
	 */
	castChanged: defineEvent({
		slug: 'cast-changed',
		declaredRoot: true,
		name: { en: 'Cast changed' },
		version: 1,
		family: 'data',
		carries: ['session', 'cast-member'],
		affectsUser: true,
		payload: S.castChange,
		description:
			'A session character, persona or envoy row changed — switched on or off, position or portrayal. The payload names the participant and what moved.',
	}),
	/**
	 * The session row changed. Two origins: a person's settings write
	 * (`sessions:update` and the other settings sockets — name, scenario,
	 * lorebook, genre fields, preset, channels, tags; cause `settings`), and
	 * `core:outlet/advance-story-clock`, which moves the session's story
	 * clock (`changed: ['storyClock']`, cause `run`). The payload's `changed`
	 * lists the fields by name. `causedBy` names the outlet, so the event map
	 * draws the edge a spec bound here that advances the clock would loop
	 * on; it is therefore not a declared root, though a person's write also
	 * starts it (as the auto-advance listener also causes `message-respond`).
	 * ⚠ Never emitted by `writeTurnOrder`, which is raw SQL for exactly this
	 * reason.
	 * @ruling §3
	 */
	sessionUpdated: defineEvent({
		slug: 'session-updated',
		name: { en: 'Session updated' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/advance-story-clock'],
		payload: S.sessionChange,
		description:
			"The session's settings changed — name, scenario, lorebook, genre fields, preset, channels or tags — or a pipeline moved its story clock. The payload lists which.",
	}),
	/**
	 * the stored turn order was written by `core:outlet/set-turn-order@1`.
	 * **Core-internal**: the auto-advance listener and the
	 * `sessions:turnOrder` push read it; `genre()` refuses it in a genre's
	 * `events`, so no preset can bind a spec to it and the recompute cannot
	 * feed itself.
	 */
	turnOrderChanged: defineEvent({
		slug: 'turn-order-changed',
		name: { en: 'Turn order changed' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/set-turn-order'],
		payload: S.turnOrderChanged,
		description:
			"The session's turn order was recomputed and written. The payload carries the order as written and the cause that led to it.",
	}),
	/**
	 * A pipeline's annex entry changed: "my state changed", for any genre.
	 * A package writes its annex through `core:outlet/set-session-annex@1`
	 * and binds this; for a named happening of its own it declares an event
	 * and records it. Emitted only
	 * when the merged value differs from the stored one, so a spec that
	 * rewrites the same value cannot feed itself; the lineage caps stop the
	 * rest.
	 */
	annexChanged: defineEvent({
		slug: 'annex-changed',
		name: { en: 'Annex changed' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/set-session-annex', 'core:outlet/set-annex-field'],
		payload: S.annexChange,
		description:
			"A pipeline's own session state changed — its annex entry. The payload names the owner whose entry moved.",
	}),
	/**
	 * 🚧 The session's rules were moved to another version of their ruleset
	 * (M0, SHAPES L4 Conversion), by `core:outlet/convert-ruleset@1` or
	 * the `sessions:convertRuleset` socket. The payload
	 * (`RulesetConversionPayload`) names the ruleset, both versions and what
	 * happened to the slots. Declared only until lane T4 emits it.
	 */
	rulesetConverted: defineEvent({
		slug: 'ruleset-converted',
		name: { en: 'Ruleset converted' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/convert-ruleset'],
		payload: S.rulesetConversion,
		description:
			"The session's rules moved to another version of their ruleset: renamed slots re-keyed, removed ones retracted, added ones given their defaults.",
	}),
	/**
	 * 🚧 A **lorebook annex** document changed (M0, SHAPES L9): the
	 * lorebook twin of `annex-changed`, caused by
	 * `core:outlet/set-lorebook-annex@1` and
	 * `core:outlet/set-lorebook-annex-field@1`. The payload
	 * (`LorebookAnnexChangePayload`) names the book, the owner and the keys
	 * that moved, never the values.
	 * ⚠ Not `annex-changed`, which is the session annex's.
	 */
	lorebookAnnexChanged: defineEvent({
		slug: 'lorebook-annex-changed',
		name: { en: 'Lorebook annex changed' },
		version: 1,
		family: 'data',
		// A lorebook is not a session entity: the payload names the book, so nothing is carried.
		carries: [],
		affectsUser: true,
		causedBy: ['core:outlet/set-lorebook-annex', 'core:outlet/set-lorebook-annex-field'],
		payload: S.lorebookAnnexChange,
		description:
			"An owner's document in a lorebook's annex changed. The payload names the book, the owner and the keys that moved.",
	}),
	/**
	 * 🚧 The session's **backdrop** changed: a pipeline set it through
	 * `core:outlet/set-backdrop@1`, or a person set or cleared it from the
	 * Backdrop widget. The payload carries the file now shown (null when
	 * cleared) and the one before. ⚠ Not the app background, not a message
	 * attachment.
	 * @ruling DESIGN-image-generation §6.4, §9.4
	 */
	backdropSet: defineEvent({
		slug: 'backdrop-set',
		name: { en: 'Backdrop set' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/set-backdrop'],
		payload: S.sessionChange,
		description:
			"The session's backdrop changed — set by a pipeline or by a person, or cleared. The payload carries the picture now shown and the one before.",
	}),
	/**
	 * 🚧 Pictures were filed as a card's **sprites** by
	 * `core:outlet/attach-sprite@1` (the Sprite set fill). About a CARD, not a session: no session row is written, and the
	 * payload names the character, the sprite set, each sprite label with the
	 * sprite row it gained (`attached: [{ label, spriteId }]`) and the labels
	 * that came back with no picture (`missing`). The payload also carries
	 * 🚧 `castMemberId` — set when the pictures went to a cast member, and
	 * then `characterId` is null.
	 * @ruling DESIGN-image-generation §6.3
	 */
	spritesAttached: defineEvent({
		slug: 'sprites-attached',
		name: { en: 'Sprites attached' },
		version: 1,
		family: 'data',
		carries: ['subject'],
		affectsUser: true,
		causedBy: ['core:outlet/attach-sprite'],
		payload: S.json,
		description:
			"Pictures were filed as a card's sprites. The payload carries the character, the sprite set, each sprite label with the sprite it gained, and the labels that came back empty. When the pictures went to a cast member, `castMemberId` names it and `characterId` is null.",
	}),
	/**
	 * 🚧 Pictures were offered to a card's **gallery** by
	 * `core:outlet/offer-media@1` (Portrait).
	 * About a CARD, not a session: no session row is written, and the payload
	 * names the character and each picture placed (`offered: [{ mediaId,
	 * key }]`). Nothing was chosen: the avatar and likeness are untouched.
	 * The payload also carries 🚧 `castMemberId` — set when the pictures went
	 * to a cast member, and then `characterId` is null.
	 * @ruling DESIGN-image-generation §6.2
	 */
	mediaOffered: defineEvent({
		slug: 'media-offered',
		name: { en: 'Pictures offered' },
		version: 1,
		family: 'data',
		carries: ['subject'],
		affectsUser: true,
		causedBy: ['core:outlet/offer-media'],
		payload: S.json,
		description:
			"Pictures were added to a card's gallery to choose from. The payload carries the character and each picture placed, with the series key it was drawn for. When the pictures went to a cast member, `castMemberId` names it and `characterId` is null.",
	}),
	/**
	 * Not a write's event: the marker the `sessionChanges` list ends with when
	 * more than fifty changes waited between two replies. The
	 * newest fifty are delivered and this one entry says how many older ones
	 * were not, so a pipeline can tell a full list from a truncated one. Never
	 * written to `session_changes` and never on a receipt's `emitted` — no
	 * `causedBy`, because no outlet causes it.
	 * @ruling U5b review S1
	 */
	sessionChangesTruncated: defineEvent({
		slug: 'session-changes-truncated',
		name: { en: 'Session changes truncated' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			'More session changes waited than one reply is handed. The newest fifty were delivered; the payload says how many older ones were dropped.',
	}),
	/**
	 * A **form** — a `choices` or `form` block a message carries — was
	 * addressed to a participant the AI portrays this turn. Caused by the write that carried the block, and
	 * dispatched through the same path as the lifecycle events, so every
	 * answer run is a child of the run that asked (`parentRunId`,
	 * `rootRunId`, `depth`) and the run tree's cycle caps hold: a form whose answer
	 * asks another form stops at the depth cap, receipted. A form addressed
	 * to a person is no event: the block waits for the click.
	 * @ruling R-15 *Forms*, R-21 (5), 30 §U5d, 01 §8
	 */
	formAddressed: defineEvent({
		slug: 'form-addressed',
		name: { en: 'Form addressed' },
		version: 1,
		family: 'data',
		carries: ['session', 'message', 'cast-member', 'form'],
		affectsUser: false,
		causedBy: ['core:outlet/create-message', 'core:outlet/update-message'],
		payload: S.formAddressed,
		description:
			'A question or form in a message was addressed to a participant the AI portrays this turn — the genre\'s answer pipeline answers it. The payload names the message, the block, the action and the addressee.',
	}),
	/**
	 * A form was **answered** — by a click, or by the answer pipeline's
	 * outlet committing an oracle's answer exactly as a click would. Lands in
	 * the session's changes so the next reply's inlet sees it (`answer`,
	 * `addressee`, `blockId`, `action` on the payload).
	 */
	formAnswered: defineEvent({
		slug: 'form-answered',
		name: { en: 'Form answered' },
		version: 1,
		family: 'data',
		carries: ['session', 'message', 'cast-member', 'form'],
		affectsUser: false,
		causedBy: ['core:outlet/answer-form'],
		payload: S.sessionChange,
		description:
			'A question or form in a message was answered. The payload carries the answer, who answered as whom, and the action it fired.',
	}),
	/**
	 * A form was **superseded**: the channel head moved past the turn it was issued at before it
	 * was answered, and a press on it reached the door. Recorded ONCE per
	 * block, the first time the door sees it stale, so the next reply's
	 * inlet learns the question lapsed — not on every render, and never by a
	 * render. No outlet causes it: the door does, like the truncation marker.
	 * @ruling plans/29 R-15 *Staleness and order*, 30 §U5f
	 */
	formSuperseded: defineEvent({
		slug: 'form-superseded',
		name: { en: 'Form superseded' },
		version: 1,
		family: 'data',
		carries: ['session', 'message', 'form'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			'A question or form in a message was overtaken — the conversation moved on before it was answered, and a press on it was refused. The payload names the message and the block.',
	}),
	loreEntryCreated: defineEvent({
		slug: 'lore-entry-created',
		name: { en: 'Lore entry written' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/create-lore-entry'],
		description: 'A lorebook entry was written.',
	}),
	/**
	 * Two lore entries were linked — a room's exit, who keeps
	 * what, what stands near what.
	 *
	 * Its own event rather than `lore-entry-created`: a link is not an entry,
	 * nothing about it is created or changed, and a subscriber that wants to
	 * redraw a map wants exactly this and none of the writes that make rows.
	 *
	 * ⚠ It declares no payload shape — it rides the run's receipt as caused by
	 * the outlet, and the link itself (its name, its words both ways) is the
	 * outlet's `linkId` row, read where it is needed. An idempotent repeat that found the standing row wrote
	 * nothing, and causes no event (`written: false`).
	 * @ruling L2 (2026-09-17), places plan B2 (2026-09-29)
	 */
	loreLinkCreated: defineEvent({
		slug: 'lore-link-created',
		name: { en: 'Lore entries linked' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/link-lore-entries'],
		description: 'Two lorebook entries were linked.',
	}),
	graphProposalCreated: defineEvent({
		slug: 'graph-proposal-created',
		name: { en: 'Graph proposal filed' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: true,
		causedBy: ['core:outlet/graph-proposal'],
		description: 'A narrative-graph proposal was filed for review.',
	}),

	// ── 🚧 Session events the host raises (PLAN-layering D7, 2026-10-20; D11) — DATA family
	// What used to be host happenings with no event — a turn ending, a round
	// ending, a scene opening or closing, the story clock moving — become
	// core events, so event pipelines may register on them and cadences
	// wake on them. Each is emitted by the host through the session-event
	// emitter (lane 6); each payload is a session change
	// (`SessionChangePayload`) whose fields say what moved. Names
	// checked against NOMENCLATURE: a scene is *opened* and *closed*
	// (`openedAt` · `closedAt`, `scenes:close`), so the plan's "scene ended"
	// is `scene-closed`; the clock is always the *story clock* (R3), so
	// "clock moved" is `story-clock-moved`.
	/**
	 * 🚧 A turn ended: a speaker's reply landed and the runs it set off
	 * settled. Carries the line that ended it and whose turn it was. The
	 * event `afterEachTurn()` and `everyNTurns()` wake on.
	 */
	turnEnded: defineEvent({
		slug: 'turn-ended',
		declaredRoot: true,
		name: { en: 'Turn ended' },
		version: 1,
		family: 'data',
		carries: ['session', 'message', 'speaker'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			"A turn ended — a speaker's line landed on a lane and what it set off has settled. The payload names the line, the speaker, the lane, the turn's number in that lane, the round and each speaker's turns in it.",
	}),
	/**
	 * 🚧 A round ended: every active speaker — whoever the turn order seats or
	 * prepares, and every person who spoke — has had a turn on the story's
	 * lane (R52). The event `afterEachRound()` wakes on — the "wait for
	 * everyone".
	 */
	roundEnded: defineEvent({
		slug: 'round-ended',
		declaredRoot: true,
		name: { en: 'Round ended' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			"A round ended — every active speaker (whoever the turn order seats or prepares, and every person who spoke) has had a turn on the story's lane. The payload carries the round's number and who spoke in it.",
	}),
	/** 🚧 A live scene was opened on a lane — by a person, a boundary trigger or the genre. */
	sceneOpened: defineEvent({
		slug: 'scene-opened',
		declaredRoot: true,
		name: { en: 'Scene opened' },
		version: 1,
		family: 'data',
		carries: ['session', 'scene'],
		affectsUser: false,
		payload: S.sessionChange,
		description: 'A scene was opened. The payload names the scene and the line it opened at.',
	}),
	/**
	 * 🚧 A live scene was closed. The event `afterEachScene()` wakes on.
	 * ⚠ Not the summary of the scene — that runs after, as its own work.
	 */
	sceneClosed: defineEvent({
		slug: 'scene-closed',
		declaredRoot: true,
		name: { en: 'Scene closed' },
		version: 1,
		family: 'data',
		carries: ['session', 'scene'],
		affectsUser: false,
		payload: S.sessionChange,
		description: 'A scene was closed. The payload names the scene and the line it closed at.',
	}),
	/**
	 * 🚧 The session's **story clock** moved — *Time passes…*, a reckoning,
	 * a reply tick, a person's step. Caused by
	 * `core:outlet/advance-story-clock`, like the `session-updated` it
	 * travels beside, so the event map draws the edge a pipeline registered
	 * here that also moves the clock would loop on. The event a Timeline
	 * Cron and a timeline Schedule are evaluated at (R17).
	 */
	storyClockMoved: defineEvent({
		slug: 'story-clock-moved',
		name: { en: 'Story clock moved' },
		version: 1,
		family: 'data',
		carries: ['session', 'clock'],
		affectsUser: false,
		causedBy: ['core:outlet/advance-story-clock'],
		payload: S.sessionChange,
		description:
			"The session's story clock moved. The payload carries where it stood and where it stands now.",
	}),
	/** 🚧 Raised by the session archive handler (sockets/sessions.ts); unarchive raises no event. */
	sessionArchived: defineEvent({
		slug: 'session-archived',
		name: { en: 'Session archived' },
		version: 1,
		family: 'data',
		declaredRoot: true,
		carries: ['session'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			"The session's owner archived it: it is read-only until reopened. Its close-out, when the genre registers one, runs once, held for review.",
	}),
	/** 🚧 Raised by the scene handler (sockets/scenes.ts) at the apply; not `scene-closed`, not `lore-entry-created`. */
	sceneSummaryApplied: defineEvent({
		slug: 'scene-summary-applied',
		name: { en: 'Scene summary applied' },
		version: 1,
		family: 'data',
		declaredRoot: true,
		carries: ['session', 'scene'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			"A scene's summary was saved into the lorebook — the stretch it was written from is part of the record now. The payload names the scene, its entry and the messages it was written from.",
	}),
	/** 🚧 Raised by `settleThrough` once per story lane whose settle line moved. */
	historySettled: defineEvent({
		slug: 'history-settled',
		name: { en: 'History settled' },
		version: 1,
		family: 'data',
		declaredRoot: true,
		carries: ['session', 'message'],
		affectsUser: false,
		payload: S.sessionChange,
		description:
			"A story lane's settle line moved: Back no longer reaches the message the payload names, or any earlier line on that lane. The payload's lane names the story lane (absent: main, which also carries every line on no story channel); a write that moves several lanes raises one event per lane.",
	}),
	/**
	 * 🚧 A **rest was taken** under the session's rules (lane G3, 2026-10-23;
	 * PLAN-genres-seams S3) — raised by core's rest function
	 * (`core:function/rest@1`, a person's rules action Rest) and emitted once
	 * the run that resolved it is saved (the host's `dispatchRulesetEmits`).
	 * What a genre's own effects after a rest listen for: a routine
	 * `onEvent(coreEvents.restTaken)` (the Dungeon Crawler's *After a rest*).
	 * Its `values`: `{ owner, rest }` — who rested, and which of the
	 * ruleset's rests.
	 */
	restTaken: defineEvent({
		slug: 'rest-taken',
		name: { en: 'A rest was taken' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		causedBy: ['core:task/ruleset-resolve'],
		payload: S.sessionChange,
		description: "Someone took a rest under the session's rules. The payload's values name who rested and which rest.",
	}),
	/**
	 * 🚧 A **level was reached** under the session's rules (GM, 2026-10-23;
	 * ★G3-4, declared the way `rest-taken` is) — raised by core's experience
	 * levels function (`core:function/experience-levels@1`) when someone's
	 * experience passes a threshold, and emitted once the run that resolved
	 * it is saved (`dispatchRulesetEmits`). Its `values`: `{ owner, level }`.
	 */
	levelReached: defineEvent({
		slug: 'level-reached',
		name: { en: 'A level was reached' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		causedBy: ['core:task/ruleset-resolve'],
		payload: S.sessionChange,
		description: "Someone reached a new level under the session's rules. The payload's values name who and the level.",
	}),
	/**
	 * 🚧 An **obligation came due** (GM, 2026-10-23; ★G3-4) — raised by
	 * core's obligation function (`core:function/obligation@1`) when the story
	 * clock passes what an entry was owed by. Its `values`: `{ owner, entry }`.
	 * ⚠ Not a **deadline passed** (a value short of its goal at a set time).
	 */
	obligationCameDue: defineEvent({
		slug: 'obligation-came-due',
		name: { en: 'An obligation came due' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		causedBy: ['core:task/ruleset-resolve'],
		payload: S.sessionChange,
		description: "The story clock passed what an obligation was owed by. The payload's values name who owed it and the entry.",
	}),
	/**
	 * 🚧 A **deadline passed** with its goal unmet (GM, 2026-10-23; ★G3-4) —
	 * raised by core's deadline function (`core:function/deadline@1`) when
	 * the story clock passes its time short of the goal. Its `values`:
	 * `{ key, owner }` — the function reference's key, and whose value fell
	 * short. ⚠ Not an **obligation came due** (an entry owed by a time).
	 */
	deadlinePassed: defineEvent({
		slug: 'deadline-passed',
		name: { en: 'A deadline passed' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		causedBy: ['core:task/ruleset-resolve'],
		payload: S.sessionChange,
		description: "The story clock passed a deadline with its goal unmet. The payload's values name the rule and whose value fell short.",
	}),
	/**
	 * 🚧 A **scheduled moment was reached** (GM, 2026-10-23; ★G3-4) — raised
	 * by core's scheduled function (`core:function/scheduled@1`) when the
	 * story clock reaches its set time. Its `values`: `{ key }` — the
	 * function reference's key. ⚠ Not a **cadence** (when a routine wakes):
	 * a ruleset's moment in story time, which a routine may listen for.
	 */
	scheduledMomentReached: defineEvent({
		slug: 'scheduled-moment-reached',
		name: { en: 'A scheduled moment was reached' },
		version: 1,
		family: 'data',
		carries: ['session'],
		affectsUser: false,
		causedBy: ['core:task/ruleset-resolve'],
		payload: S.sessionChange,
		description: "The story clock reached a moment the session's rules set. The payload's values name the rule.",
	}),

	// ── The session lifecycle (24 §5) — ACTION family: a person did it ──────
	/** The create slot — required; exactly one pipeline per genre answers it. */
	sessionCreated: defineEvent({
		slug: 'session-created',
		declaredRoot: true,
		name: { en: 'Session created' },
		version: 1,
		family: 'action',
		carries: ['session'],
		affectsUser: false,
		description: "A session was created — the genre's create pipeline answers this.",
	}),
	/** The primary turn. A swipe is this pipeline re-run, not a new event. */
	messageRespond: defineEvent({
		slug: 'message-respond',
		declaredRoot: true,
		name: { en: 'Reply' },
		version: 1,
		family: 'action',
		carries: ['session', 'message', 'speaker', 'actor'],
		affectsUser: true,
		description: 'A reply was asked for — the primary turn of a session.',
	}),
	/**
	 * 🚧 A person wrote a message and asked for it to be saved — the
	 * composer's Send. **A person's message is always saved through the
	 * pipeline** (owner ruling 2026-10-15): the host checks the door (access,
	 * the genre, the persona, the length, the channel) and dispatches this;
	 * the spec the preset binds writes the row (`core:spec/save-message` by
	 * default — `create-message@1` with `role: 'user'`). A genre that wants
	 * to refuse, rewrite or route a message binds its own spec instead.
	 *
	 * An action, like `message-respond`: a request, not a write's
	 * consequence. The row it saves causes `message-created` and
	 * `message-completed` as any write does, so turn order and auto-advance
	 * answer the saved row, never this request. Payload
	 * `core:shape/message-offered@1` (`MessageOfferedPayload`).
	 * @ruling owner 2026-10-15
	 */
	messageOffered: defineEvent({
		slug: 'message-offered',
		declaredRoot: true,
		name: { en: 'Message sent' },
		version: 1,
		family: 'action',
		carries: ['session', 'speaker', 'actor', 'user'],
		affectsUser: true,
		payload: S.messageOffered,
		description:
			'A person sent a message — the pipeline bound here saves it. The payload carries who sent it, who it speaks as, the channel, the text and the attachments.',
	}),
	/**
	 * 🚧 A person asked for a message to be **deleted** (RF fix 5, owner
	 * ruling 2026-10-23: "hiding messages or using back/forward will be the
	 * recommended methods. Deletion requires a pipeline, so it's managed by
	 * the genre"). The host checks the door — the message is the session's,
	 * the person may act on it — and dispatches this; the pipeline registered
	 * here carries the deletion out through `core:outlet/delete-message@1`,
	 * handed the payload on its `asked` port (it takes back everything the
	 * message changed), with whatever steps
	 * the genre puts around it: a note, a lore write, a confirm form.
	 *
	 * **Core registers nothing here.** A message offers Delete only where the
	 * session's effective registrations hold an event pipeline on this event
	 * — a plugin genre's, or one an administrator registers — so deleting is
	 * off everywhere by default. An action, like `message-offered`: a
	 * request, not a write's consequence. Payload
	 * `core:shape/deletion-asked@1` (`DeletionAskedPayload`).
	 *
	 * ⚠ Not `message-deleted`: that is the fact the outlet causes once the
	 * row is gone. Not Back: a rewound turn is taken out of the history and
	 * kept, and a new write replacing it raises nothing here.
	 * @ruling owner 2026-10-23
	 */
	messageDeletionAsked: defineEvent({
		slug: 'message-deletion-asked',
		declaredRoot: true,
		name: { en: 'Deletion asked' },
		version: 1,
		family: 'action',
		carries: ['session', 'message', 'actor', 'user'],
		affectsUser: true,
		payload: S.deletionAsked,
		description:
			'A person asked for a message to be deleted — the pipeline registered here deletes it and takes back what it changed. The payload carries the session, the message, its channel and who asked.',
	}),
	/**
	 * Arbitrary buttons/triggers — the contributed functions surface.
	 * @ruling 19 §3
	 */
	sessionAction: defineEvent({
		slug: 'session-action',
		declaredRoot: true,
		name: { en: 'Action' },
		version: 1,
		family: 'action',
		carries: ['session', 'actor'],
		affectsUser: true,
		description: 'A person triggered a contributed action in a session.',
	}),
	memberAdded: defineEvent({
		slug: 'member-added',
		declaredRoot: true,
		name: { en: 'Member joined' },
		version: 1,
		family: 'action',
		carries: ['session', 'cast-member'],
		affectsUser: false,
		// A seat is a cast change (R31): `change: 'added'`, `ref` the member.
		payload: S.castChange,
		description: 'A character, persona or envoy joined a session; the payload carries which.',
	}),
	memberRemoved: defineEvent({
		slug: 'member-removed',
		declaredRoot: true,
		name: { en: 'Member left' },
		version: 1,
		family: 'action',
		carries: ['session', 'cast-member'],
		affectsUser: false,
		// An unseat is a cast change (R31): `change: 'removed'`, `ref` the member.
		payload: S.castChange,
		description: 'A character, persona or envoy left a session; the payload carries which.',
	}),

	/**
	 * A UI action asked for a run. Carrying both users is what answers the
	 * budget-owner question without a separate rule: **budget and quota attach to the
	 * owner; the receipt's attribution records the trigger.** Group sessions need no
	 * special case.
	 *
	 * ⏳ Overlaps `session-action` since the fold (a contributed action IS a UI
	 * action). Kept because the owner/trigger split (`UiActionPayload`) has
	 * no other home yet; nothing subscribes to it. Retire when the
	 * action model gives the payload one.
	 * @ruling 13 §7, ruling 49, 30 §U5
	 */
	uiAction: defineEvent({
		slug: 'ui-action',
		name: { en: 'Interface action' },
		version: 1,
		family: 'action',
		carries: ['session', 'actor', 'user'],
		affectsUser: true,
		description:
			'Someone asked for a run from the interface — a composer action, a message action, ' +
			'a re-roll. Payload: sessionId, ownerUserId, actorUserId, action, modeId, input.',
	}),

	/**
	 * The path for scheduled model work. No callable may call an oracle,
	 * and lifecycle callbacks may not trigger pipelines, so nightly
	 * summarization subscribes here instead — which also puts it on the consent
	 * screen, where a lifecycle callback doing the same work would have been
	 * invisible. Serene Pub emits it hourly (`cadence: 'hourly'`, `scheduledFor`
	 * the ISO instant it was due, `scope: 'pub'`), only to subscribed,
	 * granted listeners; `SCHEDULED_WORK_PATH` names it.
	 * @ruling 13 §7c, F32
	 */
	scheduleTick: defineEvent({
		slug: 'schedule-tick',
		name: { en: 'Schedule tick' },
		version: 1,
		family: 'action',
		carries: [],
		affectsUser: false,
		description: 'A declared cadence elapsed. Payload: cadence, scheduledFor, scope.',
	}),

	// ── Turn order ───────────────────────────────────────────────────────────

	/**
	 * 🚧 Something that can change whose turn it is happened. The host raises it
	 * after each event that can change whose turn it is; the payload carries the
	 * session, the causing event and its `EventCause`.
	 *
	 * One registration runs (`runsOne`): the session's choice, else the
	 * registration marked `default`. Each registration is a whole turn-order
	 * pipeline that ends in `core:outlet/set-turn-order@1`.
	 *
	 * A genre with no registration here keeps its per-event turn-order
	 * registrations, and the ask runs nothing. Payload
	 * `core:shape/turn-order-asked@1` (`TurnOrderAskedPayload`).
	 *
	 * ⚠ Not `turn-order-changed` — that is the fact after the write, core-internal.
	 * An action, like `message-deletion-asked`: a request, not a write's
	 * consequence.
	 * @ruling programme 2.3, TC1, TC2, TN1 (owner 2026-11-18)
	 */
	turnOrderAsked: defineEvent({
		slug: 'turn-order-asked',
		declaredRoot: true,
		name: { en: 'Turn order asked' },
		version: 1,
		family: 'action',
		carries: ['session'],
		affectsUser: true,
		runsOne: true,
		payload: S.turnOrderAsked,
		description:
			"Something that can change whose turn it is happened — the one turn order option the session runs answers it and prepares the turns. The payload carries the session, the event that caused the ask and that event's cause.",
	}),
} as const

/**
 * 🚧 Core's events as **objects** — what an author passes where an event is
 * named: `register(coreEvents.messageRespond, storyReply)`,
 * `.inlet('input', node, { suits: [coreEvents.messageRespond] })`,
 * `.emits(coreEvents.…)`. The same values as `CORE_EVENTS`; the id strings
 * stay in `sessionEvents` for stored forms and old code (derive, don't spell —
 * A18).
 * @experimental
 * @ruling A18, R35
 */
export const coreEvents = CORE_EVENTS

/**
 * The id an event is named by: core's `core:event/<slug>@<version>`, a
 * package's own id. Accepts the event object, a package event declaration, or
 * an id already (returned as is).
 * @experimental
 */
export function eventIdOf(e: EventDef | SessionEventDecl | string): string {
	if (typeof e === 'string') return e
	if (isSessionEventDecl(e)) return e.id
	// A package event's view keeps its full id as its slug.
	return e.slug.includes(':') ? e.slug : `core:event/${e.slug}@${e.version}`
}

/** Whether a value is an event object (`EventDef`) — core's or a package event's view. @experimental */
export const isEventDef = (v: unknown): v is EventDef =>
	!!v &&
	typeof v === 'object' &&
	typeof (v as EventDef).slug === 'string' &&
	typeof (v as EventDef).version === 'number' &&
	((v as EventDef).family === 'data' || (v as EventDef).family === 'action')

/**
 * One **session change** — the payload of every built-in write's event
 * (`core:shape/session-change@1`), and one entry of the `sessionChanges`
 * list the next reply's inlet publishes. The fields past `at` are per
 * event; every one is additive and a reader keys on `event` before reaching
 * for them.
 *
 * Written to the session's changes at the write, read once by the next
 * reply run that is not a preview, so a pipeline sees each change exactly
 * once. The list a run receives is capped at the newest fifty, and ends with
 * a `session-changes-truncated` entry when older ones were dropped.
 *
 * ## What a delete leaves behind, and for how long
 *
 * The content a change carries — `lost.content`, `previous.content` — exists
 * so the NEXT run can see what went. Once a run has consumed the change it
 * has done its job: the host nulls the content on the stored row and keeps
 * the event, the ids and the rest of the payload, so the ledger still says a
 * line was deleted without holding the line indefinitely. A run's receipt
 * keeps what the outlet published under the receipt's own retention.
 * @ruling R-15
 */
/**
 * Why a session event fired — on every session
 * event's payload since 2026-09-21. The auto-advance listener keys on it:
 * a `user` cause may fire the head turn, an auto `run` cause may fire the
 * next, and `edit` / `settings` / `system` never fire anything. An open
 * string so a plugin's host code may name its own cause; core's five are
 * the ones the listener reads.
 *
 * At the emitters: a user send → `{ kind: 'user', userId }`; a run's write
 * → `{ kind: 'run', runId, auto }` where `auto` is true iff auto-advance
 * fired the run; a person's edit, hide, delete or swipe → `{ kind: 'edit',
 * userId }`; settings and cast toggles → `{ kind: 'settings', userId }`;
 * boot, migration and the importer → `{ kind: 'system' }`.
 * @experimental
 * @ruling PLAN-turn-order §4.1
 */
export interface EventCause {
	/** Open string; core values: user | run | edit | settings | system. */
	kind: 'user' | 'run' | 'edit' | 'settings' | 'system' | (string & {})
	userId?: number
	runId?: string
	/** On kind 'run': the run was fired by auto-advance. */
	auto?: boolean
	/**
	 * 🚧 (M2c) On a change an **applet** made for the person (`update-session`,
	 * an applet-opened start form or delete confirm): the package that asked.
	 * The cause's `kind` stays the person's own (`settings`), so auto-advance
	 * reads it as it reads their hand.
	 */
	pluginId?: string
}

/** @experimental */
export interface SessionChangePayload {
	/** The event id — `core:event/message-deleted@1`. */
	event: string
	sessionId: number
	/** The message the change was about. Absent on a branch, which is about a session. */
	messageId?: number
	/** When, as epoch milliseconds. */
	at: number
	/** `message-deleted`: what the row held. `content` is nulled on the stored row once consumed. */
	lost?: {
		content: string | null
		role: string
		/** Who voiced it, as a participant reference; null for narration. */
		speaker: string | null
		channel: string
		metadata: unknown
	}
	/**
	 * `message-edited` and `message-swiped`: what was showing before; on
	 * `message-updated` with `verb: regenerate`, the reply the regenerate
	 * replaced. `content` is nulled on the stored row once
	 * consumed.
	 * @ruling U5b review W3
	 */
	previous?: { content: string | null; swipeIndex?: number | null }
	/** `message-hidden`: hidden now, or shown again. */
	hidden?: boolean
	/** `message-swiped`: the alternative now selected. */
	swipeIndex?: number
	/** `message-updated`: the verb that re-drove the row, when one did. */
	verb?: 'regenerate' | 'swipe' | 'extend'
	/** `session-changes-truncated`: how many older changes the list did not carry. */
	dropped?: number
	/**
	 * 🚧 `backdrop-set`: the session's backdrop now, as its file id — null
	 * when it was cleared — and the one it replaced.
	 */
	backdropMediaId?: number | null
	previousBackdropMediaId?: number | null
	/** `message-stopped`: how much of the reply had arrived. */
	textLength?: number
	/**
	 * `session-branched`: recorded on the NEW session — `sessionId` is the
	 * branch — with the session and message it forked from. The source's
	 * history did not move, so it is told nothing.
	 */
	fromSessionId?: number
	fromMessageId?: number
	/** `form-answered` · `form-superseded`: the block in question, within `messageId`. */
	blockId?: string
	/** `form-answered`: the action identity the answer fired (`<spec slug>#<key>`). */
	action?: string
	/** `form-answered`: who the form was addressed to, as a participant reference. */
	addressee?: string
	/**
	 * `form-answered`: the answer — `{ choice }` for a choices block, the
	 * entered values for a form — and who committed it: `click` (a person
	 * portraying the addressee) or `oracle` (the answer pipeline).
	 */
	answer?: Record<string, unknown>
	answeredBy?: 'click' | 'oracle'
	/** Why this fired — see `EventCause`. Absent on rows written before 2026-09-21. */
	cause?: EventCause
	/** The run that made the write, when one did — its place in the tree of runs. */
	lineage?: RunLineage
	/** `session-updated`: the columns/fields that changed, by name. */
	changed?: string[]
	/** 🚧 `turn-ended` (and `round-ended`, the turn that closed it): the turn's index in its lane, counted from 1 (R51). */
	turn?: number
	/** 🚧 `turn-ended` · `round-ended`: the round the turn belongs to, counted from 1 (R52). The story's lane only. */
	round?: number
	/** 🚧 `turn-ended`: whose turn ended, as a participant reference; null for narration. */
	speaker?: string | null
	/** 🚧 `turn-ended` · `round-ended`: the lane the turn was taken on — a canonical channel string (`main`, `main:2`, `sanctum`) (R51). `history-settled`: the story lane whose settle line moved; absent: `main`. */
	lane?: string
	/**
	 * 🚧 `turn-ended`: how many turns each speaker has taken this round, this
	 * one included — by participant reference, `narrator` for the pipeline's
	 * own voice (R51). On a lane with no rounds, every turn of the lane.
	 */
	turnsBy?: Record<string, number>
	/** 🚧 `round-ended`: who spoke in the round, in order of first turn — `narrator` for the pipeline's own voice (R52). */
	speakers?: string[]
	/** 🚧 `scene-opened` · `scene-closed`: the scene. */
	sceneId?: number
	/** 🚧 `story-clock-moved`: where the story clock stood and where it stands now (`StoryTime`). */
	clock?: { from: unknown; to: unknown }
	/** 🚧 `scene-summary-applied`: the entry the summary was saved as. */
	entryId?: number
	/** 🚧 `scene-summary-applied`: the messages it was written from — min and max of its `sources`. */
	loreSources?: { fromMessageId: number; throughMessageId: number }
	/** 🚧 `history-settled`: where that lane's line stood before (`messageId` is where it stands now); null when unset. */
	previousSettledMessageId?: number | null
}

/**
 * The payload of `core:event/cast-changed@1` (`core:shape/cast-change@1`):
 * one seated participant's row moved. `ref` is the participant reference
 * of the seat: ⏳ `character:<id>` (a seat by its card, until the flip),
 * 🚧 `seated-member:<id>` (by its cast member), `player-seat:<id>` or
 * `envoy:<slug>`; `change` says which
 * column, open so a host may name one this release does not. `'enabled'` is
 * the seat switched on or off (`value` is the new boolean; renamed from
 * `'active'` 2026-09-28).
 *
 * `member-added` / `member-removed` carry the same payload:
 * `change: 'added' | 'removed'`, so one inlet reads every seat
 * change — an envoy's included — the same way.
 * @experimental
 * @ruling NOMENCLATURE §25, R31
 */
export interface CastChangePayload {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** The seat's participant reference: ⏳ character:<id> | 🚧 seated-member:<id> | player-seat:<id> | envoy:<slug> */
	ref: string
	change: 'enabled' | 'position' | 'portrayal' | 'added' | 'removed' | (string & {})
	value?: unknown
}

/**
 * The payload of `core:event/annex-changed@1` (`core:shape/annex-change@1`):
 * which owner's annex entry changed. The value itself is not carried —
 * a spec reads it through `core:query/session-annex@1`, so the event stays
 * small and never races the row.
 * @experimental
 * @ruling R30
 */
export interface AnnexChangePayload {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** The annex key that changed: a genre id, a plugin id, or `user:<slug>`. */
	owner: string
}

/**
 * 🚧 The payload of `core:event/lorebook-annex-changed@1`
 * (`core:shape/lorebook-annex-change@1`, M0, SHAPES L9): which owner's
 * document in which book's **lorebook annex** changed, and its keys. The
 * values are not carried — a spec reads them through
 * `core:query/lorebook-annex@1`.
 * @experimental
 */
export interface LorebookAnnexChangePayload {
	event: string
	lorebookId: number
	/** Present when a session wrote it. */
	sessionId?: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** The owner whose document moved: a genre id, a plugin id, or `user:<slug>`. */
	owner: string
	/** The keys of that document the write changed. */
	keys: string[]
}

/**
 * 🚧 The payload of `core:event/message-settled@1`
 * (`core:shape/message-settled@1`, speech follow-ups A1): one line a run
 * wrote, once that run closed its receipt.
 *
 * ⚠ Not `message-completed@1` (per write, during the run), and not the
 * settle line / `history-settled@1` (history fixed).
 * @experimental
 */
export interface MessageSettledPayload {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** The line. */
	messageId: number
	/** The channel the line is on (canonical; `main` when it names none). */
	channel: string
	/**
	 * The key of the node that wrote the line in the run that settled it (its
	 * `pipeline_run_artifacts.node_key`); null for a line no node wrote (a
	 * stopped reply whose placeholder the run's finalisation released).
	 */
	step: string | null
	/**
	 * Which version of the line this is: the index of its active swipe
	 * (`metadata.swipes.currentIdx`), 0 for a line never swiped. A regenerated
	 * or swiped line settles again with a new revision.
	 */
	revision: number
	/** The participant reference that spoke it (`character:<id>`, `envoy:<slug>`, `user:<id>`, …); null for the narrator. */
	speakerRef: string | null
	/** `reply` a character's or envoy's line, `narration` a narrator row, `user` a person's own saved send. */
	kind: 'reply' | 'narration' | 'user'
}

/**
 * 🚧 The payload of `core:event/ruleset-converted@1`
 * (`core:shape/ruleset-conversion@1`, M0, SHAPES L4 Conversion): the
 * session whose rules moved, from which version to which, and what happened
 * to the slots.
 * @experimental
 */
export interface RulesetConversionPayload {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	/** The ruleset, `<owner>:ruleset/<name>@<n>`. */
	rulesetId: string
	/** The version the session played before (semver). */
	from: string
	/** The version it plays now (semver). */
	to: string
	slots: {
		/** Old slot id → new slot id, re-keyed. */
		renamed: Record<string, string>
		/** Slot ids retracted. */
		removed: string[]
		/** Slot id → the default inserted for it. */
		added: Record<string, unknown>
	}
}

/**
 * 🚧 The payload of `core:event/turn-order-asked@1`
 * (`core:shape/turn-order-asked@1`): something that can change whose turn it
 * is happened, and the one registration the session runs on the ask answers
 * it (programme 2.3, TC2, owner 2026-11-18).
 * @experimental
 */
export interface TurnOrderAskedPayload {
	sessionId: number
	/** When, as epoch milliseconds. */
	at: number
	/** The id of the event that raised the ask — `core:event/message-created@1`. Never `event`, which in other payloads is the payload's own event. */
	asked: string
	/** That event's cause. */
	cause?: EventCause
}

/**
 * The payload of `core:event/turn-order-changed@1`
 * (`core:shape/turn-order-changed@1`): the order as
 * `core:outlet/set-turn-order@1` wrote it, and the run that wrote it (null
 * when the write was not a run's). `cause` is the inlet's — the cause of
 * the event that led to the recompute, carried through so the listener
 * can tell a send from an edit.
 * @experimental
 */
export interface TurnOrderChangedPayload {
	event: string
	sessionId: number
	at: number
	cause?: EventCause
	lineage?: RunLineage
	runId: string | null
	/** The document as written. */
	turnOrder: TurnOrderV1
}

/**
 * The payload of `core:event/form-addressed@1` (`core:shape/form-addressed@1`)
 * — what the host records when a block's addressee resolves to the AI, and
 * what `core:inlet/form-addressed@1` publishes port by port.
 * @experimental
 */
export interface FormAddressedPayload {
	sessionId: number
	/** The message carrying the block. */
	messageId: number
	/** The block's id within the message (`FormBlockFields.id`). */
	blockId: string
	/** The stamped identity of the action the form answers with (`<spec slug>#<key>`). */
	action: string
	/** Who the form is put to — a reference the resolver answered `ai` for. */
	addressee: string
}

/**
 * 🚧 The payload of `core:event/message-offered@1`
 * (`core:shape/message-offered@1`) — a person's Send, checked at the door and
 * handed to the pipeline that saves it. What `core:inlet/message-offered@1`
 * publishes port by port.
 * @experimental
 */
export interface MessageOfferedPayload {
	sessionId: number
	/** The person sending — always `user:<id>`, the run's owner. */
	person: string
	/**
	 * Who the message speaks as: `character:<id>` (the person's persona),
	 * `player-seat:<id>` (their card-less seat), or null — the person as
	 * themselves.
	 */
	speaker: string | null
	/** The channel it was written on, canonical (`main`, `parley:2`). */
	channel: string
	text: string
	/** The person's ready tray items to send as its attachments, in order. */
	trayItemIds: string[]
	/** The message it answers, when the composer named one. */
	replyTo?: number | null
	cause?: EventCause
}

/**
 * 🚧 The payload of `core:event/message-deletion-asked@1` — what a person
 * asked to delete (owner ruling 2026-10-23).
 * @experimental
 */
export interface DeletionAskedPayload {
	sessionId: number
	/** The message the person asked to delete. */
	messageId: number
	/** Its channel, canonical (`main`, `parley:2`). */
	channel: string
	/** Who asked — always `user:<id>`, the run's owner. */
	person: string
	cause?: EventCause
}

/** @experimental */
export interface UiActionPayload {
	sessionId: string
	/** Budget and quota attach here. */
	ownerUserId: string
	/** Attribution records this. May differ from the owner in a group session. (`triggeringUserId` until 2026-09-28.) */
	actorUserId: string
	action: string
	modeId: string
	input: unknown
}
