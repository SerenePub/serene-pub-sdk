/**
 * Core's **outlet** node definitions — writes, attaches, emits: where a run leaves
 * into the world.
 *
 * One file per node kind, with the helpers only that kind uses; `index.ts`
 * re-exports them all.
 */

import { S } from '@serene-pub/sdk'
import { describeOutletDefinition, pin } from '@serene-pub/sdk'
import type { WriteResult } from '@serene-pub/sdk'

/**
 * An author defaulting review ON for their own consumer — and unable to forbid it.
 *
 * Bound 2026-09-17: the host's commit for it existed and no
 * binding reached it. `target` is the row the part lands on — the same port
 * `update-message` takes, fed from an earlier write in the document (the reply's
 * placeholder) or from the inlet's `messageId`. An update whose target is
 * an earlier write is the same row, so placing this after `create-message` is
 * one live row, not two. The host reads the id off `target`, or off the
 * media reference's own `messageId` where a caller outside the graph set one.
 * @experimental
 */
export const attachImage = pin(
	describeOutletDefinition({
		id: 'core:outlet/attach-image@1',
		effects: 'write',
		/** The image is a reference to an asset this run rendered; nothing to retype. */
		review: { fields: [] },
		timeoutMs: 5000,
		reviewDefault: 'on',
		causesEvent: 'core:event/message-updated@1',
		ports: { in: { target: S.rowIds, image: S.image }, out: { main: S.writeResult } },
	}),
)

/**
 * The create pipeline's write: seed the collected greetings as
 * the session's first messages — one assistant message per entry, the full
 * list as its swipe history, redirected to the genre's declared greeting
 * channel when that is not `main`.
 * @experimental
 */
export const seedGreetings = pin(
	describeOutletDefinition({
		id: 'core:outlet/seed-greetings@1',
		effects: 'write',
		/** The greetings are the cards' own text and the channel the genre's: approve or refuse. */
		review: { fields: [] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-created@1',
		ports: {
			in: {
				greetings: S.json,
				/**
				 * The channel the greetings land on — the genre's
				 * declared greeting channel, written by the create specs as a
				 * literal (`createChat.ts`, `adventure.ts`). Absent is `main`.
				 * Declared 2026-09-16: the host read it off the
				 * payload while no declaration supplied it.
				 */
				channel: S.text,
			},
			out: { main: S.writeResult, messageIds: S.writeResult },
		},
	}),
)

/**
 * Write a message — complete, or as the run's **placeholder**.
 *
 * A pipeline that wants a message creates it itself. The reply specs put this
 * node straight after the inlet with `generating: true`: the row it inserts is
 * empty and generating, it is the run's live row (`liveRow` — an oracle's
 * stream lands in it, and Stop finalises it), and the spec's last node is an
 * `update-message` that fills it. That create → update pair on one row inside
 * one run is the run's **one live row**. Without `generating` (or a
 * claimed `row`) the message is complete, and an ordinary write — a pipeline
 * may write as many as it likes, just never a second on the live row's
 * channel. `message-created` fires on the create, which is now genuinely the
 * moment the row exists.
 *
 * `reviewDefault: 'off'` — review of a reply, when an admin enables it, lands
 * on the *update* of the primary row and never on this create by default:
 * a placeholder is a write, and an admin who gates this node gets
 * a run that shows nothing until approved, which is honest and rarely wanted.
 * Turning it on is still the admin's to do.
 * @public
 */
export const createMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/create-message@1',
		effects: 'write',
		/** The text may be reviewed; who speaks, which row and which channel are the run's identity. */
		review: { fields: ['text'] },
		reviewDefault: 'off',
		liveRow: true,
		timeoutMs: 5000,
		causesEvent: 'core:event/message-created@1',
		slots: {
			/**
			 * The write hook: one chain rewrites the final output, the
			 * other decides where a streamed reply stops. Stop is a verdict —
			 * min-reduction across every attached script, and the connection's
			 * own guards join the same union at dispatch, which is why
			 * order never needs ruling. `speakerName` and `castNames` are
			 * extras: readable, never writable, by construction.
			 */
			scripts: {
				kind: 'scripts',
				accepts: ['core:script:text/transform@1', 'core:script:text/stop@1'],
				port: 'text',
				phase: 'before',
				extras: ['speakerName', 'castNames'],
				description:
					'Scripts over the reply as it is saved — clean up the text, or stop a streaming reply early.',
			},
		},
		ports: {
			in: {
				text: S.text,
				/**
				 * Media to post WITH the message, as references.
				 *
				 * Posting an image as a NEW message is one write, not a create
				 * followed by an `attach-image`: the answer is the same one
				 * streaming got — one node with a settled output, not two nodes
				 * and a hope. The write that creates the message is the write
				 * that attaches its images.
				 */
				media: S.mediaList,
				/**
				 * Who is speaking, as a cast row — the inlet's `characterId`.
				 * Null or absent means nobody in particular: narration, or a
				 * message no character voices.
				 */
				characterId: S.rowIds,
				/**
				 * The participant voicing this message when they are **not** a
				 * cast row — the side-character fact `{ name, characterId, known }`
				 * off `side-character-turn@1`'s `sideCharacter` port. Stored
				 * beside the message under `metadata.sideCharacter` (was
				 * `metadata.speaker` until 2026-09-16 — that key is the
				 * participant reference now, on the row as on the inlet),
				 * where the run and the receipt read it from; it never writes a
				 * cast row and never enters the rotation.
				 *
				 * Was `speaker` until 2026-09-16 — the inlet's port of that
				 * name is a participant reference now.
				 */
				sideCharacter: S.json,
				/**
				 * Who is speaking, as a **participant reference**
				 * (2026-09-16) — `character:<id>` or `envoy:<slug>`, the
				 * inlet's `speaker`. Stored beside the message as
				 * `metadata.speaker`; it is the only identity an envoy's turn
				 * carries, since an envoy has no row for `characterId` to name.
				 * Optional: a spec that wires only `characterId` writes the row
				 * it always wrote.
				 */
				speaker: S.participantRef,
				/**
				 * Create the row as a **placeholder**: empty, generating, and the
				 * run's live row — filled by a later `update-message`, or
				 * finalised by core if the run stops first.
				 *
				 * A port, not a parameter, and the call site is what decides:
				 * the reply specs write `generating: true` as a literal into the
				 * node's config, in the same map as `text`, and `resolveInput`
				 * passes it through untouched — so the binding reads it exactly
				 * the way it reads a port (see `summarize-batch`'s `loreType`
				 * for the same reasoning at length). A `params` field would put
				 * a structural fact of the document in the panel as a knob.
				 */
				generating: S.json,
				/**
				 * The message is **narration** — not a character's turn. Shown
				 * under the narrator's name, never counted by the rotation. A
				 * literal, on the same terms as `generating`. The name is the
				 * session's narrator name, or the `speaker`'s where one was
				 * named; the host resolves it at the write, which is where the
				 * row is.
				 */
				narration: S.json,
				/**
				 * Instructions this message was asked for — a narrator's focus
				 * note. Stored beside the message and shown with it; never its
				 * text. Wired from the inlet's `text` on the narrate specs, which
				 * is what a narrator turn's triggering text is.
				 */
				instructions: S.text,
				/**
				 * The channel the row lands on. Absent is `main`, so a
				 * pipeline that has never heard of channels writes where it
				 * always did; a channel the session's genre never declared is
				 * refused at the write. Declared 2026-09-16 for
				 * the same reason `seed-greetings` declares its own.
				 */
				channel: S.text,
				/**
				 * An existing message row to take as the placeholder instead of
				 * inserting one — the inlet's `messageId` on a regenerate, swipe
				 * or extend. The row is reset to generating and becomes the
				 * run's live row; its text and swipe history stay as the verb
				 * left them. Absent on a fresh turn, which inserts.
				 */
				row: S.rowIds,
				/**
				 * Message **blocks** to post with the row
				 * (2026-09-17): a list of `MessageBlock` — text,
				 * tables, meters, and the two interactive kinds, `choices` and
				 * `form`, which are **forms** when they carry an `addressee`.
				 * The host validates the tree (`checkMessageBlocks`), refuses
				 * a block naming a function this spec declares no action for
				 * or one whose action is `world` (the effects line), stamps
				 * each form with the writing spec's action identity and an
				 * id, stores them as a `core:blocks` part, and — for a form
				 * whose addressee the run's pinned portrayals say the AI
				 * portrays — records `core:event/form-addressed@1` for the
				 * genre's answer pipeline once this run's receipt is saved.
				 * Absent on nearly every message.
				 */
				blocks: S.json,
				/**
				 * **Folded sections** to show collapsed beside the text — a
				 * narrator's Plan, a step's notes (`FoldedSectionV1[]`: each
				 * `{ kind, label, content }` or `{ kind, label, items }`; at
				 * most `MAX_FOLDED_SECTIONS`). Stored with the row as
				 * `core:section` parts above the body; never the text, and
				 * never read into the prompt transcript. A malformed section
				 * is refused by position. Absent on nearly every message.
				 */
				sections: S.foldedSections,
				/**
				 * 🚧 The **turn plan** this row carries (Lair character turns,
				 * owner ruling 2026-09-30): `{ plan, locationPassage? }`, where
				 * `plan` is a planner's document whose `speakers` (side-character
				 * facts — `{ name, intent }` or `{ characterId }`) name who takes
				 * a **character turn** next, in order, and `locationPassage` is
				 * prose that describes the room they are heading into. The host
				 * resolves each speaker to a seated cast member and stores the
				 * whole as `metadata.turnPlan` (`{ turns, plan, locationPassage? }`,
				 * `turns` the participant references in order). A turn-order
				 * strategy reads the **standing plan** off the history and
				 * prepares one entry per turn not yet taken (`via: 'plan'`); each
				 * character turn reads it back through `core:query/turn-plan@1`.
				 * Absent, or with no `plan`, the row plans nothing — which is
				 * every row but a planner's.
				 */
				turnPlan: S.json,
				/**
				 * 🚧 A folio line's **kind** (2026-10-17): one word stored as
				 * `metadata.kind` — the Dungeon Crawler's journal writes `did`
				 * · `found` · `met` · `changed` · `time` · `lead` — which a
				 * Messages copy filters on (`rowKinds`) and groups under. A
				 * literal in the node's config or a wired port; absent writes
				 * no kind, and a row with none always shows.
				 */
				kind: S.text,
				/**
				 * 🚧 `'user'`: the row is a **person's own message** — the run
				 * owner's, through `speaker` (`character:<id>` their persona,
				 * `player-seat:<id>` their card-less seat, `user:<id>` or
				 * nothing for themselves). A literal, on `generating`'s terms;
				 * absent is a reply. The host writes a person's row only for the
				 * run's own person on a root run, refuses a persona or seat that
				 * is not theirs, and fires the row's `message-completed` under
				 * the person's cause, so turn order and auto-advance answer it
				 * as a send. `core:spec/save-message` sets it.
				 * @ruling owner 2026-10-15
				 */
				role: S.json,
				/**
				 * 🚧 The person's ready **tray items** to post as the row's
				 * attachments (`core:image` / `core:file` parts), in one
				 * transaction with the row — or the write is refused whole and
				 * the tray stays. Only on a person's row (`role: 'user'`).
				 */
				trayItems: S.json,
				/**
				 * 🚧 `true`: the row is a **table line** — the table's own
				 * line, said in no voice (a Dungeon Crawler roll line,
				 * 2026-10-15). A literal, on `generating`'s terms. Stored as
				 * `metadata.tableLine`; the log draws it without a speaker's
				 * face or name, and a history read that asks for no table lines
				 * (`session-history@1`'s `tableLines: false`) leaves it out, so
				 * a model never takes it for its own speech and imitates it.
				 */
				tableLine: S.json,
			},
			out: { main: S.writeResult, messageId: S.writeResult },
		},
	}),
)

