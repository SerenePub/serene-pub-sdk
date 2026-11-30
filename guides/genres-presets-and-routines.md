# Genres, presets and routines

A pipeline says what happens. It does not say when, or in which sessions. That is said once, by
**registering** it: _this trigger runs this pipeline_. A genre carries a list of registrations,
**the genre's defaults**, and every **preset** of the genre is one set of changes on that list. A
person picks a preset when they start a session; an administrator edits presets in **Admin ›
Presets**.

This page is for a plugin that ships a genre, a preset for someone else's genre, or a routine.
The words are the ones in the [vocabulary](vocabulary.md).

## Three ways a pipeline runs

| Kind | It runs when | You register it on |
| --- | --- | --- |
| **event pipeline** | something it listens to happens: a message to answer, a session created, a scene opened | an event: `coreEvents.messageRespond` |
| **action pipeline** | a person presses its action: a composer button, a message-menu item, a slash command | the action: `roll.actions.roll` |
| **routine** | its **cadence** says it is due: after each round, every five turns, every hour | a cadence: `everyNTurns({ n: 5 })` |

Every registration is made with `register(trigger, pipeline, options)`, from the declared objects:
the event, the action handle or the cadence, and the spec you built (or `use('…')` for another
package's). Its key is derived from the two, `message-respond→story-respond`, and you never type
it. A string where an object exists works, and warns.

A pipeline may say which events it **suits**, `.inlet('input', C.userMessage.v1(), { suits:
[coreEvents.messageRespond] })`. That is a hint for the pickers in **Admin › Presets**, nothing
more: registering is what mounts it.

## What a trigger carries, and fit

Each trigger hands the pipeline a few things: the session always, and sometimes a message, a
speaker, a cast member, a scene or the story clock. A pipeline **fits** a trigger when every one
of those its steps read is carried. One that does not fit is refused when it is registered, in
words: _"Story reply reads the speaker; scene-opened carries none."_ Nothing reaches a session
to fail on its first turn.

[Events and what they carry](/docs/sdk/events) lists every event, what an action carries and what
the event each cadence wakes at carries. To check one yourself:

<!-- prelude:
import { coreEvents, eventIdOf, fitOf, type SpecDocument } from '@serene-pub/sdk'
declare const reply: SpecDocument
-->
```ts
const fit = fitOf(reply, { family: 'event', event: eventIdOf(coreEvents.sceneOpened) })
if (!fit.ok) console.log(fit.sentence) // what it reads that the event does not carry
```

A pipeline that reads only the session, and looks everything else up through its steps, fits
anything.

## The genre's defaults

A genre states its defaults with `withGenreDefaults`: the registrations every session of the
genre starts from, and the values of its settings. Keep the registrations in an object, so a
preset can name each one.

<!-- prelude:
import {
	afterEachRound, coreEvents, everyNTurns, onEvent, register, use, withGenreDefaults,
	type ActionHandle, type GenreDecl, type SpecDocument,
} from '@serene-pub/sdk'
declare const lighthouseGenre: GenreDecl
declare const create: SpecDocument
declare const reply: SpecDocument
declare const answerForm: SpecDocument
declare const keepTheLog: SpecDocument
declare const lookBack: SpecDocument
declare const paintScene: SpecDocument
declare const signal: SpecDocument & { actions: { signal: ActionHandle } }
-->
```ts
export const r = {
	create: register(coreEvents.sessionCreated, create),
	save: register(coreEvents.messageOffered, use('core:spec/save-message')),
	reply: register(coreEvents.messageRespond, reply),
	answerForm: register(coreEvents.formAddressed, answerForm),
	signal: register(signal.actions.signal, signal),
	keepTheLog: register(afterEachRound(), keepTheLog),
	lookBack: register(everyNTurns({ n: 5 }), lookBack),
	paint: register(onEvent(coreEvents.sceneOpened), paintScene, { mode: 'off' }),
}

export const lighthouse = withGenreDefaults(lighthouseGenre, {
	registrations: Object.values(r),
	settings: { tone: 'grounded' },
})
```

`withGenreDefaults` takes the genre you declared with `genre()` and returns it carrying its
defaults; ship that one. It exists because your pipelines import the genre (for its settings and
what it plays best with), so the genre cannot import them back.

An event takes as many registrations as you like. They run in their `order`, then by key, each
its own run. A `when` makes one conditional (absent means always):

<!-- prelude:
import { coreEvents, isTrue, not, register, type ConditionProp, type SpecDocument } from '@serene-pub/sdk'
declare const s: { world: { inStorm: ConditionProp<boolean, 'boolean'> } }
declare const reply: SpecDocument
declare const stormReply: SpecDocument
-->
```ts
const calm = register(coreEvents.messageRespond, reply, { when: not(isTrue(s.world.inStorm)) })
const storm = register(coreEvents.messageRespond, stormReply, { when: isTrue(s.world.inStorm) })
```

`s` is `sessionOf(lighthouse, { vocabularies: [lighthouseWords] })`: a typed view of what the
session can hold (the vocabularies you pass, the place the host keeps where your scenes are
placed, its settings, its annex fields), so `s.world.inStorm` exists only if a declaration made
it, with its type. There are no string paths to mistype.

A genre brings no attributes of its own: a session's attributes are its rules'. Say what your genre
**plays best with** in `uses`, by tag, each with the sentence the start form says why:

<!-- prelude:
import { genre } from '@serene-pub/sdk'
-->
```ts
const lighthouse = genre('acme.coast:genre/lighthouse', {
	name: { en: 'Lighthouse' },
	family: 'story',
	uses: {
		verbs: 'any',
		optional: {
			attributes: [{ tag: 'health', kinds: ['number', 'pool'], label: 'a health-like number', why: 'A storm wears people down by it.' }],
			zoneTypes: [{ tag: 'inventory', label: 'somewhere to keep what they carry', why: 'What the keeper picks up stays with them.' }],
		},
	},
	events: {},
})
```

Rules that lack one play that part in words; the rating says so, and nothing is locked. 🚧 Say
which time your genre keeps with `keepsTime` (`'story'`, `'real'` or `'none'`), and ruleset fit
weighs the rules' `countsTime` against it. A genre that names `slots`, `sheets` or
`customAttributes` is refused: what your own pipelines keep for their tools belongs in your annex
fields.

🚧 A new session's own notes start with no timeline, whatever `keepsTime` says (it only feeds
ruleset fit). Add `timeline: 'required'` (only with `keepsTime: 'story'`) for a genre's timeline
mandate: its new sessions' notes start with one and no preset of it may start them undated. It is not a lock on a
session; a session on an undated lorebook still plays.

## Routines and cadences

