/**
 * Core's built-in session widgets (PLAN 25) — part of the announcement (24 §9),
 * the same as the genres, pipelines and hooks core ships. SP boot-seeds each
 * widget's style presets from `CORE_WIDGETS` (create-if-absent by seedKey, the
 * standing rule), and the app mounts each widget's `component` — core's own
 * component module, served at `/core-ui/<slug>` — remote (R79).
 *
 * A "widget" is a session-surface component — the conversation, a portrait
 * panel, a plugin's board. Every widget names a component; a plugin that needs
 * a real document places an `sp-frame` inside its component.
 *
 * ## Where the declaration lives
 *
 * `WidgetDecl` and its parts live in the SDK (`layout.ts`), because a plugin
 * declaring a widget should not have to import core's catalogue to say what
 * one is. They are re-exported here so every existing import — the app's
 * `$lib/shared/widgets/types` chain included — keeps resolving through one
 * module.
 */
export {
	systemStyleSlug,
	type WidgetDecl,
	type WidgetDependency,
	type WidgetScope,
	type WidgetStylePreset,
} from '@serene-pub/sdk'

import { component, ownWidgets, type ComponentDecl, type WidgetDecl, type WidgetStylePreset } from '@serene-pub/sdk'

/**
 * A widget ships at least one "default" style so a fresh layout always resolves
 * to something. Empty `css` means the base look (the widget's own styling with
 * no skin on top); it exists as a row so the layout's id+slug reference has a
 * concrete, reseed-stable target to point at.
 */
const DEFAULT_PRESET: WidgetStylePreset = {
	slug: 'default',
	title: 'Default',
	css: '',
}

/**
 * The built-in session widgets. Pure data — no component imports — so the
 * server-side style reconciler reads it at boot without pulling the client
 * bundle; the client maps each `component` to a Svelte component.
 * @experimental
 */