/**
 * Update an existing message — finish a placeholder, or edit a settled row.
 *
 * `target` takes `row-ids@1`, and a `write-result@1` from earlier in the same
 * run is assignable to it: the reply specs wire `$.placeholder.messageId`
 * here, which is the create → update pair that makes the pipeline own its row.
 * The other case is unchanged — the id comes from outside the run because the
 * user clicked a message, so it is on the inlet.
 *
 * Which of the two this is, the row decides: a target still **generating** — a
 * placeholder this run created — is finished (the text lands, the generating
 * state ends, the reasoning trace and the swipe slot are written); a settled
 * target is edited and marked so. That is the row's own state, not a flag a
 * spec could get wrong.
 *
 * Where review lands on a reply: when an admin turns review on
 * for a reply's message writes, it is THIS node that parks — the placeholder
 * ships `reviewDefault: 'off'` and declares no default here either, so nothing
 * gates by default and a reviewer who asks for one sees the content, not an
 * empty row. The executor's own rule (`resolvePosition`) is "the setting, else
 * the author's default, else off", and this node leaves the default unset.
 * @experimental
 */
export const updateMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/update-message@1',
		effects: 'write',
		/** The text may be reviewed; the row may not, nor the reasoning trace. */
		review: { fields: ['text'] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-updated@1',
		slots: {
			/** The same write hook as `create-message` — see it for the terms. */
			scripts: {
				kind: 'scripts',
				accepts: ['core:script:text/transform@1', 'core:script:text/stop@1'],
				port: 'text',
				phase: 'before',
				extras: ['speakerName', 'castNames'],
				description:
					'Scripts over the reply as it is saved — clean up the text, or stop a streaming reply early.',
			},
		},
		ports: {
			in: {
				target: S.rowIds,
				text: S.text,
				/**
				 * The reasoning trace the oracle separated from its text, when
				 * the model produced one. Stored beside the message as the
				 * reasoning fold reads it; absent means none. Shown folded,
				 * and never re-sent to the model: the prompt transcript reads
				 * a row's text alone (decided 2026-09-27).
				 */
				reasoning: S.text,
				/**
				 * Blocks to append to the row — the same list, the same
				 * checks and the same stamping as `create-message`'s
				 * `blocks`; appended as a `core:blocks` part after the text
				 * lands, so a reply can end with a question put to the cast.
				 */
				blocks: S.json,
				/**
				 * **Folded sections** for the reply — the same list and the
				 * same checks as `create-message`'s `sections`. Finishing a
				 * reply, they are the shown alternative's sections, whole: a
				 * regenerate replaces what the slot held, and a finish with
				 * none clears it, while every other alternative keeps its own.
				 * Editing a settled row, they replace the shown alternative's
				 * only when given. Like `reasoning`, never re-sent to the model.
				 */
				sections: S.foldedSections,
				/**
				 * 🚧 The reply's PARTS, in order (O5, 2026-10-21; additive) —
				 * `generate-text@1`'s `parts`. Every media part (a spoken
				 * reply's audio, a drawn image) lands on the row as a message
				 * part in the order the model gave it, after the text. Text and
				 * reasoning parts are not written from here: `text` and
				 * `reasoning` carry them.
				 */
				parts: S.partStream,
			},
			out: { main: S.writeResult, messageId: S.writeResult },
		},
	}),
)

// ── The built-in writes (R-15, ruled 2026-09-15, built 2026-09-16) ──────────
//
// *Anything that alters message state is a built-in*: core implements the
// write and it always emits an event carrying what changed and what was lost.
// Each of the five below is the write half of one message verb, run as its
// own one-node spec (`core:spec/builtin-*`) so it is receipted, gate-eligible
// (`reviewDefault: 'off'` — an admin may turn review on for a delete) and
// recorded in the session's changes for the next reply's inlet. The venue's
// handler makes the permission checks — that is the `item` audience rule,
// evaluated where the person is — and hands the request to the spec; the
// host's commit re-runs the same rule against the run's actor before it
// writes (U5b review C1), so a payload re-aimed between the two — at a review
// gate, by a spec that is not the built-in's own — is refused where the write
// happens. Each declares `review.fields`: what a reviewer may edit, and the
// row's identity is never among them.
//
// **Stop, branch and edit are floors**; delete, hide and swipe are built-ins a
// genre may switch off (`SessionShape.messageVerbs`). Stop has no outlet: it is
// the run-level guarantee (R-17) and emits `message-stopped` from the
// finalisation. Regenerate, extend and a swipe's fresh alternative are
// `update-message` with a `verb` — content the genre's pipeline produced,
// written by the outlet the reply already ends in.

/**
 * Delete a message. Publishes `lost` — the content, role, speaker, channel
 * and metadata the row held — beside the write result, so a listener (a
 * plugin cleaning its rows, the next reply's inlet) knows what went.
 *
 * 🚧 **The deletion outlet** (RF fix 5, owner ruling 2026-10-23: deletion
 * requires a pipeline, so the genre manages it). Placed by the built-in's
 * own spec (⏳ retired as a person's verb), which names its row on `target`,
 * and by a **deletion pipeline** — a document entered through
 * `core:inlet/message-deletion-asked@1`, the only other place it may stand
 * (`deletionPipelinePlaces`) — which hands it the deletion the event carried
 * on `asked`, wired from the inlet's `main`
 * (`C.deleteMessage.v1({ asked: $.input.main })`), and deletes that message
 * and no other. One transaction: the row goes and everything the message
 * changed goes with it by the one retraction rule (RF fix 4) — and `taken`
 * says what that was.
 * @experimental
 */
export const deleteMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/delete-message@1',
		effects: 'write',
		reviewDefault: 'off',
		// Nothing to edit at the gate: approve the delete or refuse it. The
		// row it is about was judged by the handler (the item rule) before
		// the run began, and a reviewer retyping `target` would re-aim the
		// write at a row nobody judged (U5b review C1).
		review: { fields: [] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-deleted@1',
		ports: {
			in: {
				/** The row to delete — the built-in's own spec's port. */
				target: S.rowIds,
				/**
				 * 🚧 The deletion a person asked for, whole (RF fix 5): a
				 * deletion pipeline's port, wired from
				 * `core:inlet/message-deletion-asked@1.main` and nothing else
				 * (`validate()`). The message deleted is the one it names.
				 */
				asked: S.deletionAsked,
			},
			out: {
				main: S.writeResult,
				messageId: S.writeResult,
				lost: S.json,
				/**
				 * 🚧 What went with it (RF fix 5): the one retraction rule's
				 * count of what the message changed and was taken back —
				 * values, configurations, proposals, zone snapshots, lore
				 * writes by what became of each, the notes' entries, and
				 * whether the clock moved back.
				 */
				taken: S.json,
			},
		},
	}),
)

/**
 * Write the session's turn order — the ONE
 * write path for `sessions.metadata.turnOrder`, and the only outlet that
 * writes `metadata` at all.
 *
 * Before writing it drops what cannot be fired, each with a receipt note:
 * an entry whose `ref` is not among `candidates` (a script or a plugin
 * strategy cannot seat somebody the pool did not admit), and an entry on a
 * channel the session does not have. Then `writeTurnOrder`, which refuses
 * an order answering an older event than the one already stored and says
 * `stale` on the receipt rather than failing.
 *
 * `causesEvent` is how `turn-order-changed` reaches the auto-advance
 * listener and the `sessions:turnOrder` push; the `cause` wired in here is
 * the one that rides along, so the listener can tell a person's send from a
 * migration's backfill.
 * @experimental
 */
export const setTurnOrder = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-turn-order@1',
		i18n: { name: { en: 'Set turn order' } },
		effects: 'write',
		reviewDefault: 'off',
		// Nothing a reviewer could usefully retype: the order is computed
		// from the rows, and a hand-edited entry would name a participant
		// nobody pooled. Approve the recompute or refuse it.
		review: { fields: [] },
		timeoutMs: 2000,
		causesEvent: 'core:event/turn-order-changed@1',
		ports: {
			in: {
				order: S.turnEntries,
				candidates: S.turnCandidates,
				/** The instant the answered event happened — the staleness key. */
				basedOnAt: S.json,
				/** The event id this order answers. */
				event: S.text,
				/** The inlet's cause, carried into `turn-order-changed`. */
				cause: S.json,
			},
			out: {
				main: S.writeResult,
				/** The document as written, or the stored one when this was stale. */
				turnOrder: S.turnOrder,
			},
		},
	}),
)

/**
 * Write one owner's document into the session's annex.
 *
 * Merged into what is there by default — a spec that keeps one key does not
 * have to carry the rest — and written under
 * `pg_advisory_xact_lock(hashtext('annex'), sessionId)` through `jsonb_set`,
 * so two specs writing two owners' documents at once cannot lose each
 * other's. Causes `core:event/annex-changed@1` (a later
 * ruling, reversing the original "no causesEvent"): a package's state is the annex, and a
 * genre that wants its turn order to answer that state binds the event in
 * the open, where the event map draws it — not through a back door.
 *
 * 🚧 Every write that moves the document moves the owner's **annex document
 * version** (a count, 0 before the first): `base` makes the write a
 * compare-and-set on it, so a run that read the document before another run
 * wrote it is refused rather than overwriting that run's write.
 * @experimental
 */
export const setSessionAnnex = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-session-annex@1',
		i18n: { name: { en: 'Set session annex' } },
		effects: 'write',
		/**
		 * "My state changed" as an event any genre may listen for. The host
		 * emits it only when the merged value differs from the stored one. A
		 * package that wants its own named happening declares an event and
		 * records it with `record-event`.
		 */
		causesEvent: 'core:event/annex-changed@1',
		/**
		 * Who may see a value is the owner's **annex declaration**'s to say —
		 * each key's `annexField({ see })` — and the audience stored with a
		 * value is the declaration's. The step may write only keys its owner
		 * declares.
		 */
		reviewDefault: 'off',
		review: { fields: ['value'] },
		timeoutMs: 2000,
		slots: {
			params: {
				kind: 'parameters',
				facet: 'behavior',
				schema: {
					owner: {
						type: 'string',
						default: '',
						label: { en: 'Owner' },
						description: {
							en: "Whose document to write. Blank means this pipeline's own.",
						},
					},
					merge: {
						type: 'boolean',
						default: true,
						label: { en: 'Merge' },
						description: {
							en: 'Keep the keys already there and write over the ones given. Off replaces the whole document.',
						},
					},
					sharedAnnex: {
						type: 'boolean',
						default: false,
						label: { en: 'Write another owner' },
						description: {
							en: "Allow writing a document this pipeline does not own. Off refuses, with a note on the receipt.",
						},
					},
				},
			},
		},
		ports: {
			in: {
				value: S.json,
				/**
				 * 🚧 Compare-and-set (M2a a8): the owner's **annex document
				 * version** this run read — `session-annex`'s `version`. When the
				 * stored version is another, nothing is written: the write result
				 * says `stale: true` (`written: false`, with a receipt note), and
				 * `annex` and `version` carry the document as it stands now, to
				 * build on again. Absent, the write lands as it always did (the
				 * last writer's value wins).
				 */
				base: S.json,
			},
			out: {
				main: S.writeResult,
				/** The owner's document as written — or, when `base` was stale, as it stands now. Never core's runtime keys. */
				annex: S.json,
				/** 🚧 The owner's annex document version after this write (unchanged when nothing was written). */
				version: S.json,
			},
		},
	}),
)

/**
 * 🚧 Name a person's **player seat** in this session (Dungeon Crawler's
 * interview, 2026-10-15): the pipeline door to the seat name a person sets
 * by hand in session settings (`sessions:update` `seatName`). The seat is
 * `user`'s — a `user:<id>` reference, the addressee of the form the name
 * answered — their card-less seat first, else their first seat; with none,
 * a name opens a card-less seat for them, as the hand-set name does. The
 * host refuses a seat for somebody who is neither the owner nor a playing
 * guest, and a blank name (this outlet never clears one).
 *
 * `seat` is the seat as a participant reference — `player-seat:<id>` for a
 * card-less seat, `character:<id>` for a seat with a card — and `seats` the
 * same as a one-item list, the shape `resolve-state-changes@1`'s `owners`
 * takes, so the seat's own stats can be written in the same run.
 *
 * 🚧 `retire` (Dungeon Crawler's new character after a death, owner ruling
 * 2026-10-18): one of `user`'s own seats, by reference. That seat leaves the
 * table — its lines keep its name, its state stays where it was filed — and
 * the name opens a NEW card-less seat for them, which `seat` then names. A
 * seat that is not theirs, or not live, is refused. `@1` evolves in place.
 * @experimental
 */