A routine is a pipeline that starts through the routine inlet, `C.routine.v1()`. The inlet hands
it three things and nothing opinionated: `session` (always), `routine` (where it resides: its
registration, its preset, its cadence and options, the turn or scene it fired on) and `cause`
(what the moment it woke at carried: the turn's message, the event's own entities, the clock's
move).

Core's cadences:

| Cadence | Due |
| --- | --- |
| `afterEachTurn()` | after every turn, once what it set off has settled |
| `everyNTurns({ n })` | every `n` turns |
| `afterEachRound()` | once every active speaker has had a turn: whoever the turn order seats or prepares, and every person who spoke |
| `everyNRounds({ n })` 🚧 | every `n` rounds |
| `afterEachScene()` | when a scene closes |
| `whenIdle({ minutes })` | once, after the session has been quiet that long (a multiple of 5) |
| `onEvent(event, { where })` | when the event happens, optionally only where a condition holds |
| `whenValue({ when })` | when a condition over the session's values becomes true |
| `systemCron({ every, unit })` | every so often in real time: minutes (5 at the finest), hours, days |
| `timelineCron({ every, unit, maxJump })` | every so often in story time, when the story clock moves |
| `schedule({ clock, at })` | at a set time: once, daily, weekly, monthly or yearly, on either clock |

A cadence answers one thing, due or not, and hands the routine nothing of its own. The host asks
it only at the events it wakes on (`wakesOn`: event ids such as `core:event/turn-ended@1`, the
system tick, or `*` for every event), so a cadence that is not due costs nothing.