export const CORE_WIDGETS: WidgetDecl[] = [
	/**
	 * The conversation's log, read: the lines, the channel head and tabs, the
	 * selection bar at its foot. The field you write into (`composer`) and the
	 * turn line (`turn-line`) are widgets beside it, split by owner ruling R8
	 * 2026-11-05 (PLAN-session-layout-simplify D7/D8); they follow the copy of
	 * this widget they belong to, which tells the host the channel it shows
	 * (`show-channel`).
	 */
	{
		id: 'messages',
		title: 'Messages',
		/**
		 * The primary widget: every layout places one, in whichever zone a
		 * person puts it (the primary floor), and as many more copies as they
		 * add — a Sanctum panel, a second view of the story.
		 */
		role: 'primary',
		component: 'messages',
		// ★10 / D6: when a zone runs short, Low gives way first, then Normal; Messages keeps a 160 px floor.
		panel: { height: 'fill', priority: 'low' },
		/**
		 * What the conversation's source reads (R75): its box's tier, the
		 * log, the message venues, its settings, the viewer and the locale.
		 * Everything else it is told arrives in its dossier (`session:full`,
		 * the page's grant to core's own conversation).
		 */
		reads: ['layout', 'messages', 'actions', 'settings', 'viewer', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			/**
			 * How wide the log's rows and the composer run. `full` — the
			 * default since the owner ruling 2026-11-04 §0-G (it was `column`
			 * under ★R1, 2026-10-24) — fills the width the layout gives the
			 * widget (a widget fills its box, 2026-09-29); `column` holds them
			 * to a reading column of about 76 characters of the story's body
			 * text, centred on the session;
			 * `comfortable` is the narrower measure (about 640px of prose).
			 * Never a hidden cap: each is a value a person can see and change.
			 */
			lineWidth: {
				type: 'enum',
				label: 'Line width',
				description:
					'How wide the messages and the composer run: a reading column, ' +
					'the whole panel, or a narrow measure.',
				of: ['column', 'full', 'comfortable'],
				members: [
					{
						key: 'column',
						label: 'Column',
						description: 'About 76 characters of story text a line, centred.',
					},
					{ key: 'full', label: 'Full', description: 'The whole width of the panel.' },
					{
						key: 'comfortable',
						label: 'Comfortable',
						description: 'A narrower measure, about 640px of prose, centred.',
					},
				],
				default: 'full',
			},
			/**
			 * How the lines are drawn (PLAN-core-widgets §3.7, Q7: a setting,
			 * not a widget — the data, the channel claim and the composer are
			 * the same; only the drawing changes). `rows` is the log as it has
			 * always been; `folio` reads the lines as one block of prose: each
			 * line's body a paragraph, a thin rule naming the speaker where the
			 * speaker changes, no avatar, name row, time or swipes, scene
			 * markers off, and the composer on the page line unless the copy
			 * chose another skin.
			 *
			 * The default is `auto`, **Follow the channel** (PLAN-core-widgets
			 * §3.16): settings arrive complete (defaults filled in), so a
			 * declared `rows` would be indistinguishable from a person's
			 * `rows`, and an undeclared default left the settings sheet's
			 * select empty. `auto` says "unset" out loud: a copy whose `channel`
			 * claim names a `folio`-role channel (`ChannelDecl.role`, the
			 * Writing Room's manuscript) draws as Folio, every other copy as
			 * Rows. A stored `rows` or `folio` wins either way.
			 */
			presentation: {
				type: 'enum',
				label: 'Presentation',
				description:
					'Rows draws each line with its avatar and controls; Folio ' +
					'reads the lines as one block of prose, the way a manuscript ' +
					'reads. Follow the channel reads a manuscript-style channel ' +
					'as Folio and any other as Rows.',
				of: ['auto', 'rows', 'folio'],
				members: [
					{ key: 'auto', label: 'Follow the channel' },
					{ key: 'rows', label: 'Rows' },
					{ key: 'folio', label: 'Folio' },
				],
				default: 'auto',
			},
			order: {
				type: 'enum',
				label: 'Message order',
				description: 'Newest messages at the bottom, or at the top.',
				of: ['oldest-first', 'newest-first'],
				members: [
					{ key: 'oldest-first', label: 'Newest at the bottom' },
					{ key: 'newest-first', label: 'Newest at the top' },
				],
				default: 'oldest-first',
			},
			/**
			 * Which channel this copy shows (lair re-plan S1). Unset, it is the
			 * **primary log**: every channel no other placed Messages widget
			 * claims, so a layout with one Messages widget is the whole session,
			 * as it always was. Set, it shows that channel alone: its composer
			 * writes there, its turn controls are that channel's, and its head
			 * names the channel by its declared label (the Lair's Sanctum). The
			 * host narrows what the conversation is told (its composer's
			 * channels); this value is the claim it narrows by.
			 */
			channel: {
				type: 'string',
				label: 'Channel',
				unset: { label: 'Default (main)', other: 'Another channel' },
				description:
					'Default (main) leaves it blank: this copy shows every channel no other Messages widget shows, as tabs when there are two or more. Another channel shows that one alone, by its slug (the Lair\'s is sanctum).',
				group: 'Channel',
			},
			/**
			 * 🚧 Which lane of the claimed `channel` this copy shows (owner
			 * ruling 2026-10-17, lanes by person on the server): `mine` — the
			 * viewer's own lane on a channel declared `lanes: 'personal'`,
			 * which the host resolves (`SessionV1.channels[].mine`) and sends
			 * to that person and the session's owner alone; a number — that
			 * lane of a shared channel; empty — the whole channel. ⏳ Replaces
			 * `channelLaneFrom` (an annex map, a display claim, never privacy);
			 * a stored `channelLaneFrom` reads as `mine` until the owner
			 * re-saves the layout.
			 */
			channelLane: {
				type: 'string',
				default: '',
				label: 'Channel lane',
				unset: { label: 'Default (whole channel)', other: 'Another lane' },
				description:
					'Default (whole channel) leaves it blank: this copy shows the whole channel. Another lane shows one: mine, the viewer\'s own lane on a channel of personal lanes, or a lane\'s number on a shared channel.',
				group: 'Channel',
			},
			/**
			 * 🚧 **Interleave** (PLAN-rulesets §30, 2026-10-16): another
			 * channel's rows drawn inline in this copy, each straight after the
			 * line it belongs to (`metadata.anchorMessageId`), faceless — the
			 * Dungeon Crawler's rolls under the Narrator's line they decided
			 * (the `table` channel). Empty draws no other channel's rows. A
			 * copy pinned to that channel itself shows them as a log.
			 */
			interleave: {
				type: 'string',
				default: '',
				label: 'Show another channel inline',
				unset: { label: 'Default (none)', other: 'A channel' },
				description:
					"Default (none) leaves it blank: no other channel's lines are drawn here. A channel draws that one's lines under the line each belongs to, by its slug (table: the dice).",
				group: 'Channel',
			},
			/**
			 * 🚧 How an interleaved line is drawn (owner ruling 2026-10-17,
			 * "under the fold"): a **fold** — one line's head that opens into
			 * the whole trace, closed by default — or open, the whole line as
			 * it was.
			 */
			interleaveAs: {
				type: 'enum',
				of: ['fold', 'open'],
				members: [
					{ key: 'fold', label: 'A fold', description: 'One line that opens into the whole trace. The default.' },
					{ key: 'open', label: 'Open', description: 'The whole line, as it was written.' },
				],
				default: 'fold',
				label: 'Interleaved lines read as',
				group: 'Channel',
			},
			/**
			 * 🚧 Which **kinds** of a folio's lines this copy shows
			 * (2026-10-17): a folio row may carry `metadata.kind` — the
			 * Dungeon Crawler's journal writes `did` · `found` · `met` ·
			 * `changed` · `time` · `lead` — and a copy pinned to it names the
			 * kinds it draws, comma-separated. Empty draws every line. A row
			 * with no kind always shows.
			 */
			// 🚧 Ticked, never typed (2026-10-18, the 100-turn walk #46): the
			// kinds of line core's genres write (the Dungeon Crawler's journal,
			// `DUNGEON_CRAWLER_JOURNAL_KINDS`), one box each. ⏳ A copy stored
			// before this as one comma-separated string still reads.
			rowKinds: {
				type: 'string[]',
				default: [],
				label: 'Line kinds',
				description: 'Which kinds of line to show. None ticked shows every line; a line with no kind always shows.',
				of: ['did', 'found', 'met', 'changed', 'time', 'lead'],
				members: [
					{ key: 'did', label: 'What the round did' },
					{ key: 'found', label: 'Places found' },
					{ key: 'met', label: 'People met' },
					{ key: 'changed', label: 'What changed' },
					{ key: 'time', label: 'Time passing' },
					{ key: 'lead', label: 'New leads' },
				],
				group: 'Channel',
			},
			/**
			 * The furniture around a turn, all of it on by default and all of
			 * it under Reading: a person who wants a barer log says so one
			 * piece at a time, and a person who never opens the section sees
			 * the whole of it, which is what a session looks like.
			 */
			showAvatars: {
				type: 'boolean',
				label: 'Show avatars',
				default: true,
				group: 'Reading',
			},
			/**
			 * The face beside each line (DESIGN-sprites §7): the character's
			 * avatar, or the **sprite that line showed** — set and label
			 * recorded on the line, so an outfit change keeps the old outfit on
			 * the old lines. Avatar by default: a face per line is busy in the
			 * bubble skins, and a character with no sprites shows its avatar
			 * either way.
			 */
			avatarFace: {
				type: 'enum',
				label: 'Face beside each line',
				description:
					"The character's avatar, or the sprite that line showed.",
				of: ['avatar', 'sprite'],
				members: [
					{ key: 'avatar', label: 'Avatar' },
					{ key: 'sprite', label: 'The line\'s sprite' },
				],
				default: 'avatar',
				group: 'Reading',
				showIf: { field: 'showAvatars', equals: true },
			},
			showTimestamps: {
				type: 'boolean',
				label: 'Show times',
				default: true,
				group: 'Reading',
			},
			showSceneMarkers: {
				type: 'boolean',
				label: 'Show scenes and dates',
				default: true,
				group: 'Reading',
			},
			/**
			 * 🚧 What an empty log says (owner ruling 2026-10-15: copy is a
			 * widget setting, pinned per genre in its layout — never a field
			 * on a channel). Empty keeps "Send a message to start".
			 */
			emptyState: {
				type: 'string',
				default: '',
				label: 'When empty',
				description: 'What the log says before anything is written. Empty says “Send a message to start”.',
				group: 'Reading',
			},
			/**
			 * 🚧 How the change lines spell a story time — a clock stat's
			 * move, the story clock's — in tokens (`formatStoryTimeAs`).
			 * Empty keeps the book calendar's spelling (`Year 1, Mo. 1, Day 1, 08:00`).
			 */
			timeFormat: {
				type: 'string',
				default: '',
				label: 'Story time format',
				description:
					'How story times read — beside each line and in change lines — with {year}, {month}, {monthName}, {day}, ' +
					'{dayName}, {hh} and {mm}, e.g. Day {day}, {hh}:{mm}. Empty: a line shows its time of day (or its day), ' +
					'change lines spell it through the calendar.',
				group: 'Reading',
			},
		},
	},
	/**
	 * 🚧 The turn line, split from the log (owner R8 2026-11-05): what the
	 * last run did and who is next, one row. It follows the Messages copy it
	 * belongs to — the host gives it that copy's dossier and the channel it
	 * shows. `nextUp` is its one setting.
	 */
	{
		id: 'turn-line',
		title: 'Turn line',
		component: 'turn-line',
		// ★10 / D6: when a zone runs short, Low gives way first, then Normal; Messages keeps a 160 px floor.
		panel: { height: 'fit', priority: 'normal' },
		/** What the messages widget reads: the turn line is drawn from the same log and dossier. */
		reads: ['layout', 'messages', 'actions', 'settings', 'viewer', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			/**
			 * Who is due next (PLAN-turn-order §4.9): the head of the stored
			 * turn order with Continue (`head`), the head and who follows
			 * (`list`), or nothing (`hidden`). Replaces the `showNudge`
			 * boolean; a stored `showNudge: false` still reads as `hidden`.
			 */
			nextUp: {
				type: 'enum',
				label: 'Who is due next',
				description: 'Show who speaks next, who speaks after them too, or nothing.',
				of: ['head', 'list', 'hidden'],
				members: [
					{ key: 'head', label: 'Who speaks next' },
					{ key: 'list', label: 'Who speaks next and after them' },
					{ key: 'hidden', label: 'Nothing' },
				],
				default: 'head',
			},
		},
	},
	/**
	 * 🚧 The composer, split from the log (owner R8 2026-11-05): the field you
	 * write into, the persona you write as and the actions beside it, plus the
	 * rewind note and the read-only banner. It follows the Messages copy it
	 * writes for — the host gives it that copy's dossier and the channel it
	 * shows — and takes that copy's Line width and presentation. Its settings
	 * are the ones `messages` carried.
	 */
	{
		id: 'composer',
		title: 'Composer',
		component: 'composer',
		// ★10 / D6: when a zone runs short, Low gives way first, then Normal; Messages keeps a 160 px floor.
		panel: { height: 'fit', priority: 'high' },
		/** What the messages widget reads: the composer is drawn from the same log and dossier. */
		reads: ['layout', 'messages', 'actions', 'settings', 'viewer', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			composer: {
				type: 'enum',
				label: 'Composer',
				description:
					'How the message field is drawn: the classic card, a ' +
					'single-line pill, a tall editor for long turns, or a ' +
					'page line — no box, the next line of the story on a ' +
					'faint underline.',
				of: ['classic', 'minimal', 'writer', 'quill'],
				members: [
					{ key: 'classic', label: 'Classic card' },
					{ key: 'minimal', label: 'Single-line pill' },
					{ key: 'writer', label: 'Tall editor' },
					// The quill skin (next-pass note 22, 2026-10-02): writing
					// on the page itself, as if into an ebook.
					{ key: 'quill', label: 'Page line' },
				],
				default: 'classic',
			},
			/**
			 * 🚧 **The composer on the other tabs** (lair fix 2, 2026-10-22): a
			 * copy that shows two or more channels draws a tab each above its
			 * log (`messages.channel-tabs`); while a tab other than the first is
			 * shown, its composer is drawn this way — the Lair's Sanctum, a
			 * single-line pill under the story's card. `same` keeps `composer`.
			 */
			otherTabsComposer: {
				type: 'enum',
				label: 'Composer on the other tabs',
				description:
					'When this Messages widget shows more than one channel as tabs, how the message field is drawn ' +
					'while a tab other than the first is shown. Same keeps the Composer setting.',
				of: ['same', 'classic', 'minimal', 'writer', 'quill'],
				members: [
					{ key: 'same', label: 'Same as the first tab' },
					{ key: 'classic', label: 'Classic card' },
					{ key: 'minimal', label: 'Single-line pill' },
					{ key: 'writer', label: 'Tall editor' },
					{ key: 'quill', label: 'Page line' },
				],
				default: 'same',
			},
			showActions: {
				type: 'boolean',
				label: 'Show the Actions label',
				default: true,
			},
			/**
			 * 🚧 **Show the Send button** (owner 2026-11-15): off hides Send and Stop where Enter
			 * sends; the turn line then carries the reply's Stop. At the compact width the
			 * button always shows.
			 */
			showSend: {
				type: 'boolean',
				label: 'Show the Send button',
				description: 'On a phone the button always shows.',
				default: true,
			},
		},
	},
	/**
	 * 🚧 The **Dialogue box** (PLAN-visual-novel-layout §1.2; owner 2026-11-11,
	 * "a different widget … not overload the normal widget"): reads the story
	 * one line at a time. It shows ONE row of the main channel — the reader's
	 * **reading place**, client-only, the newest row when it opens — and queues
	 * what follows behind it on its reading bar (*Osk has replied*, *3 more
	 * lines*, **Next line**); the viewer's own line, a change line or a marker
	 * is passed over, and sending catches the reader up
	 * (`SessionDossierV1.ownNewestMessageId`). It tells its host the line it
	 * shows (`show-line`), which the scene follows. **Read on by itself**
	 * moves on once the line's voice has played, or after a reading time when
	 * it has none, with a progress bar and **Pause**.
	 *
	 * Owns the reading place and the pace of reading. Does not own the log
	 * (Messages), writing (the Composer, which keeps following the Messages
	 * copy beside it), who speaks next (the turn order) or speech (the server
	 * and the spoken line). It renders through a panel, not a conversation
	 * mount, so it declares `session:full` for the dossier its rows' verbs
	 * read. Offers no selection for a summary: the selection bar is Messages'.
	 *
	 * ⚠ It shows whole lines, narration included — not speech's *dialogue*
	 * (**Dialogue only**, quoted speech), and not a modal dialog.
	 */
	{
		id: 'dialogue-box',
		title: 'Dialogue box',
		component: 'dialogue-box',
		// A box sized to its line; the Visual novel layout gives its panel a share.
		panel: { height: 'fit', priority: 'normal' },
		maxInstances: 1,
		// Not a conversation mount (no hard-coded grant): the dossier comes by this scope.
		scopes: ['session:full'],
		/** The row, its menu and verbs, its edit field (`layout`'s tier), the viewer and the language. */
		reads: ['layout', 'messages', 'actions', 'settings', 'viewer', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			autoRead: {
				type: 'boolean',
				label: 'Read on by itself',
				description: "Moves to the next line by itself: once a line's voice has played, or after a reading time when it has none.",
				default: false,
			},
			readingSpeed: {
				type: 'integer',
				label: 'Reading speed',
				description: 'Words per minute: how long a line with no voice stays before the next one comes in.',
				min: 80,
				max: 600,
				default: 220,
				showIf: { field: 'autoRead', equals: true },
			},
		},
	},
	{
		id: 'scene-portraits',
		title: 'Scene Portraits',
		// Its own glyph since W6 (2026-10-11): a framed face. `Users` is the
		// accounts' — Who's here holds it (NOMENCLATURE §22).
		icon: 'SquareUserRound',
		component: 'scene-portraits',
		layout: { span: { ideal: 1 }, minInline: 200 },
		/**
		 * The cast, cast over card (`characters`, R76) — each member's
		 * current sprite and last line's time resolved, its gallery paged by
		 * `character-images` — and the state its stat bars draw
		 * (`session:state`, R72).
		 */
		scopes: ['characters', 'session:state'],
		/**
		 * Its settings alone — never the log: each member's current sprite
		 * and when it last spoke arrive on `characters`.
		 */
		reads: ['settings'],
		presets: [DEFAULT_PRESET],
		/**
		 * Three questions, one setting each (PLAN-core-widgets W6, ruled
		 * 2026-10-10 Q8): **who** (`who`), **which picture** (`face`) and
		 * **how laid out** (`arrangement`). The old one-axis `source`
		 * squashed two of them into one: ⏳ it and `sprites` are still read
		 * (a stored `source: pinned` is `who: pick` · `face: chosen` ·
		 * `arrangement: stage`; `sprites: false` is `face: avatar`), are
		 * never shown, and go at the 0.7 squash.
		 */
		settings: {
			who: {
				type: 'enum',
				label: 'Show',
				description:
					'Everyone in the scene; whoever spoke last, newest first; or only the ' +
					'members you name.',
				of: ['scene', 'recent', 'pick'],
				members: [
					{ key: 'scene', label: 'Everyone in the scene' },
					{ key: 'recent', label: 'Whoever spoke last' },
					{ key: 'pick', label: 'Members you pick' },
				],
				default: 'scene',
			},
			/**
			 * 🚧 Which kind of member `scene` and `recent` show (lay-B D13,
			 * 2026-11-05). No `showIf`: the SDK's `showIf` is one
			 * `{ field, equals }` and cannot say "scene or recent"; `persona`
			 * is read by two of the three values the same way.
			 */
			whoKind: {
				type: 'enum',
				label: 'Who',
				description:
					'Characters only, personas only, or both — read by Everyone in the scene and ' +
					'Whoever spoke last; Members you pick shows whomever it names.',
				of: ['characters', 'personas', 'both'],
				members: [
					{ key: 'characters', label: 'Characters' },
					{ key: 'personas', label: 'Personas' },
					{ key: 'both', label: 'Both' },
				],
				default: 'both',
			},
			recentTurns: {
				type: 'integer',
				label: 'How many',
				description: 'Show up to this many of the members who spoke most recently.',
				min: 1,
				max: 20,
				default: 3,
				showIf: { field: 'who', equals: 'recent' },
			},
			/** One member per line, as Stats' `pickOwners` is: a name as the session shows it, or a member's `ref` (🚧 `seated-member:<id>`; ⏳ `character:<id>`). */
			pickMembers: {
				type: 'string[]',
				label: 'Members',
				description: 'One per line, by the name the session shows. They are drawn in this order.',
				default: [],
				showIf: { field: 'who', equals: 'pick' },
			},
			/**
			 * Faces follow the conversation by default (DESIGN-sprites §7):
			 * each member's CURRENT sprite — the one on the newest line it
			 * spoke — and its avatar when it has none. ⚠ The setting is which
			 * picture a face shows; `SessionCharacterV1.face` is the avatar's
			 * URL.
			 */
			face: {
				type: 'enum',
				label: 'Picture',
				description:
					"Each character's avatar; its current sprite, which follows the " +
					"conversation; or an image chosen from the character's gallery.",
				of: ['avatar', 'sprite', 'chosen'],
				members: [
					{ key: 'avatar', label: 'Avatar' },
					{ key: 'sprite', label: 'Current sprite' },
					{ key: 'chosen', label: 'Chosen image' },
				],
				default: 'sprite',
			},
			/**
			 * 🚧 Each member's **chosen image**, `seated-member:<id>=<image ref>`
			 * per entry (🚧 ★S3-8; ⏳ `character:<id>=<image ref>` is still read
			 * until S4 rekeys the stored lines) — the settings language has no
			 * map. The ref is what
			 * `character-images` answers each image with. Behaviour: the face's
			 * own chooser is where an image is picked, and writes it here
			 * (`set-chosen-image`, F2).
			 */
			chosenImages: {
				type: 'string[]',
				label: 'Chosen images',
				description:
					"Pick each character's image on its face in the widget. A character with none shows its avatar.",
				default: [],
				showIf: { field: 'face', equals: 'chosen' },
				group: 'Look',
			},
			arrangement: {
				type: 'enum',
				label: 'Arrangement',
				description:
					'A row, a grid that wraps, a column, or a stage: the first two, large, side by side.',
				of: ['row', 'grid', 'column', 'stage'],
				members: [
					{ key: 'row', label: 'Row' },
					{ key: 'grid', label: 'Grid' },
					{ key: 'column', label: 'Column' },
					{ key: 'stage', label: 'Stage' },
				],
				default: 'grid',
			},
			/**
			 * 🚧 Speaker focus (PLAN-visual-novel-layout ★2): dim every face but the one
			 * who wrote the line shown (`characters.v1.speakerRef`). Off by default (P1);
			 * nobody is dimmed while that speaker is not among the faces.
			 */
			speakerFocus: {
				type: 'boolean',
				label: "Dim whoever isn't speaking",
				description: 'Every face but the one whose line is shown is dimmed.',
				default: false,
			},
			/**
			 * The persona is in the scene but is not cast: it carries no state
			 * of its own, so it draws a face and no bars. Off by default — a
			 * player looking at the party is usually looking at the others.
			 * Read by `scene` and `recent`; `pick` shows whomever it names.
			 */
			persona: {
				type: 'boolean',
				label: 'Include your persona',
				description: 'Put the persona you play beside the cast.',
				default: false,
			},
			/**
			 * 🚧 Every player seat's character (PLAN-dc-after-walk2 Q3-5, the
			 * walk's #29: a crawl's heroes are player seats, not cast). Read by
			 * `scene` only. Off by default; Dungeon Crawler pins it on.
			 */
			playerSeats: {
				type: 'boolean',
				label: "Include every player's character",
				description: "Put each player's character beside the cast, yours among them.",
				default: false,
				showIf: { field: 'who', equals: 'scene' },
			},
			/**
			 * 🚧 The people the story has met (`session_state.v1.metPeople`),
			 * by name: a lorebook entry has no picture. Read by `scene` only.
			 * Off by default; Dungeon Crawler pins it on.
			 */
			metPeople: {
				type: 'boolean',
				label: 'Include the people met',
				description: 'Put the people the story has met after the cast, by name.',
				default: false,
				showIf: { field: 'who', equals: 'scene' },
			},
			/**
			 * The common case for stats is one row of bars under a face, so it
			 * is a setting here rather than a second widget beside this one.
			 * Off by default: a genre that declares no slots would otherwise
			 * grow an empty strip under every portrait.
			 */
			bars: {
				type: 'boolean',
				label: 'Show stat bars',
				description: "Draw each portrait's bounded stats as a mini bar row under it.",
				default: false,
			},
			/**
			 * 🚧 Whose faces carry them (PLAN-dc-after-walk3 R3-3, the walk's
			 * NEW-13): a crawl's companions keep no sheet, so Dungeon Crawler
			 * pins `seats`.
			 */
			barsFor: {
				type: 'enum',
				label: 'Bars for',
				description: "Everyone with stats, or only the players' characters.",
				of: ['everyone', 'seats'],
				members: [
					{ key: 'everyone', label: 'Everyone with stats' },
					{ key: 'seats', label: "Players' characters only" },
				],
				default: 'everyone',
				showIf: { field: 'bars', equals: true },
			},
			/**
			 * ⏳ The old `source`. No default, so a value is only ever one a
			 * layout or a person stored: `scene` stays stored as the mark of an
			 * instance that never drew pins (the page seeds chosen images only
			 * into one that did, or that stored nothing); `pinned` is moved to
			 * the three axes by every prune, so the `showIf` on its own value
			 * keeps it off the settings sheet. REMOVE in 0.7.0.
			 */
			source: {
				type: 'enum',
				label: 'Show (old setting)',
				description: 'Replaced by Show, Picture and Arrangement.',
				of: ['pinned', 'scene'],
				showIf: { field: 'source', equals: 'pinned' },
				group: 'Who',
			},
			/**
			 * ⏳ The old sprites switch, moved to `face` by every prune (`false`
			 * is `avatar`), so never shown. REMOVE in 0.7.0.
			 */
			sprites: {
				type: 'boolean',
				label: 'Show sprites (old setting)',
				description: 'Replaced by Picture.',
				showIf: { field: 'sprites', equals: false },
				group: 'Look',
			},
		},
	},
	/**
	 * Lore entries (PLAN-sdk-1.0 §3.9, R58): the session's lorebook, entry by
	 * entry, with what this session's rankings made of each — how often it
	 * was read, when last, at what rank — and the two marks, **Off** and
	 * **Pin**. Search, sort and filter; paged. For the book's owner (and
	 * admins): anyone else sees one line saying whose it is, because
	 * `WidgetDecl` has no visibility field and the widget says it itself.
	 */
	{
		id: 'lore-entries',
		title: 'Lore entries',
		icon: 'BookOpen',
		component: 'lore-entries',
		layout: { span: { ideal: 1 }, minInline: 260 },
		/** The grant `session-entries` pages the book with — nothing is pushed. */
		scopes: ['lore'],
		/**
		 * Its settings alone, as stats and world state: the page names its
		 * own session for both of its requests (`session-entries`,
		 * `set-entry-marks`).
		 */
		reads: ['settings'],
		presets: [DEFAULT_PRESET],
		settings: {
			sort: {
				type: 'enum',
				label: 'Sort by',
				description: 'Name, when it was last read, how often it was read, or its last rank.',
				of: ['name', 'lastRead', 'timesRead', 'rank'],
				members: [
					{ key: 'name', label: 'Name' },
					{ key: 'lastRead', label: 'Last read' },
					{ key: 'timesRead', label: 'Times read' },
					{ key: 'rank', label: 'Last rank' },
				],
				default: 'lastRead',
			},
			pageSize: {
				type: 'integer',
				label: 'Entries per page',
				default: 25,
				min: 5,
				max: 100,
			},
		},
	},
	/**
	 * Stats — the session surface over the attribute slots
	 * (`docs/stats-and-states.md`), for every owner that holds them: the
	 * world, the cast, the places. One widget with three axes since the Stats
	 * uplift (PLAN-core-widgets W7, 2026-10-11): `owners` (whose), `slots`
	 * (which) and `arrangement` (how — cards, a list down a rail, a strip
	 * across the top). World State was this widget drawn for the world as a
	 * strip, so its id is now an alias (`WIDGET_ID_ALIASES`): a layout that
	 * places `world-state` draws Stats with `owners: world, arrangement:
	 * strip` under its own settings. A layout that wants both the world strip
	 * and the party's cards places Stats twice (`stats#world`).
	 *
	 * R79 removed the Inventory widget for now; what somebody carries is the
	 * `inventory` list stat, drawn here like any list. Its id is retired
	 * (`RETIRED_WIDGET_IDS`), so a stored layout that still places it draws
	 * nothing there.
	 *
	 * A core remote component (R21): it reads the `session_state` section,
	 * and every edit it offers is the USER's, which applies immediately.
	 * Nothing here is a review gate — the gate is in the transcript, where the
	 * model's proposals wait, because the gate exists for the writer with no
	 * authority. A genre that declares no slots gives it nothing to draw, so
	 * adding one to a chat session costs nothing.
	 */
	{
		id: 'stats',
		title: 'Stats',
		icon: 'HeartPulse',
		component: 'stats',
		layout: { span: { ideal: 1 }, minInline: 220 },
		/** The session's state (R72): its owners, slots and values — never the log. */
		scopes: ['session:state'],
		reads: ['settings'],
		presets: [DEFAULT_PRESET],
		settings: {
			owners: {
				type: 'enum',
				label: 'Whose stats',
				description:
					"Cast draws the cast's; World the world's, with any place that " +
					'has a stat in play under it; Places every place in play; All ' +
					'draws the world, the cast and the places, each under its own ' +
					'heading; Pick draws the ones you name; Mine draws only the ' +
					"viewer's own character; Player seats draws every player's " +
					"character, the viewer's own first.",
				// 🚧 `mine` (2026-10-17): the viewer's own player seat or persona.
				// 🚧 `seats` (2026-10-18): every player seat (`owner.seat`).
				of: ['cast', 'world', 'places', 'all', 'pick', 'mine', 'seats'],
				members: [
					{ key: 'cast', label: 'Cast' },
					{ key: 'world', label: 'World' },
					{ key: 'places', label: 'Places' },
					{ key: 'all', label: 'All' },
					{ key: 'pick', label: 'Pick' },
					{ key: 'mine', label: 'Mine' },
					{ key: 'seats', label: 'Player seats' },
				],
				default: 'cast',
			},
			pickOwners: {
				type: 'string[]',
				label: 'Which owners',
				description: "One name per line: a cast member, a place, or 'World'.",
				default: [],
				showIf: { field: 'owners', equals: 'pick' },
			},
			/**
			 * Read under `owners: cast` alone, the one place it shows (AUDIT B,
			 * 2026-10-17): All draws the cast in play, Mine the viewer's own.
			 */
			castScope: {
				type: 'enum',
				label: 'Which cast members',
				description: 'Scene shows whoever has a stat in play; All shows every cast member.',
				showIf: { field: 'owners', equals: 'cast' },
				of: ['scene', 'all'],
				members: [
					{ key: 'scene', label: 'Scene' },
					{ key: 'all', label: 'All' },
				],
				default: 'scene',
			},
			slots: {
				type: 'enum',
				label: 'Stats',
				description:
					'Every stat an owner carries; Bars, only the numbers with a ' +
					'floor and a ceiling (a HUD); or the ones you name.',
				of: ['all', 'bars', 'pick'],
				members: [
					{ key: 'all', label: 'All' },
					{ key: 'bars', label: 'Bars' },
					{ key: 'pick', label: 'Pick' },
				],
				default: 'all',
			},
			pickSlots: {
				type: 'string[]',
				label: 'Which stats',
				description: "One name per line, as the stat is labelled ('hp').",
				default: [],
				showIf: { field: 'slots', equals: 'pick' },
			},
			/**
			 * 🚧 The stats this copy leaves out (2026-10-17): a genre pins the
			 * ones its rules replaced, so an old empty row does not sit beside
			 * the list that took its place.
			 */
			hideSlots: {
				type: 'string[]',
				label: 'Leave out',
				description: "One name per line, as the stat is labelled ('abilities'). These are not drawn.",
				default: [],
			},
			/**
			 * 🚧 `faces` (PLAN-sheet-widget §10, 2026-10-17): a strip of owner
			 * chips — a face or an initial, a name, a dot when that sheet
			 * changed since the viewer last looked — over ONE sheet; the
			 * viewer's own seat first and chosen. Which chip is chosen is the
			 * viewer's own (the widget's saved view state), never the layout's.
			 */
			arrangement: {
				type: 'enum',
				label: 'Arrangement',
				description:
					'Cards draws a card per owner; List one labelled row per stat ' +
					'down a column; Strip one line across the top of the messages; ' +
					'Faces a row of faces over one sheet — pick a face to read that sheet.',
				of: ['cards', 'list', 'strip', 'faces'],
				members: [
					{ key: 'cards', label: 'Cards' },
					{ key: 'list', label: 'List' },
					{ key: 'strip', label: 'Strip' },
					{ key: 'faces', label: 'Faces' },
				],
				default: 'cards',
			},
			/** No core layout pins it (AUDIT B): shown under Cards only, where it reads. */
			density: {
				type: 'enum',
				label: 'Density',
				showIf: { field: 'arrangement', equals: 'cards' },
				description:
					'Full draws a labelled row per stat; Compact fits them on ' +
					'as few lines as the card allows.',
				of: ['compact', 'full'],
				members: [
					{ key: 'compact', label: 'Compact' },
					{ key: 'full', label: 'Full' },
				],
				default: 'full',
			},
			/**
			 * 🚧 The **stat trail** (PLAN-core-widgets §3.10, F2): a button
			 * beside each stat opens the changes that led to its value, by
			 * message (`stat-trail`). Anyone in the session may read it.
			 */
			trail: {
				type: 'boolean',
				label: 'Show changes',
				// No core layout pins it (AUDIT B): offered under Cards, kept on elsewhere.
				showIf: { field: 'arrangement', equals: 'cards' },
				description:
					'A button beside each stat lists how it changed in this ' +
					'session: what it was, what it became, and who changed it.',
				default: true,
			},
			/**
			 * 🚧 What the widget says when there is nothing to draw (owner
			 * ruling 2026-10-15: copy is a widget setting, pinned per genre).
			 * Empty draws nothing (owner ruling 2026-11-05).
			 */
			emptyState: {
				type: 'string',
				default: '',
				label: 'When empty',
				description: 'What the widget says when there are no stats to show. Empty draws nothing.',
			},
			/** 🚧 How a story-time stat (a clock) reads, in tokens (`formatStoryTimeAs`). */
			timeFormat: {
				type: 'string',
				default: '',
				label: 'Story time format',
				description:
					'How a story time (a clock) reads, with {year}, {month}, {monthName}, {day}, {dayName}, {hh} and {mm} — ' +
					'e.g. Day {day}, {hh}:{mm}. Empty spells it through the calendar.',
			},
			/**
			 * 🚧 The game's own state (RF fix 8, 2026-10-23): what the host keeps
			 * for a genre's tools — the crawl's standing orders and fate, the
			 * Lair's whisper — drawn in a block of its own under the sheet,
			 * never among the rules' attributes. Shown by default (what those
			 * sheets always drew); a copy may hide it.
			 */
			toolState: {
				type: 'enum',
				label: "The game's own state",
				description:
					"Whether the sheet also shows what the game itself keeps — standing orders, who is still standing — under the character's own stats.",
				of: ['hidden', 'shown'],
				members: [
					{ key: 'hidden', label: 'Hidden' },
					{ key: 'shown', label: 'Shown' },
				],
				default: 'shown',
			},
		},
	},
	/**
	 * ⏳ World State — Stats drawn for the world as a strip, now an ALIAS of
	 * `stats` (`WIDGET_ID_ALIASES`, W7 2026-10-11): every reader resolves a
	 * placed `world-state` to Stats with `owners: world, arrangement: strip`,
	 * so nothing mounts this declaration, and no tray offers it. Its wrapper
	 * module is gone (AUDIT B, 2026-10-17): `/core-ui/world-state` serves
	 * Stats' own module, a redirect, and the settings the alias implies come
	 * from the host's alias table, never from a component. The declaration
	 * stays one more release ONLY so its `widget_styles` rows are not pruned
	 * as undeclared at boot (`syncWidgetStyles`' `pruneUndeclared` — a
	 * person's styles) and the app's `world-state.source.json` import keeps
	 * resolving. Its settings are the ones a stored row may still hold; the
	 * app's settings reader reads `layout` as Stats' `arrangement`.
	 * @deprecated REMOVE in 0.7.0 — place `stats#world` with `owners: 'world'`
	 * and `arrangement: 'strip'`.
	 */
	{
		id: 'world-state',
		title: 'World State',
		icon: 'CloudSun',
		// Stats' own module: the wrapper is gone (AUDIT B).
		component: 'stats',
		layout: { span: { ideal: 2 }, minInline: 240, minBlock: 60 },
		/** The session's state (R72): the world owner's slots and values — never the log. */
		scopes: ['session:state'],
		reads: ['settings'],
		presets: [DEFAULT_PRESET],
		settings: {
			slots: {
				type: 'enum',
				label: 'Stats',
				description: "Every one of the world's stats, or the ones you name.",
				of: ['all', 'pick'],
				members: [
					{ key: 'all', label: 'All' },
					{ key: 'pick', label: 'Pick' },
				],
				default: 'all',
			},
			pickSlots: {
				type: 'string[]',
				label: 'Which stats',
				description: "One name per line, as the stat is labelled ('weather').",
				default: [],
				showIf: { field: 'slots', equals: 'pick' },
			},
			layout: {
				type: 'enum',
				label: 'Layout',
				description:
					'A strip reads across the top of the messages; a list ' +
					'reads down a side column.',
				of: ['strip', 'list'],
				members: [
					{ key: 'strip', label: 'Strip' },
					{ key: 'list', label: 'List' },
				],
				default: 'strip',
			},
		},
	},
	/**
	 * 🚧 Turn order (PLAN-core-widgets W1, 2026-10-10): whose turn it is, who
	 * follows, and — where the viewer may — Continue and Pick who speaks. The
	 * session's stored order (`turnOrder.v1`) drawn as a list to look at:
	 * the head line means what the composer's *Who is due next* line means
	 * (the same `order[0]`, the same words), then a row per prepared turn
	 * with its chip (*Due* · *Then* · *You*), then the two controls and the
	 * strategy in force. Unlike the composer's line it never hides while a
	 * draft exists — it is for looking while someone else writes.
	 *
	 * Faces and "you" come from the cast (`characters`); who may press comes
	 * from the session's own turn controls (`actions.v1`, `core#advance` /
	 * `core#pick`) where the genre lists them, else from `viewer.v1`. A
	 * control the viewer may not press is greyed with its reason, never
	 * hidden. One per layout: a second copy would show the same thing.
	 */
	{
		id: 'turn-order',
		title: 'Turn order',
		icon: 'ListOrdered',
		component: 'turn-order',
		layout: { span: { ideal: 1 }, minInline: 220 },
		/** Faces, names and `mine` — the cast, cascaded (R76). */
		scopes: ['characters'],
		reads: ['turnOrder', 'viewer', 'actions', 'settings', 'locale'],
		maxInstances: 1,
		presets: [DEFAULT_PRESET],
		settings: {
			faces: {
				type: 'boolean',
				label: 'Faces',
				description: "Draw each speaker's face beside their name.",
				default: true,
			},
			showStrategy: {
				type: 'boolean',
				label: 'Show the strategy',
				description: 'Name the strategy that set the order (Round robin, Manual, …) under the controls.',
				default: true,
				group: 'Behaviour',
			},
			/**
			 * 🚧 W6 (2026-10-11): `characters.v1` lists a benched character
			 * (`benched: true`) since the Scene Portraits uplift, so the
			 * plan's setting is drawable now.
			 */
			showBenched: {
				type: 'boolean',
				label: 'Show benched characters',
				description: 'List the benched characters (Participants › Benched) under the order.',
				default: false,
				group: 'Faces',
			},
		},
	},
	/**
	 * 🚧 Actions (PLAN-core-widgets W8, 2026-10-11): what can I do right now.
	 * The session's listed actions (`actions.v1`) as real buttons, each with
	 * its icon and name, in three groups taken from fields the listing
	 * carries — the **turn controls** (the `extra` venue: Continue, Pick who
	 * speaks, Regenerate, …), then the **genre's** own (the `composer`
	 * venue), then the **added** ones (`origin: 'foreign'` — another
	 * namespace's, switched on for this genre). A press is `invoke`, so an
	 * action that collects text or recipients opens the page's collect modal
	 * exactly as its chip does. A greyed action keeps its reason as its
	 * title, in the chips' words (`paletteRowState`), never hidden.
	 *
	 * Not the composer's Actions disclosure: that row is about the line being
	 * written and folds away; this stays up while someone else writes, and
	 * `size: large` is the tile grid a phone needs for a long list.
	 *
	 * ⚠ `showWaiting` is declared, not drawn: the questions put to the
	 * viewer's characters (a message's forms) reach no section this widget
	 * reads — the forms ride `messages.v1` and who may answer one is the
	 * conversation dossier's word.
	 */
	{
		id: 'actions',
		title: 'Actions',
		icon: 'MousePointerClick',
		component: 'actions',
		layout: { span: { ideal: 1 }, minInline: 220 },
		reads: ['actions', 'settings', 'locale'],
		maxInstances: 1,
		presets: [DEFAULT_PRESET],
		settings: {
			groups: {
				type: 'enum',
				label: 'Show',
				description:
					'Every group, or one alone: the turn controls, the genre\'s own ' +
					'actions, or the actions added to it from outside.',
				of: ['all', 'turn', 'genre', 'foreign'],
				members: [
					{ key: 'all', label: 'All' },
					{ key: 'turn', label: 'Turn controls' },
					{ key: 'genre', label: 'Genre actions' },
					{ key: 'foreign', label: 'Added actions' },
				],
				default: 'all',
			},
			size: {
				type: 'enum',
				label: 'Size',
				description:
					'Compact draws chips that wrap; Large draws a grid of tiles ' +
					'a finger lands on easily.',
				of: ['compact', 'large'],
				members: [
					{ key: 'compact', label: 'Compact' },
					{ key: 'large', label: 'Large' },
				],
				default: 'compact',
			},
			showWaiting: {
				type: 'boolean',
				label: 'Show what waits on you',
				description:
					'List the questions put to your characters that wait for your ' +
					'answer. Not drawn yet: the widget cannot see them.',
				default: true,
			},
		},
	},
	/**
	 * 🚧 Annex (PLAN-core-widgets W9, 2026-10-11): what the pipeline knows
	 * that the viewer may see — one declared annex key, by its label, in the
	 * shape it was declared in. The `key` setting names it as a template
	 * does, `<owner>.<key>`. It draws the viewer's own view of the annex
	 * (`annex.v1`), never the annex itself, so a key whose `see` audience
	 * leaves the viewer out is never drawn. Text is prose, a number or a
	 * choice one row, a list chips, an object a row per member.
	 *
	 * The field's label and whether the viewer may set it are the host's,
	 * from its listing (`actions.v1`): a settable field is one action at the
	 * `widget` venue, `<owner>:annex#<key>`, named by its label and judged
	 * for the viewer. A text field the viewer may set has the Session data
	 * list's Edit, which presses that action with `{ value }` — the same
	 * door, the same write.
	 *
	 * ⚠ Neither the declared shape nor the `see` verdict reaches a widget
	 * yet: a field nobody may set is titled by its key and drawn by its
	 * value's own form, and a key the viewer may not see reads as *Nothing
	 * written yet*. The settings sheet offers no list of the keys (the
	 * field language has no options-from-the-session); the key is typed.
	 */
	{
		id: 'annex',
		title: 'Annex',
		icon: 'ClipboardList',
		component: 'annex',
		layout: { span: { ideal: 1 }, minInline: 220 },
		reads: ['annex', 'actions', 'viewer', 'settings', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			key: {
				type: 'string',
				label: 'Key',
				description:
					'The annex key to show, written as its owner, a dot, then the key: ' +
					"core.retake-quietly, or a plugin's acme.dice.last-roll. Edit session › " +
					'Settings › Session data lists every key under its owner.',
				default: '',
			},
			showLabel: {
				type: 'boolean',
				label: 'Show the label',
				description: "Draw the field's label above its value.",
				default: false,
			},
		},
	},
	/**
	 * 🚧 Album (PLAN-core-widgets W2, 2026-10-11): what has this session
	 * shown me — every picture on its lines (`messages.v1` rows' `core:image`
	 * parts, the shown revision), newest line first, each a square tile with
	 * a corner glyph for where it came from: **attached** by a person (a
	 * person's line) or **generated** by a run (any other line). Hover or
	 * focus names who showed it and when; a press opens the page's lightbox
	 * (`view-image`) with the whole album as its pages, in the order drawn.
	 * `arrangement: latest` draws the newest large and the rest as a strip,
	 * so an illustrated scene sits beside the log as it is generated.
	 *
	 * ⚠ Not a **gallery** (a character's or persona's own image set) — the
	 * word stays theirs (R1) — not the **media strip** (one message's files,
	 * under its card), and not the **Media** collection. Its tile is its own
	 * (`album.tile`), drawn like the strip's: the strip's tile is markup
	 * inside the conversation, not yet a shared control.
	 *
	 * ⚠ The caption does not jump to its line: a fragment link from this box
	 * is prefixed into the box (`guardedConnection`, every box but the
	 * conversation holding the page's ids), so `#message-<id>` cannot reach
	 * the log's anchor, and `selection:changed` has no producer yet.
	 */
	{
		id: 'album',
		title: 'Album',
		icon: 'BookImage',
		component: 'album',
		layout: { span: { ideal: 1 }, minInline: 200 },
		reads: ['messages', 'settings', 'locale'],
		presets: [DEFAULT_PRESET],
		settings: {
			source: {
				type: 'enum',
				label: 'Show',
				description: 'Every picture, or only what people attached, or only what was generated.',
				of: ['all', 'attached', 'generated'],
				members: [
					{ key: 'all', label: 'Everything' },
					{ key: 'attached', label: 'Attached' },
					{ key: 'generated', label: 'Generated' },
				],
				default: 'all',
			},
			tile: {
				type: 'enum',
				label: 'Tile size',
				of: ['small', 'medium', 'large'],
				members: [
					{ key: 'small', label: 'Small' },
					{ key: 'medium', label: 'Medium' },
					{ key: 'large', label: 'Large' },
				],
				default: 'medium',
			},
			arrangement: {
				type: 'enum',
				label: 'Arrangement',
				description:
					'Grid draws every picture the same size; Newest large draws the ' +
					'newest picture big, with the rest as a strip beneath it.',
				of: ['grid', 'latest'],
				members: [
					{ key: 'grid', label: 'Grid' },
					{ key: 'latest', label: 'Newest large' },
				],
				default: 'grid',
			},
			/**
			 * One channel's pictures (the Messages widget's `channel`, read
			 * the same way: a slug, every lane of it). Empty is every
			 * channel: an album takes no line from a log, so no copy's claim
			 * narrows it.
			 */
			channel: {
				type: 'string',
				label: 'Channel',
				unset: { label: 'Default (every channel)', other: 'One channel' },
				description:
					"Default (every channel) leaves it blank: the album shows every channel's pictures. One channel shows that one's pictures only, by its slug (the Lair's is sanctum).",
			},
		},
	},
	/**
	 * 🚧 Backdrop (DESIGN-image-generation §6.4, ruling §9.4; 2026-10-12):
	 * the session's **backdrop** — one picture, session state
	 * (`sessions.backdropMediaId`), set by a pipeline
	 * (`core:outlet/set-backdrop@1`) or by a person here. It reads the
	 * `session` section (`SessionV1.backdrop`, the host's `fitted` address),
	 * draws it fitted under a darkening overlay, and offers the session's
	 * owner or an admin **Change** (a cast member's gallery, paged by
	 * `character-images` — Scene Portraits' chooser request, so it holds
	 * `characters`) and **Clear** (`set-backdrop`). **Illustrate** fires
	 * the Scene action (`actions`) with `{ placement: 'backdrop' }` (I9).
	 *
	 * ⚠ Not the app background (a person's own, behind every screen), not a
	 * message attachment, and not the retired *scene image* pins.
	 */
	{
		id: 'backdrop',
		title: 'Backdrop',
		icon: 'MountainSnow',
		component: 'backdrop',
		layout: { span: { ideal: 1 }, minInline: 200 },
		scopes: ['characters'],
		// `actions`: the Scene action, for **Illustrate** (I9).
		reads: ['session', 'settings', 'locale', 'viewer', 'actions'],
		presets: [DEFAULT_PRESET],
		settings: {
			fit: {
				type: 'enum',
				label: 'Fit',
				description: 'Fill the box and crop the edges, or show the whole picture.',
				of: ['cover', 'contain'],
				members: [
					{ key: 'cover', label: 'Fill' },
					{ key: 'contain', label: 'Whole picture' },
				],
				default: 'cover',
			},
			/** A darkening overlay, so text laid over the picture stays legible. */
			dim: {
				type: 'integer',
				label: 'Dim',
				description: 'Darken the picture so text over it is easier to read. 0 is none, 100 is black.',
				min: 0,
				max: 100,
				default: 0,
			},
		},
	},
	/**
	 * 🚧 Chronicle (PLAN-core-widgets W3, 2026-10-11): when are we in the
	 * story, and what has the lorebook recorded of this session. Top to
	 * bottom: the session's **story clock** (its own, or its line's present
	 * it follows — with **Next day** / **Move the clock…** / **Follow the
	 * line's present** for the session's owner, and a chip when its own
	 * clock stands before its line's present); **Now**, the history entry
	 * the session reads on its line up to its clock, with **Open in
	 * lorebook** and **Start new history entry**; that entry's scenes from
	 * this session, with **Summarize scene** and **Extend graph (N)**; and
	 * **Earlier**, the entries before it, folded. It is the composer's Lore
	 * pane's history half, moved (Q3): the pane keeps what the next reply
	 * would pull in and the entries that have come up.
	 *
	 * Everything is asked of the page (`history-entries`, `set-story-clock`,
	 * `start-history-entry`, `extend-graph`, `summarize`, `open-lore`); the
	 * declared `lore` scope is the grant for the read, and `story:moved`
	 * tells it to ask again. A guest reads the clock alone: the entries and
	 * scenes are the lorebook owner's.
	 *
	 * ⚠ Not a **history entry** (one dated row it lists), not a **scene**,
	 * and not the **story clock** (the value its head shows). A genre with
	 * no lorebook omits it (Dungeon Crawler, when it lands).
	 */
	{
		id: 'chronicle',
		title: 'Chronicle',
		icon: 'Calendar',
		component: 'chronicle',
		layout: { span: { ideal: 1 }, minInline: 260 },
		/** The grant `history-entries` reads with — nothing is pushed. */
		scopes: ['lore'],
		reads: ['settings', 'viewer', 'session'],
		presets: [DEFAULT_PRESET],
		settings: {
			clock: {
				type: 'boolean',
				label: 'Show the story clock',
				description: "Draw where the session stands in its story, and its owner's controls to move it.",
				default: true,
			},
			earlierCount: {
				type: 'integer',
				label: 'Earlier entries shown',
				description: 'How many history entries before the current one the Earlier list shows.',
				default: 10,
				min: 5,
				max: 50,
			},
		},
	},
	/**
	 * 🚧 Places (PLAN-core-widgets W4, 2026-10-11): where are we, what is
	 * around us, where can we go. The session's places — its lorebook's
	 * `core:entry/location` entries on its line, at its story clock, a place
	 * switched off or archived by then left out, a renamed one by its name
	 * then — as a **list** (name, category tint, the faces of the cast who
	 * stand there, its ways out; the world's `location` marked **Here**; a
	 * press opens the entry) or a **map** (the shared **map canvas**:
	 * squares tinted by category, arrows for ways — an arrowhead at each end
	 * when a way reads both ways — faces on squares, **Here** ringed; a
	 * press opens the place's detail: its ways said from it, what the book
	 * links to it, who is here, its stats, **Open entry**).
	 *
	 * The places and ways are asked of the page (`session-places`, under the
	 * `lore` grant); who stands where is the session's state, read from
	 * `session_state.v1` (each owner's `location`). The Lair's right column
	 * (list, both picked out) and Adventure's tray place it; every core
	 * genre with a lorebook offers it.
	 *
	 * ⚠ Not the lorebook's **Places lens** (where places and ways are made),
	 * not **Stats** (which draws a place's stats as cards), and never titled
	 * *Map*: Dungeon Crawler's `crawl-map` is *Map* in its genre.
	 */
	{
		id: 'places',
		title: 'Places',
		icon: 'Map',
		component: 'places',
		layout: { span: { ideal: 2 }, minInline: 260, minBlock: 120 },
		/** The grant `session-places` reads with, and the state who stands where is read from. */
		scopes: ['lore', 'session:state'],
		reads: ['settings', 'viewer'],
		presets: [DEFAULT_PRESET],
		settings: {
			view: {
				type: 'enum',
				label: 'View',
				description: 'A list of the places, or a map of them with their ways drawn between.',
				of: ['list', 'map'],
				members: [
					{ key: 'list', label: 'List' },
					{ key: 'map', label: 'Map' },
				],
				default: 'list',
			},
			highlight: {
				type: 'enum',
				label: 'Pick out',
				description:
					"Where the scene is (the world's location, marked Here), where the " +
					'cast stand (their faces on the place), or both.',
				of: ['world', 'cast', 'both'],
				members: [
					{ key: 'world', label: 'Where the scene is' },
					{ key: 'cast', label: 'Where the cast stand' },
					{ key: 'both', label: 'Both' },
				],
				default: 'both',
			},
			categories: {
				type: 'string[]',
				label: 'Categories',
				description: "One category per line, as the places are filed ('Upper floor'). Empty shows every place.",
				default: [],
				group: 'Map',
			},
			showWays: {
				type: 'boolean',
				label: 'Show ways out',
				description: "Write each place's ways out under its name in the list, and in a place's detail.",
				default: true,
				group: 'Map',
			},
		},
	},
	/**
	 * 🚧 Who's here (PLAN-core-widgets W10, 2026-10-11): which people have
	 * this session open now, as whom each writes, and who is typing. The
	 * session's **attendance** (`attendance.v1`, a base section) drawn as two
	 * groups: **Here** — a row per person with the session open (their
	 * name, *you* on the viewer's own, the persona each writes as with its
	 * face, a typing pulse, and *Owner* / *Guest* as a quiet chip) — and
	 * **Away** — the session's other members, with when they were last here.
	 * A press on a persona opens its sheet (`open-character`).
	 *
	 * Who is here is the host's word: a person whose tab holds the session
	 * open, in any tab. The faces come from the cast (`characters`). One per
	 * layout: a second copy would show the same people. Every genre offers it.
	 *
	 * ⚠ Not a cast **presence** (a cast member's dated span in the world):
	 * these are the session's people — its owner and guests — not its cast.
	 */
	{
		id: 'attendance',
		title: "Who's here",
		icon: 'Users',
		component: 'attendance',
		layout: { span: { ideal: 1 }, minInline: 220 },
		/** The personas' faces and names, by the refs the attendance names (R76). */
		scopes: ['characters'],
		reads: ['attendance', 'viewer', 'settings'],
		maxInstances: 1,
		presets: [DEFAULT_PRESET],
		settings: {
			showAway: {
				type: 'boolean',
				label: 'Show who is away',
				description: 'List the people with a seat who do not have the session open, with when they were last here.',
				default: true,
			},
			faces: {
				type: 'boolean',
				label: 'Faces',
				description: "Draw each persona's face beside its name.",
				default: true,
			},
		},
	},
	/**
	 * 🚧 The author's note (2026-10-02, AN1; owner ruling: Story only — the roleplay Chat's until 2026-10-19): the
	 * session's own note to the model, edited and saved here, with what the
	 * newest reply did with it. It reads no section — the note, who may
	 * change it and the last reply's verdict are all asked of the page
	 * (`authors-note`, `set-authors-note`). Offered by Story alone among core's
	 * genres (the others omit it); in a plugin genre that declares no note it
	 * says so in one line. Story's default layout places it, unpinned, in the
	 * right rail (owner ruling 2026-10-03; `STORY_LAYOUT`).
	 */
	/**
	 * 🚧 **While you were away** (PLAN-layering A7, R23; lane 7, 2026-10-21):
	 * a log of what the session's **routines** did — what ran and what it
	 * wrote, what was skipped or paused and why — newest first, with the runs
	 * since anyone last played set apart. Asked of the page
	 * (`routine-log`); an administrator's line opens its run in the inspector
	 * (`inspect-run` by run id). Available in every genre and placed by no
	 * layout preset (R23): a person adds it from the tray. One per layout.
	 */
	{
		id: 'routine-log',
		title: 'While you were away',
		icon: 'History',
		component: 'routine-log',
		layout: { span: { ideal: 1 }, minInline: 220 },
		reads: ['viewer', 'settings', 'session'],
		maxInstances: 1,
		presets: [DEFAULT_PRESET],
		settings: {
			limit: {
				type: 'integer',
				label: 'How many',
				description: 'The most recent runs to list.',
				min: 5,
				max: 100,
				default: 20,
			},
			skipped: {
				type: 'boolean',
				label: 'Show skipped and paused',
				description: 'List the times a routine did not run, and why, beside the runs.',
				default: true,
			},
		},
	},
	/**
	 * 🚧 **Runs** (lay-R, owner 2026-11-06): an administrator's list of this
	 * session's pipeline runs, newest first — what started each, which
	 * pipeline, how it ended, how long it took, where it stopped — with the
	 * doors to its steps, the run inspector and the prompt. It owns no data
	 * (runs belong to `pipeline_runs`, receipts to the inspector). It is not
	 * While you were away (routines, for everyone), the progress card (a run
	 * in flight) or the Pipelines view's Runs tab (every session, by
	 * pipeline). Draws nothing for anyone but an administrator; the app keeps
	 * it out of a non-admin's tray.
	 */
	{
		id: 'session-runs',
		title: 'Runs',
		icon: 'Receipt',
		component: 'session-runs',
		layout: { span: { ideal: 1 }, minInline: 260 },
		reads: ['viewer', 'session'],
		maxInstances: 1,
		presets: [DEFAULT_PRESET],
	},
	{
		id: 'authors-note',
		title: "Author's note",
		icon: 'NotebookPen',
		component: 'authors-note',
		layout: { span: { ideal: 1 }, minInline: 240 },
		reads: ['viewer'],
		presets: [DEFAULT_PRESET],
	},
]

