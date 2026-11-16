/**
 * 🚧 **The lore builders** (pass 8 §2, pass 6): `fileLore` and `rememberNote`,
 * the two shapes core's pipelines file lore by. Each expands to the explicit
 * `C.createLoreEntry.v1(...)` outlet (house rule: helpers expand to explicit
 * specs) and writes `{ entryType }` into the pipeline's declared defaults.
 *
 * ⚠ The app's tool-loop `ToolCtx.fileLore` (runtime/tools/writeTools.ts) is the
 * same act reached from a tool call; the builder is the pipeline step.
 */

import { slot, ITEM, type EntryDescriptor } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import type { LoreMatch } from '@serene-pub/contracts'
import { chainOf, jsonPart, textPart, on, type Chain, type NodeOn, type ReadOn, type Wiring } from './calls.js'
import { bareEntryTypeId } from '../registry/entries.js'
import { seedScript } from './scriptSeed.js'

/**
 * 🚧 One lore entry per item of a list a step produced (sweep lore/people/places, DC places/people/cairns, Remember
 * things' notes): `jsonPart(list)` → `.each(each)` → `textPart(name)` → `textPart(content)` → [`jsonPart(links)`] → outlet `write`.
 * Returns what that `.each(…)` returns, as the call sites return it from their arm. @experimental
 */
export function fileLore<B extends Chain>(
	c: B,
	w: Wiring,
	opts: {
		/** The step whose JSON output holds the list, read by its FULL path. */
		from: ReadOn<B>
		/** The list's member in that output (`places`, `notes`, `loreFull`). */
		member: string
		/** The list step's label — "The places", "The notes", "The lore entrys" (today's words, kept). */
		listLabel: string
		/** The `each` key — `entry`, `note`, `place`, `person`, `cairn`. */
		each: string
		/** What one item is called: "The <noun>'s name", "What the <noun> says". */
		noun: string
		/** The name step's label when it is not "The <noun>'s name" — Remember things says "The note's title". */
		nameLabel?: string
		/** At most this many per run (the `each` max). */
		max: number
		/** The declared entry type every item is filed as. */
		entryType: EntryDescriptor<string>
		/** The outlet's `expose.label` — "File the note", "Hold the note for review", "Write a place". */
		writeLabel: string
		/** Items carry `links` (a place's ways out), labelled "Its ways out". Default false. */
		links?: boolean
		/** A Review arm: the outlet is pushed onto this list, and " (for review)" is appended to the list, name and content labels. Absent: Full. */
		review?: NodeOn[]
		/** 🚧 The messages the list was written from — a generated write. Absent: a change in the story. */
		sources?: ReadOn<B>
		/** 🚧 Find-or-update by the item's own name within `entryType`. Default off. */
		matchByName?: boolean
		/** 🚧 The ids of the entries the model was shown (`entries-named@1`'s `ids`), read with `matchByName`. */
		shown?: ReadOn<B>
	},
): any {
	const { review, sources, shown } = opts
	const rv = (s: string) => (review ? `${s} (for review)` : s)
	return jsonPart(c, w, 'list', opts.from, opts.member, rv(opts.listLabel)).each(
		opts.each,
		{ over: ($) => $.list.main, max: opts.max },
		(m: any) => {
			w.params.push([on(m, 'write'), { entryType: bareEntryTypeId(opts.entryType) }])
			if (review) review.push(on(m, 'write'))
			const named: any = textPart(
				textPart(m, w, 'name', ($) => $[ITEM], 'name', rv(opts.nameLabel ?? `The ${opts.noun}'s name`)),
				w,
				'content',
				($) => $[ITEM],
				'content',
				rv(`What the ${opts.noun} says`),
			)
			const withLinks: any = opts.links ? jsonPart(named, w, 'links', ($) => $[ITEM], 'links', 'Its ways out') : named
			return withLinks.outlet(
				'write',
				// derive-don't-spell: a builder generic over the caller's chain reads the nodes it just added itself (`name`, `content`, `links`); no `ScopeOf` names a node added inside the builder
				($: any) =>
					C.createLoreEntry.v1({
						name: $.name.text,
						content: $.content.text,
						...(opts.links ? { links: $.links.main } : {}),
						...(sources ? { sources: (sources as any)($) } : {}),
						...(opts.matchByName ? { match: { name: $.name.text } } : {}),
						...(shown ? { shown: (shown as any)($) } : {}),
						params: slot.params(),
					}),
				{ expose: { label: opts.writeLabel } },
			)
		},
	)
}

