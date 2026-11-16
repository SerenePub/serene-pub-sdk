<script lang="ts">
	/**
	 * The **turn line** (PLAN-core-widgets §3.16; owner 2026-10-10: "the last
	 * run and the next response trigger above the composer should be
	 * combined"): ONE row between the log and the composer, in two halves.
	 *
	 * - **Left, what the last run is doing** (`messages.turn-line-run`): a
	 *   status pill read off the newest reply in this log — *Last run
	 *   failed · <the row's error>* — then *Review N changes* when proposals
	 *   wait for the viewer. While a reply streams it says nothing: the row
	 *   says it beside the name, and the run's card above the composer too
	 *   (owner, 2026-11-13). At rest it says nothing (polish parity L1,
	 *   2026-10-24: one control row under the log): *Wren replied · 6.2 s*,
	 *   *Last run stopped* and *Inspect run* are the newest reply's ⋮ menu's
	 *   (`MessageControls`), and the pill is *Review N changes* alone when
	 *   something waits. When none of those holds the left half, background
	 *   work in this session says so in one short line (*Summarizing <scene>*,
	 *   *<routine> is running*, or a count with the list in its tooltip); a
	 *   failed run and Review always win it, and it stays quiet while a reply
	 *   streams. It informs: no Stop.
	 * - **Right, who is next** (`messages.turn-line-next`): who is typing (the
	 *   page's `session-banners` view), then `NextCharacterBlock` exactly as
	 *   it always drew — or **Stop** while the reply streams, or **Try again**
	 *   (the reply's `retry` verb, the error row's own Retry) after it failed.
	 *   The `nextUp` setting governs this half; `hidden` drops it, and only
	 *   it — who is typing still shows, at the row's end.
	 *
	 * In a narrow box the pill is all of the left half: its links live in the
	 * pill's own panel (`sp-popover`), which the pill opens at every width.
	 * Reads only the conversation (its rows, its dossier, its events); acts
	 * only through its verbs and requests.
	 */
	import type { NextUp } from "../turn-line/settings"
	import NextCharacterBlock from "./NextCharacterBlock.svelte"
	import StateProposalList from "./StateProposalList.svelte"
	import { useConversation } from "./conversation.svelte"

	interface Props {
		/** The `nextUp` setting: what the right half shows; `hidden`, none of it. */
		nextUp: NextUp
	}

	let { nextUp }: Props = $props()

	const conv = useConversation()
	const dossier = $derived(conv.dossier)

	type Row = {
		id: number
		isGenerating?: boolean
		error?: { message: string; code?: string } | null
		generationOutcome?: string | null
		generationStatus?: unknown
		characterId?: number | null
		isNarratorResponse?: boolean
		speakerLabel?: string | null
		metadata?: { isGreeting?: boolean }
	}
	const rows = $derived(conv.rows as Row[])
	/**
	 * 🚧 The composer under this line already offers Stop (its newest row is
	 * generating — the composer's own rule): this line does not offer a
	 * second (2026-10-18, the 100-turn walk #28: four Stops during a Rest).
	 */
	const composerStops = $derived(!!rows[rows.length - 1]?.isGenerating)
	/** A reply some run wrote: a greeting opens the session, no run wrote it. */
	const isReply = (m: Row) =>
		(!!m.characterId || !!m.isNarratorResponse || !!m.isGenerating) && !m.metadata?.isGreeting

	/** The newest reply in this log: the run the left half is about. */
	const reply = $derived.by((): Row | null => {
		for (let i = rows.length - 1; i >= 0; i--) if (isReply(rows[i])) return rows[i]
		return null
	})
	/** The reply is the log's last line: a retry is still offered on it. */
	const replyIsLast = $derived(!!reply && rows[rows.length - 1]?.id === reply.id)

	type TurnState = "live" | "failed" | "stopped" | "done"
	const turnState = $derived.by((): TurnState | null => {
		if (!reply) return null
		if (reply.isGenerating) return "live"
		if (reply.error) return "failed"
		if (reply.generationOutcome === "stopped") return "stopped"
		return "done"
	})

	/**
	 * The pill while something needs saying here: the last run failed. A reply
	 * being written says nothing on this line: its own row says *Wren is
	 * typing* beside the name, and the run's card above the composer says it
	 * with the step; a third copy here was noise (owner, 2026-11-13). A
	 * finished or stopped run says nothing either: its reply's ⋮ menu says it.
	 */
	const status = $derived.by((): string => {
		if (!reply || !turnState) return ""
		if (turnState === "failed") return `Last run failed · ${reply.error!.message}`
		return ""
	})

	const waiting = $derived(dossier?.state.waiting ?? [])
	/**
	 * 🚧 What waits ON the viewer, and the viewer's own offers waiting on
	 * somebody else (PLAN-dc-after-walk3 R1-2, the walk's NEW-4): the giver's
	 * Review panel showed Accept · Reject on her own offer under "The AI
	 * asked for these". Her offers are listed apart, with Withdraw.
	 */
	const toDecide = $derived(waiting.filter((p) => !p.offer?.yours))
	const ownOffers = $derived(waiting.filter((p) => !!p.offer?.yours))
	/** Who asked for what waits on the viewer: the AI, a player, or both. */
	const decideNote = $derived.by(() => {
		const offers = toDecide.filter((p) => !!p.offer).length
		if (!offers) return "The AI asked for these. Nothing changes until you accept one."
		if (offers === toDecide.length)
			return offers === 1 ? "Offered to you. Nothing changes until you accept it." : "Offered to you. Nothing changes until you accept one."
		return "The AI asked for some, a player offered others. Nothing changes until you accept one."
	})
	const reviewLabel = $derived(
		toDecide.length
			? toDecide.length === 1
				? "Review 1 change"
				: `Review ${toDecide.length} changes`
			: ownOffers.length === 1
				? "Your offer is waiting"
				: `Your ${ownOffers.length} offers are waiting`
	)
	const hasLinks = $derived(waiting.length > 0)
	/** The link beside the pill: Review, only when the pill is not already it. */
	const hasSideLinks = $derived(waiting.length > 0 && !!status)
	let panelOpen = $state(false)
	/** The background list's own open state: Review's popover and this one are two popovers, and one opening must not open the other when the line changes hands. */
	let backgroundOpen = $state(false)

	/**
	 * Background work for this session: scene summaries under way (the
	 * owner's scene list is the one kept current) then the routines the host
	 * names as running.
	 */
	const backgroundItems = $derived.by((): string[] => {
		const items: string[] = []
		if (dossier?.isOwner)
			for (const scene of dossier.scenes)
				if (scene.summaryStatus === "running") items.push(scene.name?.trim() ? `Summarizing ${scene.name.trim()}` : "Summarizing a scene")
		for (const name of dossier?.runningRoutineNames ?? []) items.push(`${name} is running`)
		return items
	})
	/** The left half's text for background work: nothing while a reply, a failure or Review holds it. */
	const backgroundLine = $derived(
		!backgroundItems.length || status || hasLinks || turnState === "live"
			? ""
			: backgroundItems.length === 1
				? backgroundItems[0]
				: `${backgroundItems.length} things are running in the background`
	)

	const showNext = $derived(nextUp !== "hidden" && !!dossier && !dossier.readOnly)