// Core's widgets are core's (R71): a genre naming one by value names its bare id.
ownWidgets('core', CORE_WIDGETS)

const coreWidget = (id: string): WidgetDecl => {
	const w = CORE_WIDGETS.find((x) => x.id === id)
	if (!w) throw new Error(`core declares no widget '${id}'`)
	return w
}

/**
 * Core's widgets as values (R71) — what a genre names in `omitWidgets` or a
 * layout, and what a package's clone replaces.
 * @public
 */
export const coreWidgets = {
	/** The log — the middle of every genre that keeps it. The composer and the turn line are beside it. */
	conversation: coreWidget('messages'),
	/** 🚧 The field you write into (owner R8 2026-11-05: split from the log). */
	composer: coreWidget('composer'),
	/** 🚧 What the last run did and who is next (owner R8 2026-11-05: split from the log). */
	turnLine: coreWidget('turn-line'),
	/** 🚧 The Dialogue box: the story one line at a time, its reading bar, Read on by itself (PLAN-visual-novel-layout §1.2). */
	dialogueBox: coreWidget('dialogue-box'),
	scenePortraits: coreWidget('scene-portraits'),
	loreEntries: coreWidget('lore-entries'),
	/** Stats (W7): the world's, the cast's and the places' stats — as cards, a list or a strip. */
	stats: coreWidget('stats'),
	/**
	 * ⏳ World State is Stats now (`WIDGET_ID_ALIASES`): a layout naming it
	 * draws Stats with `owners: 'world', arrangement: 'strip'`.
	 * @deprecated REMOVE in 0.7.0 — place `stats#world` with those settings.
	 */
	worldState: coreWidget('world-state'),
	/** 🚧 The author's note (AN1) — Story's; the other core genres omit it. */
	authorsNote: coreWidget('authors-note'),
	/** 🚧 Turn order (W1): whose turn it is, who follows, Continue and Pick who speaks. */
	turnOrder: coreWidget('turn-order'),
	/** 🚧 Actions (W8): the session's actions as buttons — turn controls, the genre's, the added. */
	actions: coreWidget('actions'),
	/** 🚧 Annex (W9): one declared annex key, by its label, as the viewer may see it. */
	annex: coreWidget('annex'),
	/** 🚧 Album (W2): every picture on the session's lines, newest first; the lightbox pages them all. */
	album: coreWidget('album'),
	/** 🚧 Backdrop: the session's backdrop picture, with Change and Clear for its owner. */
	backdrop: coreWidget('backdrop'),
	/** 🚧 Chronicle (W3): the session's story clock, the history entry it reads now with its scenes, and the entries before. */
	chronicle: coreWidget('chronicle'),
	/** 🚧 Places (W4): the session's places as a list or a map — where the scene is, who stands where, the ways between. */
	places: coreWidget('places'),
	/** 🚧 Who's here (W10): the session's people — who has it open, as whom each writes, who is typing, who is away. */
	attendance: coreWidget('attendance'),
	/** 🚧 While you were away (A7, R23): what the session's routines ran, wrote and skipped. In no layout by default. */
	routineLog: coreWidget('routine-log'),
	/** 🚧 Runs (lay-R, 2026-11-06): an administrator's list of this session's pipeline runs. */
	sessionRuns: coreWidget('session-runs'),
} as const