export const setSeatName = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-seat-name@1',
		i18n: { name: { en: 'Name a player seat' } },
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: ['name'] },
		timeoutMs: 2000,
		ports: {
			in: {
				/** Whose seat: `user:<id>`. */
				user: S.participantRef,
				/** The character's name in this session. */
				name: S.text,
				/**
				 * 🚧 A seat of theirs this name replaces (`player-seat:<id>` or
				 * `character:<id>`): retired, and a new seat opened. JSON, so a
				 * script's part may name it (absent or null: none).
				 */
				retire: S.json,
			},
			out: {
				main: S.writeResult,
				seat: S.participantRef,
				seats: S.participantRefs,
			},
		},
	}),
)

/**
 * 🚧 **Bench a seat, or bring it back** (owner ruling 2026-11-10: a seat's
 * status is managed by the genre, never by core on its own). Benched, a seat
 * stays in the session and leaves the turns; brought back, it takes its turns
 * again.
 *
 * Opt-in: a genre declares `writes.seats: true` (absent is off). Without it
 * the host refuses, in words.
 *
 * Tied to the turn: the bench is recorded against the run's turn message.
 * Back and a retake put the seat back as it was, Forward does it again, and a
 * person's later bench or drag wins (the undo only puts back a seat still as
 * this port left it). With no turn message (a person's action) the write is
 * not tied to a turn.
 *
 * A seat already in the asked state is a no-op. Envoys and removed seats are
 * refused. `seat` / `seats` give the seat's reference, as `set-seat-name@1`
 * does.
 *
 * `seat` is `seated-member:<id>`, `player-seat:<id>` or `character:<id>`, and
 * `benched` is `true` to bench or `false` to bring back; both are JSON, as
 * `setSeatName.retire` and `setComposerState.open` are. `@1` evolves in place.
 * @experimental
 */
export const setSeatBench = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-seat-bench@1',
		i18n: { name: { en: 'Bench or bring back a seat' } },
		effects: 'write',
		reviewDefault: 'off',
		// Approve or refuse: which seat, and which way, are the write itself (R-15).
		review: { fields: [] },
		timeoutMs: 2000,
		ports: {
			in: {
				/** The seat: `seated-member:<id>`, `player-seat:<id>` or `character:<id>`. */
				seat: S.json,
				/** `true` benches the seat, `false` brings it back. */
				benched: S.json,
			},
			out: {
				main: S.writeResult,
				seat: S.participantRef,
				seats: S.participantRefs,
			},
		},
	}),
)

/**
 * 🚧 **Open or close the composer** on a channel lane (owner ruling
 * 2026-10-15): the genre's switch for whether a person may write there. The
 * state is the session row's (`sessions.composer_states`, SDK
 * `ComposerStatesV1`); core opens and closes nothing on its own, so a
 * composer a genre closed stays closed until a pipeline opens it.
 *
 *  - `channel` — a slug, a canonical lane (`parley:2`; the bare slug is lane
 *    1 alone), or `*` for every channel;
 *  - `open` — `true` to open, `false` to close;
 *  - `reason` — optional: what the composer is waiting on, as a sentence
 *    the person reads ("Make your character on the Planner tab first.").
 *    Shown in place of the placeholder and repeated in the refusal of a send
 *    the widget let through. Named `reason`, never `message`: a message is a
 *    session's row;
 *  - `person` — optional: whose composer, `user:<id>`; absent is everyone,
 *    the session's owner included.
 *
 * Opening for everyone clears the lane's every closure; opening for one
 * person clears theirs, and never overrides a close for everyone. The send
 * door (`sessionMessages:sendPersonaMessage`, and `message-offered`'s offer)
 * refuses a line on a closed composer; turn controls (Continue) are the
 * round's, not the composer's, and are not touched. Every member's page is
 * told at once.
 *
 * `main` is the write; `states` the whole document after it.
 * @experimental
 */
export const setComposerState = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-composer-state@1',
		i18n: { name: { en: 'Open or close the composer' } },
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: ['reason'] },
		timeoutMs: 2000,
		ports: {
			in: {
				/** A slug, a canonical lane (`parley:2`), or `*`. */
				channel: S.text,
				/** `true` opens, `false` closes. */
				open: S.json,
				/** What the composer waits on — a sentence. Optional. */
				reason: S.text,
				/**
				 * Whose composer: `user:<id>`, a participant reference as text.
				 * Optional; absent is everyone. `json`, as `set-stat-config@1`'s
				 * `owner` is: a genre wires it from a script's text, and the
				 * host parses the reference (a typed port refused that wire,
				 * 2026-10-18).
				 */
				person: S.json,
			},
			out: {
				main: S.writeResult,
				states: S.json,
			},
		},
	}),
)

/**
 * 🚧 What `propose-scene-cue@1` did — its `cue` out-port, the host's commit's answer
 * (`proposeJudgedSceneCue`, sprint 2, pass 7). @experimental
 */
export interface ProposedSceneCue {
	/** `suggested` — waiting as the *New scene?* chip; `placed` — Automatic opened the scene; `refused` — refused, or Automatic could not place it and the cue waits; `skipped` — nothing recorded. */
	outcome: 'suggested' | 'placed' | 'refused' | 'skipped'
	/** The receipt's note for `refused` / `skipped`, a sentence. */
	note?: string
	/** The `scene_cues` row, when one was written. */
	cueId?: number
	openedSceneId?: number
	closedSceneId?: number
}

/**
 * 🚧 **Suggest a new scene** (pass 7, R-i, sprint 2, 2026-10-25): the judged scene check's
 * answer — "the story moved on; the next scene begins at this line, because …" — recorded as a
 * **scene cue** with trigger `judged` (`JUDGED_SCENE_TRIGGER`) and the model's words as its
 * reason. From there the session's scene mode decides, as for any boundary trigger: Suggested —
 * the *New scene?* chip; Automatic — the boundary is placed (unless `ask`); Manual — nothing.
 * The host re-checks the judged check's conditions at commit and skips, with a note, when they
 * no longer hold or `at` is not one of its lines. Never held at the review gate: a cue's review
 * is the chip.
 *
 * 🚧 An optional `trigger` in-port names the boundary trigger the scene cue is for (absent or blank: `judged`); the scenes routine passes the one that fired at `at`.
 *
 * ⚠ Not a scene write (a person's *Start scene here*) and not a state proposal.
 * @experimental
 * @ruling R-i (2026-10-24)
 */
export const proposeSceneCue = pin(
	describeOutletDefinition({
		id: 'core:outlet/propose-scene-cue@1',
		i18n: { name: { en: 'Suggest a new scene' } },
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: ['reason'] },
		timeoutMs: 2000,
		slots: {
			params: {
				kind: 'parameters',
				facet: 'behavior',
				schema: {
					ask: {
						type: 'boolean',
						default: false,
						label: { en: 'Always ask' },
						description: {
							en: 'Offer the new scene as a suggestion even when this session starts scenes on its own (Automatic). Off: the scene setting decides.',
						},
					},
				},
			},
		},
		ports: {
			in: {
				/**
				 * The line the next scene would open at — a message id, as the
				 * sweep's sort gives it. `json`, as `set-composer-state@1`'s
				 * `person` is: wired from a script's output.
				 */
				at: S.json,
				/** The channel lane `at` is on, any spelling (canonicalised); absent or blank: the lane the line `at` is on. */
				channel: S.text,
				/** Why, in the model's few words — the chip's reason ("the party left the inn"). */
				reason: S.text,
				/**
				 * 🚧 The boundary trigger the scene cue is for. Absent or blank: `judged` (the judged scene check's, as before).
				 * The scenes routine (`core:spec/scene-boundaries`) passes the boundary trigger that fired at `at`; a scene cue already at
				 * that line for that boundary trigger (a time action's marker) is the one offered or placed.
				 */
				trigger: S.text,
			},
			out: {
				main: S.writeResult,
				/** A `ProposedSceneCue`. */
				cue: S.json,
			},
		},
	}),
)

/**
 * 🚧 **Summarize a finished scene** — the scene summaries routine's outlet
 * (every name here is provisional): starts the session genre's **own** scene
 * summarizer (its summarize-scene pipeline, never a second prompt) for one
 * finished scene, in the background, and returns at once: the summary's model
 * calls are never awaited by the routine's run.
 *
 * Under the routine's **Full** the result is saved by itself (the summary, and
 * the model's name only while the scene still has its automatic name; the known
 * cast stored at the scene's close is left as it is) and marked as saved by the
 * routine; a summary saved this way never settles the story. Under **Review**
 * it waits for a person in the review window, as a pressed *Summarize* does.
 * Its model calls queue as a routine's, after people's replies. The host half
 * is the app's.
 *
 * ⚠ Not `scenes:process` (a person's press) and not *Compile to Entry*.
 * @experimental
 */
export const summarizeFinishedScene = pin(
	describeOutletDefinition({
		id: 'core:outlet/summarize-finished-scene@1',
		i18n: { name: { en: 'Summarize a finished scene' } },
		effects: 'write',
		reviewDefault: 'off',
		// What a reviewer would be shown if a host ever held this write: the scene it names.
		// The routine's own mode, read off `routine`, is what decides Review here.
		review: { fields: ['scene'] },
		timeoutMs: 5000,
		ports: {
			in: {
				/** The scene to summarize: a scene id, as `core:query/scene-summary-due@1` names it. Absent or null: nothing is due, and nothing starts. */
				scene: S.json,
				/** The routine inlet's `routine` port (the firing): its `mode` decides what the summary becomes. */
				routine: S.json,
			},
			out: { main: S.writeResult },
		},
	}),
)

/**
 * 🚧 **Note it in the scene** (★S4, owner 2026-11-10): adds a note to a scene — a fact that
 * isn't a story line (a death, a treaty, a clock jump). Notes reach the scene's summary and
 * Compile. Never writes history or messages. Refused when the genre writes no scenes, when the
 * scene is another session's, or when no scene is open.
 *
 * Scenes first: a pipeline puts story events into scenes — this outlet, or a story line through
 * `create-message@1` — and a person's Compile files a day's scenes under that day's one history
 * entry. A history write through `create-lore-entry@1` is the second choice.
 *
 * `text` is required. `scene` names a scene by id; absent, the note goes to the run's lane's open
 * scene. `sources` (optional) are the messages the note was written from, the shape the lore
 * writes take. "The genre writes no scenes" is `writes.scenes: false`. The host half is the app's.
 * @experimental
 * @ruling ★S4 (2026-11-10)
 */
export const noteScene = pin(
	describeOutletDefinition({
		id: 'core:outlet/note-scene@1',
		i18n: { name: { en: 'Note it in the scene' } },
		effects: 'write',
		review: { fields: ['text'] },
		timeoutMs: 10000,
		ports: {
			in: {
				/** The note, a sentence or two. Required. */
				text: S.text,
				/** A scene id. Optional; absent, the run's lane's open scene. `json`, as `propose-scene-cue@1`'s `at` is. */
				scene: S.json,
				/** 🚧 The messages the note was written from — as the lore writes take them. Optional. */
				sources: S.loreSources,
			},
			out: { main: S.writeResult },
		},
	}),
)

/**
 * 🚧 **Configure a stat** for one owner in this session (owner ruling
 * 2026-10-15): the pipeline door to an owner's **stat configuration** — the
 * deviations from an attribute slot's own config that one owner carries,
 * `{ max: 26 }` on a seat's health. Stored as an `attribute_configs` row
 * through the same writer a person's `state:configure` takes, so the bar,
 * the write's bound and every prompt read the same maximum.
 *
 * The three in-ports are one `StatConfigDocument` (SDK `attributes.ts`) —
 * the format a card or session editor sends too:
 *
 *  - `owner` — whose: `player-seat:<id>`, `character:<id>` (that card's
 *    session layer) or `world`;
 *  - `slot` — the attribute slot id, `core:slot/hp@1`;
 *  - `config` — only the keys the slot's stat shape bounds
 *    (`statConfigKeys`): a number's `min`/`max`, a choice's `of`, a list's
 *    `maxItems` and `of`/`maxLength`, a line's `maxLength`, and every
 *    slot's `descriptor`.
 *
 * Refused, halting the run with the sentence: a slot nothing declares or
 * the session does not track, a key the shape does not bound or a value it
 * cannot be, a `min` above the `max` once merged, an owner that is not this
 * session's. Anchored like a value — the owner's open anchor, or `worldRow`
 * for a seat or the world — so a retake or a swipe takes it back.
 *
 * `main` is `{ configId, owner, slot, before, config }`: the row, and the
 * configuration in force before and after it.
 * @experimental
 */
