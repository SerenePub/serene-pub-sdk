/**
 * Shapes — versioned edge/payload contracts.
 *
 * A shape is the unit of compatibility. Two nodes connect if the upstream port's
 * shape is assignable to the downstream port's. Shapes are also connection kinds
 * and sampling-config kinds, which is what makes the system modality-agnostic:
 * nothing anywhere switches on "is this an LLM".
 * @public
 * @ruling 01 §1, §3, F17
 */

export type ShapeId = string // e.g. 'core:shape/text-gen@1'

/** @experimental */
export interface ShapeDef {
	id: ShapeId
	/** Shapes this one may be assigned to. A stream is assignable to its settled form. */
	assignableTo?: ShapeId[]
	/**
	 * True if a downstream node may begin consuming before the value settles.
	 * @ruling F22
	 */
	streaming?: boolean
}

const registry = new Map<ShapeId, ShapeDef>()

/** @experimental */
export function defineShape(def: ShapeDef): ShapeId {
	registry.set(def.id, def)
	return def.id
}

/** @experimental */
export function getShape(id: ShapeId): ShapeDef | undefined {
	return registry.get(id)
}

/**
 * Every registered shape, in registration order — core's and any a package
 * declared in this process. The packager reads it to carry a package's own
 * shapes (`<slug>:shape/…`) in the manifest, so an instance can register
 * them from data before the events and ports that name them.
 * @experimental
 */
export function listShapes(): ShapeDef[] {
	return [...registry.values()]
}

/** @experimental */
export function isStreaming(id: ShapeId): boolean {
	return registry.get(id)?.streaming === true
}

/** The permissive sink: anything serializable may flow into a json port. @internal */
export const JSON_SHAPE = 'core:shape/json@1'

/** Assignability: identical, into json, or declared assignable (transitively). @internal */
export function assignable(from: ShapeId, to: ShapeId, seen = new Set<ShapeId>()): boolean {
	if (from === to) return true
	if (to === JSON_SHAPE) return true
	if (seen.has(from)) return false
	seen.add(from)
	const def = registry.get(from)
	if (!def?.assignableTo) return false
	return def.assignableTo.some((next) => assignable(next, to, seen))
}

/**
 * Withdraw one shape — a host's uninstall of the package that declared it,
 * so a reinstall may declare it afresh. Never a core shape.
 * @internal
 */
export function _withdrawShape(id: ShapeId): void {
	if (id.startsWith('core:')) return
	registry.delete(id)
}

/** Reset — test isolation only. @internal */
export function _clearShapes(): void {
	registry.clear()
}