/**
 * Core's components (C6 P1), declared through the public API as a package
 * declares its own (R26): one per core widget's `component`, its source
 * under this package's `components/`. The build compiles them into
 * `dist/components/<slug>.js` (served at `/core-ui/<slug>`) and writes each
 * one's source beside it, `dist/components/<slug>.source.json`, which an
 * admin views, clones and diffs against — a clone's `basedOn` names the
 * slug, this package's version and that file's `sourceHash`.
 * @experimental
 */
export const CORE_COMPONENTS: ComponentDecl[] = [
	component({ slug: 'messages', label: 'Messages', entry: 'components/shared/messages/messages.ts', framework: 'svelte' }),
	component({ slug: 'composer', label: 'Composer', entry: 'components/shared/composer/composer.ts', framework: 'svelte' }),
	component({ slug: 'turn-line', label: 'Turn line', entry: 'components/shared/turn-line/turn-line.ts', framework: 'svelte' }),
	component({
		slug: 'dialogue-box',
		label: 'Dialogue box',
		entry: 'components/shared/dialogue-box/dialogue-box.ts',
		framework: 'svelte',
	}),
	// ⏳ No `world-state` component since 2026-10-17 (AUDIT B): the alias
	// resolves to Stats everywhere, and `/core-ui/world-state` answers with
	// Stats' module through the app's alias read. Two entries on one file
	// would be one bundle output and one missing module.
	component({ slug: 'stats', label: 'Stats', entry: 'components/shared/stats/stats.ts', framework: 'svelte' }),
	component({
		slug: 'lore-entries',
		label: 'Lore entries',
		entry: 'components/shared/lore-entries/lore-entries.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'scene-portraits',
		label: 'Scene Portraits',
		entry: 'components/shared/scene-portraits/scene-portraits.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'authors-note',
		label: "Author's note",
		entry: 'components/genres/story/authors-note/authors-note.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'turn-order',
		label: 'Turn order',
		entry: 'components/shared/turn-order/turn-order.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'actions',
		label: 'Actions',
		entry: 'components/shared/actions/actions.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'annex',
		label: 'Annex',
		entry: 'components/shared/annex/annex.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'album',
		label: 'Album',
		entry: 'components/shared/album/album.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'backdrop',
		label: 'Backdrop',
		entry: 'components/shared/backdrop/backdrop.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'chronicle',
		label: 'Chronicle',
		entry: 'components/shared/chronicle/chronicle.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'places',
		label: 'Places',
		entry: 'components/shared/places/places.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'attendance',
		label: "Who's here",
		entry: 'components/shared/attendance/attendance.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'routine-log',
		label: 'While you were away',
		entry: 'components/shared/routine-log/routine-log.ts',
		framework: 'svelte',
	}),
	component({
		slug: 'session-runs',
		label: 'Runs',
		entry: 'components/shared/session-runs/session-runs.ts',
		framework: 'svelte',
	}),
]