export const setStatConfig = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-stat-config@1',
		i18n: { name: { en: 'Configure a stat' } },
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: ['config'] },
		timeoutMs: 2000,
		ports: {
			in: {
				/** Whose: a participant reference, `world`, or `location:<id>` (a place's lore entry). */
				owner: S.json,
				/** The attribute slot: `core:slot/hp@1`. */
				slot: S.text,
				/**
				 * The deviations: `{ max: 26 }`. 🚧 One universal key
				 * (2026-10-17): `lock` — `none` · `people` (no hand edit; the
				 * dice and the session's owner still write) · `all` (nothing
				 * writes until unlocked). The host refuses a locked write with
				 * its own sentence; widgets draw the slot without edit controls.
				 */
				config: S.json,
				/** The row a seat's or the world's configuration is filed at — `set-state@1`'s `worldRow`. Optional. */
				worldRow: S.writeResult,
			},
			out: { main: S.json },
		},
	}),
)

/**
 * Set one **annex field** (2026-09-26): the write behind every
 * `annexField()` a package declares — core's one pipeline for them all,
 * `core:spec/set-annex-field`.
 *
 * `payload` is `{ field, value }`: `field` the field's action identity
 * (`<owner>:annex#<key>`), which the host's door put there after judging the
 * press — who pressed, the plugin switch, the shape. The host reads the
 * declaration again here rather than trusting the payload: an undeclared
 * key, a value its shape refuses, a secret, or a declared audience that is
 * not one is refused, and the run halts on it. What is written goes through
 * the same annex write as `set-session-annex` — the lock, one audience per
 * key, `annex-changed`, every viewer's view re-sent — into
 * `annex[<owner>][<key>]`, under the audience the declaration names.
 * @experimental
 */
export const setAnnexField = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-annex-field@1',
		i18n: { name: { en: 'Set annex field' } },
		effects: 'write',
		causesEvent: 'core:event/annex-changed@1',
		reviewDefault: 'off',
		/** The payload was judged at the door and is judged again here — approve or refuse, never rewrite. */
		review: { fields: [] },
		timeoutMs: 2000,
		ports: {
			in: { payload: S.json },
			out: { main: S.writeResult, annex: S.json },
		},
	}),
)

/**
 * 🚧 Write one owner's document into the **lorebook annex** (M0,
 * SHAPES L9): the `set-session-annex` write at book scope. A write from a
 * session is a change — anchored to the turn, filed as a `lore_imprints` row
 * (subject `annex`), retractable, settled with the stretch — routed like
 * every lore write; a write from a book-level run is lasting at once.
 * @experimental
 */
export const setLorebookAnnex = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-lorebook-annex@1',
		i18n: { name: { en: 'Set lorebook annex' } },
		effects: 'write',
		/** The lorebook twin of `annex-changed`, as `set-session-annex` causes that one. */
		causesEvent: 'core:event/lorebook-annex-changed@1',
		reviewDefault: 'off',
		review: { fields: ['value'] },
		timeoutMs: 2000,
		ports: {
			in: {
				value: S.json,
				/**
				 * 🚧 Compare-and-set (M2b), as `set-session-annex`'s `base`: the
				 * owner's annex document version this run read — `lorebook-annex`'s
				 * `version`. Another stored version writes nothing (`written: false`,
				 * `stale: true`, a receipt note), and `annex` and `version` carry the
				 * document as it stands now. Absent, the last write wins.
				 */
				base: S.json,
			},
			out: {
				main: S.writeResult,
				/** The owner's document as written — or, when `base` was stale, as it stands now. */
				annex: S.json,
				/** 🚧 (M2b) The owner's annex document version on the book after this write (unchanged when nothing was written). */
				version: S.json,
			},
		},
	}),
)

/**
 * 🚧 Set one annex field declared `annexField({ scope: 'lorebook' })`
 * (M0, SHAPES L9): the `set-annex-field` write at book scope, under the
 * same rules as {@link setLorebookAnnex}.
 * @experimental
 */
export const setLorebookAnnexField = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-lorebook-annex-field@1',
		i18n: { name: { en: 'Set lorebook annex field' } },
		effects: 'write',
		causesEvent: 'core:event/lorebook-annex-changed@1',
		reviewDefault: 'off',
		/** The payload was judged at the door and is judged again here — approve or refuse, never rewrite. */
		review: { fields: [] },
		timeoutMs: 2000,
		ports: {
			in: { payload: S.json },
			out: { main: S.writeResult },
		},
	}),
)

/**
 * 🚧 Move the session's rules to another version of their ruleset (M0,
 * SHAPES L4 Conversion): built-in and owner-only, also the socket
 * `sessions:convertRuleset`. Per session it re-keys renamed slots, retracts
 * removed ones and inserts defaults for added ones — each an anchored change,
 * retractable — then sets the session's ruleset version to `to`.
 * @experimental
 */
export const convertRuleset = pin(
	describeOutletDefinition({
		id: 'core:outlet/convert-ruleset@1',
		i18n: { name: { en: 'Convert ruleset' } },
		effects: 'write',
		causesEvent: 'core:event/ruleset-converted@1',
		/** The version is the ruleset's own, and the slots its upgrades name: approve or refuse, never rewrite. */
		review: { fields: [] },
		timeoutMs: 5000,
		ports: {
			in: {
				/** The ruleset version to move to (semver). */
				to: S.text,
			},
			out: { main: S.writeResult },
		},
	}),
)

/**
 * Record an event your package declared: something happened, and
 * pipelines bound to it — plugin listeners, and widgets when the event is
 * delivered to the session — hear it.
 *
 * `event` is the declaration value (`defineSessionEvent(…)`), written into
 * the document as its id; it is never wired, so what a pipeline records is
 * known before it runs. `payload` must carry the event's declared shape. The
 * write is the `session_changes` row, and the event it causes is the one it
 * names — so a recorded event is, like every event, the consequence of a
 * write. It is never the live row; a run may record several.
 *
 * Who may record it is the declaring package's to say
 * (`defineExtension({ events: [{ event, genre, recordedBy }] })`): the host
 * refuses a recording from a pipeline outside that scope.
 * @experimental
 */
export const recordEvent = pin(
	describeOutletDefinition({
		id: 'core:outlet/record-event@1',
		i18n: { name: { en: 'Record event' } },
		effects: 'write',
		causesEventFrom: 'event',
		reviewDefault: 'off',
		review: { fields: ['payload'] },
		timeoutMs: 2000,
		ports: {
			in: {
				/** The declared event's id — a literal, never wired. */
				event: S.text,
				payload: S.json,
			},
			out: { main: S.writeResult },
		},
	}),
)

/**
 * Hide a message from the prompt, or show it again — a **ghost**. The row
 * stays; `hidden` says which way it went.
 * @experimental
 */
export const hideMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/hide-message@1',
		effects: 'write',
		reviewDefault: 'off',
		/** The direction may be reviewed; the row may not (see `delete-message`). */
		review: { fields: ['hidden'] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-hidden@1',
		ports: {
			in: { target: S.rowIds, hidden: S.json },
			out: { main: S.writeResult, messageId: S.writeResult, hidden: S.json },
		},
	}),
)

/**
 * A person's rewrite of a **settled** row: the text replaces, the selected
 * alternative follows it, the embedding is cleared for re-indexing, and the
 * row is marked edited. Publishes `previous` — the content it replaced.
 *
 * Distinct from `update-message@1`, which finishes a *generating* row with
 * what a pipeline produced. A floor: every genre has it.
 * @experimental
 */
export const editMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/edit-message@1',
		effects: 'write',
		reviewDefault: 'off',
		/** The text may be reviewed; the row may not (see `delete-message`). */
		review: { fields: ['text'] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-edited@1',
		ports: {
			in: { target: S.rowIds, text: S.text },
			out: { main: S.writeResult, messageId: S.writeResult, previous: S.json },
		},
	}),
)

/**
 * Move between a message's alternatives, or record a new one. `index`
 * selects an alternative the row already holds; `text` records a new one and
 * selects it — the reply road then fills an empty one it opened this way.
 * Publishes `swipeIndex`, the alternative now showing, and `previous` — the
 * content and index that were.
 * @experimental
 */
export const swipeMessage = pin(
	describeOutletDefinition({
		id: 'core:outlet/swipe-message@1',
		effects: 'write',
		reviewDefault: 'off',
		/**
		 * A recorded alternative's text may be reviewed; neither the row nor
		 * the `index` — which alternative a navigation selects is as much the
		 * request's identity as the row is (see `delete-message`).
		 */
		review: { fields: ['text'] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-swiped@1',
		ports: {
			in: { target: S.rowIds, index: S.json, text: S.text },
			out: {
				main: S.writeResult,
				messageId: S.writeResult,
				swipeIndex: S.json,
				previous: S.json,
			},
		},
	}),
)

/**
 * Branch a session at a message: a new session with the same cast, guests
 * and tags and a copy of the history up to and including `fromMessage`, each
 * copy keeping its channel. Publishes the new `sessionId`. A floor.
 * @experimental
 */
export const branchSession = pin(
	describeOutletDefinition({
		id: 'core:outlet/branch-session@1',
		effects: 'write',
		reviewDefault: 'off',
		/** The title may be reviewed; the fork point may not (see `delete-message`). */
		review: { fields: ['title'] },
		timeoutMs: 30000,
		causesEvent: 'core:event/session-branched@1',
		ports: {
			in: { fromMessage: S.rowIds, title: S.text },
			out: { main: S.writeResult, sessionId: S.writeResult },
		},
	}),
)

// ── Backdrop (DESIGN-image-generation §6.4, ruling §9.4; 2026-10-12) ───────

/**
 * 🚧 Set the session's **backdrop**: `sessions.backdropMediaId`, the picture
 * the Backdrop widget shows behind or beside the Stage — session state, a
 * role pointer like a card's avatar, never a message part.
 *
 * `media` is a media list (what `core:oracle/generate-image@1` publishes);
 * the host takes the FIRST image in it, keyed or not, and refuses a file
 * that belongs to neither this session nor the user the run acts as (the
 * rule `create-message`'s media keeps). A list with no image in it writes
 * nothing, causes no event and publishes a null `mediaId` — it never
 * clears: a person clears a backdrop, a pipeline replaces it. Runs in the
 * session scope the run was started in.
 *
 * Causes `core:event/backdrop-set@1` when the pointer moved. Publishes the
 * write result on `main` and the file id now set on `mediaId` (null when
 * nothing was written).
 *
 * ⚠ Not the app background (`user_settings.background_media_id`), not a
 * message attachment, and not the retired *scene image* pins.
 * @experimental
 */
export const setBackdrop = pin(
	describeOutletDefinition({
		id: 'core:outlet/set-backdrop@1',
		i18n: { name: { en: 'Set backdrop' } },
		effects: 'write',
		causesEvent: 'core:event/backdrop-set@1',
		reviewDefault: 'off',
		/** A reference to a picture the run rendered; nothing to retype. */
		review: { fields: [] },
		timeoutMs: 5000,
		ports: {
			in: { media: S.mediaList },
			out: { main: S.writeResult, mediaId: S.json },
		},
	}),
)

// ── Sprites (DESIGN-sprites §5, 2026-09-24; in-pipeline 2026-10-05) ─────────

/**
 * Record a line's **shown sprite**. Writes it on the line's ACTIVE swipe
 * (`metadata.swipes.spriteHistory[currentIdx]`, mirrored to
 * `metadata.sprite`), so each swipe keeps its own face.
 *
 * Who chose it is `source`, written by the spec as a literal: `picker` after
 * a reply, `person` in `core:spec/show-sprite` (a person's pick from the
 * message menu). A picker never overwrites a person's pick. A picker's null
 * pick writes nothing — the line keeps what it shows; a person's null clears
 * the line's sprite.
 * @experimental
 */
export const showSprite = pin(
	describeOutletDefinition({
		id: 'core:outlet/show-sprite@1',
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: [] },
		timeoutMs: 5000,
		causesEvent: 'core:event/sprite-shown@1',
		ports: {
			in: {
				target: S.rowIds,
				/** A `sprite-pick@1` — a picker's, or a person's; null for none. */
				pick: S.spritePick,
				/**
				 * Who chose the pick: `'picker'` or `'person'`.
				 *
				 * ## A port, not a parameter, and the call site is what decides
				 *
				 * A literal in the node's config, on `create-message`'s
				 * `generating` terms: the reply specs write `source: 'picker'`
				 * and `core:spec/show-sprite` writes `source: 'person'`. A
				 * `params` field would put a structural fact of the document
				 * in the panel as a knob. It was the host's to decide from the
				 * running spec's id until 2026-10-05; the document says it now.
				 *
				 * ⚠ Stated, not trusted: a host accepts `'person'` only from
				 * core's own `core:spec/show-sprite`, run for a person whose
				 * pick it checked against the item rule, as for an edit.
				 */
				source: S.text,
			},
			out: {
				main: S.writeResult,
				messageId: S.writeResult,
				/** What the line now shows, or null. */
				sprite: S.json,
				/**
				 * True when nothing was written — a picker meeting a person's
				 * pick, a picker's null pick, or the sprite the line already
				 * shows.
				 */
				kept: S.json,
			},
		},
	}),
)