</script>

<!-- The turn line's parts (`messages.turn-line*`, STYLE-GUIDE §6.16): no
     look here; the default widget stylesheet draws them. -->
<div data-widget-part="messages.turn-line turn-line.turn-line" data-turn-state={turnState ?? undefined}>
	{#if status || hasLinks || backgroundLine}
		<div data-widget-part="messages.turn-line-run turn-line.run">
			{#if hasLinks}
				<!-- `sp-popover` (§3.5): the pill is the trigger; its panel holds
				     the links, which is all a narrow box shows of them. -->
				<sp-popover
					placement="top-start"
					label="The last run"
					open={panelOpen}
					onopen-change={(e: CustomEvent<{ open: boolean }>) => (panelOpen = e.detail.open)}
				>
					<button
						slot="trigger"
						type="button"
						data-widget-part="messages.turn-line-status turn-line.status"
						data-turn-state={turnState ?? undefined}
						title={status || reviewLabel}
					>
						<span data-widget-part="messages.turn-line-status-text turn-line.status-text">{status || reviewLabel}</span>
						<sp-icon name="chevron-up" size="12" data-widget-part="messages.turn-line-status-more turn-line.status-more"></sp-icon>
					</button>
					<div data-widget-part="messages.turn-line-panel turn-line.panel">
						{#if toDecide.length}
							<header data-widget-part="messages.ledger-review-title turn-line.ledger-review-title">
								<sp-icon name="clipboard-check" size="14"></sp-icon>
								<span>Waiting for you</span>
							</header>
							<p data-widget-part="messages.ledger-review-note turn-line.ledger-review-note">{decideNote}</p>
							<StateProposalList proposals={toDecide} showAnchor alias="turn-line" />
						{/if}
						{#if ownOffers.length}
							<header data-widget-part="messages.ledger-review-title turn-line.ledger-review-title">
								<sp-icon name="hourglass" size="14"></sp-icon>
								<span>{ownOffers.length === 1 ? "Your offer" : "Your offers"}</span>
							</header>
							<p data-widget-part="messages.ledger-review-note turn-line.ledger-review-note">
								Nothing moves until it is accepted. You can take an offer back.
							</p>
							<StateProposalList proposals={ownOffers} alias="turn-line" />
						{/if}
					</div>
				</sp-popover>
			{:else if backgroundLine && backgroundItems.length > 1}
				<sp-popover
					placement="top-start"
					label="Running in the background"
					open={backgroundOpen}
					onopen-change={(e: CustomEvent<{ open: boolean }>) => (backgroundOpen = e.detail.open)}
				>
					<button
						slot="trigger"
						type="button"
						data-widget-part="messages.turn-line-status turn-line.status"
						title={backgroundItems.join("\n")}
					>
						<span data-widget-part="messages.turn-line-status-text turn-line.status-text">{backgroundLine}</span>
						<sp-icon name="chevron-up" size="12" data-widget-part="messages.turn-line-status-more turn-line.status-more"></sp-icon>
					</button>
					<div data-widget-part="messages.turn-line-panel turn-line.panel">
						<ul data-widget-part="turn-line.background-list">
							{#each backgroundItems as item, i (i)}
								<li>{item}</li>
							{/each}
						</ul>
					</div>
				</sp-popover>
			{:else if backgroundLine}
				<span data-widget-part="messages.turn-line-status turn-line.status" title={backgroundLine}>
					<span data-widget-part="messages.turn-line-status-text turn-line.status-text">{backgroundLine}</span>
				</span>
			{:else}
				<span data-widget-part="messages.turn-line-status turn-line.status" data-turn-state={turnState ?? undefined} title={status}>
					<span data-widget-part="messages.turn-line-status-text turn-line.status-text">{status}</span>
				</span>
			{/if}
			{#if hasSideLinks}
				<!-- The same link, beside the pill where the box has room. Not
				     when the pill already says it (no status): one Review per
				     screen, never two side by side. -->
				<span data-widget-part="messages.turn-line-links turn-line.links">
					<button
						type="button"
						data-widget-part="messages.turn-line-review turn-line.review"
						onclick={() => (panelOpen = true)}
					>
						<sp-icon name="clipboard-check" size="12"></sp-icon>
						<span>{reviewLabel}</span>
					</button>
				</span>
			{/if}
		</div>
	{/if}
	{#if showNext && dossier}
		<div data-widget-part="messages.turn-line-next turn-line.next messages.next-up turn-line.next-up">
			<!-- Who else is writing (the page's view): a pill, when someone is. -->
			<span data-widget-part="messages.turn-line-typing turn-line.typing"><sp-host-view name="session-banners"></sp-host-view></span>
			{#if turnState === "live"}
				<!-- 🚧 Live with the composer's own Stop right under it: nothing here. -->
				{#if !composerStops}
					<button
						type="button"
						data-widget-part="messages.turn-line-stop turn-line.stop"
						title="Stop"
						aria-label="Stop generating"
						onclick={() => conv.invoke("stop")}
					>
						<sp-icon name="square" size="14"></sp-icon>
						<span>Stop</span>
					</button>
				{/if}
			{:else if turnState === "failed" && replyIsLast && reply}
				<button
					type="button"
					data-widget-part="messages.turn-line-retry turn-line.retry"
					title="Write this reply again"
					onclick={() => conv.invoke("retry", reply)}
				>
					<sp-icon name="refresh-cw" size="14"></sp-icon>
					<span>Try again</span>
				</button>
			{:else}
				<NextCharacterBlock
					order={dossier.turn.order}
					candidates={dossier.turn.candidates}
					mode={nextUp}
					shouldShow={dossier.turn.show && conv.edit.id === null}
					avatarFor={(ref) =>
						// 🚧 `seated-member:` resolves to a face as `character:` does. Not `player-seat:`: the page's
						// `sp-avatar` lookup has no face for it, and a ref returned here draws the blank avatar
						// where a card-less seat draws nothing today.
						ref.startsWith("character:") || ref.startsWith("seated-member:") ? ref : undefined}
					canChooseSomeoneElse={dossier.turn.canChoose}
					viewerUserId={conv.ctx.viewer.v1.userId}
					waitingFor={dossier.turn.waitingFor ?? []}
					viewerIsOwner={!!dossier.isOwner}
					onContinue={(channel) => void conv.request("fire-turn", { channel })}
					onSomeoneElse={() => void conv.request("pick-turn", {})}
				/>
			{/if}
		</div>
	{:else}
		<span data-widget-part="messages.turn-line-typing turn-line.typing"><sp-host-view name="session-banners"></sp-host-view></span>
	{/if}
</div>