// ── Core shapes ─────────────────────────────────────────────────────────────
/** @public */
export const S = {
	text: defineShape({ id: 'core:shape/text@1' }),
	textStream: defineShape({
		id: 'core:shape/text-stream@1',
		assignableTo: ['core:shape/text@1'],
		streaming: true,
	}),
	sessionScope: defineShape({ id: 'core:shape/session-scope@1' }),
	/**
	 * 🚧 **A clock target** (M0, SHAPES L3): an hour, and optionally a
	 * minute, within a story day — `{ hour, minute?, day?: 'today' | 'tomorrow'
	 * | 'next' }` (`ClockTargetV1`, contracts) — what `advance-story-clock@1`
	 * moves `to` (and, once ruled, the hour `cast-presences@1` reads). `next` (the default) is
	 * tomorrow when the moment is not still ahead today. ⚠ Not a story time (`StoryTime`, a date
	 * on the calendar): it names a moment of a day, never which day of a year.
	 */
	clockTarget: defineShape({ id: 'core:shape/clock-target@1' }),
	/**
	 * Transcript rows — what `session-history@1` publishes on `main` and
	 * `messages` and what `process-messages@1` / `prose-transcript@1` read
	 * (declared so since 2026-09-17; the port had said
	 * `context-candidates@1` since the SDK was vendored while the value was
	 * always rows, and `validate()` never ran over the catalog to say so).
	 *
	 * **Not assignable to `context-candidates@1`** (decided the same day; the
	 * first declaration had made it one way). A transcript wired into a candidates
	 * port is a wiring the host silently drops: `concat-candidates` keys a
	 * row that is not a candidate as `undefined:<id>`, the ranker's `select`
	 * excludes it as `excluded_unknown_source`, and `assemble` handed rows
	 * as candidates halts on "no ranking decisions". The transcript's place
	 * in the window rides the **`band`** port — one intent element, which a
	 * spec concatenates in with the lore so the ranker reserves the
	 * conversation's slice — and the rows themselves go to
	 * `process-messages`. `validate()` says so (a warning naming the fix)
	 * rather than refusing, so a document built from the older corpus still
	 * compiles. The reverse was never declared either: a ranked candidates
	 * list is not a transcript, and a port that reads rows is handed rows.
	 * @ruling U5d review W9, U5d review R-a
	 */
	messages: defineShape({
		id: 'core:shape/messages@1',
		assignableTo: ['core:shape/lore-sources@1'],
	}),
	candidates: defineShape({ id: 'core:shape/context-candidates@1' }),
	renderedBlocks: defineShape({ id: 'core:shape/rendered-blocks@1' }),
	assembled: defineShape({ id: 'core:shape/assembled-context@1' }),

	/**
	 * What Assemble publishes after the allocation/formatting split: ordered
	 * **blocks** with role, source, token count and a `why` trail — not prose. The
	 * Provider's `wire` slot turns it into whatever its connection actually wants.
	 *
	 * Assignable to `assembled-context@1` so existing specs keep connecting while core
	 * migrates; the reverse is not assignable, because a rendered string has already
	 * thrown away everything the panel and the budget need.
	 * @ruling 16 §7
	 */
	allocated: defineShape({
		id: 'core:shape/allocated-context@1',
		assignableTo: ['core:shape/assembled-context@1'],
	}),
	/**
	 * The object a context template renders against: characters, personas,
	 * scenario, the prompt texts, the resolved names.
	 *
	 * Its own shape rather than `json@1` so that a plugin supplying an alternative
	 * context builder has something to publish, and so a spec that wires the wrong
	 * node into Assemble's context port fails at publish rather than rendering a
	 * template full of blanks — which reads as a broken template, and sends the
	 * user to the wrong screen.
	 */
	/**
	 * The chat's cast and prompt config, as rows — before any decision about who
	 * is shown or named. The input to the context builder, kept distinct from the
	 * built context so the two can be replaced independently.
	 */
	sessionCast: defineShape({ id: 'core:shape/session-cast@1' }),
	/**
	 * The MCP connection kind. A connection whose shape is `mcp` is a
	 * Model Context Protocol server core talks to — foreign code SP speaks
	 * JSON-RPC with, never code SP loads. The shape doubles as the connection
	 * kind, so only MCP connections are offerable on an MCP provider's
	 * connection slot.
	 * @ruling 14 §1, F17
	 */
	mcp: defineShape({ id: 'core:shape/mcp@1' }),
	templateContext: defineShape({ id: 'core:shape/template-context@1' }),
	vector: defineShape({ id: 'core:shape/vector@1' }),
	budget: defineShape({ id: 'core:shape/context-budget@1' }),
	rowIds: defineShape({ id: 'core:shape/row-ids@1' }),
	/**
	 * 🚧 The story messages a generated lore write was written from (pass 6, RULED strict in core).
	 * A port, not a parameter: the value is the rows the run READ. Assignable from `messages@1`
	 * (rows with `id`), `transcript-units@1` (units with `messageId`) and `graph-scenes@1` (scenes
	 * with `messages`) — declared on THOSE shapes' `assignableTo`. Not from `row-ids@1`: a write
	 * result is assignable to row ids, and an entry id is not a message.
	 */
	loreSources: defineShape({ id: 'core:shape/lore-sources@1' }),

	/**
	 * The output of an async block or a map. An ordered list in
	 * **declaration order**, one entry per branch — never a merged object, because
	 * merging needs a field-collision policy and every such policy is wrong for
	 * somebody. `async` and `map` produce the same shape, so one equivalence
	 * harness covers both.
	 * @ruling 01 §1, 13 §1, F26
	 */
	branchResults: defineShape({ id: 'core:shape/branch-results@1' }),

	/**
	 * What a **gate-eligible** Consumer publishes. Discriminated, because
	 * a write may in principle land as a proposal rather than a row — and a
	 * proposal id in a shared id space is indistinguishable from a real row id
	 * right up until the foreign key dangles.
	 *
	 * **Assignable to `row-ids@1`** since the 2026-09-15 rulings.
	 * It was deliberately not, and the reason was the `async` review position:
	 * a row proposed under it might never exist. That position is gone
	 * (`review.ts` — on or off, nothing between): `on` parks the run until the
	 * decision and a rejection halts it, so by the time any downstream node
	 * runs, the ids a committed result carries ARE row ids. That is what makes
	 * a create → update pair on one row inside one run legal, and it is how a
	 * pipeline owns its reply: a placeholder outlet straight after the inlet,
	 * and an `update-message` at the end that fills it.
	 * @ruling 13 §7j-b, 09-B B4, R-17
	 */
	writeResult: defineShape({
		id: 'core:shape/write-result@1',
		assignableTo: ['core:shape/row-ids@1'],
	}),
	/**
	 * A request to summarize something into a lore entry.
	 *
	 * Its own shape rather than `json@1` because it is what the summarize
	 * pipelines take as *input*, and core matches an event's payload against a
	 * pipeline's Input contract by shape. A request typed as bare json would make
	 * every pipeline compatible with every event.
	 * @ruling 11 §2
	 */
	summarizeRequest: defineShape({ id: 'core:shape/summarize-request@1' }),
	/**
	 * The ordered batch drafts phase 1 produces, before synthesis merges them.
	 *
	 * Ordered, and the order is load-bearing: the drafts are chronological
	 * slices of a conversation and synthesis reads them as a sequence. A shape
	 * that permitted reordering would turn a narrative into a pile of events.
	 */
	drafts: defineShape({ id: 'core:shape/drafts@1' }),
	/**
	 * 🚧 A scene's transcript, rendered — one **transcript unit** per message:
	 * `{ messageId, text, tokens }[]`, in reading order, from
	 * `core:task/render-transcript@1` (live scenes, 2026-10-13).
	 *
	 * Its own shape rather than `messages@1` because a unit is already TEXT —
	 * the genre's transcript template has laid the line out — and the batch
	 * cut counts it as it stands. Every unit names the message it was
	 * rendered from, so a batch can always be traced back to its rows.
	 * Not a transcript *line* of the prompt (Assemble's `sessionMessages`):
	 * a unit is what a summarizer drafts from, never what a reply is sent.
	 */
	transcriptUnits: defineShape({
		id: 'core:shape/transcript-units@1',
		assignableTo: ['core:shape/lore-sources@1'],
	}),
	/** Scenes with their messages, as the graph builder walks them. */
	graphScenes: defineShape({
		id: 'core:shape/graph-scenes@1',
		assignableTo: ['core:shape/lore-sources@1'],
	}),
	/**
	 * A proposed set of graph nodes and relationships, before a person approves it.
	 *
	 * Distinct from anything holding row ids, for the reason `write-result@1`
	 * exists: a proposal is not yet a row, and a downstream node that treated it
	 * as one would wire a foreign key to something a reviewer may still reject.
	 */
	graphProposal: defineShape({ id: 'core:shape/graph-proposal@1' }),
	/**
	 * Who speaks next, and how that was decided.
	 *
	 * Its own shape rather than `row-ids@1` because it is the swap-list
	 * membership test: a task whose `main` publishes this shape *is* a
	 * next-speaker strategy, and the dropdown is a SELECT over such rows — an
	 * extension's strategy appears beside core's by existing, the same way a
	 * chat mode does. The bundle carries `{speaker, characterId, strategy, via}`
	 * — the speaker as a participant reference beside the bare id —
	 * and each rides its own port for wiring.
	 * @ruling 19 §5, R-18 (3)
	 */
	speakerSelection: defineShape({ id: 'core:shape/speaker-selection@1' }),
	/**
	 * A participant reference: `character:<id>`,
	 * `envoy:<slug>`, `user:<id>`, or a role — see `participants.ts`.
	 *
	 * The inlet's `speaker` port and a turn strategy's carry this, so one
	 * port answers "who is speaking" for a library character and a genre's
	 * envoy alike. Not assignable to `row-ids@1` on purpose: a reference is a
	 * name, and a node that wants the bare character id keeps reading
	 * `characterId` until every reader speaks references.
	 * @ruling R-15, R-18 (3)
	 */
	participantRef: defineShape({ id: 'core:shape/participant-ref@1' }),
	/**
	 * An ordered list of participant references, no duplicates: the inlet's
	 * `recipients` — the cast members a press
	 * collected (`CollectedRecipients`). Its own id rather than `json@1` so a
	 * port that wants people is not handed any list. Consumed by
	 * `core:query/resolve-state-changes@1`'s `owners`: the Whisper's
	 * one change, made on each recipient.
	 * @ruling lair pass R3 (2026-09-28), R10
	 */
	participantRefs: defineShape({ id: 'core:shape/participant-refs@1' }),
	/**
	 * One **session change** (built 2026-09-16): the payload every
	 * built-in write's event carries — `{ event, sessionId, messageId, at,
	 * … }` plus what was lost or replaced (`lost` on a delete, `previous` on
	 * an edit or a swipe). The next reply's inlet publishes the changes since
	 * the last one as a list on its `sessionChanges` port, so a pipeline knows the
	 * history it sees has moved. See `SessionChangePayload` in events.ts.
	 *
	 * Its own id rather than `json@1`, for the reason `summarize-request@1`
	 * gives: `pipeline_event_registry.payload_shape` names it, and an event
	 * whose payload was bare json would match every inlet.
	 * @ruling R-15
	 */
	sessionChange: defineShape({ id: 'core:shape/session-change@1' }),
	/**
	 * A **form addressed** to a participant the AI portrays: the payload of
	 * `core:event/form-addressed@1` — `{ sessionId,
	 * messageId, blockId, action, addressee }` (`FormAddressedPayload`,
	 * events.ts) — and what `core:inlet/form-addressed@1` publishes, port by
	 * port, with the block itself beside them. Its own id for the reason
	 * `session-change@1` has: the registry's `payload_shape` names it.
	 * @ruling R-15 *Forms*, 30 §U5d
	 */
	formAddressed: defineShape({ id: 'core:shape/form-addressed@1' }),
	/**
	 * 🚧 A **message offered**: the payload of
	 * `core:event/message-offered@1` — a person wrote a message and asked for
	 * it to be saved (`MessageOfferedPayload`, events.ts) — and what
	 * `core:inlet/message-offered@1` publishes, port by port. Its own id for
	 * the reason `session-change@1` has: the registry's `payload_shape` names
	 * it.
	 * @ruling owner 2026-10-15 (a person's message is saved through the pipeline)
	 */
	messageOffered: defineShape({ id: 'core:shape/message-offered@1' }),
	/**
	 * 🚧 **Message settled** (speech follow-ups A1): the payload of
	 * `core:event/message-settled@1` (`MessageSettledPayload`, events.ts).
	 */
	messageSettled: defineShape({ id: 'core:shape/message-settled@1' }),
	/**
	 * 🚧 A **deletion asked**: the payload of
	 * `core:event/message-deletion-asked@1` — a person asked for a message to
	 * be deleted (`DeletionAskedPayload`, events.ts) — and what
	 * `core:inlet/message-deletion-asked@1` publishes, whole on `main` and
	 * port by port beside it. Its own id for the reason `session-change@1`
	 * has, and a wire as well: `core:outlet/delete-message@1.asked` takes it
	 * whole, so the message a deletion pipeline deletes is the one the event
	 * carried.
	 * @ruling owner 2026-10-23 (deletion requires a pipeline, so the genre manages it)
	 */
	deletionAsked: defineShape({ id: 'core:shape/deletion-asked@1' }),
	/**
	 * A **cast change**: the payload of
	 * `core:event/cast-changed@1` — `{ event, sessionId, at, cause, ref,
	 * change, value }` (`CastChangePayload`, events.ts). A seated
	 * participant was switched on or off, or its `position` or portrayal moved;
	 * a seat added or removed is `member-added` / `member-removed`, not
	 * this. Its own id for the reason `session-change@1` has.
	 * @ruling PLAN-turn-order §4.1
	 */
	castChange: defineShape({ id: 'core:shape/cast-change@1' }),
	/**
	 * **Annex changed**: the payload of
	 * `core:event/annex-changed@1` — `{ event, sessionId, at, cause, owner }`
	 * (`AnnexChangePayload`, events.ts). Names whose entry moved, never the
	 * value.
	 * @ruling PLAN-turn-order §4.14, R30
	 */
	annexChange: defineShape({ id: 'core:shape/annex-change@1' }),
	/**
	 * 🚧 **Lorebook annex changed** (M0, SHAPES L9): the payload of
	 * `core:event/lorebook-annex-changed@1` — `{ event, lorebookId, at,
	 * cause, owner, keys }` (`LorebookAnnexChangePayload`, events.ts). Names
	 * whose document moved and which keys, never the value.
	 */
	lorebookAnnexChange: defineShape({ id: 'core:shape/lorebook-annex-change@1' }),
	/**
	 * 🚧 **Ruleset converted** (M0, SHAPES L4): the payload of
	 * `core:event/ruleset-converted@1` — `{ event, sessionId, at, cause,
	 * rulesetId, from, to, slots }` (`RulesetConversionPayload`, events.ts).
	 */
	rulesetConversion: defineShape({ id: 'core:shape/ruleset-conversion@1' }),
	/** What a listener receives for an event a pipeline recorded: the envelope, the author's payload inside. */
	recordedEvent: defineShape({ id: 'core:shape/recorded-event@1' }),
	/**
	 * **Turn order changed**: the payload of
	 * `core:event/turn-order-changed@1` — `{ event, sessionId, at, cause,
	 * runId, turnOrder }` (`TurnOrderChangedPayload`, events.ts), the
	 * document as `core:outlet/set-turn-order@1` wrote it. Core-internal:
	 * the auto-advance listener and the `sessions:turnOrder` push read it;
	 * a genre may not bind a spec to it.
	 * @ruling §4.1
	 */
	turnOrderChanged: defineShape({ id: 'core:shape/turn-order-changed@1' }),
	/**
	 * 🚧 A **turn order asked**: the payload of
	 * `core:event/turn-order-asked@1` — `{ sessionId, at, asked, cause }`
	 * (`TurnOrderAskedPayload`, events.ts). `asked` is the id of the event
	 * that raised the ask, `cause` that event's cause. Its own id for the
	 * reason `session-change@1` has.
	 * @ruling programme 2.3, TC2 (owner 2026-11-18)
	 */
	turnOrderAsked: defineShape({ id: 'core:shape/turn-order-asked@1' }),
	/**
	 * The session's **turn order** as state: `TurnOrderV1` —
	 * `{ v, order, candidates, basedOnAt, computedAt, runId, event,
	 * strategy }`, stored by the host under annex owner `core` and written by
	 * `core:outlet/set-turn-order@1` alone. Not the entries alone and not
	 * the candidates alone: the whole answer, with what it answered.
	 * @ruling §4.2
	 */
	turnOrder: defineShape({ id: 'core:shape/turn-order@1' }),
	/**
	 * **Turn candidates**: `TurnCandidateV1[]` — the participants the
	 * pool admitted this run, in pool order. What `core:task/turn-pool@1`
	 * publishes, an orderer rewrites, and a strategy reads. Open objects:
	 * an orderer or a plugin may add keys and core passes them through.
	 * @ruling §4.2
	 */
	turnCandidates: defineShape({ id: 'core:shape/turn-candidates@1' }),
	/**
	 * **Turn entries**: `TurnEntryV1[]` — prepared turns, each
	 * `{ ref, channel?, subject?, via }`. What a strategy publishes on
	 * `main` and `order`; the shape-based swap list keys a strategy on it,
	 * as it keyed one on `speaker-selection@1` before (that shape stays
	 * until the strategies are re-ported).
	 * @ruling §4.2
	 */
	turnEntries: defineShape({ id: 'core:shape/turn-entries@1' }),
	/**
	 * **Sprite choices**: what a line's speaker can show
	 * — `{ castMemberId, characterId, set, defaultSet, labels, last, recent, decidedBy }`.
	 * 🚧 `castMemberId` (the speaker's cast member) is the identity; the card
	 * the art comes from **cascades**: the member's own sprite sets per its
	 * configuration, else the card active on the timeline (the dated card at
	 * the reading). ⏳ `characterId` (removed in S5) is that card, null when
	 * the member's own sets draw.
	 * `set` is the sprite set in force for the line (a session override, the
	 * cast member's amendment, or the card's default — `decidedBy` says
	 * which); `labels` are that set's sprite labels with an image; `last` is
	 * the speaker's previous shown sprite, for stickiness. What
	 * `core:oracle/pick-sprite@1` publishes beside its pick, for the receipt.
	 * @ruling DESIGN-sprites §5.2
	 */
	spriteChoices: defineShape({ id: 'core:shape/sprite-choices@1' }),
	/**
	 * **A sprite pick**: `{ set, label, score?, runnerUp?, held? } | null` — the
	 * sprite a picker chose for a line, or null for none. What the sprite
	 * picker publishes on `main` and `core:outlet/show-sprite@1` records.
	 */
	spritePick: defineShape({
		id: 'core:shape/sprite-pick@1',
		// 🚧 Speech (S3, 2026-10-28): a pick carries `label`, which is all an
		// inflection port reads — so the sprite a line was given wires straight
		// into `cue-lines@1` as the line's inflection. Null (no pick) is no inflection.
		assignableTo: ['core:shape/inflection@1'],
	}),
	/**
	 * The **settings document**: `SessionSettingsV1` — every
	 * setting a person can see in session settings, resolved once per run
	 * with the cascade applied (session > genre > core), and handed to the
	 * inlet as `session`. A spec reads `$.input.session.fields.tone` and
	 * never learns which table it came from.
	 * @ruling §4.12
	 */
	sessionSettings: defineShape({ id: 'core:shape/session-settings@1' }),
	/**
	 * A reference to stored media of any kind — the general port type.
	 *
	 * `image@1` and `audio@1` stay, and are assignable **to** this, so every
	 * spec wired to them keeps connecting while the general ports arrive. The
	 * reverse is not assignable: a port that accepts any media cannot be handed
	 * to one that has declared it only understands images. Same rule, and the
	 * same reason, as `allocated-context` → `assembled-context`.
	 */
	media: defineShape({ id: 'core:shape/media-ref@1' }),
	/** An ordered list of media references — what a multimodal request carries
	 *  as its attachments. */
	mediaList: defineShape({ id: 'core:shape/media-refs@1' }),
	/**
	 * 🚧 **An image series**: `ImageSeriesItemV1[]` (media.ts) — the pictures
	 * one image step is asked for, each `{ key, vars }`. The prompt rows
	 * render once per item with `vars` in scope; every media item the step
	 * returns carries the `key` of the item it was drawn for. A spec says
	 * WHAT pictures it wants; how many calls that costs is the host's packing,
	 * never the spec's. Absent on the port = one item, key `"1"`.
	 * @ruling DESIGN-image-generation §4.7
	 */
	imageSeries: defineShape({ id: 'core:shape/image-series@1' }),
	/**
	 * 🚧 **A transcript's attachments, by message**:
	 * `Record<messageId, HistoryAttachmentV1[]>` (media.ts) — each
	 * message's `core:image` / `core:file` parts, in part order. What
	 * `core:query/history-attachments@1` publishes and
	 * `core:task/place-attachments@1` reads, so each line's files travel with
	 * that line's own turn rather than with the request as a whole.
	 * @ruling PLAN-composer-attachments §3.5
	 */
	mediaByMessage: defineShape({ id: 'core:shape/media-by-message@1' }),
	/**
	 * A reply's **folded sections**: `FoldedSectionV1[]`
	 * (widgets.ts) — each `{ kind, label, content }` or `{ kind, label, items }`,
	 * shown collapsed beside the body and never read into the prompt. What the
	 * message outlets' `sections` in-port takes.
	 * @ruling B4, D5 (2026-09-27)
	 */
	foldedSections: defineShape({ id: 'core:shape/folded-sections@1' }),
	audio: defineShape({
		id: 'core:shape/audio@1',
		assignableTo: ['core:shape/media-ref@1'],
	}),
	image: defineShape({
		id: 'core:shape/image@1',
		assignableTo: ['core:shape/media-ref@1'],
	}),
	json: defineShape({ id: 'core:shape/json@1' }),
	/**
	 * What a ranker judged: one `RankingDecisionV1`
	 * per candidate. A node whose out-port carries this shape is RECORDED by
	 * the host — core's rankers and a plugin's alike — into the ranking store.
	 * It carries `S`'s own tag.
	 * @ruling PLAN-sdk-1.0 §3.9, R64, L1, PLAN-sdk-1.0 §4 ✓
	 */
	decisions: defineShape({ id: 'core:shape/decisions@1' }),

	// connection / sampling kinds — the same ids, which is the point (F17)
	/**
	 * A model reply as an ordered list of typed parts (text, reasoning, media,
	 * tool calls) rather than a string — see `OutputPart` in media.ts for why
	 * that is now the honest shape of a completion.
	 *
	 * Assignable **to** `text-stream@1`, so a provider may start emitting parts
	 * without breaking a single spec wired to its text output: the degrade
	 * concatenates the prose and drops the rest. Not assignable in reverse,
	 * because by then the ordering and the media are gone — the same
	 * richer-to-poorer rule the allocated/assembled pair established.
	 */
	partStream: defineShape({
		id: 'core:shape/part-stream@1',
		assignableTo: ['core:shape/text-stream@1'],
		streaming: true,
	}),

	textGen: defineShape({ id: 'core:shape/text-gen@1' }),
	/**
	 * Vector embedding — the connection kind, and deliberately **not** a
	 * sampling vocabulary (yet).
	 *
	 * It is absent from `SAMPLING_SCHEMAS` on purpose, and the reason is
	 * structural rather than unfinished work: every parameter an embedding call
	 * would take — input truncation, pooling, normalisation, output dimensions,
	 * the asymmetric query/passage prefixes E5/BGE/GTE want — changes what a
	 * *stored* vector means, and nothing records which setting produced the
	 * vectors already in the table. A text sampler affects one reply; an
	 * embedding parameter silently re-defines a whole persistent index against
	 * rows that will never be recomputed. That is the same re-index story the
	 * prefixes are held back for, so none of them ship until it is decided.
	 *
	 * What is left after removing those is either not per-invocation at all
	 * (model identity, transport, residency TTL — those belong to the
	 * connection) or has no consumer (nothing chunks a batch). An empty
	 * vocabulary is worse than no vocabulary here: `isKnownSamplingShape` in
	 * core admits any shape this record has a key for, so registering `{}`
	 * would let the write path accept a config that exists, looks saved, and
	 * can never send anything — the exact state that guard was written to
	 * refuse.
	 */
	embeddings: defineShape({ id: 'core:shape/embeddings@1' }),
	/**
	 * Named-entity recognition — the connection kind for a mention detector.
	 *
	 * Declared ahead of its adapter so the model side has a stable noun to
	 * name; core's extractor is dictionary-based and model-free today
	 * (`core:extract/entities-heuristic@1`), and takes no parameters at all
	 * beyond the text and the gazetteer.
	 *
	 * Like `embeddings`, and for the same two reasons, it has no entry in
	 * `SAMPLING_SCHEMAS`: its one real knob (how much of a passage the
	 * extractor is handed) is part of the annotation freshness triple, and an
	 * empty vocabulary would defeat core's do-nothing-config guard.
	 */
	ner: defineShape({ id: 'core:shape/ner@1' }),
	tts: defineShape({ id: 'core:shape/tts@1' }),
	/**
	 * 🚧 Transcription — the connection kind for a model that HEARS: audio in,
	 * the words it says out (`audio->text`, O9). Like `embeddings` and `ner`
	 * it has no entry in `SAMPLING_SCHEMAS`: what a transcription takes (the
	 * language, a vocabulary hint) is the step's own, not a sampling config's.
	 * ⚠ Not `tts` — that one SPEAKS.
	 * @ruling O9
	 */
	transcription: defineShape({ id: 'core:shape/transcription@1' }),
	imageGen: defineShape({ id: 'core:shape/image-gen@1' }),
	// ── 🚧 Speech (PLAN-speech-build S3, 2026-10-28; types in speech.ts) ──
	/** 🚧 **An inflection**: `Inflection` — `{ label, intensity?, events? }`, how a line is spoken. */
	inflection: defineShape({ id: 'core:shape/inflection@1' }),
	/** 🚧 **A spoken line's script**: `Cue[]` — what `core:task/cue-lines@1` publishes and `core:oracle/speak@1` reads. */
	cues: defineShape({ id: 'core:shape/cues@1' }),
	/** 🚧 **A cue map**: `CueMap` — where each cue sits in the spoken audio. */
	cueMap: defineShape({ id: 'core:shape/cue-map@1' }),
	/** 🚧 **What spoke**: `SpokenAs` — voice, model, applied, ignored. */
	spokenAs: defineShape({ id: 'core:shape/spoken-as@1' }),
	/**
	 * 🚧 **Spoken metadata**: `SpokenMeta` — the record a spoken line keeps per
	 * swipe (seam S6). What `speak@1` publishes on `meta` and `attach-audio@1` records.
	 */
	spokenMeta: defineShape({ id: 'core:shape/spoken-meta@1' }),
} as const