/**
 * 🚧 File pictures as a card's **sprites** — the end of the Sprite set fill.
 *
 * For every item of `media` that carries a series `key`: a `sprites` row in
 * the set named `setName` (the card's default set when the name is blank or
 * gone), under the sprite label that key was drawn for, with
 * `source: 'generated'` and the picture as its file. The label comes from
 * `series` (each item's `vars.label`); with no series the key is the label.
 *
 *  - An **empty sprite** waiting under the label is filled first.
 *  - Otherwise the picture is added beside what is there — a **variant** —
 *    so a second picture under one key, or a run that redraws a label, never
 *    replaces a sprite.
 *  - An item with **no key** (surplus the host kept) is ignored.
 *  - A key in `series` that brought no picture is reported on `missing`.
 *
 * The picture becomes the card's file (provenance: `files.character_id`), so
 * it carries the card's visibility and stays out of the card's gallery like
 * every sprite. Refused unless the run's person owns the card or is an admin.
 *
 * On a run pressed on a **cast member** the host files the pictures as the
 * member's own sprites (the files become the member's lorebook owner's, the
 * lorebook as provenance) and ignores nothing silently: a wired `characterId`
 * must be empty on such a run. Refused unless the run's person may edit the
 * member's lorebook. The card rule above stays as written.
 *
 * Causes `core:event/sprites-attached@1` when at least one row was written.
 * About a card, not a session: it writes no session row.
 * @experimental
 */
export const attachSprite = pin(
	describeOutletDefinition({
		id: 'core:outlet/attach-sprite@1',
		i18n: { name: { en: 'Attach as sprites' } },
		effects: 'write',
		causesEvent: 'core:event/sprites-attached@1',
		reviewDefault: 'off',
		/** References to pictures the run drew; nothing to retype. */
		review: { fields: [] },
		timeoutMs: 15000,
		ports: {
			in: {
				media: S.mediaList,
				characterId: S.rowIds,
				setName: S.text,
				/** The series the pictures were drawn for — the key → sprite label map. */
				series: S.imageSeries,
			},
			out: {
				main: S.writeResult,
				/** `[{ label, spriteId }]`, one per row written, in media order. */
				attached: S.json,
				/** Sprite labels the series asked for that came back with no picture. */
				missing: S.json,
			},
		},
	}),
)

/**
 * 🚧 **Offer** pictures to a card — put them in the card's **gallery** for a
 * person to pick from (the end of Portrait).
 *
 * Each image in `media` becomes a picture of the card's gallery, after the
 * pictures already there, in media order. Nothing is chosen for the person:
 * the avatar and the likeness image are left as they are. *Use as avatar*
 * and *Use as likeness image* on the gallery tile are the person's, later.
 *
 *  - An item that is not an image is skipped.
 *  - A picture must be the run person's own file or already the card's — a
 *    media reference is an address anyone could type, and the gallery would
 *    re-publish whatever it names under the card's visibility.
 *  - A picture that is already one of the card's files stays where it is.
 *
 * `offered` is `[{ mediaId, key }]`, one per picture placed, with the series
 * key it was drawn for (`null` for surplus the host kept unkeyed). Refused
 * unless the run's person owns the card or is an admin.
 *
 * On a run pressed on a **cast member** the host files the pictures as the
 * member's own gallery pictures (the files become the member's lorebook
 * owner's, the lorebook as provenance) and ignores nothing silently: a wired
 * `characterId` must be empty on such a run. Refused unless the run's person
 * may edit the member's lorebook. The card rule above stays as written.
 *
 * Causes `core:event/media-offered@1` when at least one picture was placed.
 * About a card, not a session: it writes no session row.
 * @experimental
 */
export const offerMedia = pin(
	describeOutletDefinition({
		id: 'core:outlet/offer-media@1',
		i18n: { name: { en: 'Offer to the gallery' } },
		effects: 'write',
		causesEvent: 'core:event/media-offered@1',
		reviewDefault: 'off',
		/** References to pictures the run drew; nothing to retype. */
		review: { fields: [] },
		timeoutMs: 15000,
		ports: {
			in: {
				media: S.mediaList,
				characterId: S.rowIds,
			},
			out: {
				main: S.writeResult,
				/** `[{ mediaId, key }]`, one per picture placed, in media order. */
				offered: S.json,
			},
		},
	}),
)

// ── The story clock (DESIGN-story-time P3, 2026-09-28) ──────────────────────

/**
 * 🚧 **A clock target** — the value of `core:shape/clock-target@1`
 * (`S.clockTarget`; M0, SHAPES L3): an hour and, optionally, a minute
 * within a story day. `day` says which day: `next` (the default) — today when
 * the moment is still ahead, tomorrow when it is not ("sleep until 07:00");
 * `today` — refused when the moment is not ahead; `tomorrow`. A clock target
 * never moves the clock back. What `advance-story-clock@1` moves `to` and
 * (once ruled) the hour `cast-presences@1` reads. ⚠ Not a `StoryTime`: it names a moment of a
 * day, never a date.
 * @experimental
 */
export interface ClockTargetV1 {
	/** 0–23. */
	hour: number
	/** 0–59; absent is 0. */
	minute?: number
	/** Absent is `next`. */
	day?: 'today' | 'tomorrow' | 'next'
}

/**
 * Move a session's **story clock** — the session's own story now — by `by` of
 * `unit`, through its lorebook's calendar (`advanceStoryTime`): carried by a
 * declared calendar, and by the smallest-part rule in a free-form book.
 * What "advance a minute per reply" places.
 *
 * Moves the session's clock only, never the book's or its line's present. A
 * session with no clock of its own starts from its line's present. Refused
 * with a sentence — the run halts, unless the spec says `onRefusal: 'skip'`
 * — when the session has no lorebook, when there is no present to start
 * from, and when the result does not land in the book's calendar; never
 * clamped, never a silent no-op.
 *
 * `by` and `unit` in-ports, when wired, win over the parameters. To advance
 * once per reply, place it in a spec bound to the reply's event, which runs
 * after the reply is saved. (No ordering-only in-port: an unread port is a
 * declared control no run consults — `declaredReads`.)
 *
 * 🚧 Every move it makes is written to the session's state ledger, anchored
 * where the world's changes are (live scenes §15 G5, 2026-10-13): the person
 * reads it under the message ("Time passes: 3 hours (… → …)"), and a delete,
 * swipe or regenerate of that message takes it back as it takes values back.
 * Why the clock moved is the spec's to say (`cause`), never inferred from
 * the run's inlet.
 * @experimental
 */
export const advanceStoryClock = pin(
	describeOutletDefinition({
		id: 'core:outlet/advance-story-clock@1',
		i18n: { name: { en: 'Advance story clock' } },
		effects: 'write',
		reviewDefault: 'off',
		review: { fields: [] },
		timeoutMs: 2000,
		causesEvent: 'core:event/session-updated@1',
		slots: {
			params: {
				kind: 'parameters',
				facet: 'behavior',
				schema: {
					by: {
						type: 'integer',
						default: 1,
						label: { en: 'By' },
						description: { en: 'How many units to move the clock. Negative goes back.' },
					},
					unit: {
						type: 'enum',
						of: ['minutes', 'hours', 'days', 'months', 'years'],
						members: [
							{ key: 'minutes', label: { en: 'Minutes' } },
							{ key: 'hours', label: { en: 'Hours' } },
							{ key: 'days', label: { en: 'Days' } },
							{ key: 'months', label: { en: 'Months' } },
							{ key: 'years', label: { en: 'Years' } },
						],
						default: 'hours',
						label: { en: 'Unit' },
						description: {
							en: "What to count. In a free-form book only the part named moves: days never roll into a month.",
						},
					},
				},
			},
		},
		ports: {
			in: {
				/** A whole number; wins over the `by` parameter when wired. */
				by: S.json,
				/** One of the units; wins over the `unit` parameter when wired. */
				unit: S.text,
				/**
				 * 🚧 **Where the clock moves to** (M0, SHAPES L3), a
				 * `ClockTargetV1` — the second input shape: an absolute moment
				 * within the day ("sleep until 07:00") instead of a relative
				 * `by`. Exactly one of the `by` and `to` in-ports may be wired;
				 * both is refused with a sentence naming both. Wired, the `by`
				 * and `unit` parameters are not read. One ledger move either
				 * way, retractable as every move is.
				 */
				to: S.clockTarget,
				/**
				 * 🚧 **Why the clock moves** (live scenes §15 G4, 2026-10-13),
				 * a literal: `'action'` — a person's press (*Time passes…*);
				 * `'keeper'` — the state-keeper's move under Trust the
				 * narrator; `'tick'` — a fixed step, a round's. An action's and
				 * the keeper's move are **time actions** the boundary watcher
				 * may begin a new scene at; a tick never is. Unwired reads as
				 * `'action'`.
				 *
				 * ## A port, not a parameter, and the call site is what decides
				 *
				 * As `show-sprite@1`'s `source`: a literal in the node's
				 * config, because why a step moves the clock is a structural
				 * fact of the document, not a knob for the panel. It was the
				 * host's to infer from the run's inlet until 2026-10-13, and a
				 * keeper's move on a reply turn was then never a time action.
				 * It also decides what a swipe or a regenerate takes back: a
				 * tick stands (the re-driven reply never ticks again), every
				 * other move goes with the reply.
				 */
				cause: S.text,
				/**
				 * 🚧 **What a refusal does** (live scenes §15 G7), a literal:
				 * `'halt'` (unwired) stops the run with the sentence;
				 * `'skip'` moves nothing, puts the sentence on `skipped` and
				 * on the session's state ledger, and lets the run finish — for
				 * a step that runs after other changes already landed, which
				 * a halt would leave looking like a failed turn. Every core
				 * spec's skips: Adventure's keeper steps and its *Time
				 * passes…*, Chat's reply tick, and Chat's and the Lair's *Time
				 * passes…* (live scenes §15 G12).
				 */
				onRefusal: S.text,
			},
			out: {
				main: S.writeResult,
				/** The session's story clock as it now stands: `{ year, month?, day?, hour?, minute? }`. */
				clock: S.json,
				/**
				 * 🚧 Why the clock did not move, under `onRefusal: 'skip'` —
				 * the sentence the person reads; empty when it moved.
				 */
				skipped: S.text,
				/** It spelled through the book's calendar. */
				label: S.text,
				/**
				 * 🚧 The minutes a `to` move moved the clock (M0, T1) — 0
				 * when it stood where it was or was refused under `skip`, with
				 * no ledger row. Absent on a `by` move.
				 */
				moved: S.json,
			},
		},
	}),
)

// ── Forms (plans/29 R-15 *Forms* · *The line*; R-21 (5); 30 §U5d, 2026-09-17) ──