**Turns and rounds.** Every line on a lane is a turn of that lane, by its speaker (a person's seat
or card, a character, an envoy, or `narrator` for the pipeline's own voice). `turn-ended` says the
lane, the turn's number in it, the round and how many turns each speaker has taken this round
(`turnsBy`); `round-ended` says the round and who spoke in it. Core's turn and round cadences count
the story's lane (`main`); a turn on another lane reaches a routine through `onEvent` with a
`where` on its `lane`. A condition, a cadence script and a ruleset script read the story lane's
count as `session.turn`, `session.round` and `session.lastSpeaker` (`sessionOf(genre).turn`, …). Each story channel (`lore: 'story'`) keeps its own round: `session.round` stays `main`'s and `session.rounds.<channel>` (`sessionOf(genre).rounds('<channel>')`) reads another story channel's round by name — absent for a channel that is not one.

A routine registered on `afterEachTurn()` or `afterEachRound()` offers the session's owner the
other of the two as **When it runs**: Story's reckoning runs after each round unless the owner
picks after each turn. Its key, its values and its queue stay its own.

A routine or an action whose pipeline needs a model nothing on the pub can serve (one that draws,
speaks, hears or sees) is **unavailable**: it never runs, the session's settings say what it needs
(_Unavailable: needs a model that can draw pictures._), and administrators see it on the preset.
A preset's card says what it needs and what would make it better
(_Needs: a text model · Better with: an image model_).

What every routine can count on:

- **It waits.** A routine runs only once every action and event run in its session (and what they
  set off) has finished. Across sessions, people's replies and actions reach the model before any
  routine does.
- **Each firing is its own run**, in order. Nothing is merged or dropped, except as **Allow
  stacking** says below.
- **A person chooses its mode**: **Off**, **Review** (it runs, and holds what it would change for
  someone to accept) or **Full**. A routine you register with `mode: 'off'` is still listed in the
  session's settings, so the owner can turn it on. The owner can also **Run now** from the
  composer.
- **It acts as the session's owner**, inside that session, under your package's grants. Its
  receipt says _routine ‹name›, for ‹owner›_.
- **It is never recursive.** What a routine writes wakes no routine.
- **Real-time routines stop by themselves.** A routine on `systemCron`, `whenIdle` or a real-time
  `schedule` pauses when nobody has played for a while, or after so many runs in a row; the pub,
  each person and an administrator per routine set those limits. After the app restarts, a
  session's real-time routines wait for someone to play before they run again, and nothing missed
  while it was down is made up.
- **A big jump of the story clock fires once.** Each `timelineCron` due within the jump runs once;
  `maxJump` skips the run when the clock jumps further than you say ("Skip when the clock jumps
  more than …").

### Weather each day

`weatherSpec()` (`core:spec/weather`) is a routine that picks the day's weather without a model. Each time the story day turns it hashes the session and the story day (FNV-1a 32-bit of `sessionId|year-month-day`) and takes one of `weatherSlot`'s declared kinds, so the same day always brings the same weather. It writes `core:slot/weather@1` on the world and nothing else; with no story clock it writes nothing. It is off until a genre registers it:

```ts
import { afterEachDay, register } from '@serene-pub/sdk'
import { weatherSpec } from '@serene-pub/core-catalog'

register(afterEachDay(), weatherSpec())
```

### A routine that writes as a character

`characterReachesOutSpec({ speaker, channel?, brief })` (`core:spec/character-reaches-out`) is an example of a routine whose line is a character's own. When its cadence comes due it opens a generating row spoken by `speaker` (`character:<id>`) on `channel` (default `main`), makes one model call with that character's card in context and the `brief` as the last turn, then fills the row with the text. It is not in any shipped list; a genre builds it with its terms and registers it:

```ts
import { afterEachDay, register } from '@serene-pub/sdk'
import { characterReachesOutSpec } from '@serene-pub/core-catalog'

register(afterEachDay(), characterReachesOutSpec({ speaker: 'character:7', brief: 'Write the player a short note about your day.' }))
```

### Allow stacking

**Off by default.** With it off, a firing that finds the same routine already **waiting** is
skipped (a firing while it **runs** still queues one, so what changed during the run gets one
follow-up). That is right for most routines: three turns in a row need one look back, not three.

Turn it on when every firing matters, typically when the routine reads who or what caused it. A
routine that keeps a ledger of stat changes must see both of two people's changes, even when the
second arrives while the first waits:

<!-- prelude:
import { onEvent, register, type SessionEventDecl, type SpecDocument } from '@serene-pub/sdk'
declare const statChanged: SessionEventDecl<{ who: string; stat: string; by: number }>
declare const keepTheLedger: SpecDocument
-->
```ts
const ledger = register(onEvent(statChanged), keepTheLedger, { allowStacking: true })
```

Here `statChanged` is an event your package declares and records (see [Events](events.md)).

### Routine groups

Routines that should fire together (scene boundaries and scene summaries, say) share one cadence,
one `when`, one stacking switch and one run limit when you put them in a **routine group**.
`routineGroup(cadence, { key })` declares one; `register(group, pipeline)` puts a routine in it:

<!-- prelude:
import { everyNRounds, genre, register, routineGroup, withGenreDefaults, type SpecDocument } from '@serene-pub/sdk'
declare const scenesSpec: SpecDocument
declare const sceneSummariesSpec: SpecDocument
const myGenre = genre('my.pack:genre/diary', { name: 'Diary', family: 'diary', events: {} })
-->
```ts
const scenes = routineGroup(everyNRounds({ n: 2 }), { key: 'scenes', run: 'sequential' })

withGenreDefaults(myGenre, {
	registrations: [register(scenes, scenesSpec), register(scenes, sceneSummariesSpec)],
	groups: [scenes],
})
```

A preset places another routine into it with `change: [{ of, group: scenes }]`. A routine placed
into a routine group fires on the routine group's cadence, whatever cadence it was registered on.
State `when`, `allowStacking` and `caps` on the routine group, never on its members;
`routineGroupFindings` refuses them there. *Run its routines* is `sequential` (one after another, the default) or
`parallel` (side by side): a `parallel` routine group runs its routines at once, and their writes
still land in order.

### Test a cadence before you ship it

`simulateCadence` drives a cadence through a list of events on a fake clock, the way the host
would:

<!-- prelude:
import { everyNTurns, simulateCadence, turnEvents } from '@serene-pub/sdk'
-->
```ts
const run = simulateCadence(everyNTurns({ n: 5 }), turnEvents(1, 12))
run.fired // [4, 9]: turns 5 and 10
```

## Summaries

### Three ways to register a summary

An action is a person's press and may read the newest lines, because the person is vouching; an event is a scene that closed, complete by construction; a routine keeps up in the background and must stay out of the newest lines.

### What a summarizer writes

A summarizer writes a scene, held for review: its save is previewed and a person applies it. A person's Compile then files the day's scenes under that day's one history entry. See [Story events: scenes first](writing-lore-from-a-pipeline.md#story-events-scenes-first).

### How old a line must be: minAge

`minAge` is a count of lines: 20, the routine default, keeps the 20 newest lines of a lane out of a routine's `sources`; actions and events default to 0.

The same summariser may be registered twice with different values — `minAge: 20` on a cadence and `minAge: 0` on the Close out action — without being written twice. Core's own scene summarizers already contribute the `close-out` action, and core-catalog's `summaries()` registers it with `minAge: 0`, so a genre built on them gets Close out without writing the second line; the snippet below is for a summarizer of your own.

<!-- prelude:
import { register, everyNTurns } from '@serene-pub/sdk'
declare const summarizer: import('@serene-pub/sdk').PipelineInput
declare const closeOutAction: import('@serene-pub/sdk').TriggerInput
-->
```ts
register(everyNTurns({ n: 10 }), summarizer, { minAge: 20 })
register(closeOutAction, summarizer, { minAge: 0 })
```

### When history settles

`history: { settle: 'on-write' }` is a genre saying what kind of game it is: every write settles as it lands, Back is refused, Hide and Branch still work, and no preset may loosen it.

### When the scene moves on

Story's sweep has a duty that asks the model whether the story moved on to a new scene since its last look:
**Notice when the scene moves on**. The host asks only when the answer could be used — the session places scenes
and its scene setting is not Manual, the scene has run at least 6 lines, no boundary trigger already fired in the
lines since the last look, and no suggestion is waiting — so a quiet session costs no call. The model is shown those
lines numbered and names the one the new scene begins at; core maps the number back onto those lines, so a
suggestion never reaches further back than the last look.

The answer is a scene cue of its own kind, `judged` (`JUDGED_SCENE_TRIGGER`), its reason the model's few words,
written through `core:outlet/propose-scene-cue@1`. From there the session's scene setting decides, as for any cue:
Suggested asks (*New scene?*), Automatic starts the scene. A sweep on Review always asks (`ask: true`).

### Scenes: a routine, a couple of rounds late

Core no longer watches each message for scene boundaries. A genre that wants them handled registers a routine for
it, from `@serene-pub/core-catalog`:

<!-- prelude:
import { register, everyNRounds } from '@serene-pub/sdk'
declare const sceneBoundariesSpec: () => import('@serene-pub/sdk').PipelineInput
-->
```ts
register(everyNRounds({ n: 2 }), sceneBoundariesSpec())
```

The spec (`core:spec/scene-boundaries`, 🚧) runs code only, no model. Its query `core:query/scene-boundaries@1` 🚧
reads the lines at least `depth` rounds old (default 2) and returns `{ at, trigger, reason }[]`: the line each
boundary trigger fired at, which trigger, and its words. Each one goes through `core:outlet/propose-scene-cue@1`
with its `trigger` (🚧 optional in-port; absent means `judged`), and the session's scene mode decides: Automatic
begins the scene, Suggested asks, Manual does nothing. Core places nothing by itself, and a preset drops the
registration like any routine (Story's Minimal does). A person's *Start scene here* and *End scene here* stay
immediate.

🚧 Registering the scenes routine or the scene summaries routine is also what gives a genre **Scene keeping**'s
per-line cast refresh: the open scene's cast follows who speaks (`shape.scenes.castRefresh`). The host looks for
either routine in any layer, whatever its mode, so a preset that drops both (Story's Minimal) keeps it; a genre that
registers neither gets none. An *End scene here* pressed at the newest line takes the next line in any genre that
writes scenes.

### Read aloud by itself 🚧

The speech pipeline `core:spec/speak-message` contributes three actions: the message verbs **Read aloud** and
**Say it as…**, and `read-aloud-on-settle`, which nobody presses (the `form` venue, an audience of nobody). A genre
that declares the *Read aloud* setting and wants each settled reply spoken by itself registers that third one; the
host starts the speech run only for a session whose registrations hold it and the **Read aloud** verb. A preset
drops it like any registration, and the message verbs keep working.

<!-- prelude:
import { register, type ActionHandle, type SpecDocument } from '@serene-pub/sdk'
declare const speakMessageSpec: () => SpecDocument & { actions: Record<string, ActionHandle> }
-->
```ts
const speak = speakMessageSpec()
register(speak.actions['read-aloud-on-settle']!, speak)
```

### Scenes: a routine that summarizes them

A genre that wants its finished scenes summarized by itself registers a second routine from
`@serene-pub/core-catalog`:

<!-- prelude:
import { register, everyNRounds } from '@serene-pub/sdk'
declare const sceneSummariesSpec: () => import('@serene-pub/sdk').PipelineInput
-->
```ts
register(everyNRounds({ n: 2 }), sceneSummariesSpec(), { minAge: 0 })
```

The spec (`core:spec/scene-summaries`, 🚧) calls no model itself. Its query `core:query/scene-summary-due@1` 🚧
returns the oldest scene on `main` that ended at least `depth` rounds ago (default 6) and that nobody has decided
about: a summary a person saved, a discarded review, a failed run, and one being written or waiting for review are
never taken. It hands that scene to `core:outlet/summarize-finished-scene@1` 🚧, which starts the genre's own
scene summarizer, the one a person's *Summarize* runs. The routine's mode decides what happens to the result: Full
saves the summary (and the scene's name, only while it still has its automatic one) with `summary_origin =
'routine'`, which is not yet the record (Back can go into the scene, and nothing settles) until a person saves it;
Review waits for the person, as a summary they started does; Off runs nothing. Story's Minimal preset drops the
registration like any routine. The age guard is the query's `depth`, so the registration's `minAge` is 0.

A step's `expose.purpose` is the line the routines list prints for a routine. It is allowed on any step of a
pipeline that calls no model at all, so a code-only routine can say what it does; in a pipeline that calls a model
(counting swap options) it is still refused on a step that is not a model call. `build()` and `validate()` check it.

## A turn, end to end

Story's **Living** preset, one person and one character:

1. The person sends a line. The send is a pipeline too: `message-offered` runs the save.
2. The message asks for an answer: `message-respond` fires, carrying the session, the message,
   the speaker due and the person. The genre's defaults register Story's reply on it, and it runs.
3. The reply's line lands, and the turn ends: core raises `turn-ended`, then `round-ended` once
   every active speaker has had a turn (here: the person and the character).
4. The reckoning (`register(afterEachRound(), storyReckoning)`) is due. It queues behind the
   reply, waits for anything the reply set off, and runs: it reads the reply and notes what
   changed.
5. Every fifth turn, the sweep (`register(everyNTurns({ n: 5 }), storySweep)`) queues the same way
   files a summary, lore and the cast, and asks whether the scene moved on.
6. The session's settings are derived from what is registered: the genre's settings, a card for
   each registered pipeline that exposes something, and a **Routines** list with each routine's
   mode. Nothing is declared twice.

## What a character was there for

⏳ Transitional: for scenes and days this is superseded by the `speakerInCast` param (next section); it is kept because a pipeline of a user's own may wire it. 🚧 By default a character reads the whole session. A genre can narrow that to what the character was there for. It is opt-in, node by node: wire `firsthandFor` on `core:query/session-history@1`, on `core:query/earlier-scenes@1` and on `core:query/history-entries@1`, and that read leaves out what the speaker missed. Wire nothing and nothing changes.

```ts nocheck a fragment: the three reads of a reply step, with the option wired
.query('history', ($) =>
	C.sessionHistory.v1({ scope: $.input.sessionScope, firsthandFor: $.input.characterId }),
)
.query('earlier', ($) =>
	C.earlierScenes.v1({ scope: $.input.sessionScope, firsthandFor: $.input.characterId }),
)
.query('entries', ($) =>
	C.historyEntries.v1({
		scope: $.input.sessionScope,
		firsthandFor: $.input.characterId,
		params: slot.params($.gather.worldLore.read),
	}),
)

// by place: also compare a cast-level stat, here a location
// C.sessionHistory.v1({ ..., firsthandFor: $.input.characterId, firsthandBy: 'location' })
// C.earlierScenes.v1({ ..., firsthandFor: $.input.characterId, firsthandBy: 'location' })
// C.historyEntries.v1({ ..., firsthandFor: $.input.characterId, firsthandBy: 'location' })
```

A character seat with no card is read from the session scope, so wire `scope` as shown.

The stat named by `firsthandBy` must be one the genre keeps on cast members. Today only the Dungeon Crawler keeps a location on cast members, and its story turn is its Narrator's, which reads everything.

The rule:

1. **By scene.** A member was there for a scene if it spoke at least once in it. Hidden, rewound and swiped-away lines do not count. Its own lines are always kept. Messages in no scene are kept. The open scene is kept for the speaker.
2. **By place**, when `firsthandBy` names a cast-level stat. A member was there for a message when its value of that stat at that message equals the speaker's value at it. Values are compared by entry, and words are trimmed and case-folded. A message whose speaker has no value falls under rule 1. Where both values exist, this rule decides. Only values set in the session count; a value known only from the lorebook's timeline counts as missing.
3. **Scene summaries** (`earlier-scenes@1`). A summary is kept for a member that was there for the scene's last message or more than half of its messages. Otherwise it is left out. A closed scene with no live lines left (all deleted, hidden or rewound) is judged by its stored cast: the member was there if it is one of the scene's participants.
4. **A narrator's turn, an envoy's, and a step writing for several characters read everything.**
5. **The receipt says what was left out.** It gives how many messages and summaries, and why.
6. **History entries** (`history-entries@1`). An entry is left out for a member when at least one scene of this session compiled into it is one the member was not there for, judged as in rule 3. Scenes of other sessions, and text a person wrote into the entry, are not judged: an entry with none of this session's scenes is always kept. A left-out entry is published on the lane's `exclusions` with the reason, so `core:task/eligibility@1` keeps it out whichever way it was found: by keyword, by name or by meaning, and the ranker records why. Wire that `exclusions` into `eligibility@1`, as the shipped reply steps do: without it the entry is not left out.

Limits:

- Anyone who spoke once in a scene that never closes was there for all of it, unless a stat narrows it.
- A genre that runs no scenes gets rule 2 only.
- An entry is never cut in two. Leaving one out drops everything else that day holds: other sessions' scenes and a person's paragraphs.
- A character that missed one scene of a day loses that day's entry, apart from its own lines still in the history window.
- A compiled scene with no live lines is judged by its stored cast, the scene's participants: a character the cast list leaves out misses it, and one it names was there for it.
- A summary is never cut in two.
- Bench plays no part: a benched member who spoke is still there.
- The history read is sized before the filter, so a character that missed much reads fewer lines than the window could hold.
- A left-out history entry is only blocked where the lane's `exclusions` reach an `eligibility@1` step. A spec that wires `firsthandFor` on `history-entries@1` and leaves `exclusions` unconnected filters nothing, though the node's notes still count the entries. `validate()` warns about it.
- `lorebook-triggers@1` has no firsthand ports: a step that reads lore through it is not filtered.
- With recursion on, a left-out history entry's text can still pull in other entries it names; the entry itself stays out.

The option shapes one character's prompt only. It never hides a message from a person.

`validate()` warns when a spec wires `firsthandFor` on one of the three reads and not another it holds, because the conversation, its summaries and its history entries would then disagree.

### 🚧 Another rule

A genre can keep its own rule instead, with a script and no option. This one keeps a history row when the speaking character said it, or when the row's text names that character (its name, whole word, any case). The person's lines are kept too while `KEEP_PERSON_LINES` is `true`; set it to `false` to judge them by the same rule.

Put a script step between the history read and the prompt, and hand it the rows, the cast and the session scope:

```ts nocheck a fragment: a script step that narrows the history read
.query('cast', ($) => C.sessionCast.v1({ scope: $.input.sessionScope }))
.query('history', ($) => C.sessionHistory.v1({ scope: $.input.sessionScope }))
.task('heard', ($) =>
	C.runScript.v1({
		input: { rows: $.history.messages, cast: $.cast.main, scope: $.input.sessionScope } as any,
	}),
)
// the prompt's transcript then reads $.heard.main where it read $.history.messages
```

Paste this in **Admin › Scripts** (type **Transform data**) and add it to that step's scripts:

```js recipe spoke-or-named
// Keep a row the speaking character said, or one whose text names it.
const KEEP_PERSON_LINES = true

const { rows, cast, scope } = value
if (!Array.isArray(rows)) return rows
const seat = (cast?.sessionCharacters ?? []).find((s) =>
	scope?.currentCharacterId != null
		? s.character?.id === scope.currentCharacterId
		: scope?.currentCastMemberId != null && s.castMemberId === scope.currentCastMemberId,
)
if (!seat) return rows // not one character's turn: keep everything

const name = String(seat.character?.name ?? '').trim()
const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const names = name ? new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu') : null

return rows.filter(
	(r) =>
		(seat.castMemberId != null && r.castMemberId === seat.castMemberId) ||
		(seat.character?.id != null && r.characterId === seat.character.id) ||
		(KEEP_PERSON_LINES && r.role === 'user') ||
		(names !== null && names.test(String(r.content ?? ''))),
)
```

It misses a character addressed by a nickname or a title, and it never reads scene summaries.

## Which scenes a character was in

🚧 On a character's own turn, the reads keep to the scenes the character was in: `core:query/earlier-scenes@1`, `core:query/history-entries@1`, and every read that carries `knownToSpeaker` (the two other lore lanes, `lorebook-triggers@1`, `lorebook-entries@1`, `entries-named@1`, `vector-search@1`, `entity-search@1`, `entity-link@1`, `relationship-search@1`). Nothing is placed and nothing is wired: each carries a boolean param, `speakerInCast`, that defaults to `true` (label *Only scenes the speaker was in*). `session-history@1` does not carry it, so the transcript in the window is not filtered. The judging is done in the host's lore read for the read that asked, so a pipeline that wants the whole run to read everything sets it off on every one of them (the app's settings switch does that in one go); core tools carry no params and follow the default, on. A turn no single character speaks, such as the narrator's, reads everything.

- **Earlier scenes** returns only the scenes whose cast lists the speaker. An open scene is kept, and so are a scene whose cast was never worked out (no stored cast at all) and one whose worked-out cast lists nobody.
- **History entries**, for a compiled day: if the speaker is in the cast of every scene of this session compiled into it, the day shows its own text. If it misses any, the day shows the summaries of the scenes whose cast lists it, in story order, under the day's date, every one of them kept, with no length cap of its own (a replaced day larger than its share of the history part of the prompt is dropped whole by the ranker, never shortened). A day it was in none of, or whose kept scenes have no summary, is left out of the read itself. The judgement is made once, in the host's lore read, so it holds however the day is found: keywords, search by meaning, entity search, the triggers read, keyword chains, a link's far end, the core tools. A day with none of this session's scenes (written by hand, or by another session) is untouched.

Who a scene lists is the scene compiler's answer, stored once as the scene's cast. The reads only ask the stored cast, so a genre or plugin that compiles a cast differently changes what the reads see without touching them. Today the stored cast lists the senders, the roster (seated characters not benched, every player seat) and the names in lines.

To read everything in a custom pipeline, state the value in the pipeline's declared defaults, in each such read's `params`, as with `knownToSpeaker` below (a preset or a genre registration can do the same):

```ts nocheck a fragment: one read with the param switched off
.query('earlier', ($) => C.earlierScenes.v1({ scope: $.input.sessionScope, params: slot.params() }))
.defaults((d) => d.params('earlier', { speakerInCast: false }))
```

The key belongs in `params`, never at the top level of the node.

🚧 ★ A second boolean param, `speakerMemory` (label *Read as the speaker remembers*), sits right after `speakerInCast` on every read that carries it, and defaults to `true` the same way. On a character's own turn, a character whose cast version has a Memory reads as of it: lore as of its *Remembers as of* line and date, and earlier scenes without those before its *Nothing before*; the two relationship reads carry it too. Off, the speaker reads as the session does. A lorebook with its Timeline off, and a turn no single character speaks, are not affected. Switch it off as above: `d.params('earlier', { speakerInCast: false, speakerMemory: false })`.

## What a character does not know

🚧 A lorebook author can mark an entry **not common knowledge**. On a character's own turn every lore read leaves such an entry out unless the character is tied to it. Nothing is placed and nothing is wired: ten reads carry a boolean param, `knownToSpeaker`, that defaults to `true` (label *Only what the speaker knows*): `world-lore`, `character-lore`, `history-entries`, `lorebook-triggers`, `lorebook-entries` (and its `withLinks`), `vector-search`, `entity-search`, `entity-link`, `relationship-search` (the link hop) and `entries-named`.

To read everything in a custom pipeline, give the read a `params` slot and state the value in the pipeline's declared defaults:

<!-- prelude:
import { spec, slot } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
-->
```ts
spec('my:spec/reads-everything', { version: '1.0.0' })
	.inlet('input', C.userMessage.v1())
	.query('lore', ($) => C.worldLore.v1({ scope: $.input.sessionScope, params: slot.params() }))
	// this step reads the whole book, whoever is speaking
	.defaults((d) => d.params('lore', { knownToSpeaker: false }))
```

A preset or a genre registration can switch it the same way. The app's pipeline settings show one switch for all of a pipeline's reads and set each read's own value. The key belongs in `params`, never at the top level of the node: `C.worldLore.v1({ …, knownToSpeaker: false })` is read by nothing and changes nothing.

The rule, for a reply one cast member speaks on its own turn:

1. An entry of any type, in any lorebook the session reads (its lorebook and its notes), is left out when it is marked not common knowledge and the speaker is not tied to it.
2. An entry is also left out when a *kept from* tie wins for it, marked or not.
3. The speaker is tied to an entry by any active relationship from the speaker to that entry. It must read on the reply's line at the reply's date and not be *kept from*. An ordinary tie ("member of → The Guild") counts. So do *was told*, *knows* and *has been there*.
4. A tie the lorebook's owner set by hand (*Knows* or *Kept from*, undated and on every line) always wins for its member and entry; of two, the nearer wins (the session's notes, then the line's steps), then the newest. With no hand tie, when a knowing tie and a *kept from* tie both read, the later date wins. On the same date, the nearer line wins. Then *kept from* wins. Undated ties count as earliest. With the lorebook's Timeline off, dates play no part.
5. The place entry the speaker stands in always counts as known, even against a *kept from* tie: the value of the location slot on the speaker's own state owner, else the session's world value, given as an entry reference or a name that matches a place entry. ⏳ With seats stored in card form (off in every shipped build since member form, S4), a seat with no card has no state owner of its own, so it stands in the session's world value.
6. Knowledge ties are left out of the relationship graph, tie ranking and the ties in the prompt.

The speaker is the read's own `speaker` in-port when it is wired, else the character the run speaks as (a card-less seat as well). A run that speaks as nobody (a narrator's turn, a routine, an action, an envoy, a step writing for several characters) reads everything, and so does a card that sits in no seat.

The host drops the entries at the source, before any mechanism sees them: an unknown entry neither triggers nor is scanned in recursion, no listed link names it, a search hit with nothing left to show is withheld, and pinned entries are dropped too. The model is never told what a character does not know. The lore tools a model calls during a reply (`search_entries`, `get_entry`, `read_summary`) read through the same host read and leave out the same entries.

Each read's receipt says how many entries were left out and why, for example *3 entries left out: not known by ‹name›*. When no lorebook the session reads marks anything and nobody is kept from anything, it says so. On a narrator's turn it says *Reads everything: not one cast member's turn*.

Not covered: `turn-plan@1`'s `locationPassage` (prose for the room the party are heading into); `relationships-known@1` and `-perspectives@1`, which carry cast-to-cast ties only; `mention-spans@1`; session history, earlier scenes and recalled lines, which are not judged for knowledge (what a character was there for, above, is a separate rule); entry names carried by state values (an item in an inventory, a location, what lies in a place), which print by name in `{{stateSummary}}`, `{{location}}` and a template's `{{state.*}}`, unjudged; and a card-less seat's calls to the lore tools, which read everything.

A narrator's turn, an envoy's and a step writing for several characters read everything. Leave `speaker` unwired, or wire it to a seat with no cast member, and the read leaves nothing out.

### 🚧 Noting that a character came to know an entry

`core:outlet/note-entry-knowledge@1` (`C.noteEntryKnowledge`, label *Note who knows an entry*) states that one cast member came to know one lorebook entry in play, or no longer does. No shipped genre or preset places it; it is here for a pipeline of your own. It takes `member` and `entry` (one of each per write: place it inside an `each` clause, whose `max` is mandatory, to note many) and two params: `knowledgeKind`, *How they came to know it* (*Was told* or *Has been there*, default *Was told*: play's two kinds, never the hand kinds *Knows* and *Kept from*), and `end`, *No longer knows it*.

- It writes nothing, and says so in its record, when the lorebook's owner set a hand tie (*Knows* or *Kept from*) for that member and entry. A repeat of a tie already standing writes nothing either.
- `end: true` ends only the ties play wrote (both kinds) and only those on the session's own line or in its notes. A hand tie stays.
- Where it lands: on a lorebook the session's owner owns, with the lore write mode on **Full**, in the lorebook, on the session's line, dated at the session's story date. Otherwise it lands in the session's notes and is offered in Apply to the lorebook's owner (a tie on an entry born in the notes goes with that entry).
- Back and a swipe take it back with the reply that wrote it.
- It never sets or clears an entry's **not common knowledge** mark. No outlet writes the mark: that is the lorebook owner's choice.

Three recipes. Each is a spec fragment, not a script: place it in a routine of your own. A routine that runs after a reply speaks as nobody, so `entries-named@1` reads everything there; on a character's own turn `knownToSpeaker` would apply. No node lists the people who were in a scene, or the cast as a list of member references, so each recipe uses one small script step for that (pasted in **Admin › Scripts**, type **Transform data**, and added to the step's scripts). The seated characters are the cast here; a player's seat is not in this list.

**Told in the scene.** After a reply, every seated character comes to know the entries the recent lines name.

<!-- prelude:
import { spec, slot, ITEM } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
-->
```ts
spec('my:spec/told-in-the-scene', { version: '1.0.0' })
	.inlet('input', C.routine.v1())
	.query('history', ($) =>
		C.sessionHistory.v1({ scope: $.input.sessionScope, params: slot.params() }),
	)
	.query('named', ($) =>
		C.entriesNamed.v1({
			scope: $.input.sessionScope,
			messages: $.history.messages,
			params: slot.params(),
		}),
	)
	.query('cast', ($) => C.sessionCast.v1({ scope: $.input.sessionScope }))
	// a script step turns the cast into a list of member references
	.task('members', ($) => C.runScript.v1({ input: $.cast.main as any }))
	.each('who', { over: ($) => $.members.main, max: 12 }, (m) =>
		m
			.task('member', ($) =>
				C.joinText.v1({ items: [$[ITEM]] as any, params: slot.params() }),
			)
			.each('what', { over: ($) => $.named.ids, max: 8 }, (e) =>
				e.outlet('note', ($) =>
					C.noteEntryKnowledge.v1({
						member: $.who.item.member.text,
						entry: $[ITEM],
						params: slot.params(),
					}),
				),
			),
	)
	.defaults((d) =>
		d
			.params('who.item.member', { path: '', separator: '' })
			.params('who.item.what.item.note', { knowledgeKind: 'was_told' }),
	)
```

`members` takes:

```js
return (value.sessionCharacters ?? []).filter((s) => s.enabled && !s.removedAt && s.ref).map((s) => s.ref)
```

**Has been there.** When a scene closes at a place, the cast comes to know that place's entry. The `scene-closed` event carries only the scene and its line, so the fragment reads the place itself (the location slot, off the session's state) and the cast itself. The inlet's `suits` names that event. 🚧 Programme 1.6 will ship this in core later; until then it is a recipe.

<!-- prelude:
import { spec, slot, ITEM, coreEvents } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
-->
```ts
spec('my:spec/has-been-there', { version: '1.0.0' })
	.inlet('input', C.routine.v1(), { suits: [coreEvents.sceneClosed] })
	.query('state', ($) => C.sessionState.v1({ scope: $.input.sessionScope }))
	.query('cast', ($) => C.sessionCast.v1({ scope: $.input.sessionScope }))
	// two script steps: the place's value off the state, and the cast as a list of member references
	.task('place', ($) => C.runScript.v1({ input: $.state.state as any }))
	.task('members', ($) => C.runScript.v1({ input: $.cast.main as any }))
	.each('who', { over: ($) => $.members.main, max: 12 }, (m) =>
		m.outlet('note', ($) =>
			C.noteEntryKnowledge.v1({
				member: $[ITEM],
				entry: $.place.main,
				params: slot.params(),
			}),
		),
	)
	.defaults((d) => d.params('who.item.note', { knowledgeKind: 'has_been_there' }))
```

`place` takes `return value?.world?.location ?? null`. A place the lorebook has no entry for (or two answer to) is refused and says so in the record.

**A model decides.** ⚠ This costs one model call per run. A judge picks which of the named entries the reply actually revealed, and only those are noted. The preset's template for `prompt` ends with `{{turnDirection}}` (the brief). The judge answers `{ "revealed": [entry ids] }`; `members` is the first recipe's script.

<!-- prelude:
import { spec, slot, ITEM } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
-->
```ts
spec('my:spec/told-what-was-revealed', { version: '1.0.0' })
	.inlet('input', C.routine.v1())
	.query('history', ($) =>
		C.sessionHistory.v1({ scope: $.input.sessionScope, params: slot.params() }),
	)
	.query('named', ($) =>
		C.entriesNamed.v1({
			scope: $.input.sessionScope,
			messages: $.history.messages,
			params: slot.params(),
		}),
	)
	.query('cast', ($) => C.sessionCast.v1({ scope: $.input.sessionScope }))
	// a script step writes the question as text: the named entries, "which did the reply reveal?"
	.task('brief', ($) => C.runScript.v1({ input: $.named.main as any }))
	.task('briefText', ($) =>
		C.joinText.v1({ items: [$.brief.main] as any, params: slot.params() }),
	)
	.task('context', ($) =>
		C.buildTemplateContext.v1({
			cast: $.cast.cast,
			turnDirection: $.briefText.text,
			prompts: slot.prompts(),
			variables: slot.variables(),
		}),
	)
	.task('prompt', ($) =>
		C.assemble.v2({
			messages: $.history.messages,
			templateContext: $.context.templateContext,
			template: slot.template(),
			connection: slot.connectionOf('judge'),
		}),
	)
	// the one model call: { revealed: [entry ids] }
	.oracle('judge', ($) =>
		C.generateJson.v1({
			context: $.prompt.context,
			schema: {
				type: 'object',
				properties: { revealed: { type: 'array', items: { type: 'integer' } } },
				required: ['revealed'],
			} as any,
			connection: slot.connection(),
			sampling: slot.sampling(),
			params: slot.params(),
		}),
	)
	.task('members', ($) => C.runScript.v1({ input: $.cast.main as any }))
	.each('who', { over: ($) => $.members.main, max: 12 }, (m) =>
		m
			.task('member', ($) =>
				C.joinText.v1({ items: [$[ITEM]] as any, params: slot.params() }),
			)
			.each('what', { over: ($) => $.judge.items, max: 8 }, (e) =>
				e.outlet('note', ($) =>
					C.noteEntryKnowledge.v1({
						member: $.who.item.member.text,
						entry: $[ITEM],
						params: slot.params(),
					}),
				),
			),
	)
	.defaults((d) =>
		d
			.params('briefText', { path: 'brief', separator: '' })
			.params('judge', { path: 'revealed' })
			.params('who.item.member', { path: '', separator: '' })
			.params('who.item.what.item.note', { knowledgeKind: 'was_told' }),
	)
```

`brief` takes:

```js
const list = (value ?? []).map((e) => `${e.entryId}: ${e.name}`).join('\n')
return { brief: `Which of these entries did the last lines reveal to the people there? Answer { "revealed": [ids] }: only what was said or shown.\n${list}` }
```

## Presets: changes on the genre's defaults

A preset belongs to one genre and states only what differs from its defaults. A preset that
changes nothing **is** the genre's defaults; mark one `default: true` and it is the genre's
default preset.

🚧 A preset's timeline default is `defaults: { timeline: false }` or `true`: whether a new
session's lorebook starts with a timeline when the session starts on its own notes. Leave it out
and the notes start without a timeline, unless the genre has the timeline mandate. A genre's timeline mandate refuses `false` when the preset is
declared. It only picks the default for a new lorebook; the lorebook decides whether story time
moves.

<!-- prelude:
import { preset, setting, type GenreDecl, type RegistrationDecl } from '@serene-pub/sdk'
declare const lighthouse: GenreDecl
declare const r: Record<'reply' | 'keepTheLog' | 'lookBack' | 'paint', RegistrationDecl>
-->
```ts
export const living = preset({
	slug: 'lighthouse-living',
	genre: lighthouse,
	label: 'Living',
	description: 'The log keeps itself: after each round it notes what changed.',
	default: true,
})

export const quiet = preset({
	slug: 'lighthouse-quiet',
	genre: lighthouse,
	label: 'Quiet',
	description: 'One model call a turn: nothing keeps the log or looks back.',
	drop: [r.keepTheLog, r.lookBack],
	change: [
		{ of: r.reply, values: { reading: { params: { scene: false } } } },
		{ of: r.paint, mode: 'review' },
	],
	settings: { tone: setting('grim', { lock: true }) },
})
```

- `register: [...]` adds registrations, `drop: [...]` removes some, and `change: [{ of, … }]`
  changes one's `values`, `mode`, `when`, `order`, `allowStacking` or caps.
- `values` set a step's params, prompt, template, loadout or sampling, by the step's key. They
  never name a connection.
- `settings` set the genre's settings for sessions on this preset. `setting(value, { lock: true })`
  keeps sessions from changing it; `setting(value, { askAtStart: true })` puts it on the start
  form.
- **One level.** A preset never builds on another preset: `extends`, `base` and the like are
  refused. To start from another preset, copy its changes; **Clone** in Admin does the same.

### What a session's owner may change

A setting reaches the session's owner only when its declaration says `reach: 'owner'`; anything
else is an administrator's. **Model plumbing never reaches a member**: a connection, sampling, a
loadout, a prompt or a template declared `reach: 'owner'` is refused. A setting that can never
change once the session exists is `fixedAtStart: true`: it is asked on the start form when the
owner may set it, taken from the layers otherwise, and read-only afterwards. See
[Where values come from](where-values-come-from.md) for the whole cascade.

### The rules core enforces from your fields: `provisos` 🚧

Core enforces a few play rules from a genre's own fields: whether every turn is kept, how far each
role changes **sheets and items by hand**, and which tools a session may use. A genre declares the
field (under any key, with its own default) in `shape.fields`, or pins a value silently in its
`settings`, and **names that key** in `shape.provisos`:

```ts nocheck an excerpt of one genre() declaration's props
settings: { ownerSheetLatitude: 'all-any' },
shape: {
	fields: {
		hardcore: KEEP_EVERY_TURN_FIELD,
		strict: { ...PLAYER_SHEET_LATITUDE_FIELD, default: 'no-edits' },
		carry: PLAYER_ITEM_MOVES_FIELD,
		kit: { type: 'string[]', label: { en: 'Tools' }, of: ['web', 'image'], default: [] },
	},
	provisos: {
		turnKeeping: 'hardcore', // a boolean: on = nobody deletes the latest turn
		sheetLatitude: { owner: 'ownerSheetLatitude', player: 'strict' }, // a field, or a pinned setting
		itemMoveLatitude: { player: 'carry' }, // an enum over the item-move levels
		toolKinds: 'kit', // a string[] of tool kinds
	},
},
```

`genre()` refuses a proviso it does not know, a side other than `owner` or `player`, a key that is
neither a field nor a setting of the genre, a field of the wrong kind, an enum that offers a value
outside the levels, and a pinned value of the wrong kind. A rule the genre names no field for does
not apply: no turn is kept, both roles play `as-ruled`, item moves follow sheet editing, no tools.
Read one back with `provisoFieldOf(genre, proviso, side?)`.

The shared fields: `OWNER_SHEET_LATITUDE_FIELD` and `PLAYER_SHEET_LATITUDE_FIELD` take
`as-ruled · no-edits · all-own · all-any`; `OWNER_ITEM_MOVES_FIELD` and `PLAYER_ITEM_MOVES_FIELD`,
a permission of their own for giving, dropping and picking up, take
`follow-sheet · no-moves · own-items · any-items`, so a strict table can let players hand items
over while their sheets stay locked. At `as-ruled` each attribute's `changedBy` decides; the other
levels set it aside, but never pass a stat locked for everyone or a value its earshot keeps from
the person. A watcher never changes anything. `KEEP_EVERY_TURN_FIELD` (_Keep every turn_) keeps
every turn: nobody deletes the latest turn. These limit a person's hand only, never a pipeline or
a run; the host judges each hand edit with `sheetLatitudeAllows`. `HONOR_MODE_FIELD` (`honorMode`)
is deprecated in their favour.

⏳ A genre with no `provisos` at all is read by core's own spellings (`keepEveryTurn`,
`ownerSheetLatitude`, `playerSheetLatitude`, `ownerItemMoves`, `playerItemMoves`, `tools`), so a
genre written before `provisos` keeps its rules; the build and the install warn about each such
field until the genre names it.

A preset's `settings` that pin one of those spellings for a genre that declares `provisos` and does
not name that field are not read: `presetProvisoWarnings(preset, genre)` says so, and the build
(`declarationFindings`, when the genre is the package's or a registered one) and the install print it:
_preset 'x': it sets 'keepEveryTurn', which its genre 'acme:genre/g' does not name as a proviso, so the
setting is not read. Name the field in the genre's provisos, or remove it from the preset._

### A field your pipelines read: Show outcomes 🚧

Whether a session's prompts carry the numbers of how its checks came out is not a rule core
enforces: your pipelines read your field and say so on each history read.
`SHOW_OUTCOMES_FIELD` declares the setting under any key; wire `core:query/session-history@1`'s
`outcomeNumbers` from it on every history read of every pipeline your genre registers. `false`
reads each outcome row as its result in words (`metadata.diceWords`, which core stamps on every
outcome row); anything else reads the rows as written. The Lair reads its field once per pipeline
with a script step running core's seeded `core:script/read-path`:

```ts nocheck an excerpt of a spec chain
	.task('showOutcomes', ($) =>
		C.runScript.v1({ input: { from: $.input.fields, path: 'showChecks' } as any, params: slot.params() }),
	)
	.query('history', ($) =>
		C.sessionHistory.v1({ scope: $.input.sessionScope, outcomeNumbers: $.showOutcomes.main, params: slot.params() }),
	)
	// …
	.defaults((p) => p.scripts('showOutcomes', [{ seedKey: 'core:script/read-path' }]))
```

⏳ A history read that wires nothing reads the session's `showDice` field instead: a genre whose
pipelines never wire `outcomeNumbers`, with the field under `showDice`, keeps the behaviour, and so
does an administrator's copy of a core pipeline whose reads carry no wire (copies stay as they were
made). The build warns about each registered pipeline of a genre with a `showDice` field that reads
history unwired. That reading retires with 0.7.

🚧 `characterDetail` (`CHARACTER_DETAIL_FIELD`), `authorsNote` (`AUTHORS_NOTE_FIELD`) and
`narratorInterjections` (`NARRATOR_INTERJECTIONS_FIELD`) are core's keys (provisional, with the
owner): declare them under those keys. Core carries the character detail on every cast read and on the session's settings document,
resolves the author's note for the context template (`{{#with ../authorsNote}}`), and stamps the
narrator's unprompted line with its cause from the narrator's turn.

## A preset for someone else's genre

A package can build on other packages: register their pipelines and their events in a preset of
its own, for a genre it does not own. Name what you build on with a version range, and the preset
carries the requirement:

<!-- prelude:
import { coreEvents, preset, register, systemCron, use, type SessionEventDecl, type SpecDocument } from '@serene-pub/sdk'
declare const rolled: SessionEventDecl<{ total: number }>
declare const tellTheRoll: SpecDocument
-->
```ts
export const weathered = preset({
	slug: 'weathered-story',
	genre: use('core:genre/story'),
	label: 'Weathered',
	description: 'Living, with the weather turning every hour and each roll told in the story.',
	register: [
		register(systemCron({ every: 1, unit: 'hours' }), use('acme.weather:spec/turn-the-weather@^2')),
		register(rolled, tellTheRoll),
	],
	requires: ['acme.dice@^1.2'],
})
```

`use('…@^2')` adds `acme.weather@^2` to the preset's requirements, and `requires` lists the rest:
here the dice package, whose `rolled` event your own `tellTheRoll` answers (import the event from
the dice package's module, so it is an object, not a string). When a package the preset requires
is missing, switched off, or outside the range, the preset is withdrawn from the start screen;
sessions already on it keep their rows and say what is missing, and nothing is deleted. It comes
back when the package does.

## Check it before you publish

The registration door is one function, and your package build, an install and the preset editor
all call it: `registrationFindings(registrations, { pipeline, layer })`. It judges fit, cadence
options (System Cron in multiples of 5 minutes, no seconds anywhere), the routine-only options,
values that name a connection, exposed plumbing, duplicates (a warning) and cycles among the
events your pipelines emit (refused). The conformance kit holds a host's whole catalogue to the
same laws: every registration fits (C35), no plumbing reaches a member (C36), every preset is one
level on one genre (C37). See the [laws](/docs/sdk/laws).