/** 🚧 One lore entry from a name and content already on the chain (the summarisers' save, the sweep's summary). @experimental */
export function rememberNote<B extends Chain>(
	c: B,
	w: Wiring,
	opts: {
		/** The outlet's node key — `save` for the summarisers. */
		key: string
		name: ReadOn<B>
		content: ReadOn<B>
		entryType: EntryDescriptor<string>
		review?: NodeOn[]
		/** 🚧 The messages it was written from — required by C39 in a pipeline that reads a span (§C-7). */
		sources?: ReadOn<B>
		/** 🚧 Find-or-update (`LoreMatch`), e.g. one running summary per session. */
		match?: LoreMatch
		expose?: { label: string }
	},
): B {
	const { key, review, sources, match } = opts
	w.params.push([on(c, key), { entryType: bareEntryTypeId(opts.entryType) }])
	if (review) review.push(on(c, key))
	return chainOf(c).outlet(
		key,
		// derive-don't-spell: a builder generic over the caller's chain reads the nodes it just added itself (`name`, `content`, `links`); no `ScopeOf` names a node added inside the builder
				($: any) =>
			C.createLoreEntry.v1({
				name: (opts.name as any)($),
				content: (opts.content as any)($),
				...(sources ? { sources: (sources as any)($) } : {}),
				...(match ? { match } : {}),
				params: slot.params(),
			}),
		opts.expose ? { expose: opts.expose } : undefined,
	) as never
}

/**
 * 🚧 `core:script/entries-named-brief`: show the model what is already kept.
 * Handed `{ brief, entries, modes?, duties?, lists? }` — `brief` the step's question as text, `entries` the
 * `core:query/entries-named@1`'s `main`, `modes` the duties' modes and `duties` the duty keys this brief serves
 * (a duty is on when its mode is `full` or `review`, as the Story scripts' `modeOf` reads it), `lists` the duty each
 * entry type is written by (bare type id → duty key): an entry whose duty is off is left out, and each line names its list. Returns `{ brief }`:
 * unchanged, byte for byte, when `entries` is empty or when `duties` is given and none of them is on; else the brief, then the entries' names and whole texts with
 * the rule for returning one (an entry a person wrote is marked).
 * @experimental
 */
export const ENTRIES_NAMED_BRIEF_SCRIPT = seedScript(
	'core:script/entries-named-brief',
	'Show the model what is already kept',
	`
var v = value || {};
var brief = typeof v.brief === "string" ? v.brief : "";
var entries = Array.isArray(v.entries) ? v.entries : [];
var modes = v.modes && typeof v.modes === "object" ? v.modes : {};
var duties = Array.isArray(v.duties) ? v.duties : null;
var anyOn = true;
if (duties && duties.length) {
	anyOn = false;
	for (var d = 0; d < duties.length; d++) if (modes[duties[d]] === "full" || modes[duties[d]] === "review") anyOn = true;
}
if (!entries.length || !anyOn) return { brief: brief };
var lists = v.lists && typeof v.lists === "object" ? v.lists : null;
var lines = [];
for (var i = 0; i < entries.length; i++) {
	var e = entries[i] && typeof entries[i] === "object" ? entries[i] : {};
	var list = lists ? lists[String(e.entryType || "").split("@")[0]] : null;
	if (lists && !(modes[list] === "full" || modes[list] === "review")) continue;
	lines.push("- " + (list ? "(" + list + ") " : "") + JSON.stringify({ name: e.name, content: e.content }) + (e.byPerson === true ? " (written by a person: keep its facts and wording unless these lines changed them)" : ""));
}
if (!lines.length) return { brief: brief };
var block = "The story already keeps the entries below. For each one: if these lines changed it or added a fact about it, return it under exactly the same name, with its whole text rewritten to include the change. If nothing about it changed, leave it out. Never put a change to one of them under another name; a new name is only for something that has no entry yet." + (lists ? " Return each one in the list named before it." : "") + "\\n\\nAlready kept:\\n" + lines.join("\\n");
return { brief: brief + "\\n\\n" + block };
`,
)