/**
 * Commit an oracle's answer to a form **exactly as a click would**.
 *
 * The host checks the answer against the form's schema, then fires the
 * block's action through the same server path a press takes
 * (`fireAction`): the run owner is the acting user, the actor portrays the
 * addressee, the block's addressee is the audience, and the action's spec
 * runs as a child of this run. It records `form-answered` in the session's
 * changes with the answer and `answeredBy: 'oracle'`, so the next reply's
 * inlet sees it. Refused outside a document on `core:inlet/form-addressed@1`
 * (`validate()` and the host), refused when the addressee is not the AI's,
 * and refused for a `world` action (the effects line — belt to the
 * validator's braces). `reviewDefault: 'off'`; an admin may gate it, and the
 * reviewer edits the `answer` alone.
 * @experimental
 */
export const answerForm = pin(
	describeOutletDefinition({
		id: 'core:outlet/answer-form@1',
		i18n: { name: { en: 'Answer the form' } },
		effects: 'write',
		reviewDefault: 'off',
		/** The answer may be corrected at the gate; which form, and who answers, may not. */
		review: { fields: ['answer'] },
		/**
		 * A write's timeout, not a run's (was 600000 until
		 * 2026-09-17): the commit checks the answer, asks the cycle caps and
		 * **collects** the fire — the action's run is dispatched by the host
		 * after this run's receipt is saved, outside any node timeout, as
		 * this run's child. A grandchild parked at review parks nothing here.
		 *
		 * Thirty seconds rather than a write's usual five (changed
		 * the same day): the commit does database work of its own — the
		 * block off the row, the session, the routing, a cap refusal's
		 * receipt — and under PGlite contention (a full test run, a busy
		 * install) five seconds turned a legible **halt** into a timeout
		 * `err` with no sentence. The ceiling is still a write's order of
		 * magnitude, never a model call's: nothing here waits on an oracle.
		 */
		timeoutMs: 30000,
		causesEvent: 'core:event/form-answered@1',
		ports: {
			in: {
				/** The block, as the inlet published it. */
				form: S.json,
				/** The oracle's document — checked against `formAnswerSchema(form)`. */
				answer: S.json,
				messageId: S.rowIds,
				blockId: S.text,
				addressee: S.participantRef,
			},
			out: {
				main: S.writeResult,
				messageId: S.writeResult,
				/** The answer as committed: `{ choice }` or the values. */
				answer: S.json,
				/** The identity of the action the answer fires — `<spec slug>#<key>`. */
				firedAction: S.text,
				/** The child run's id, chosen at the commit so this receipt can name it. */
				firedRunId: S.text,
			},
		},
	}),
)

/**
 * The audio twin of `attach-image` — same `target`, same commit, bound the same day.
 *
 * 🚧 Speech (seam S3, 2026-10-28): `meta` is the `SpokenMeta` record
 * `core:oracle/speak@1` publishes, kept in the line's metadata for the swipe
 * (`spoken`) beside the audio part; `replace` swaps the line's earlier spoken
 * files for the whole new list rather than adding to them — what re-speaking
 * a line does.
 * @experimental
 */
export const attachAudio = pin(
	describeOutletDefinition({
		id: 'core:outlet/attach-audio@1',
		effects: 'write',
		/** A reference to rendered audio; nothing to retype. */
		review: { fields: [] },
		timeoutMs: 5000,
		causesEvent: 'core:event/message-updated@1',
		slots: {
			params: {
				kind: 'parameters',
				facet: 'behavior',
				schema: {
					replace: {
						type: 'boolean',
						default: false,
						label: { en: 'Replace earlier speech' },
						description: {
							en: "Swap the line's spoken audio for this one instead of adding a second part.",
						},
					},
				},
			},
		},
		ports: {
			in: {
				target: S.rowIds,
				audio: S.audio,
				/**
				 * 🚧 The line's spoken files, in play order — one take. Non-empty,
				 * it is the take and `audio` is ignored; absent or empty, `audio`
				 * alone is a one-file take.
				 */
				media: S.mediaList,
				/** 🚧 `SpokenMeta` — absent writes the audio part alone. */
				meta: S.spokenMeta,
			},
			out: { main: S.writeResult },
		},
	}),
)

// ── Summarization ───────────────────────────────────────────────────────────

/**
 * Write the finished entry. Gate-eligible, so it publishes a write result.
 *
 * ## Which kind of entry — the pipeline's decision, at last (2026-09-17)
 *
 * The host's commit case has said since the four summarize namespaces were
 * written that *which kind of entry comes from the pipeline that ran*. It did
 * not: it wrote world lore whatever ran, because nothing on this declaration
 * could say otherwise. `entryType` is that sentence made true — a declared
 * entry type id (`core:entry/world-lore`, `core:entry/location`), bare, the way `core:query/lorebook-entries@1` spells
 * them; the version is the row's own column.
 *
 * A **param** and not an in-port, because the kind of thing a pipeline writes
 * is a fact about the pipeline rather than about the turn — a room-builder
 * writes locations every time it runs — and a param is what a preset can set per session without the spec
 * being rewired. An unknown id is refused at the commit with a sentence
 * naming the declared types, never coerced to world lore: a typo that silently
 * files rooms as world lore is the defect this replaces.
 *
 * Default world lore, the agnostic shape, so every spec written before this
 * keeps doing exactly what it did.
 *
 * ## History is compiled, not written (2026-11-10)
 *
 * History is compiled, not written. Put events into scenes (`note-scene@1`, or a story line); a person's Compile files them under the day's one entry. A history write here is the second choice: it files onto its day's entry (the session's story day when no date is given), appending a paragraph. The packager warns `W_WRITES_HISTORY` on such a write; a `summarize-request@1` spec is exempt, its save being previewed.
 *
 * ## Where the write lands
 *
 * Under **Full** on the owner's own lorebook the write lands in the lorebook (a change to an existing entry as the version at the session's date when it reads at one), whether or not the session's scenes end by themselves. Under Review changes, Off or on a book someone else owns it lands in the session's own book, and the result then carries `route: "own-book"` and the own book's `lorebookId`. A history write on the own-book route files onto the day's one entry of the own book, merged onto the lorebook's day at Apply.
 *
 * ## Beginning and Decay of a new entry (🚧)
 *
 * `defaultBeginning` (`perpetual` or `began`) and `defaultDecayRate` (0 to 1) are **params**, never ports, so a model's output cannot reach them; a preset may set them. The layers are the entry type's default (`EntryShape.defaultBeginning`, `defaultDecayRate`) ← these params. They apply only when the write **creates** an entry (never a match, an update or a history day). The Beginning is set only when the session reads at a story date on a lorebook whose timeline is on; the Decay always. Absent, the layer below decides.
 *
 * ## Updating what exists
 *
 * A write with `match: { name }` and `shown` (the ids `core:query/entries-named@1` returned) rewrites the entry the model was shown under that name, with this write's whole content. A name matching one entry it was not shown adds this write's content to that entry as a new paragraph; a key alone, or no entry, writes a new entry; two entries of the name write nothing.
 *
 * ## `links`, or a second write
 *
 * Linking a new entry takes one of two shapes, and both exist on purpose.
 * (A pipeline may write many times — only the live row is limited to one — so
 * `core:outlet/link-lore-entries@1` may also follow this outlet in the same
 * run, each its own transaction.)
 *
 *  - `links` — the links land in the **same transaction** as the row, keyed
 *    from the entry just written. A genre that builds a room with its exits
 *    does it in one run and one commit, and a link naming an entry that does
 *    not exist fails the row with it rather than writing half a room. This is
 *    the shape a builder wants.
 *  - `core:outlet/link-lore-entries@1` takes its `to` by **name**, so a later
 *    run can link what an earlier one created without holding an id. This is
 *    the shape a second turn wants.
 *
 * Each entry of `links` is a name or an entry id, or a `LoreLinkInput` —
 * `{ to, linkType?, reverseLinkType?, name?, description? }` — for one that
 * says more (2026-09-29). Absent on nearly every write, and an
 * empty list is the same as none. A link the list states twice, or one the
 * session already reads, is written once: see `linkLoreEntries` on idempotence.
 *
 * ## `fields` — the entry type's own half (🚧 2026-10-21, Lair rewrite D2)
 *
 * The typed fields the entry type declares (`EntryShape.fields` — a place's
 * category; a derived entry type's piece fields, a weapon's damage), as one
 * object keyed by field. Its title-role field is not among them: that is the
 * `name` port. Checked against the type named by `entryType` with the SDK's
 * one checker (`fieldsFindings`) at the review gate and again at the commit:
 * a misfit — an undeclared key, a value of the wrong kind, a required field
 * missing — is refused with the field named, never trimmed to fit. A pipeline
 * asks a model for them with `jsonSchemaOf(entryType)` into
 * `generate-json@1`'s `schema`, so what is asked and what is checked are one
 * declaration. Absent: the type's declared defaults, as before. `@1` evolves
 * in place (pre-release).
 * @internal
 */
export const createLoreEntry = pin(
	describeOutletDefinition({
		id: 'core:outlet/create-lore-entry@1',
		i18n: { name: { en: 'Save the lore entry' } },
		effects: 'write',
		/**
		 * The name, the content and (🚧 D2) the typed fields may be edited
		 * before the entry lands — the fields are values a reader can retype
		 * (a room's terrain), and an edit that no longer fits the type is
		 * refused at the gate. `links` is deliberately not among them: the
		 * gate's form edits values a reader can retype, and a list of
		 * references is not one — a reviewer who disagrees with a room's exits
		 * refuses the write.
		 */
		review: { fields: ['name', 'content', 'fields'] },
		timeoutMs: 10000,
		causesEvent: 'core:event/lore-entry-created@1',
		slots: {
			params: {
				kind: 'parameters',
				schema: {
					entryType: {
						type: 'string',
						default: 'core:entry/world-lore',
						quick: true,
						label: { en: 'Kind of entry' },
						description:
							'Which kind of lorebook entry this pipeline writes — world lore or a location. Leave it as world lore for anything that is simply about the world.',
					},
					/** 🚧 Absent: the layer below decides (the entry type's default). @experimental */
					defaultBeginning: {
						type: 'enum',
						of: ['perpetual', 'began'],
						members: [
							{ key: 'perpetual', label: { en: 'Perpetual' } },
							{ key: 'began', label: { en: 'Began at' } },
						],
						label: { en: "New entry's beginning" },
						description: {
							en: "Whether an entry this step creates begins at the session's story date (Began at) or has always been true (Perpetual). Left empty, the entry type's own default applies.",
						},
					},
					/** 🚧 Absent: the layer below decides (the entry type's default). @experimental */
					defaultDecayRate: {
						type: 'number',
						min: 0,
						max: 1,
						label: { en: "New entry's decay" },
						description: {
							en: "The Decay rate an entry this step creates starts with: 0 is a fact, above 0 up to 1 a living entry. Left empty, the entry type's own default applies.",
						},
					},
				},
			},
		},
		ports: {
			in: {
				name: S.text,
				content: S.text,
				/**
				 * Links to write from this entry in the same commit — see the
				 * note above on the live row. Names, entry ids, or `LoreLinkInput`s.
				 */
				links: S.json,
				/**
				 * 🚧 The entry type's typed fields, one object keyed by field
				 * (the title's field excepted) — checked whole against the
				 * type (`fieldsFindings`); see the note above.
				 */
				fields: S.json,
				/**
				 * 🚧 The messages this write was written from. Pass it when the write is a
				 * summary of the story; leave it off when it is a change in it (pass 6). Present, the write is committed: the
				 * session's settle line moves to the newest of them (not for a session whose scenes end by themselves: its write waits in the own book and Apply settles).
				 */
				sources: S.loreSources,
				/** 🚧 A `LoreMatch` — how to find the entry this would otherwise create. */
				match: S.json,
				/**
				 * 🚧 The entries the model that wrote this was shown, by id
				 * (`core:query/entries-named@1`'s `ids`). Read only with `match: { name }`: one entry it was shown, found by its
				 * name, is rewritten — its content replaced by this write's, its own name kept; one entry of that name it was not
				 * shown keeps what it says and gets this write's content as a new paragraph; an entry met only by one of its keys is
				 * not a match — a new entry is written and the result notes the entry whose key it met; two or more entries of that
				 * name change nothing for this write (`written: false`) and the result notes them; content equal to what the entry
				 * says changes nothing. A change to an entry of the lorebook is written there under **Full** on the owner's own
				 * lorebook (as the version at the session's date when it reads at one), and otherwise kept in the session's own book
				 * as a held change until applied; the result is `matched: true, written: false`, so no
				 * `core:event/lore-entry-created@1`. Absent: `match` behaves as described on `LoreMatch`.
				 */
				shown: S.json,
				/**
				 * 🚧 The cast member this entry is filed under — a `character:<id>` reference, resolved to that
				 * character's cast member in the book the entry lands in (the entry type's `anchor` role).
				 */
				bind: S.participantRef,
			},
			out: { main: S.writeResult, entryId: S.writeResult },
		},
	}),
)

