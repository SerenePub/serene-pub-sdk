<script lang="ts">
	import { messageEnvoySlug } from "@serene-pub/core-catalog/conversation"
	import MessageComposer from "./MessageComposer.svelte"
	import MessageControls from "./MessageControls.svelte"
	import {
		enabledWhenState,
		quickRowActions,
		SPEAK_VERB_KEYS,
		verbKeyOf,
		verdictOf
	} from "@serene-pub/core-catalog/conversation"
	import { actionIdentity, foldedSectionsOf } from "@serene-pub/sdk/component"
	import MessagePartsView from "./MessagePartsView.svelte"
	import MessageMediaStrip from "./MessageMediaStrip.svelte"
	import { mediaSrc, mediaStripItems, viewImageParams } from "./mediaStrip"
	import MessageStateLedger from "./MessageStateLedger.svelte"
	import SpokenLine from "./SpokenLine.svelte"
	import { isSpeaking, readAloudOf, playlistOf, spokenAudioItems, spokenOf, spokenPendingOf, spokenPlaybackOf } from "./spokenLine"
	import { useWidgetContext } from "../context"
	import { isDiceLine, staleOf, storyDayText, storyTimeText } from "@serene-pub/core-catalog/conversation"
	import { formatStoryTimeAs, storyTimePartsOf } from "@serene-pub/core-catalog/session-state"
	import { messageStoryTime, type StoryTimeSpelling } from "./sceneMarks"
	import { untrack } from "svelte"
	import { composerSendShownOf } from "../composer/target"
	import { useConversation } from "./conversation.svelte"
	import type { MessageV1, WidgetAction } from "@serene-pub/sdk/component"

	/**
	 * One line of the conversation (C0b). It is handed its row and where it
	 * sits; everything else is the conversation's (`useConversation`) — who
	 * spoke, what the viewer controls, what is being edited or selected — and
	 * every press is one of its verbs.
	 */
	interface Props {
		msg: MessageV1
		index: number
		isLastMessage: boolean
		/**
		 * Folio (PLAN-core-widgets §3.7): the line is a paragraph of one
		 * block of prose. Only its content is drawn — no avatar, identity
		 * or controls cell, so no name row, time or swipes (not rendered,
		 * never merely hidden) — and its menu, its edit's Save and Cancel,
		 * the selection's choices and Stop sit in `messages.folio-controls`
		 * at the paragraph's edge. The element, its `#message-<id>` and its
		 * `data-msg-*` stay, so j/k, anchors and the state overlays hold.
		 */
		folio?: boolean
		/**
		 * 🚧 The line's place among the lines shown on its lane, for its
		 * accessible name (PLAN-dc-after-walk2 Q3-6, the walk's #49: "Message 3
		 * of 15" counted every channel's rows). Absent: every row the log holds.
		 */
		place?: { n: number; of: number }
		/** 🚧 Dialogue box only: passed to the spoken line (`SpokenLine`'s `atReadingPlace`). Messages never sets it. */
		atReadingPlace?: boolean
	}

	let { msg, index, isLastMessage, folio = false, place, atReadingPlace = false }: Props = $props()

	const conv = useConversation()
	const line = $derived(conv.line(msg.id))
	const allMessages = $derived(conv.ctx.messages.v1)
	const hasGeneratingMessage = $derived(conv.anyGenerating)
	/**
	 * One Stop for a reply: the composer offers it for the newest row while
	 * it shows Send, so that row draws none of its own. An older row still
	 * generating keeps its pill; so does any row when Send is hidden, no
	 * composer follows this log, or the host has not said (a missing answer
	 * reads as not shown).
	 */
	const composerStops = $derived(isLastMessage && composerSendShownOf(conv.dossier) === true)
	const extendRefusal = $derived(conv.dossier?.extendRefusal)
	const isSummarizationMode = $derived(conv.select.active)
	const isSelected = $derived(conv.select.ids.has(msg.id))
	const scened = $derived(conv.isScened(msg.id))

	/**
	 * The unified widget envelope (PLAN 25, ruled 2026-08-30). Present at the
	 * one real site — SessionLayout renders the `messages` widget's snippet
	 * inside a `WidgetHost`, and Svelte resolves context where a snippet RENDERS
	 * rather than where it was declared, so the host's ctx reaches down here.
	 * Undefined anywhere else (a standalone mount, a test), which is why every
	 * read below keeps its prop as the fallback.
	 */
	const widget = useWidgetContext()
	const ctx = $derived(widget?.current)

	/**
	 * The first two of this component's ~16 `onXxx` callbacks to move onto the
	 * envelope, because they are the two that were already action-shaped — a
	 * verb plus this message as its subject, which is exactly `ctx.action`'s
	 * signature.
	 *
	 * The two routes are the SAME call, not two spellings of a similar one:
	 * the envelope's `invoke` resolves the identity against `ctx.actions.v1`
	 * and hands the press to the host's `actionDispatch`, whose `fire` IS
	 * +page's `fireOfferedAction` — the one the prop reaches through
	 * `fireMenuAction`. One function, one emit, one permission check, so the
	 * run is named and the narrator's modal opens whichever way it was
	 * pressed. `ctx.action` (⏳) remains the block lane's fallback and lands
	 * on the same function by way of `handleFrameAction`.
	 */
	/**
	 * A contributed action fired from the options menu or the quick row
	 * (19 §4), its identity riding along (W1) so the server checks THAT
	 * declaration and runs THAT spec.
	 */
	function fireOfferedAction(action: WidgetAction, m: MessageV1) {
		conv.invoke(actionIdentity(action), m)
	}

	/**
	 * A declared block action inside a parts-native body (20 §6). `action`
	 * is the identity the block was stamped with by the outlet that wrote it
	 * (W-E) — carried, never chosen here — so the server checks THAT
	 * declaration; a block with none fires legacy (the owner floor).
	 */
	function fireBlockAction(
		fn: string,
		m: MessageV1,
		payload?: Record<string, unknown>,
		action?: string,
		blockId?: string
	) {
		// ⏳ `action`, not `invoke`: a block's `action` is the identity the
		// OUTLET stamped it with (W-E), which need not be listed in any venue of
		// this session, and `invoke` refuses a reference no venue lists. The
		// host forwards all five arguments, so the identity and the block
		// survive the hop and the server holds the press to the block's
		// addressee.
		conv.ctx.action(fn, m.id, payload, action, blockId)
	}

	const messageCount = $derived(conv.messageCount)

	/**
	 * The face beside this line (DESIGN-sprites §7). With the messages widget's
	 * `avatarFace` setting at `sprite`, a line shows the sprite it was SHOWN —
	 * set and label recorded on the line itself, so scrolling back past an
	 * outfit change keeps the old outfit on the old lines. The default is the
	 * avatar, because a face per line is busy in the bubble skins. The message
	 * id picks among a label's variants, so one line always shows one image.
	 */
	let showLineSprite = $derived(
		(ctx?.settings?.v1 as { avatarFace?: string } | undefined)?.avatarFace ===
			"sprite"
	)
	let faceSrc = $derived(
		showLineSprite ? (line.speaker.sprite ?? line.speaker.face) : line.speaker.face
	)
	const narratorDisplayName = $derived(
		msg.metadata?.narratorName || "Narrator"
	)
	/** Who this message is from, as the header prints it. */
	const displayName = $derived(
		msg.isNarratorResponse ? narratorDisplayName : line.speaker.name
	)
	/**
	 * The member a role-named line belongs to (R4): "Dungeon Master · jody"
	 * on a shared session's persona-less line, drawn muted after the name.
	 * The page sends it only when the session has more than one member.
	 */
	const speakerMember = $derived(
		msg.isNarratorResponse ? undefined : line.speaker.member?.trim() || undefined
	)
	/** The disc a speaker with no picture gets: their initial. */
	const avatarInitial = $derived(
		displayName.trim().charAt(0).toUpperCase() || "?"
	)
	const isGreeting = $derived(!!msg.metadata?.isGreeting)

	/** The narrator's own turn: `every` rounds when the host stamped it, else 0. */
	const turnCauseEvery = $derived.by(() => {
		const cause = msg.metadata?.turnCause
		return cause?.via === "unprompted" && Number.isInteger(cause.every) && cause.every > 0
			? cause.every
			: 0
	})
	const causeText = $derived.by(() => {
		const n = turnCauseEvery
		if (n === 1) return "Narrator's turn (every round)"
		const tens = n % 100
		const suffix =
			tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"
		return `Narrator's turn (every ${n}${suffix} round)`
	})
	/**
	 * 🚧 A **table line**: the table's own line — a Dungeon Crawler roll line
	 * — said in no voice. Drawn as its content alone, as a folio paragraph
	 * is: no face, no name, no controls; its own glyph (⚄, ☠) is the marker.
	 * `data-msg-table-line` is what the widget stylesheet and a pack key its
	 * look off. Since PLAN-rulesets §30 (2026-10-16) such a line lives on the
	 * `table` channel and this copy draws it inline under the line it belongs
	 * to (`interleave`); ⏳ a row written before then carries
	 * `metadata.tableLine` on the story itself, and a faceless lane note
	 * (the interview's "Name: Ann.") still does. 🚧 So does a row anchored to
	 * another (`metadata.anchorMessageId`, the host's table row) wherever it is
	 * drawn: a Planner lane's "Noted for the story: …" is the table's, never
	 * the Narrator's (the 100-turn walk, #24).
	 */
	const tableLine = $derived(
		msg.metadata?.tableLine === true ||
			(msg.metadata as { anchorMessageId?: unknown } | undefined)?.anchorMessageId != null ||
			conv.isInterleaved(msg)
	)
	/**
	 * 🚧 The genre regenerates whole turns (`retake` listed among the extra
	 * actions): a failed row's press is a Regenerate, and reads as one.
	 */
	const retakes = $derived.by(() => {
		const extra = (conv.ctx.actions?.v1 as Record<string, { primary?: Array<{ key?: string; specSlug?: string }>; overflow?: Array<{ key?: string; specSlug?: string }> }> | undefined)?.extra
		return [...(extra?.primary ?? []), ...(extra?.overflow ?? [])].some((a) => a.key === "retake" && a.specSlug === "core")
	})
	/**
	 * 🚧 A **dice line** (Lair rewrite D3): the rules speaking — a roll form,
	 * a dice result, or a roll form's answer (`isDiceLine`). Drawn whole,
	 * under its speaker (the Lair's Oracle), as mechanics rather than speech:
	 * `data-msg-dice-line` is what the widget stylesheet and a pack key the
	 * look off. ⚠ Not a table line, which is drawn in no voice.
	 */
	// `isDiceLine` only ever finds the row this line answers: hand it that one.
	const diceAsked = $derived(conv.rowById(Number(msg.metadata?.answersForm?.messageId)))
	const diceLine = $derived(!tableLine && isDiceLine(msg as never, (diceAsked ? [diceAsked] : []) as never))
	/** Only the content cell is drawn: a folio's paragraph, or a table line. */
	const contentOnly = $derived(folio || tableLine)
	// Two independent classifications the style packs (sessionLayout skins) key
	// off. The one SessionMessage renders every layout; these attributes are
	// what a bubbles/compact/moonlit skin uses for alignment, colour and
	// avatar placement.
	//   data-msg-role   = user | assistant | narration  (who's speaking, by turn)
	//   data-msg-author = persona | character | narrator (which entity kind)
	// They usually agree (a persona speaks as 'user', a character as 'assistant')
	// but are kept separate so a skin can leverage either — e.g. impersonation,
	// or group chats where the split matters.
	const msgRole = $derived(
		msg.isNarratorResponse
			? "narration"
			: msg.role === "user"
				? "user"
				: "assistant"
	)
	/** An envoy's line (U5g): named by reference, no character row behind it. */
	const isEnvoy = $derived(messageEnvoySlug(msg) !== null)
	const msgAuthor = $derived(
		msg.isNarratorResponse
			? "narrator"
			: msg.personaId != null
				? "persona"
				: msg.characterId != null
					? "character"
					: isEnvoy
						? "envoy"
						: "unknown"
	)
	const canControl = $derived(line.controllable)
	// 🚧 The swipe arrows, retry and extend read the rerun verdict; edit,
	// hide and delete the line's own (ruled 2026-10-15).
	const canRerun = $derived(line.rerunnable ?? canControl)
	const showSwipes = $derived(line.swipes.show)
	/**
	 * The swipe arrow's gate is the swipe verb's own enabled-when (U5e,
	 * review W3): the list's verdict, then the `item.*` predicates — the
	 * newest row, a swipe to take — judged against this row exactly as the
	 * ⋮ menu's Swipe entry and the server's door judge them, so the arrow
	 * and the entry can never disagree. `canSwipeRight` (the page's older
	 * compound) is ⏳ unread here since U5e and kept on the prop chain one
	 * release. With no listed swipe verb (an older server) the arrow is
	 * open to the item rule alone.
	 */
	const swipeWhen = $derived.by(() => {
		// 🚧 A run that holds re-runs greys the arrow with its sentence, as the verb is.
		const waitFor = conv.dossier?.rerunWaitsFor
		if (waitFor) return [true, waitFor] as const
		const listed = [
			...(venueActions?.primary ?? []),
			...(venueActions?.overflow ?? [])
		].find((a) => a.specSlug === "core" && a.key === "swipe")
		if (!listed) return [false, undefined] as const
		return enabledWhenState({
			msg,
			isLastMessage,
			canControl: canRerun,
			refOfMember: conv.refOfMember,
			...verdictOf(listed)
		})
	})
	// The model's reasoning, for the active swipe — native (Ollama's
	// `message.thinking`, a `reasoning_content` field) or lifted out of the
	// text by the host. It streams in as it arrives: the host's live row
	// writes it beside the body on every frame, so the fold fills while the
	// reply is still reasoning.
	const reasoningContent = $derived(msg.metadata?.reasoning || "")
	const hasReasoning = $derived(reasoningContent.trim().length > 0)

	// Optional per-trigger focus note for a Narrator response (e.g. "Focus on
	// the weather turning stormy") — set once at trigger time, see sessions.ts's
	// narratorMessage.metadata.narratorInstructions.
	const narratorInstructionsContent = $derived(
		msg.metadata?.narratorInstructions || ""
	)
	const hasNarratorInstructions = $derived(
		narratorInstructionsContent.trim().length > 0
	)

	let isReasoningExpanded = $state(false)
	let isNarratorInstructionsExpanded = $state(false)

	// The shown alternative's folded sections (B4) — for a row that arrives
	// without its parts (a streamed frame's announce, a swipe), which the
	// parts view would otherwise draw. Expanded state by position.
	const foldedSections = $derived(foldedSectionsOf(msg.metadata))
	let expandedSections = $state<Record<number, boolean>>({})

	// The edit buffer: the widget owns edit mode (`conv.edit`); the row's text
	// is copied in when editing starts, and saving is the `edit` verb.
	const isEditing = $derived(conv.edit.id === msg.id)
	let editContent = $state("")
	$effect(() => {
		if (isEditing) editContent = untrack(() => msg.content)
	})
	// Parts-native rendering (20 §13 phase 2): when the server attached the
	// message's typed parts and the message is settled, the body — reasoning
	// and section collapsibles included — renders from them. Streaming,
	// errors, and unenriched broadcasts fall back to the legacy fields, which
	// are parity-identical by construction.
	const partsNative = $derived(
		!!msg.parts?.length && !msg.isGenerating && !msg.error && !isEditing
	)

	const isEditDirty = $derived(isEditing && editContent !== msg.content)
	// Empty is blocked as well as unchanged: clearing a message to nothing
	// leaves an unreadable stub in the thread, and Delete is the control that
	// actually expresses that intent.
	const canSaveEdit = $derived(isEditDirty && editContent.trim().length > 0)

	/** A `date` column carries the day only; a time of day needs a timestamp. */
	const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/

	/** The forward arrow's name on a reply with one version: a swipe keeps the version it leaves. */
	const LONE_SWIPE_TITLE = "Write another version; this one is kept"

	/**
	 * The line's real time, in the reader's own locale. A reply reads the
	 * `replyWrittenAt` stamp its last finishing write left in the metadata;
	 * a row without one (an older reply, any non-reply) reads `createdAt`,
	 * which is a day-precision `date` column on this row (20 §5), so a value
	 * with no time of day in it reads `updatedAt`, which is a timestamp.
	 */
	const realAt = $derived.by((): Date | null => {
		const written = msg.metadata?.replyWrittenAt
		if (typeof written === "string") {
			const w = new Date(written)
			if (!Number.isNaN(w.getTime())) return w
		}
		const created: unknown = msg.createdAt
		const stamp =
			typeof created === "string" && DAY_ONLY.test(created)
				? (msg.updatedAt ?? created)
				: (created ?? msg.updatedAt)
		if (!stamp) return null
		const at =
			stamp instanceof Date ? stamp : new Date(stamp as string | number)
		return Number.isNaN(at.getTime()) ? null : at
	})

	/**
	 * 🚧 The line's time in the story, when it has one: the stamp the row was
	 * written with, through the book's calendar (the dossier's
	 * `storyCalendar`) and the copy's `timeFormat`. Null on an unstamped row,
	 * which keeps its real time.
	 */
	const storyTime = $derived.by(() => {
		const calendar = conv.dossier?.storyCalendar ?? null
		const format = (widget?.current.settings.v1 as Record<string, unknown> | undefined)
			?.timeFormat
		const spell: StoryTimeSpelling = {
			full: (t) => storyTimeText(t, calendar),
			as: (t, f) => formatStoryTimeAs(storyTimePartsOf(t, calendar), f),
			day: (t) => storyDayText(t, calendar)
		}
		return messageStoryTime(msg, spell, typeof format === "string" ? format : null)
	})

	/** The clock beside the name: the story's time, else the real one. */
	const messageTime = $derived(
		storyTime?.text ??
			realAt?.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) ??
			""
	)

	/** The hover: the story time with when it was written, else the full real time. */
	const messageTimeTitle = $derived.by(() => {
		const real = realAt?.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
		if (storyTime) return real ? `${storyTime.full} · written ${real}` : storyTime.full
		return real
	})

	/**
	 * What the ember dot beside the name says while a reply is being made:
	 * the run's own status (R-19) — *Jasmine is thinking*, *Jasmine is
	 * reasoning* while the model's trace streams, *Jasmine is typing*,
	 * *loading the model* — resolved in the reader's language. A
	 * row with none says *working* until its run's first status lands.
	 */
	const generatingStatus = $derived(
		conv.statusText(msg.generationStatus) || conv.t("working")
	)

	// ── the quick actions ────────────────────────────────────────────────
	// The message venue's PRIMARY set (R-15 `quick`, U5c), one click away on
	// the row itself — core's verbs and a plugin's `quick` message action
	// alike (S8) — each shown on exactly the messages the ⋮ menu offers it
	// on and only while the menu would have it enabled, through the one verb
	// table both read (`quickRowActions`). The menu keeps the full list,
	// including the entries that are disabled and explained. Stop is the
	// primary set's too, but it has its own pill below rather than an icon.
	//
	// The list arrives on the widget envelope when a host provides one, the
	// prop otherwise; with neither, the floors alone.
	const venueActions = $derived(
		ctx?.actions?.v1?.message as
			| { primary: WidgetAction[]; overflow: WidgetAction[] }
			| undefined
	)
	// Why this pub cannot speak (dossier `speech`), shared by the quick row and the ⋮ menu.
	const speechReason = $derived(
		conv.dossier?.speech?.canSpeak === false ? conv.dossier.speech.reason : undefined
	)
	const quickActions = $derived(
		quickRowActions(venueActions?.primary ?? [], {
			msg,
			isLastMessage,
			editing: conv.edit.id !== null,
			hasGeneratingMessage,
			canControl,
			canRerun,
			// 🚧 A kept turn's row the host would refuse to delete (★9).
			canDelete: line.deletable ?? true,
			waitFor: conv.dossier?.rerunWaitsFor,
			extendRefusal,
			speechReason: speechReason
		}, (a) => SPEAK_VERB_KEYS.includes(verbKeyOf(a)))
	)
	// The speak verbs are not icons of their own: the heading's ONE speech
	// icon is the line's audio (heading audio control, 2026-10-29) or, with
	// none, the contributed *Read aloud*. *Say it as…* lives in the ⋮ menu.
	const readAloudQuick = $derived(quickActions.find((q) => q.action.key === "read-aloud") ?? null)
	const otherQuickActions = $derived(quickActions.filter((q) => !isSpeakVerb(q.action)))

	/**
	 * A quick icon fires the same handler the menu's row does: core's verbs
	 * to the page's handlers, a contributed action through `fireOfferedAction`
	 * with this message as the subject.
	 */
	function fireQuick(_e: Event, action: WidgetAction) {
		if (action.specSlug !== "core") return fireOfferedAction(action, msg)
		if (action.key === "edit") return conv.edit.start(msg)
		if (action.key === "swipe") return conv.swipe(msg, "right")
		conv.invoke(action.key, msg)
	}

	/** The swipe counter is drawn only where there is a history to count. */
	const swipes = $derived(msg.metadata?.swipes)
	const hasSwipeHistory = $derived(
		swipes?.currentIdx !== null &&
			swipes?.currentIdx !== undefined &&
			!!swipes?.history &&
			swipes.history.length > 1
	)

	function handleMessageUpdate() {
		if (!canSaveEdit) return
		conv.edit.save(msg, editContent)
	}

	function toggleReasoning() {
		isReasoningExpanded = !isReasoningExpanded
	}

	function toggleNarratorInstructions() {
		isNarratorInstructionsExpanded = !isNarratorInstructionsExpanded
	}

	/**
	 * The media strip's files (composer attachments plan §3.4): read off the
	 * row's parts in EVERY state — settled, legacy text, editing, generating —
	 * so an attachment never disappears while its line is edited or a reply
	 * streams beside it. The parts view no longer draws them inline.
	 */
	const allMediaItems = $derived(
		mediaStripItems(msg.parts, msg.activeRevisions ?? { "0": 0 })
	)

	// 🚧 The spoken line (speech build, E3): a line with `metadata.spoken`
	// plays its audio in the spoken line under the strip, so the strip
	// leaves that one file out (a gone file reads "Not spoken yet" there,
	// never a broken player).
	const spoken = $derived(spokenOf(msg.metadata))
	const spokenItems = $derived(spoken ? spokenAudioItems(allMediaItems, spoken) : [])
	/** The take's first file: what the line's key, Say it again and a gone file read. */
	const spokenAudio = $derived(spokenItems[0] ?? null)
	// A speak run in flight (`metadata.spoken.pending`) mounts the spoken line
	// even before the line has audio: it reads *Speaking…* with a Stop.
	const spokenPending = $derived(spokenPendingOf(msg.metadata))
	const mediaItems = $derived(
		spokenItems.length
			? allMediaItems.filter((i) => !spokenItems.some((s) => s.partId === i.partId))
			: allMediaItems
	)
	/**
	 * The speak verbs the message venue lists — `core:spec/speak-message`'s
	 * *Read aloud* and *Say it as…* (contributed actions, not core verbs) —
	 * by key; none listed, none drawn. Fired through `fireOfferedAction`
	 * like the menu's own rows, so the server checks that declaration.
	 */
	const SPOKEN_VERB_KEYS = ["read-aloud", "say-it-as"]
	const spokenVerbActions = $derived(
		SPOKEN_VERB_KEYS.flatMap((key) => {
			const a = [...(venueActions?.primary ?? []), ...(venueActions?.overflow ?? [])].find(
				(x) => x.specSlug !== "core" && x.key === key && x.specSlug.includes("speak-message")
			)
			return a ? [a] : []
		})
	)
	// Under a line that has audio, *Read aloud* reads as what it does there:
	// **Say it again** (design §6.4); once its file is gone it is *Read
	// aloud* again. The ⋮ menu keeps the declared name.
	const spokenVerbs = $derived(
		spokenVerbActions.map((a) => ({
			key: a.key,
			name: a.name,
			...(a.key === "read-aloud" ? { againName: conv.t("Say it again") } : {}),
			description: a.description,
			disabled: !a.canAct
		}))
	)
	// Stop is the line's own `stop` verb carrying the run to cancel; the host
	// cancels that run through its run-cancel path.
	const stopSpoken = (runId: string) => void conv.invoke("stop", msg, { runId })
	function fireSpokenVerb(key: string) {
		const a = spokenVerbActions.find((x) => x.key === key)
		if (a) fireOfferedAction(a, msg)
	}

	// ── the speak verbs in the quick row ─────────────────────────────────
	// Read aloud and Say it as… sit in the message venue's primary set like
	// every quick icon; this only decides how each READS on this line. A line
	// with audio says *Say it again*; a live speak run gives both way to one
	// Stop. A run seen live and gone since is over (see `isSpeaking`).
	let seenLiveRun = $state<string | null>(null)
	$effect(() => {
		const p = spokenPending
		if (p && conv.dossier?.liveRunIds?.includes(p.runId)) seenLiveRun = p.runId
	})
	const speaking = $derived(isSpeaking(spokenPending, conv.dossier?.liveRunIds, seenLiveRun))
	/** The audio part the strip found gone (404): the heading reads Read aloud again, not Say it again. */
	let goneSpokenPart = $state<number | null>(null)
	/** The line's audio is there to play: present, not found gone, and the viewer's playback is not `never`. */
	const hasAudio = $derived(
		!!spokenAudio && spokenAudio.partId !== goneSpokenPart && spokenPlaybackOf(conv.dossier) !== "never"
	)
	const linePlaying = $derived(
		conv.speech.isPlaying(msg.id, "line") || conv.speech.isPlaying(msg.id, "menu")
	)
	const speechSlot = $derived(speaking || hasAudio || !!readAloudQuick)
	const showQuickActions = $derived(
		!isSummarizationMode && !isEditing && (otherQuickActions.length > 0 || speechSlot)
	)
	/** What the ⋮ menu's speech group and ⋮ › Speech need, passed as one object rather than recomputed there. */
	const speechForMenu = $derived({
		src: hasAudio && spokenAudio ? mediaSrc(spokenAudio.assetId) : null,
		playlist: hasAudio ? playlistOf(spokenItems) : null,
		hasAudio,
		// The line has a take on file (whatever the viewer's playback): Read aloud reads Say it again.
		sayItAgain: !!spokenAudio && spokenAudio.partId !== goneSpokenPart,
		speaking,
		runId: speaking && spokenPending ? spokenPending.runId : null,
		playback: spokenPlaybackOf(conv.dossier),
		onStop: stopSpoken,
		onGone: (partId: number) => (goneSpokenPart = partId)
	})
	const isSpeakVerb = (a: WidgetAction) => SPEAK_VERB_KEYS.includes(verbKeyOf(a))
	/** One speak icon's presentation on this line. */
	function speakLook(action: WidgetAction): { icon: string; name: string } {
		if (action.key === "read-aloud" && spokenAudio && spokenAudio.partId !== goneSpokenPart)
			return { icon: "rotate-ccw", name: conv.t("Say it again") }
		return { icon: action.icon || "volume-2", name: action.iconAlt || action.name }
	}
	/** The speak icons give way to ONE Stop while the line's run is live. */
	const stopSpeakingFirst = $derived(
		speaking && !!spokenPending ? spokenPending.runId : null
	)

	// An image inside the rendered text is the host's markup; `sp-message-body`
	// raises `open-image` with its address.
	const openImage = (e: CustomEvent<{ src: string }>) =>
		void conv.request("view-image", { src: e.detail.src })
