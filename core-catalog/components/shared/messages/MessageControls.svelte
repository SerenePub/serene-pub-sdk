<script lang="ts">
	import {
		coreVerbState,
		verbKeyOf,
		verdictOf,
		type VerbContext
	} from "@serene-pub/core-catalog/conversation"
	import { actionIdentity } from "@serene-pub/sdk/component"
	import { useConversation } from "./conversation.svelte"
	import type { MessageV1, WidgetAction } from "@serene-pub/sdk/component"
	import { fileCountLabel, fileCountSr, playbackOf } from "./spokenLine"

	/**
	 * A message's ⋮ menu: every verb the session offers on it, named in words.
	 * Everything else — whose menu is open, what the viewer controls, the
	 * session's list, why Extend is refused — is the conversation's
	 * (`useConversation`), and every press is one of its verbs (C0b).
	 */
	interface Props {
		msg: MessageV1
		isLastMessage?: boolean
		/**
		 * 🚧 What ⋮ › Speech needs about this line's audio, worked out once by
		 * the message (heading audio control, 2026-10-29): the file's address,
		 * whether it can play, a live speak run, and the viewer's playback.
		 */
		speech?: {
			src: string | null
			/** The line's files as the `audio` `playlist` (2+ files); `src` is then not drawn. */
			playlist?: string | null
			hasAudio: boolean
			/** A take is on file (even under playback `never`): Read aloud reads Say it again. */
			sayItAgain?: boolean
			speaking: boolean
			runId: string | null
			playback: "auto" | "click" | "never"
			onStop?: (runId: string) => void
			onGone?: (partId: number) => void
		}
	}

	let { msg, isLastMessage = false, speech }: Props = $props()

	const conv = useConversation()
	const open = $derived(conv.menu.open === msg.id)
	const onOpenChange = (next: boolean) => conv.menu.set(next ? msg.id : undefined)
	const canControl = $derived(conv.line(msg.id).controllable)
	// 🚧 Swipe, retry and extend read the rerun verdict (ruled 2026-10-15).
	const canRerun = $derived(conv.line(msg.id).rerunnable ?? canControl)
	// 🚧 A kept turn's row the host would refuse to delete (owner ruling ★9).
	const canDelete = $derived(conv.line(msg.id).deletable ?? true)
	const extendRefusal = $derived(conv.dossier?.extendRefusal)
	const hasGeneratingMessage = $derived(
		(conv.ctx.messages.v1 as Array<{ isGenerating?: boolean }>).some((m) => m.isGenerating)
	)
	const messageActions = $derived(
		conv.ctx.actions?.v1?.message as
			| { primary: WidgetAction[]; overflow: WidgetAction[] }
			| undefined
	)
	const isAdmin = $derived(conv.ctx.viewer.v1.isAdmin)

	/**
	 * ⋮ › Speech is a nested popover: it closes with the menu (a row pressed,
	 * the menu dismissed) rather than floating on beside a closed menu.
	 */
	let speechOpen = $state(false)
	/** Close the menu; with ⋮ › Speech open, in order (`closeFromSpeech`). */
	function closeMenu() {
		if (speechOpen) return closeFromSpeech()
		onOpenChange(false)
	}
	/**
	 * A row pressed inside ⋮ › Speech: the popout closes first and the menu a
	 * turn later. Closing both nested popovers in one pass trips the page's
	 * popover (a Svelte effect self-invalidating with no batch: "reading
	 * 'schedule'"), seen in the heading-audio walk 2026-10-29; Escape, which
	 * closes them one after the other, never did.
	 */
	function closeFromSpeech() {
		speechOpen = false
		setTimeout(() => onOpenChange(false), 0)
	}

	/**
	 * **Change sprite** (DESIGN-sprites §6): a character's settled line, and a
	 * person who may act on it. The picker is the host's (`change-sprite`
	 * request, C0b): it loads the sprites and sends the pick itself.
	 */
	let canChangeSprite = $derived(
		canControl &&
			!!msg.characterId &&
			!msg.isNarratorResponse &&
			!msg.isGenerating
	)

	/**
	 * The floors, for a mount with no list: stop, edit and branch are present
	 * in every genre, and a server too old to send the list still offers them.
	 */
	const FLOORS: WidgetAction[] = [
		{ key: "stop", name: "Stop generating", icon: "square", quick: true },
		{ key: "edit", name: "Edit", icon: "pencil", quick: true },
		{ key: "branch", name: "Branch from here", icon: "git-branch", quick: false }
	].map((a) => ({
		...a,
		specSlug: "core",
		slash: a.key,
		audience: { see: ["participant"], act: ["item"] },
		venue: "message",
		origin: "core" as const,
		floor: true,
		canAct: true,
		itemGated: a.key !== "branch",
		isNew: false,
		enabled: true
	}))

	/** The whole list, primary first — the menu is the complete list. */
	const listed = $derived(
		messageActions
			? [...messageActions.primary, ...messageActions.overflow]
			: FLOORS
	)

	/** This message's state, for the verb table. */
	const verbCtx = $derived<
		Omit<VerbContext, "canAct" | "itemGated" | "action" | "enabled" | "reason" | "itemPredicates">
	>({
		msg,
		isLastMessage,
		editing: conv.edit.id !== null,
		hasGeneratingMessage,
		canControl,
		canRerun,
		canDelete,
		waitFor: conv.dossier?.rerunWaitsFor,
		extendRefusal,
		speechReason: conv.dossier?.speech?.canSpeak === false ? conv.dossier.speech.reason : undefined,
		refOfMember: conv.refOfMember
	})
	// `itemGated` rides with `canAct` (W6): a contributed action whose
	// audience is `item` was answered `true` ahead of any message, and this
	// message's ownership rule is what decides. The enabled-when verdict
	// rides beside them (U5e): the list's `enabled`/`reason`, and the
	// `item.*` predicates this row is judged against.
	const stateOf = (a: WidgetAction) =>
		coreVerbState(verbKeyOf(a), { ...verbCtx, ...verdictOf(a) })

	/** The rows the menu draws: shown by the table, core's before contributed. */
	const rows = $derived(
		listed
			.map((a) => ({ action: a, state: stateOf(a) }))
			.filter((r) => r.state.shown)
	)
	const coreRows = $derived(rows.filter((r) => r.action.specSlug === "core"))
	// The speak rows (*Read aloud* / *Say it again*, *Say it as…*) leave the
	// contributed list for the menu's own speech group, same handlers and
	// reasons (owner 2026-10-29: generate and regenerate at the top level).
	const isSpeakRow = (a: WidgetAction) =>
		a.specSlug !== "core" &&
		a.specSlug.includes("speak-message") &&
		(a.key === "read-aloud" || a.key === "say-it-as")
	const speakRows = $derived(rows.filter((r) => isSpeakRow(r.action)))
	const contributedRows = $derived(
		rows.filter((r) => r.action.specSlug !== "core" && !isSpeakRow(r.action))
	)
	/** ⋮ › Speech holds the full player alone: drawn only where there is one. */
	const speechPlayer = $derived(!!speech?.hasAudio && !!speech.src && speech.playback !== "never")
	/** The file the ⋮ player is on (0-based), off its playhead. */
	let menuFile = $state(0)
	const menuFiles = $derived(speech?.playlist ? speech.playlist.split(" ").length : 1)
	const reportAt = (e: Event) => {
		const at = playbackOf((e as CustomEvent).detail)
		if (at) menuFile = at.playlistIndex ?? 0
		conv.speech.reportMenuAt(msg.id, at)
	}
	const menuCount = $derived(fileCountLabel(menuFile, menuFiles))
	const menuCountSr = $derived(fileCountSr(menuFile, menuFiles))
	const speechTake = $derived(conv.speech.take(msg.id, "menu"))
	const menuPlayAttr = $derived(conv.speech.isPlaying(msg.id, "menu") ? { playing: "" } : {})
	const speakName = (a: WidgetAction) =>
		a.key === "read-aloud" && (speech?.sayItAgain ?? speech?.hasAudio) ? conv.t("Say it again") : a.name
	const hasNew = $derived(contributedRows.some((r) => r.action.isNew))

	/** Fire a core verb by its key: the conversation's verb, or its own edit. */
	function fireCore(_e: Event, key: string) {
		closeMenu()
		if (key === "edit") return conv.edit.start(msg)
		if (key === "swipe") return conv.swipe(msg, "right")
		conv.invoke(key, msg)
	}

	/** The row's name: the verb, with hide's read off the message's state. */
	function nameOf(a: WidgetAction) {
		return a.key === "hide" && a.specSlug === "core"
			? msg.isHidden
				? "Unhide"
				: "Hide"
			: a.name
	}
	/**
	 * The tooltip for one row, the chips' shape: the name, then the reason
	 * when it is grey (UI nit 2). The reason also reaches assistive tech
	 * through `aria-describedby` → an sr-only note, so the accessible NAME
	 * stays the verb — a name that also carries the reason is read twice.
	 */
	const titleOf = (a: WidgetAction, reason?: string) =>
		reason
			? `${nameOf(a)} — ${reason}`
			: a.description
				? `${nameOf(a)} — ${a.description}`
				: nameOf(a)
	/** One note id per row; the identity's punctuation is not an id's. */
	const noteIdOf = (a: WidgetAction) =>
		`msg-${msg.id}-note-${actionIdentity(a).replace(/[^a-z0-9-]/g, "-")}`

	/**
	 * 🚧 *Start scene here* / *End scene here* (PROPOSAL-live-scenes §7): the
	 * scene boundaries this line may take — none unless the viewer may place
	 * them (the dossier's `sceneBoundaries`), and only where the host would
	 * accept them (`boundaryOffer`), so nothing is offered then refused. A
	 * line being written takes neither.
	 */
	const boundaries = $derived(
		msg.isGenerating ? { start: false, end: null } : conv.scenes.offer(msg)
	)

	/**
	 * "Inspect run" (R55: administrators only): the host finds the run that
	 * wrote this reply and opens the inspector (`inspect-run`), or says there
	 * is none.
	 */
	// Inspect run is offered on a reply, and `SessionMessage.svelte` draws an
	// administrator's failure detail under a line only where it is not: the two
	// conditions stay each other's opposite, or the detail shows in neither place.
	const isReply = $derived(!!msg.characterId || !!msg.isNarratorResponse)

	/**
	 * What the newest reply's run did, as this view saw it — *Replied ·
	 * 6.2 s* — said at the head of its menu (polish parity L1, 2026-10-24:
	 * the turn line's pill said it at rest). Only with a time: a reply that
	 * finished before the page opened needs no line saying it replied.
	 */
	const runLine = $derived.by((): string | null => {
		if (!isLastMessage || !isReply || msg.isGenerating || msg.error) return null
		const took = conv.runTook(msg.id)
		if (took === undefined) return null
		return `Replied · ${took < 10 ? took.toFixed(1) : Math.round(took)} s`
	})

	/**
	 * The mark clears the moment the menu that lists the newcomers opens:
	 * the person has now met them.
	 */
	$effect(() => {
		if (!open || !hasNew) return
		void conv.request("actions-seen", {
			keys: contributedRows.filter((r) => r.action.isNew).map((r) => actionIdentity(r.action))
		})
	})