/**
 * 🚧 Change an entry of the session's lorebook — its name, its content, its
 * typed fields (2026-10-21, Lair rewrite D2: *File as a room* on a room that
 * already exists, a draft's fields laid onto an entry a person wrote).
 *
 * `entry` names it as `link-lore-entries@1`'s `to` does: an entry id, the
 * write result of the write that made it, or a **name** resolved within the
 * session's own lorebook (case and surrounding space ignored; a name nothing
 * answers to, or two entries answer to, is refused with a sentence).
 *
 * Every in-port but `entry` is optional, and an absent one leaves that part
 * as it is. `fields` is a **patch**: the keys it names are laid over the
 * entry's stored fields and the rest kept, `null` clears one; it is checked
 * against the entry's own type as a patch (`fieldsFindings(type, fields,
 * { partial: true })`) at the review gate and at the commit, and a misfit is
 * refused with the field named. The type itself never changes — a room stays
 * a place.
 *
 * How the change lands is the host's: on the session's line, the way the
 * lorebook's own editor writes an edit there (an amendment where the line
 * amends). A change to an entry of the lorebook is written there under **Full** on
 * the owner's own lorebook (as the version at the session's date when it reads at one), and otherwise kept in the
 * session's own book as a held change until applied; a change to an entry of the own
 * book is written there, and the result of a session on the own-book route
 * carries `route: "own-book"` and the own book's `lorebookId`. `entry` names an entry the session reads, in the lorebook or
 * in its own book.
 * ⚠ It causes no event yet (🚧): `lore-entry-created` means a new
 * row, and a subscriber that needs edits waits for one of its own.
 *
 * 🚧 A history entry's re-date (its `year`, `month` or `day` fields) is checked as a person's re-date is: refused, with a sentence, onto a date its line already has a history entry for, or onto a day the line shares with its parent (change that day as an amendment instead).
 * @internal
 */
export const updateLoreEntry = pin(
	describeOutletDefinition({
		id: 'core:outlet/update-lore-entry@1',
		i18n: { name: { en: 'Change the lore entry' } },
		effects: 'write',
		/**
		 * What the change says may be retyped; which entry it changes may not
		 * — that is the run's identity, the rule `delete-message@1` states.
		 */
		review: { fields: ['name', 'content', 'fields'] },
		timeoutMs: 10000,
		ports: {
			in: {
				/** The entry to change: an id, a write result, or a name in the session's lorebook. */
				entry: S.json,
				/** Its new name. Absent: kept. */
				name: S.text,
				/** Its new content. Absent: kept. */
				content: S.text,
				/** Typed fields laid over the stored ones, key by key; `null` clears one. Absent: kept. */
				fields: S.json,
				/**
				 * 🚧 The messages this write was written from. Pass it when the write is a
				 * summary of the story; leave it off when it is a change in it (pass 6). Present, the write is committed: the
				 * session's settle line moves to the newest of them (not for a session whose scenes end by themselves: its write waits in the own book and Apply settles).
				 */
				sources: S.loreSources,
			},
			out: { main: S.writeResult, entryId: S.writeResult },
		},
	}),
)

/**
 * Link two lore entries (2026-09-17).
 *
 * ## The gap it closes
 *
 * `create-lore-entry@1` takes a name and a body and nothing else, so a genre
 * whose world has *shape* — a room with exits, a street that runs past a shop
 * — had one place to put that shape: the prose. Lair shipped writing an
 * `Exits:` line into the content and parsing it back out, which is a link with
 * no foreign key, no cascade and no second reader. The rows have existed all
 * along (an entry-ended `narrative_relationships` row, the same edge the
 * lorebook's own graph draws); no pipeline could write one.
 *
 * ## Both ends, and the one scope
 *
 * `from` is an entry id — or, straight off `create-lore-entry@1`, its
 * `entryId` write result, which is assignable to `row-ids@1`. `to`
 * is an id **or a name**, resolved within the session's own lorebook, case
 * and surrounding space ignored. A name is the half that makes the law below
 * survivable, and it is also the half that can be wrong in two ways, so both
 * are refused with a sentence: a name nothing answers to, and a name **two**
 * entries answer to — the second never picks one, because picking would link
 * the wrong room silently and a duplicate name is the author's to resolve.
 *
 * One lorebook, both ends — except on the own-book route. An edge whose ends
 * live in two books belongs to neither and the row carries one `lorebook_id`, so
 * where the write lands in the lorebook the session reads (**Full** for a session
 * whose scenes do not end by themselves, or a session whose lorebook is its own book alone) a cross-book link is refused rather than
 * repaired — the same rule the socket handlers hold, held again here because a
 * pipeline does not come through them. A session that reads a lorebook it may not
 * write (**Review changes**, **Off**, or a book someone else owns), or whose scenes
 * end by themselves (the result then carries `route: "own-book"` and the own
 * book's `lorebookId`, whatever the write mode), keeps the row in
 * its own book, and an end may be an entry of the own book or an entry of the
 * lorebook as the session reads it (entries only, never a cast member): an id is
 * found in the own book, else in the lorebook; a name is looked up in the own book
 * first, and only when none answers there in the lorebook (two answers refuse
 * within one book, never across). A link either book already holds is not written
 * again (`written: false`); an id in neither book is refused. The row is the
 * session's own: it reaches no other session until applied.
 *
 * ## After a create
 *
 * It may follow `core:outlet/create-lore-entry@1` in the same run (only the
 * live row is limited to one), linking by name what that write created — which is why
 * `to` takes one; a later run can do the same. Each write is its own
 * transaction, so a failed link leaves the entry behind. When the entry and
 * its links are one thought, `create-lore-entry`'s own `links` in-port writes
 * the edges in the row's transaction instead — the shape a room-builder wants.
 *
 * ## What the link says (2026-09-29)
 *
 * The row is a **relationship**, and it carries the relationship's whole
 * descriptor — the same four words the lorebook's own link form edits:
 *
 *  - `linkType` — the relationship type, read from the `from` end ("leads
 *    north to"). Free text in the row and free text here: the app's list is a
 *    vocabulary of *suggestions*, and nothing reads a relationship type
 *    semantically. The default is `leads to`.
 *  - `reverseLinkType` — the wording read from the `to` end ("leads south
 *    to"). **Empty is one way**, and one way is the default: direction is
 *    something a spec says, never a guess the host makes from the forward
 *    words. A symmetric wording repeats itself (`connects to` / `connects to`).
 *  - `name` — the relationship's own name ("the rusted iron door", "the King's
 *    Road"), empty for an unnamed way. ⚠ Something you can stand in is a place
 *    of its own, not a named link.
 *  - `description` — its description. (It was the port `label`; one column,
 *    one word, no alias.)
 *
 * ## Idempotent
 *
 * One way is one row, **as the session reads** (the app's
 * `linksOnReadingThatWay`): a link the session already reads — on its own
 * line or one it inherits, undated or dated at or before its moment — with
 * the same name (case aside) that says **everything** this one would (the same
 * words read from the same end, both ways when both are asked, or its true
 * mirror drawn from the far end) is **the standing row**. The outlet returns
 * its id and writes nothing, so a re-run, a swipe or a second turn never stacks
 * a room's ways out; `fromEntryId` is the row's own `from`. The standing row is
 * never rewritten: a pipeline's repeat does not edit a link a person may have
 * drawn or worded. And because this run did not make the row, the host neither
 * records it as the run's (an undo of the run must not delete it) nor reports a
 * write (`written: false`, so no `core:event/lore-link-created@1`).
 *
 * Refused with a sentence instead: a link that says only PART of this one (a
 * one-way door where both ways is asked — a second row would say that part
 * twice), and one that says it all but no longer stands (resolved, broken,
 * secret) — nothing the session reads states it, and a pipeline does not
 * reopen or reveal it.
 * @internal
 */
export const linkLoreEntries = pin(
	describeOutletDefinition({
		id: 'core:outlet/link-lore-entries@1',
		i18n: {
			name: { en: 'Link the lore entries' },
			description: {
				en: 'Draws a link between two entries of this session’s lorebook — a room’s way out, who keeps what, what stands near what.',
			},
		},
		effects: 'write',
		/**
		 * The link itself is what a reviewer judges, so its words both ways,
		 * its name and its description may be retyped. The
		 * two ends may not: they are the run's own identity, and a reviewer
		 * re-aiming them would link a pair nobody judged — the rule
		 * `delete-message@1` states.
		 */
		review: { fields: ['linkType', 'reverseLinkType', 'name', 'description'] },
		timeoutMs: 10000,
		causesEvent: 'core:event/lore-link-created@1',
		slots: {
			params: {
				kind: 'parameters',
				schema: {
					linkType: {
						type: 'string',
						default: 'leads to',
						quick: true,
						label: { en: 'Kind of link' },
						description:
							'What the link says, read from the entry it starts at — “leads north to”, “connects to”, “is inside”, “keeper of”.',
					},
					reverseLinkType: {
						type: 'string',
						default: '',
						label: { en: 'From there it…' },
						description:
							'What the link says read from the other end — “leads south to”, “holds”. Leave it empty for a way that only goes one way.',
					},
				},
			},
		},
		ports: {
			in: {
				/** The entry the link starts at — an id, or a write result. */
				from: S.rowIds,
				/**
				 * The entry it ends at: an id, or a **name** resolved within
				 * this session's lorebook. `json` because it is either — and
				 * every shape is assignable into `json`, so an id port, a
				 * write result and a text name all wire here.
				 */
				to: S.json,
				/** The relationship's own name — "the rusted iron door". Optional. */
				name: S.text,
				/** Its description. Optional. */
				description: S.text,
				/**
				 * 🚧 The messages this write was written from. Pass it when the write is a
				 * summary of the story; leave it off when it is a change in it (pass 6). Present, the write is committed: the
				 * session's settle line moves to the newest of them (not for a session whose scenes end by themselves: its write waits in the own book and Apply settles).
				 */
				sources: S.loreSources,
			},
			out: { main: S.writeResult, linkId: S.writeResult },
		},
	}),
)

/**
 * 🚧 How `create-lore-entry@1` finds the entry it would otherwise create (pass 8, R-h).
 * The host looks in the book it writes to, on the session's line, under the book's lock:
 * none → create; one → update it (as `update-lore-entry@1` would, fields as a patch); two or
 * more → REFUSED, the refusal naming every candidate (`'<name>' (entry <id>)`), retry with `entryId`.
 * `name` and `key` match within this write's own `entryType` (R-h's `{ type, name }` is that pair);
 * case and surrounding space ignored. `key` matches an entry whose trigger keys include it.
 * On the own-book route (a session that reads a lorebook it may not write, or whose scenes end
 * by themselves) the own book is
 * looked in first, and only with no hit there the lorebook's entries as the session reads
 * them; a hit there is a held change to that entry, not a duplicate. Two or more refuse
 * within one book, never across the two.
 * With `name`, the write's `shown` in-port (the entries the model was shown) decides whether a
 * match is rewritten or appended to: see `create-lore-entry@1`'s `shown`.
 * ⚠ Not an entry's `matchMode` (how its keys are matched in retrieval).
 * @experimental
 */
export type LoreMatch = { readonly entryId: number } | { readonly name: string } | { readonly key: string }

/**
 * One lore link a spec asks for — an element of
 * `core:outlet/create-lore-entry@1`'s `links` (2026-09-29).
 *
 * The same four words as `core:outlet/link-lore-entries@1`'s ports and
 * parameters, and as the `LoreLinkRow` a listing reads back: what you write is
 * what you read. A bare name, entry id or write result in `links` is the same
 * as `{ to }` with nothing else said.
 * @experimental
 */