</script>

<!-- A <div>, not an <li>: SessionContainer already wraps each message in its own
     <li> (the row that carries `--sp-scene`), so an <li> here nests a list item
     inside a list item — invalid HTML that confuses assistive-tech list
     semantics. The role="article" below is what carries the semantics.

     The four cells are the style packs' contract: avatar, identity, controls,
     content — plus the media strip, a fifth cell under content when the
     message has files — and the `data-msg-*` attributes a pack keys its look off. Every
     element is a widget part (`messages.message-*`, STYLE-GUIDE §6.16): no look
     here; the default widget stylesheet draws them, and a pack restyles them.
     Folio draws the content cell alone (and the media strip under it): the
     line is a paragraph, and the stage it sits on says so (`messages.folio`). -->
<div
	id="message-{msg.id}"
	data-widget-part="messages.message"
	data-msg-role={msgRole}
	data-msg-author={msgAuthor}
	data-msg-state={isEditing
		? "editing"
		: isSummarizationMode
			? isSelected
				? "selected"
				: "dim"
			: "normal"}
	data-msg-generating={msg.isGenerating ? "" : undefined}
	data-msg-hidden={msg.isHidden ? "" : undefined}
	data-msg-greeting={isGreeting ? "" : undefined}
	data-msg-table-line={tableLine ? "" : undefined}
	data-msg-dice-line={diceLine ? "" : undefined}
	data-msg-newest={isLastMessage ? "" : undefined}
	tabindex="-1"
	role="article"
	aria-label="Message {place ? place.n : index +
		1} of {place ? place.of : messageCount} from {tableLine ? 'the table' : displayName}{speakerMember && !tableLine ? ` · ${speakerMember}` : ''}: {msg.content.slice(0, 100)}{msg
		.content.length > 100
		? '...'
		: ''}"