/**
 * Core components an admin may read but not clone (C6 Q3): `messages` runs
 * on core's trust — no invoke gate, unprefixed `#message-<id>` ids for j/k
 * — which a clone, never mounted as core, cannot have; `composer` and
 * `turn-line` (R8) likewise, for `send`, `draft` and `fire-turn`;
 * `dialogue-box` likewise: it renders the row with its verbs (plan §6 answer 3).
 * @experimental
 */
export const CORE_VIEW_ONLY_COMPONENTS: readonly string[] = ['messages', 'composer', 'turn-line', 'dialogue-box']

/**
 * `dist/components/<slug>.source.json` (C6 P1): a core component's source
 * as its build read it — every file under this package's `components/` the
 * build reached, by path relative to `components/` (never outside it, never
 * into `node_modules`). A clone starts from `files`; the in-app compiler
 * builds it from `files` and `entry` as they stand.
 * @experimental
 */
export interface CoreComponentSource {
	slug: string
	framework: ComponentDecl['framework']
	/** One of `files`' keys. */
	entry: string
	/** Relative path (under `components/`) → source. */
	files: Record<string, string>
	/** `componentSourceHash(files)` (`@serene-pub/cli/component-compile`). */
	sourceHash: string
	/** This package's version when it was built. */
	catalogVersion: string
}