export interface LoreLinkInput {
	/**
	 * The entry the link ends at: an entry id, the name of an entry in the
	 * session's lorebook (case and surrounding space ignored), or the write
	 * result of the write that made it.
	 */
	to: number | string | WriteResult
	/** The relationship type, read from the entry being saved. Absent is `leads to`. */
	linkType?: string
	/** The wording read from `to`'s end. Absent or empty is one way. */
	reverseLinkType?: string
	/** The relationship's own name — "the rusted iron door". Absent is unnamed. */
	name?: string
	/** Its description. */
	description?: string
}

/**
 * One lore link on a `core:query/lorebook-entries@1` row, listed when the
 * spec asks for `withLinks` (2026-09-29).
 *
 * **Said from the listed entry**: `to` is the far end, whichever end of the
 * relationship the listed entry is. A relationship drawn from here reads by
 * its relationship type; one drawn to here reads by its reverse type, and one
 * drawn to here with no reverse type (one way, inbound) is not listed at all —
 * it is no way out of here. Only relationships between two entries, standing
 * (active, not secret) on the session's line at its moment, with both ends
 * live and the far end one the wired `speaker` may see — or, with no speaker
 * wired, one every voice may see.
 * @experimental
 */
export interface LoreLinkRow {
	/** The relationship's id. */
	id: number
	/** The far end, named as the session's reading sees it (amendments applied). */
	to: { entryId: number; name: string }
	/** The wording read from the listed entry — "leads north to". */
	linkType: string
	/** The wording read from the far end back to here. Absent is one way. */
	reverseLinkType?: string
	/** The relationship's own name. Absent is unnamed. */
	name?: string
	/** Its description. Absent is none. */
	description?: string
}

// ── Graph build ─────────────────────────────────────────────────────────────

/**
 * The proposal, held for review.
 *
 * `effects: 'write'` and therefore gate-eligible, which is the mechanism behind
 * the rule that a graph build **stops at the review screen** and never applies
 * itself. Under `async` review the proposal is exactly that — a proposal — and
 * `write-result@1` is the shape that refuses to be mistaken for row ids.
 * @internal
 */
export const graphProposal = pin(
	describeOutletDefinition({
		id: 'core:outlet/graph-proposal@1',
		i18n: { name: { en: 'Propose graph changes' } },
		effects: 'write',
		/** The proposal is what the review screen exists to edit. */
		review: { fields: ['proposal'] },
		timeoutMs: 10000,
		causesEvent: 'core:event/graph-proposal-created@1',
		ports: {
			in: {
				proposal: S.json,
				/**
				 * 🚧 The messages this write was written from. Pass it when the write is a
				 * summary of the story; leave it off when it is a change in it (pass 6). Present, the write is committed: the
				 * session's settle line moves to the newest of them (not for a session whose scenes end by themselves: its write waits in the own book and Apply settles).
				 */
				sources: S.loreSources,
			},
			out: { main: S.writeResult, proposalId: S.writeResult },
		},
	}),
)

/**
 * Make a character: write one character card into the acting person's library.
 *
 * Takes `card` — a V3 card `{ spec: 'chara_card_v3', data }`, its `data`, or a
 * plain `{ name, description, personality?, scenario?, first_mes?,
 * mes_example?, creator_notes?, tags? }`, exactly what the app's card reader
 * takes. Writes one character row (or, under the person's library write mode,
 * a proposal for it); `characterId` is the new row's id, or absent while the
 * write waits.
 *
 * ⚠ The app, not the pipeline, judges the write: it finds the person acting
 * for the run, and their **library write mode** decides whether the card lands
 * now (Full), waits for them to accept it in the session (Review, the
 * default), or is refused (Off). A genre must also declare
 * `writes.library.characters`, or the host refuses the write.
 * @internal
 */
export const createCharacter = pin(
	describeOutletDefinition({
		id: 'core:outlet/create-character@1',
		i18n: { name: { en: 'Make a character' } },
		effects: 'write',
		/** R-15: the card a person may retype before it lands. */
		review: { fields: ['card'] },
		timeoutMs: 10000,
		ports: {
			in: { card: S.json },
			out: { main: S.writeResult, characterId: S.writeResult },
		},
	}),
)

/**
 * Change a character: edit the text fields of a character the acting person
 * may write to.
 *
 * Takes `characterId` and `changes` — an object of character profile names:
 * `name`, `description`, `personality`, `scenario`, `greetings` (`{ text,
 * groupOnly? }[]` — the whole list, replacing the card's) and
 * `exampleDialogues` (`string[]`). The change writes the card's **current
 * version**, those fields and nothing else; the fields it replaced are kept so
 * Back can restore them. `first_mes` and `mes_example` are no longer accepted
 * (owner 2026-11-05: new names now, old removed); any other key is refused.
 * The app judges the person (write rights on the character) and their library
 * write mode (Full, Review or Off); a genre must declare
 * `writes.library.characters`.
 * @internal
 */
export const updateCharacter = pin(
	describeOutletDefinition({
		id: 'core:outlet/update-character@1',
		i18n: { name: { en: 'Change a character' } },
		effects: 'write',
		/** R-15: the change a person may retype before it lands. */
		review: { fields: ['changes'] },
		timeoutMs: 10000,
		ports: {
			in: { characterId: S.json, changes: S.json },
			out: { main: S.writeResult, characterId: S.writeResult },
		},
	}),
)

/**
 * 🚧 Change a cast member of the session — one or more fields of their
 * character profile.
 *
 * `member` is `seated-member:<castMemberId>`, `player-seat:<seatId>` or a cast
 * member id, as `core:query/cast-member@1` takes it. `changes` is an object of
 * character profile fields (`CHARACTER_PROFILE_FIELDS`), each a new value in
 * the field's own shape or `{ follow: true }` (read that field from the
 * member's card again; refused for a card-less member). Other keys are
 * refused, never dropped.
 *
 * 🚧 `changes` may also carry `nodeState` — one of `CAST_STATE_WORDS` (`active`, `deceased`, `missing`, `departed`; SDK `ties.ts`) — and `nodeVisibility` — `normal`, `legendary` or `hidden` — beside the profile fields: the member's state and visibility on the graph. Checked against those words (another word is refused, never dropped), and dated at the session's story time and tied to the turn like the profile fields.
 *
 * How it lands is the host's: one story write — a cast version dated at the
 * session's story time and tied to the turn, so Back takes it with the turn; a
 * second change in the same turn and moment updates that version (coalesces).
 * The genre's `writes.lore` and the session's lore write mode decide where:
 * the book's line, or under Review / Off the session's own notes (an overlay
 * of the member).
 *
 * A genre must place it: the Dungeon Crawler places it to mark the fallen
 * deceased (2026-11-10). ⚠ It causes no event yet
 * (🚧). `castVersionId` is the cast version written.
 * @experimental
 */
export const updateCastMember = pin(
	describeOutletDefinition({
		id: 'core:outlet/update-cast-member@1',
		i18n: { name: { en: 'Change a cast member' } },
		effects: 'write',
		/**
		 * What the change says may be retyped; which member it changes may not
		 * — that is the run's identity, the rule `update-lore-entry@1` states.
		 */
		review: { fields: ['changes'] },
		timeoutMs: 10000,
		ports: {
			in: {
				/** The member to change: `seated-member:<id>`, `player-seat:<id>`, or a cast member id. */
				member: S.json,
				/** `{ [profile field]: value | { follow: true } }`, plus `nodeState` / `nodeVisibility` (see above). */
				changes: S.json,
			},
			out: {
				main: S.writeResult,
				/** The cast version written. */
				castVersionId: S.writeResult,
			},
		},
	}),
)

/**
 * 🚧 **Note who knows an entry** (kn-4b, 2026-11-16; owner 2026-11-15: "lets add SDK api for it as
 * well, though we won't plug it in anywhere"): a step states that **one cast member came to know one
 * lorebook entry** in play, or no longer does. It writes a **knowledge tie** of one of play's two
 * kinds: `was_told` or `has_been_there`. No shipped genre or preset places it.
 *
 * `member` is `character:<cardId>`, `seated-member:<castMemberId>`, `player-seat:<seatId>` or a cast
 * member id, of this session. `entry` is an entry id, a write result, or a name in the session's
 * lorebook, resolved as `link-lore-entries@1`'s `to` is (a name nothing answers to, or two entries
 * answer to, is refused). One member and one entry per write: to note many, place it inside an
 * `each` clause (its `max` is mandatory).
 *
 * - **Play's kinds only.** It never writes the hand kinds `knows` / `kept_from`, and never ends or
 *   changes a tie a person set. When an active hand tie (`knows` or `kept_from`) already exists for
 *   the pair, nothing is written (`written: false`) and the receipt names it.
 * - **Once.** A pair that already has a live tie of the same kind is not written again
 *   (`written: false`).
 * - **`end: true`** ends play's live ties for the pair (both kinds); a hand tie stays.
 * - **Where it lands.** On a lorebook the session's owner owns, with the lore write mode on
 *   **Full**: in the lorebook, on the session's line, dated at the session's story date. Otherwise
 *   (Review changes, Off, a lorebook someone else owns, no lorebook): in the session's notes, as the
 *   session's own tie, offered in Apply (a tie on an entry made in the notes goes with that entry).
 *   Back and a swipe take it back with the reply that wrote it, until it is applied.
 * - **Refused** for a genre whose lorebook is a reference (`writes.lore`), for a member or entry
 *   outside the books the session reads, and without a session.
 *
 * ⚠ It does not set or clear an entry's **not common knowledge** mark: that is the lorebook owner's
 * own choice, and no outlet writes it. ⚠ Not
 * `link-lore-entries@1` (a link between two entries). It causes no event.
 * @experimental
 */
export const noteEntryKnowledge = pin(
	describeOutletDefinition({
		id: 'core:outlet/note-entry-knowledge@1',
		i18n: {
			name: { en: 'Note who knows an entry' },
			description: {
				en: 'Notes that a cast member came to know a lorebook entry, by being told or by having been there, or that they no longer do.',
			},
		},
		effects: 'write',
		/** Which member, which entry and how they came to know it are the run's identity: nothing to retype. */
		review: { fields: [] },
		timeoutMs: 10000,
		slots: {
			params: {
				kind: 'parameters',
				schema: {
					knowledgeKind: {
						type: 'enum',
						of: ['was_told', 'has_been_there'],
						members: [
							{ key: 'was_told', label: { en: 'Was told' } },
							{ key: 'has_been_there', label: { en: 'Has been there' } },
						],
						default: 'was_told',
						label: { en: 'How they came to know it' },
						description: {
							en: 'Was told: someone said it in front of them. Has been there: they were at the place.',
						},
					},
					end: {
						type: 'boolean',
						default: false,
						label: { en: 'No longer knows it' },
						description: {
							en: 'Ends what play noted for this member and entry instead of noting it. A tie the lorebook’s owner set stays.',
						},
					},
				},
			},
		},
		ports: {
			in: {
				/** The cast member: `character:<id>`, `seated-member:<id>`, `player-seat:<id>`, or a cast member id. */
				member: S.json,
				/** The entry: an id, a write result, or a name in the session's lorebook. */
				entry: S.json,
			},
			out: {
				main: S.writeResult,
				/** The knowledge tie written, or the one that already stood. */
				tieId: S.writeResult,
			},
		},
	}),
)

/**
 * Make a lorebook: write one lorebook into the acting person's library.
 *
 * Takes `lorebook` — a lorebook document as Lorebooks › Import reads it (a
 * SillyTavern world-info JSON is the safe shape: `{ name, description?,
 * entries }`). Writes a lorebook and its entries (or, under the person's
 * library write mode, a proposal for them); `lorebookId` is the new book's id.
 * The app judges the person and their library write mode (Full, Review or
 * Off); a genre must declare `writes.library.lorebooks`.
 * @internal
 */
export const createLorebook = pin(
	describeOutletDefinition({
		id: 'core:outlet/create-lorebook@1',
		i18n: { name: { en: 'Make a lorebook' } },
		effects: 'write',
		/** R-15: the book a person may retype before it lands. */
		review: { fields: ['lorebook'] },
		timeoutMs: 10000,
		ports: {
			in: { lorebook: S.json },
			out: { main: S.writeResult, lorebookId: S.writeResult },
		},
	}),
)