>
	{#if !contentOnly}
	<span data-widget-part="messages.message-avatar">
		{#if msg.isNarratorResponse}
			<span
				data-widget-part="messages.message-avatar-glyph"
				title={narratorDisplayName}
				aria-hidden="true"
			>
				<sp-icon name="cloud-sun" size="1.25em"></sp-icon>
			</span>
		{:else}
			<!-- Avatar rendered directly (not the reusable Avatar component):
			     Skeleton hard-sizes its avatar root, which fought the layout
			     CSS. A plain img/glyph lets each style pack own size and shape. -->
			<button
				data-widget-part="messages.message-avatar-button"
				onclick={() => line.speaker.ref && void conv.request("view-avatar", { ref: line.speaker.ref })}
				aria-label="View {displayName}'s avatar"
			>
				{#if faceSrc}
					<img
						data-widget-part="messages.message-avatar-img"
						src={faceSrc}
						alt={displayName}
					/>
				{:else}
					<span data-widget-part="messages.message-avatar-glyph" aria-hidden="true">
						{avatarInitial}
					</span>
				{/if}
			</button>
		{/if}
	</span>

	<div data-widget-part="messages.message-identity">
		{#if msg.isNarratorResponse}
			<span data-widget-part="messages.message-name" title={narratorDisplayName}>
				{narratorDisplayName}
			</span>
		{:else if isEnvoy}
			<!-- Nothing to open: an envoy has no character page. -->
			<span data-widget-part="messages.message-name" title={displayName}>
				{displayName}
			</span>
		{:else}
			<button
				data-widget-part="messages.message-name"
				onclick={() => {
					const id = msg.characterId ?? msg.personaId
					if (id) void conv.request("open-character", { characterId: id })
				}}
				title={displayName}
			>
				{displayName}
			</button>
		{/if}
		{#if speakerMember}
			<span data-widget-part="messages.message-member">· {speakerMember}</span>
		{/if}

		<span data-widget-part="messages.message-badges">
			{#if isGreeting}
				<span
					data-widget-part="messages.message-badge"
					role="img"
					aria-label="Greeting message"
				>
					<sp-icon name="handshake" size="14"></sp-icon>
				</span>
			{/if}
			{#if msg.isHidden}
				<!-- Hidden (RF fix 5's member copy): the line stays said — what it
				     changed stands — and the characters no longer read it. -->
				<span
					data-widget-part="messages.message-badge messages.message-badge-hidden"
					title="Hidden from the story: the characters no longer read this line. What it changed stays."
				>
					<sp-icon name="ghost" size="14"></sp-icon>
					<span data-widget-part="messages.message-badge-text">Hidden from the story</span>
				</span>
			{/if}
			{#if turnCauseEvery}
				<!-- The narrator's own turn (P1): the line says why it was written
				     unasked. The press opens the turn picker, which holds the
				     setting — and is the owner's alone (owner 2026-11-04: "the press
				     is theirs only if they may change the setting"); a member sees
				     the words, not a button. -->
				{#if conv.dossier?.isOwner}
					<button
						type="button"
						data-widget-part="messages.message-badge messages.message-badge-cause"
						title={`The narrator takes a turn of its own ${causeText.replace(/^Narrator's turn \(|\)$/g, "")}; press to change how often.`}
						onclick={() => void conv.request("pick-turn", {})}
					>
						<sp-icon name="book-open-text" size="14"></sp-icon>
						<span data-widget-part="messages.message-badge-text">{causeText}</span>
					</button>
				{:else}
					<span
						data-widget-part="messages.message-badge messages.message-badge-cause"
						title={`The narrator takes a turn of its own ${causeText.replace(/^Narrator's turn \(|\)$/g, "")}; the session's owner changes how often.`}
					>
						<sp-icon name="book-open-text" size="14"></sp-icon>
						<span data-widget-part="messages.message-badge-text">{causeText}</span>
					</span>
				{/if}
			{/if}
			<!-- The line's vectors against the active embedding model: nothing
			     at all while that is hidden (the common case); which it is
			     rides `data-vectors`. -->
			{#if line.embedding === "current"}
				<span data-widget-part="messages.message-vectors" data-vectors="current" title="Vectors up to date" aria-label="Vectors up to date">
					<sp-icon name="zap" size="12"></sp-icon>
				</span>
			{:else if line.embedding === "stale"}
				<span data-widget-part="messages.message-vectors" data-vectors="stale" title="Vectors stale — model changed" aria-label="Vectors stale — model changed">
					<sp-icon name="refresh-cw" size="12"></sp-icon>
				</span>
			{/if}
		</span>

		{#if msg.isGenerating}
			<span data-widget-part="messages.message-status">
				<span data-widget-part="messages.message-ember" aria-hidden="true"></span>
				{generatingStatus}
			</span>
		{:else if isEditing}
			<span data-widget-part="messages.message-status">Editing</span>
		{:else if msg.generationOutcome === "stopped"}
			<!-- The explicit outcome (R-15): a reply somebody stopped, holding
			     the partial text. Cleared by the next regenerate or extend on
			     the row, and by a swipe onto another alternative — the stop
			     belongs to the alternative that was streaming, so selecting a
			     different one leaves the mark behind. -->
			<!-- 🚧 One stopped before its first word says so (the 100-turn walk,
			     B19): it is in no prompt, and reads as no reply. -->
			<span data-widget-part="messages.message-status" title="This reply was stopped before it finished">
				{msg.content?.trim() ? "Stopped" : "Stopped before a word"}
			</span>
		{/if}
	</div>
	{/if}

	{#snippet editButtons()}
			<button
				data-widget-part="messages.message-cancel"
				title="Cancel edit (Esc)"
				onclick={() => conv.edit.cancel()}
			>
				Cancel
			</button>
			<button
				data-widget-part="messages.message-save"
				title={canSaveEdit
					? "Save changes (Ctrl+Enter)"
					: isEditDirty
						? "A message can't be saved empty"
						: "No changes to save"}
				disabled={!canSaveEdit}
				onclick={handleMessageUpdate}
			>
				Save
			</button>
	{/snippet}

	{#if !contentOnly}
	<div data-widget-part="messages.message-controls">
		{#if isEditing}
			{@render editButtons()}
		{:else}
			{#if messageTime}
				<span
					data-widget-part="messages.message-time"
					data-story-time={storyTime ? "" : undefined}
					title={messageTimeTitle}>{messageTime}</span
				>
			{/if}

			{#if showSwipes}
				<div data-widget-part="messages.message-swipes">
					{#if hasSwipeHistory}
						<button
							data-widget-part="messages.message-swipe-previous messages.message-icon-button"
							aria-label="Previous swipe"
							title={conv.dossier?.rerunWaitsFor ? `Previous swipe — ${conv.dossier.rerunWaitsFor}` : undefined}
							onclick={() => conv.swipe(msg, "left")}
							disabled={conv.edit.id !== null ||
								!swipes!.currentIdx ||
								swipes!.history.length <= 1 ||
								msg.isGenerating ||
								!!conv.dossier?.rerunWaitsFor ||
								!canRerun}
						>
							<sp-icon name="chevron-left" size="14"></sp-icon>
						</button>
						<!-- tabular-nums + a min width so stepping 9/12 -> 10/12
						     doesn't shove the arrows sideways. -->
						<span data-widget-part="messages.message-swipe-count" aria-live="polite">
							{(swipes!.currentIdx || 0) + 1} / {swipes!.history
								.length}
						</span>
					{/if}
					<button
						data-widget-part="messages.message-swipe-next messages.message-icon-button"
						aria-label={hasSwipeHistory ? "Next swipe" : LONE_SWIPE_TITLE}
						title={swipeWhen[1]
							? `Next swipe — ${swipeWhen[1]}`
							: hasSwipeHistory
								? undefined
								: LONE_SWIPE_TITLE}
						onclick={() => conv.swipe(msg, "right")}
						disabled={conv.edit.id !== null || swipeWhen[0] || !canRerun}
					>
						<sp-icon name="chevron-right" size="14"></sp-icon>
					</button>
				</div>
			{/if}

			{@render quickRow()}
			{@render lineMenu()}
			{@render stopButton()}
		{/if}
	</div>
	{/if}

	{#snippet quickRow()}
			{#if showQuickActions}
				<!-- The icons fade in on hover and focus on a fine pointer and
				     stand permanently on a coarse one — see messageLayouts.css,
				     STYLE-GUIDE §9. -->
				<div
					data-widget-part="messages.message-actions"
					role="group"
					aria-label="Message actions"
					data-speaking={stopSpeakingFirst ? "" : undefined}
					data-playing={linePlaying ? "" : undefined}
				>
					<!-- ONE speech icon, first: Stop while the run is live, the
					     line's audio (play / stop) when it has one, the
					     contributed Read aloud otherwise. -->
					{#if stopSpeakingFirst}
						<button
							data-widget-part="messages.message-action messages.message-icon-button messages.message-speech messages.message-speak-stop"
							data-state="speaking"
							aria-label="Stop speaking this line"
							title="Speaking… — press to stop"
							onclick={() => stopSpoken(stopSpeakingFirst)}
						>
							<sp-icon name="volume-2" size="14"></sp-icon>
						</button>
					{:else if hasAudio}
						{@const nm = linePlaying ? conv.t("Stop") : conv.t("Play the spoken line")}
						<button
							data-widget-part="messages.message-action messages.message-icon-button messages.message-speech"
							data-state={linePlaying ? "playing" : "ready"}
							aria-label={nm}
							title={nm}
							onclick={() =>
								linePlaying ? conv.speech.stop(msg.id) : void conv.speech.play(msg.id, "line")}
						>
							<sp-icon name="volume-2" size="14"></sp-icon>
						</button>
					{:else if readAloudQuick}
						{@const action = readAloudQuick.action}
						{@const state = readAloudQuick.state}
						{@const look = speakLook(action)}
						<button
							data-widget-part="messages.message-action messages.message-icon-button messages.message-speak"
							aria-label={look.name}
							aria-disabled={state.disabled ? "true" : undefined}
							title={state.disabled && state.reason
								? `${look.name} — ${state.reason}`
								: action.description
									? `${look.name} — ${action.description}`
									: look.name}
							onclick={(e) => {
								if (!state.disabled) fireQuick(e, action)
							}}
						>
							<sp-icon name={look.icon} size="14"></sp-icon>
						</button>
					{/if}
					{#each otherQuickActions as { action } (actionIdentity(action))}
						{@const iconName = action.icon || "play"}
						<button
							data-widget-part="messages.message-action messages.message-icon-button"
							aria-label={action.iconAlt || action.name}
							title={action.description
								? `${action.name} — ${action.description}`
								: action.name}
							onclick={(e) => fireQuick(e, action)}
						>
							<sp-icon name={iconName} size="14"></sp-icon>
						</button>
					{/each}
				</div>
			{/if}
	{/snippet}

	{#snippet lineMenu()}
			<div data-widget-part="messages.message-menu">
				{#if isSummarizationMode}
					<!-- Selecting lines for a summary: this line's own choice, and
					     the two range selections. A line a scene already captured
					     cannot join another. -->
					<div data-widget-part="messages.message-selection" role="group" aria-label="Selection controls">
						{#if scened}
							<span
								data-widget-part="messages.message-in-scene messages.message-selection-button"
								title="Already captured in a scene"
								aria-label="Already captured in a scene"
							>
								<sp-icon name="film"></sp-icon>
								<span data-widget-part="messages.message-selection-label">In Scene</span>
							</span>
						{:else}
							<button
								data-widget-part="messages.message-select messages.message-selection-button"
								title={isSelected ? "Deselect message" : "Select message"}
								aria-label={isSelected ? "Deselect message" : "Select message"}
								aria-pressed={isSelected}
								onclick={() => conv.select.toggle(msg)}
							>
								<sp-icon name={isSelected ? "check-square" : "square"}></sp-icon>
								<span data-widget-part="messages.message-selection-label">{isSelected ? "Deselect" : "Select"}</span>
							</button>
							<button
								data-widget-part="messages.message-select-above messages.message-selection-button"
								title="Select all above up to nearest selected"
								aria-label="Select all above up to nearest selected"
								onclick={() => conv.select.range(index, "above")}
							>
								<sp-icon name="chevrons-up"></sp-icon>
								<span data-widget-part="messages.message-selection-label">Select all above</span>
							</button>
							<button
								data-widget-part="messages.message-select-below messages.message-selection-button"
								title="Select all below up to nearest selected"
								aria-label="Select all below up to nearest selected"
								onclick={() => conv.select.range(index, "below")}
							>
								<sp-icon name="chevrons-down"></sp-icon>
								<span data-widget-part="messages.message-selection-label">Select all below</span>
							</button>
						{/if}
					</div>
				{:else}
					<MessageControls {msg} {isLastMessage} speech={speechForMenu} />
				{/if}
			</div>
	{/snippet}

	{#snippet stopButton()}
			{#if msg.isGenerating && !composerStops}
				<button
					data-widget-part="messages.message-stop"
					onclick={() => conv.invoke("stop", msg)}
				>
					<sp-icon name="square" size="14"></sp-icon>
					Stop
				</button>
			{/if}
	{/snippet}

	<div data-widget-part="messages.message-content">
		{#if folio}
			<!-- Folio's controls (PLAN-core-widgets §3.7): what the controls
			     cell holds less the time and the swipes, at the paragraph's
			     edge — shown on hover and focus (a tap focuses the line), and
			     standing while the line is edited, selected or generating. -->
			<div data-widget-part="messages.folio-controls" role="group" aria-label="Line controls">
				{#if isEditing}
					{@render editButtons()}
				{:else}
					{@render quickRow()}
					{@render lineMenu()}
					{@render stopButton()}
				{/if}
			</div>
		{/if}
		<!-- The collapsibles a reply can carry: the Narrator's per-trigger
		     focus note, its folded sections (a Plan, B4) and the model's own
		     reasoning. All are suppressed when parts render — the section and
		     reasoning parts carry them there, in the same order. -->
		{#if (hasNarratorInstructions || hasReasoning || foldedSections.length) && !partsNative}
			<div data-widget-part="messages.message-disclosures">
				{#if hasNarratorInstructions}
					<div data-widget-part="messages.message-disclosure">
						<button
							data-widget-part="messages.message-disclosure-toggle"
							onclick={toggleNarratorInstructions}
							aria-expanded={isNarratorInstructionsExpanded}
							aria-controls="extra-instructions-{msg.id}"
						>
							<sp-icon name="target" size="14"></sp-icon>
							<span>Extra instructions</span>
							<sp-icon name="chevron-down" size="14"></sp-icon>
						</button>
						<!-- grid 0fr -> 1fr is the only way to transition to/from an
						     auto height in pure CSS. The inner overflow-hidden
						     wrapper is required: the track collapses to 0 but the
						     content keeps its intrinsic height, so without it the
						     text spills out. Content stays mounted while collapsed
						     because a transition needs both endpoints to exist —
						     and the skin hides a collapsed track's content, since
						     a 0fr track still contains focusable content
						     (`messages.message-disclosure-track`, widgets.css). -->
						<div
							id="extra-instructions-{msg.id}"
							data-widget-part="messages.message-disclosure-track"
							data-expanded={isNarratorInstructionsExpanded ? "" : undefined}
						>
							<div data-widget-part="messages.message-disclosure-clip">
								<div
									data-widget-part="messages.message-disclosure-panel messages.prose"
								>
									<sp-message-body text={narratorInstructionsContent}></sp-message-body>
								</div>
							</div>
						</div>
					</div>
				{/if}

				{#each foldedSections as section, i (i)}
					<div data-widget-part="messages.message-disclosure">
						<button
							type="button"
							data-widget-part="messages.message-disclosure-toggle"
							onclick={() => (expandedSections[i] = !expandedSections[i])}
							aria-expanded={!!expandedSections[i]}
							aria-controls="folded-section-{msg.id}-{i}"
						>
							<sp-icon
								name={section.kind === "reasoning" ? "brain-circuit" : "notebook-pen"}
								size="14"
							></sp-icon>
							<span>{section.label}</span>
							<sp-icon name="chevron-down" size="14"></sp-icon>
						</button>
						<!-- See the first block for why this is a grid track. -->
						<div
							id="folded-section-{msg.id}-{i}"
							data-widget-part="messages.message-disclosure-track"
							data-expanded={expandedSections[i] ? "" : undefined}
						>
							<div data-widget-part="messages.message-disclosure-clip">
								<div
									data-widget-part="messages.message-disclosure-panel messages.prose"
								>
									{#if section.items}
										<ul data-widget-part="messages.fold-list">
											{#each section.items as item, j (j)}
												<li>{item}</li>
											{/each}
										</ul>
									{:else}
										<sp-message-body text={section.content ?? ""}></sp-message-body>
									{/if}
								</div>
							</div>
						</div>
					</div>
				{/each}

				{#if hasReasoning}
					<div data-widget-part="messages.message-disclosure">
						<button
							data-widget-part="messages.message-disclosure-toggle"
							onclick={toggleReasoning}
							aria-expanded={isReasoningExpanded}
							aria-controls="reasoning-{msg.id}"
						>
							<sp-icon name="brain-circuit" size="14"></sp-icon>
							<span>Reasoning</span>
							<sp-icon name="chevron-down" size="14"></sp-icon>
						</button>
						<!-- See the block above for why this is a grid track. -->
						<div
							id="reasoning-{msg.id}"
							data-widget-part="messages.message-disclosure-track"
							data-expanded={isReasoningExpanded ? "" : undefined}
						>
							<div data-widget-part="messages.message-disclosure-clip">
								<div
									data-widget-part="messages.message-disclosure-panel messages.prose"
								>
									<sp-message-body text={reasoningContent}></sp-message-body>
								</div>
							</div>
						</div>
					</div>
				{/if}
			</div>
		{/if}

		<!-- Padding-free wrapper that carries the height change of a discrete
		     swap (swiping between alternatives, entering or leaving edit, an
		     error replacing content) — in CSS, the conversation skin's
		     `messages.message-sizer`, where the engine can interpolate to `auto`. Not while
		     generating: the height changes on every token, and a transition
		     would trail the text instead of settling. -->
		<div data-widget-part="messages.message-sizer" data-settled={msg.isGenerating ? undefined : ""}>
			<div data-widget-part="messages.message-body">
				{#if msg.error}
					<div data-widget-part="messages.message-failure">
						{#if msg.content}
							<div data-widget-part="messages.message-partial messages.prose">
								<sp-message-body text={msg.content}></sp-message-body>
							</div>
						{/if}
						<div data-widget-part="messages.message-error">
							<p data-widget-part="messages.message-error-line">
								<sp-icon name="alert-triangle" size="14" data-widget-part="messages.message-error-icon"></sp-icon>
								<span>
									{msg.error.message}{#if msg.error.code}
										({msg.error.code}){/if}
								</span>
							</p>
							<!--
						An administrator reads which connection failed and what
						it said in Inspect run, in the reply's ⋮ menu; a line
						Inspect run is not offered on (no character, not the
						Narrator) keeps that detail here.

						Presence IS permission. `error.connection` is connection
						identity, and the server removes that key from every
						payload a non-admin receives (connections/visibility.ts),
						so rendering it whenever it arrives shows it only to
						administrators — no role check here to drift out of step
						with the one on the server.
					-->
							{#if !msg.characterId && !msg.isNarratorResponse && (msg.error.connection?.name || msg.error.connection?.detail)}
								<p data-widget-part="messages.message-error-detail">
									{[
										msg.error.connection.name,
										msg.error.connection.model
									]
										.filter(Boolean)
										.join(" · ")}{msg.error.connection
										.detail
										? `${msg.error.connection.name ? "\n" : ""}${msg.error.connection.detail}`
										: ""}
								</p>
							{/if}
							<!-- 🚧 Where the genre retakes a whole turn (Dungeon Crawler), the
							     row's press regenerates the turn and says so (the 100-turn
							     walk, B7: a Retry the genre then refused). -->
							<!-- Absent unless the viewer may rerun this line (`rerunnable`); a line with no verdict keeps it. -->
							{#if line.rerunnable !== false}
								<button
									data-widget-part="messages.message-retry"
									onclick={() => conv.invoke("retry", msg)}
								>
									{retakes ? "Regenerate" : "Retry"}
								</button>
							{/if}
						</div>
					</div>
				{:else if isEditing}
					<!-- One surface: the panel IS the field. The textarea below
					     drops its own border, radius and fill (see `edit-field`)
					     and simply lays text on this one. -->
					<div
						data-widget-part="messages.edit-surface"
					>
						<MessageComposer
							bind:markdown={editContent}
							onSend={handleMessageUpdate}
							onCancel={() => conv.edit.cancel()}
							enterBehavior="newline"
							placeholder="Edit this message…"
							autofocus
						/>
						<!-- Transient: it exists only while an edit is open, so
						     it can't become permanent noise. -->
						<div
							data-widget-part="messages.edit-hint"
						>
							<span>
								<kbd data-widget-part="messages.edit-key">Ctrl</kbd>
								+
								<kbd data-widget-part="messages.edit-key">Enter</kbd>
								to save
							</span>
							<span aria-hidden="true" data-widget-part="messages.edit-hint-separator">·</span>
							<span>
								<kbd data-widget-part="messages.edit-key">Esc</kbd>
								to cancel
							</span>
							{#if isEditDirty}
								<span
									data-widget-part="messages.edit-unsaved"
								>
									Unsaved changes
								</span>
							{/if}
						</div>
					</div>
				{:else if partsNative}
					<!-- The parts-native body (20 §2): markdown, reasoning,
				     sections, steps — everything typed renders from parts. -->
					<div data-widget-part="messages.message-parts">
						<MessagePartsView
							messageId={msg.id}
							parts={msg.parts!}
							activeRevisions={msg.activeRevisions ?? { "0": 0 }}
							onOpenImage={(src) => void conv.request("view-image", { src })}
							bodyText={msg.content ?? ""}
							onAction={(fn, payload, action, blockId) =>
								fireBlockAction(fn, msg, payload, action, blockId)}
							canAnswer={(addressee) => conv.canAnswer(addressee)}
							isStale={(block) =>
								staleOf(block, msg, allMessages)}
						/>
					</div>
				{:else}
					<!-- `data-streaming`: text is arriving (the row is generating and
					     has some), which the sheet pulses. -->
					<div
						data-widget-part="messages.message-text messages.prose"
						data-streaming={msg.isGenerating && msg.content ? "" : undefined}
					>
						<sp-message-body
							text={msg.content}
							streaming={msg.isGenerating ? "" : undefined}
							onopen-image={openImage}
						></sp-message-body>
					</div>
				{/if}
			</div>
		</div>

		<!-- What this turn changed, and what it is still asking for (the stats
		     and states ledger). Renders nothing at all for a message that
		     changed nothing, which is almost every message — and it is outside
		     the height-animated wrapper above, because a decision landing here
		     must not look like the body re-rendering. -->
		<MessageStateLedger messageId={msg.id} />

		<!-- Back to where a long message began. The link is always here; the
		     page's stylesheet shows it only on a message taller than most of
		     the screen, and moves to the message without touching the URL. -->
		{#if !contentOnly && !isEditing && msg.content?.trim()}
			<span data-widget-part="messages.message-jump">
				<a
					href="#message-{msg.id}"
					data-widget-part="messages.message-icon-button"
					aria-label="Back to the start of this message"
					title="Back to the start of this message"
				>
					<sp-icon name="arrow-up-to-line" size="14"></sp-icon>
				</a>
			</span>
		{/if}
	</div>

	<!-- The media strip: attachments and generated images as square tiles,
	     in every state of the row — a cell of its own under the content, so
	     it sits BELOW a pack's card, never inside it (next-pass note 40,
	     2026-10-03; the base sheet places it on the row after `content`). -->
	<MessageMediaStrip
		items={mediaItems}
		editing={isEditing && canControl}
		onOpen={(images, index) =>
			void conv.request("view-image", viewImageParams(images, index))}
		onRemove={canControl
			? (item) =>
					void conv.request("remove-attachment", { messageId: msg.id, partId: item.partId })
			: undefined}
	/>
	<!-- 🚧 The spoken line (speech build, E3): its own cell after the strip,
	     in content's columns (messageLayouts.css), under the card. -->
	{#if (spoken || spokenPending) && !isEditing && !msg.isGenerating && spokenPlaybackOf(conv.dossier) !== 'never'}
		<SpokenLine
			{spoken}
			pending={spokenPending}
			liveRunIds={conv.dossier?.liveRunIds}
			onStop={stopSpoken}
			items={spokenItems}
			onGone={(partId) => (goneSpokenPart = partId)}
			playing={conv.speech.isPlaying(msg.id, "line")}
			take={conv.speech.take(msg.id, "line")}
			menuAt={conv.speech.menuAt(msg.id)}
			onPlayback={(paused) => conv.speech.heard(msg.id, "line", paused)}
			{isLastMessage}
			{atReadingPlace}
			readAloud={readAloudOf(conv.dossier)}
			spokenPlayback={spokenPlaybackOf(conv.dossier)}
			speakerFace={line.speaker.face}
			onSayItAs={canControl && spokenVerbActions.some((x) => x.key === "say-it-as")
				? () => fireSpokenVerb("say-it-as")
				: undefined}
		/>
	{/if}
</div>