</script>

<!-- The ⋮ menu: every action this message offers, named in words. The row's
     quick icons call the same handlers; this is the complete list. Its parts
     are `messages.message-options*` (STYLE-GUIDE §6.16): no look here. -->
<div data-widget-part="messages.message-options">
	<!-- `sp-popover` (§3.5): the host's positioned panel. The trigger slot is
	     our own button; the body is the panel. -->
	<sp-popover
		placement="bottom-end"
		label="Message options"
		{open}
		onopen-change={(e: CustomEvent<{ open: boolean }>) => {
			if (!e.detail.open) speechOpen = false
			onOpenChange(e.detail.open)
		}}
	>
		<button slot="trigger" type="button" data-widget-part="messages.message-options-button messages.message-icon-button" aria-label="Message options">
			<sp-icon name="ellipsis-vertical" size="16"></sp-icon>
		</button>
				<div data-widget-part="messages.message-options-panel">
					<header data-widget-part="messages.message-options-title">
						<sp-icon name="ellipsis-vertical" size="18"></sp-icon>
						<p>Message options</p>
					</header>
					{#if runLine}
						<p data-widget-part="messages.message-options-run">{runLine}</p>
					{/if}
					<article data-widget-part="messages.message-options-list">
						<!-- Core's verbs, from the list (R-15, U5c): every one
						     the session offers on this message, primary set
						     first, then the overflow — nothing is reachable
						     only by hovering. Disabled and explained rather
						     than hidden where the message's own state says no. -->
						<!-- Greyed, not disabled, like the chips (S6): `aria-disabled`
						     keeps the row reachable and the reason reaches a screen
						     reader through `aria-describedby`; a native `disabled`
						     is skipped and says nothing. The click is guarded. -->
						{#each coreRows as { action, state } (action.key)}
							{@const iconName = action.icon || "play"}
							<!-- Which core verb (`data-verb`: the sheet sets Delete and
							     Stop in the error's tone); Hide while the line is hidden
							     is its `aria-pressed`, a row the line refuses its
							     `aria-disabled`. -->
							<button
								data-widget-part="messages.message-option"
								data-verb={action.key}
								title={titleOf(action, state.reason)}
								aria-pressed={action.key === "hide"
									? !!msg.isHidden
									: undefined}
								aria-disabled={state.disabled}
								aria-describedby={state.reason
									? noteIdOf(action)
									: undefined}
								onclick={(e) =>
									state.disabled
										? e.preventDefault()
										: fireCore(e, action.key)}
							>
								<sp-icon name={iconName} size="16"></sp-icon>
								<span>{nameOf(action)}</span>
							</button>
							{#if state.reason}
								<span id={noteIdOf(action)} data-widget-part="messages.message-option-note">
									{state.reason}
								</span>
							{/if}
						{/each}
						{#if conv.dossier?.isOwner && conv.dossier.writes.lore && !msg.isGenerating && conv.select.offered}
							<button
								data-widget-part="messages.message-option"
								title="Select for summary"
								aria-label="Select this message for summarization"
								disabled={conv.edit.id !== null || hasGeneratingMessage}
								onclick={() => {
									closeMenu()
									conv.select.start(msg)
								}}
							>
								<sp-icon name="book-marked" size="16"></sp-icon>
								<span>Select for summary</span>
							</button>
						{/if}
						{#if boundaries.start}
							<button
								data-widget-part="messages.scene-start messages.message-option"
								title="Start a scene at this line; an open scene ends at the line before"
								aria-disabled={conv.scenes.busy}
								onclick={(e) => {
									if (conv.scenes.busy) return e.preventDefault()
									closeMenu()
									void conv.scenes.startAt(msg)
								}}
							>
								<sp-icon name="flag" size="16"></sp-icon>
								<span>Start scene here</span>
							</button>
						{/if}
						{#if boundaries.end !== null}
							{@const sceneId = boundaries.end}
							<button
								data-widget-part="messages.scene-end messages.message-option"
								title="End the open scene at this line; the next one begins after it (Automatic) or is suggested there (Suggested)"
								aria-disabled={conv.scenes.busy}
								onclick={(e) => {
									if (conv.scenes.busy) return e.preventDefault()
									closeMenu()
									void conv.scenes.endAt(sceneId, msg)
								}}
							>
								<sp-icon name="flag-off" size="16"></sp-icon>
								<span>End scene here</span>
							</button>
						{/if}
						{#if canChangeSprite}
							<button
								data-widget-part="messages.message-option"
								title="Choose the face this line shows"
								onclick={() => {
									closeMenu()
									void conv.request("change-sprite", { messageId: msg.id })
								}}
							>
								<sp-icon name="drama" size="16"></sp-icon>
								<span>Change sprite</span>
							</button>
						{/if}
						{#if isAdmin && isReply && !msg.isGenerating}
							<button
								data-widget-part="messages.message-option"
								title="See what the pipeline did for this reply"
								onclick={() => {
									closeMenu()
									void conv.request("inspect-run", { messageId: msg.id })
								}}
							>
								<sp-icon name="receipt" size="16"></sp-icon>
								<span>Inspect run</span>
							</button>
						{/if}
						{#if conv.dossier?.debugPrompts && conv.line(msg.id).promptDetails && !msg.isGenerating}
							<button
								data-widget-part="messages.message-option"
								title="Prompt details"
								onclick={() => {
									closeMenu()
									void conv.request("prompt-details", { messageId: msg.id })
								}}
							>
								<sp-icon name="info" size="16"></sp-icon>
								<span>Prompt details</span>
							</button>
						{/if}
						<!-- The speech group: the speak verbs at the menu's top level
						     (*Read aloud*, *Say it again* once the line has audio,
						     *Say it as…*), Stop while the line is spoken, then
						     ⋮ › Speech for the full player. -->
						{#each speakRows as { action, state } (actionIdentity(action))}
							<button
								data-widget-part="messages.message-option"
								title={titleOf(action, state.reason)}
								aria-disabled={state.disabled}
								aria-describedby={state.reason ? noteIdOf(action) : undefined}
								onclick={(e) => {
									if (state.disabled) {
										e.preventDefault()
										return
									}
									closeMenu()
									conv.invoke(actionIdentity(action), msg)
								}}
							>
								<sp-icon
									name={action.key === "read-aloud" && (speech?.sayItAgain ?? speech?.hasAudio) ? "rotate-ccw" : action.icon || "play"}
									size="16"
								></sp-icon>
								<span>{speakName(action)}</span>
							</button>
							{#if state.reason}
								<span id={noteIdOf(action)} data-widget-part="messages.message-option-note">
									{state.reason}
								</span>
							{/if}
						{/each}
						{#if speech?.speaking && speech.runId}
							<button
								data-widget-part="messages.message-option"
								data-verb="stop"
								title="Stop speaking this line"
								onclick={() => {
									closeMenu()
									speech.onStop?.(speech.runId!)
								}}
							>
								<sp-icon name="square" size="16"></sp-icon>
								<span>Stop speaking this line</span>
							</button>
						{/if}
						{#if speechPlayer && speech}
							<!-- ⋮ › Speech: a sub-popout holding the full player. The
							     player stays in the markup (not only while open), so
							     closing the menu never stops it. -->
							<sp-popover
								placement="right-start"
								label="Speech"
								open={speechOpen}
								onopen-change={(e: CustomEvent<{ open: boolean }>) => (speechOpen = e.detail.open)}
							>
								<button
									slot="trigger"
									type="button"
									data-widget-part="messages.message-option messages.message-speech-open"
									title="Speech"
								>
									<sp-icon name="volume-2" size="16"></sp-icon>
									<span>Speech</span>
									<sp-icon name="chevron-right" size="14"></sp-icon>
								</button>
								<div data-widget-part="messages.message-speech-panel">
									{#key speechTake}
										<audio
											data-widget-part="messages.message-speech-player"
											aria-label="Spoken line player"
											controls
											preload="none"
											src={speech.playlist ? null : speech.src}
											{...(speech.playlist ? { playlist: speech.playlist } : {})}
											{...menuPlayAttr}
											onplay={(e) => {
												reportAt(e)
												conv.speech.heard(msg.id, "menu", false)
											}}
											onpause={(e) => {
												reportAt(e)
												conv.speech.heard(msg.id, "menu", true)
											}}
											onended={(e) => {
												reportAt(e)
												conv.speech.heard(msg.id, "menu", true)
											}}
											ontimeupdate={reportAt}
											onloadedmetadata={reportAt}
										></audio>
									{/key}
									{#if menuCount}<span data-widget-part="messages.message-speech-count"><span aria-hidden="true">{menuCount}</span><span data-widget-part="messages.spoken-sr">{menuCountSr}</span></span>{/if}
								</div>
							</sp-popover>
						{/if}
						{#if contributedRows.length}
							<!-- The contributed entries (19 §4): after core's
							     verbs, separated so a plugin's never reads as
							     one of core's. A newcomer wears its mark until
							     this menu has been opened once. -->
							<hr data-widget-part="messages.message-options-divider" />
							{#each contributedRows as { action, state } (actionIdentity(action))}
								{@const iconName = action.icon || "play"}
								<button
									data-widget-part="messages.message-option"
									title={titleOf(action, state.reason)}
									aria-disabled={state.disabled}
									aria-describedby={state.reason
										? noteIdOf(action)
										: undefined}
									onclick={(e) => {
										if (state.disabled) {
											e.preventDefault()
											return
										}
										closeMenu()
										conv.invoke(actionIdentity(action), msg)
									}}
								>
									<sp-icon name={iconName} size="16"></sp-icon>
									<span>{action.name}</span>
									{#if action.isNew}
										<span data-widget-part="messages.message-option-new" aria-label="New">
											New
										</span>
									{/if}
								</button>
								{#if state.reason}
									<span id={noteIdOf(action)} data-widget-part="messages.message-option-note">
										{state.reason}
									</span>
								{/if}
							{/each}
						{/if}
					</article>
				</div>
	</sp-popover>
</div>

