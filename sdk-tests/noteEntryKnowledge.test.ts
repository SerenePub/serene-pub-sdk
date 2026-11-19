/**
 * 🚧 `core:outlet/note-entry-knowledge@1` and its three recipes (lane kn-4b, 2026-11-16).
 *
 * The declaration is pinned; each recipe is the same fragment as the fence in
 * `guides/genres-presets-and-routines.md` (§ What a character does not know → Recipes), built
 * and validated here.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ITEM, compile, coreEvents, getDefinition, S, slot, spec, validate } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'

const errorsOf = (b: { build(): unknown }) =>
	validate(compile(b.build() as never)).filter((f) => f.severity === 'error')

test('note-entry-knowledge@1 declares a write, no review fields, no event', () => {
	assert.equal(C.noteEntryKnowledge.id, 'core:outlet/note-entry-knowledge@1')
	const d = getDefinition('core:outlet/note-entry-knowledge@1') as any
	assert.ok(d, 'registered')
	assert.equal(d.kind, 'outlet')
	assert.equal(d.effects, 'write')
	assert.deepEqual(d.review.fields, [])
	assert.equal(d.causesEvent, undefined)
})

test('its two params: how they came to know it, and end', () => {
	const schema = (getDefinition('core:outlet/note-entry-knowledge@1') as any).slots.params.schema
	assert.deepEqual(Object.keys(schema).sort(), ['end', 'knowledgeKind'])
	assert.equal(schema.knowledgeKind.type, 'enum')
	assert.deepEqual(schema.knowledgeKind.of, ['was_told', 'has_been_there'])
	assert.deepEqual(
		schema.knowledgeKind.members.map((m: any) => m.key),
		['was_told', 'has_been_there'],
	)
	assert.equal(schema.knowledgeKind.default, 'was_told')
	assert.equal(schema.end.type, 'boolean')
	assert.equal(schema.end.default, false)
})

test('its ports: member and entry in, main and tieId out', () => {
	const d = getDefinition('core:outlet/note-entry-knowledge@1') as any
	assert.deepEqual(Object.keys(d.ports.in).sort(), ['entry', 'member'])
	assert.deepEqual(Object.keys(d.ports.out).sort(), ['main', 'tieId'])
	assert.equal(d.ports.in.member, S.json)
	assert.equal(d.ports.in.entry, S.json)
})

test('recipe 1 · told in the scene', () => {
	const b = spec('my:spec/told-in-the-scene', { version: '1.0.0' })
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
	assert.deepEqual(errorsOf(b), [])
})

test('recipe 2 · has been there', () => {
	const b = spec('my:spec/has-been-there', { version: '1.0.0' })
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
	assert.deepEqual(errorsOf(b), [])
})

test('recipe 3 · a model decides', () => {
	const b = spec('my:spec/told-what-was-revealed', { version: '1.0.0' })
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
	assert.deepEqual(errorsOf(b), [])
})
