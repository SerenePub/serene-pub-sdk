/**
 * Typed templates P4 (2026-09-27): `checkTemplateSource` — the one checker for
 * Handlebars and Liquid source, moved out of the host.
 *
 * Parse-only, conservative: an unknown root or a contradicted path is a
 * finding with its name, where it is, what exists instead and the nearest of
 * those; `'any'` roots, record keys and dynamic lookups are never guessed at.
 * The host's helpers are an input. Where the scope has untyped sources
 * (`templateScopeReport().untyped`), name findings are warnings.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import {
	checkTemplateSource,
	checkTemplateSourceReport,
	canCheckTemplateEngine,
} from '@serene-pub/sdk/template-check'
import {
	handlebarsPath,
	nearestName,
	resolveHandlebarsPath,
	rootHandlebarsReach,
	enterHandlebarsBlock,
} from '@serene-pub/sdk'
import type { TemplateScope } from '@serene-pub/sdk'

const HBS = 'core:template/handlebars@1'
const LIQUID = 'core:template/liquid@1'

const SCOPE: TemplateScope = {
	scenario: { type: 'string' },
	anything: 'any',
	characters: {
		type: 'list',
		of: {
			type: 'object',
			fields: {
				name: { type: 'string' },
				nickname: { type: 'string', optional: true },
				'extra lore': { type: 'record', of: { type: 'string' } },
			},
		},
	},
	postHistory: { type: 'object', fields: { instructions: { type: 'string' } } },
}

const HOST = {
	helpers: ['eq', 'and', 'json', 'isSet', 'systemBlock'],
	liquid: {
		blockTags: ['systemBlock', 'assistantBlock'],
		filters: ['json', 'pad'],
		refusedTags: { include: "'include' is not available" },
	},
}

const kinds = (engine: string, src: string, scope = SCOPE, opts = {}) =>
	checkTemplateSource(engine, src, scope, { ...HOST, ...opts }).map(
		(f) => `${f.kind}:${f.path ?? f.name}`,
	)

describe('unknown names, in both engines', () => {
	test('Handlebars: an unknown root is named, with its position and what exists', () => {
		const src = 'a\n{{#if scenario}}{{{scenaro}}}{{/if}}'
		const [f, ...rest] = checkTemplateSource(HBS, src, SCOPE, HOST)
		assert.equal(rest.length, 0)
		assert.equal(f!.kind, 'unknown-name')
		assert.equal(f!.severity, 'error')
		assert.equal(f!.name, 'scenaro')
		assert.equal(f!.line, 2)
		assert.equal(src.slice(f!.start, f!.end), 'scenaro')
		assert.deepEqual(src.slice(f!.tag!.start, f!.tag!.end), '{{{scenaro}}}')
		assert.ok(f!.available!.includes('scenario'))
		assert.match(
			f!.message,
			/"scenaro" isn't a recognized field at this scope, so it renders as nothing/,
		)
	})

	test('Liquid: an unknown root is named, with its position', () => {
		const src = 'a\n{% if scenario %}{{ scenaro }}{% endif %}'
		const [f, ...rest] = checkTemplateSource(LIQUID, src, SCOPE, HOST)
		assert.equal(rest.length, 0)
		assert.equal(f!.kind, 'unknown-name')
		assert.equal(f!.name, 'scenaro')
		assert.equal(f!.line, 2)
		assert.equal(src.slice(f!.start, f!.end), 'scenaro')
	})

	test('a typed path the declaration contradicts is caught in both engines', () => {
		assert.deepEqual(kinds(HBS, '{{postHistory.instructons}}'), [
			'unknown-path:postHistory.instructons',
		])
		assert.deepEqual(kinds(LIQUID, '{{ postHistory.instructons }}'), [
			'unknown-path:postHistory.instructons',
		])
		assert.deepEqual(kinds(HBS, '{{characters.name}}'), ['unknown-path:characters.name'])
	})

	test('Liquid answers size/first/last on a list without a declaration', () => {
		assert.deepEqual(
			kinds(
				LIQUID,
				'{{ characters.size }}{{ characters.first.name }}{{ characters.last.nmae }}',
			),
			['unknown-path:characters.last.nmae'],
		)
	})

	test('a syntax error is the only finding, and carries the engine position', () => {
		const h = checkTemplateSource(HBS, 'a\nb\n{{#if x}}{{/each}}', SCOPE, HOST)
		assert.equal(h.length, 1)
		assert.equal(h[0]!.kind, 'syntax')
		assert.equal(h[0]!.line, 3)
		const l = checkTemplateSource(LIQUID, 'x\n{% include "y" %}', SCOPE, HOST)
		assert.equal(l[0]!.kind, 'syntax')
		assert.match(l[0]!.message, /'include' is not available/)
		assert.equal(l[0]!.line, 2)
		assert.match(
			checkTemplateSource(LIQUID, '{{ x | jsonvalue }}', SCOPE, HOST)[0]!.message,
			/undefined filter: jsonvalue/,
		)
	})

	test("an engine it cannot read is 'not checked', never clean", () => {
		assert.equal(canCheckTemplateEngine('acme.x:template/mustache@1'), false)
		assert.deepEqual(
			checkTemplateSourceReport('acme.x:template/mustache@1', '{{ nope }}', SCOPE),
			{
				checked: false,
				findings: [],
			},
		)
	})
})

describe('did you mean', () => {
	test('the nearest name rides on the finding and in the message', () => {
		const [root] = checkTemplateSource(HBS, '{{characterz}}', SCOPE, HOST)
		assert.equal(root!.suggestion, 'characters')
		assert.match(root!.message, /Did you mean "characters"\?/)
		const [path] = checkTemplateSource(
			HBS,
			'{{#each characters}}{{this.nickanme}}{{/each}}',
			SCOPE,
			HOST,
		)
		assert.equal(path!.suggestion, 'nickname')
		assert.match(path!.message, /'this\.nickanme' does not exist/)
		assert.match(path!.message, /Did you mean "nickname"\?/)
	})

	test('nothing near enough adds no guess', () => {
		const [f] = checkTemplateSource(HBS, '{{completelyUnrelated}}', SCOPE, HOST)
		assert.equal(f!.suggestion, undefined)
		assert.doesNotMatch(f!.message, /Did you mean/)
	})

	test('nearestName is tight and stable', () => {
		assert.equal(nearestName('nickanme', ['name', 'nickname']), 'nickname')
		assert.equal(nearestName('abcd', ['name']), undefined)
		assert.equal(nearestName('ab', ['ax', 'bb']), 'ax')
	})
})

describe('what stays unchecked', () => {
	test("an 'any' root, a record key and a dynamic lookup are never guessed at", () => {
		assert.deepEqual(
			kinds(HBS, '{{anything.deep.path}}{{#each anything}}{{this.whatever}}{{/each}}'),
			[],
		)
		assert.deepEqual(
			kinds(
				LIQUID,
				'{{ anything.deep.path }}{% for x in anything %}{{ x.whatever }}{% endfor %}',
			),
			[],
		)
		assert.deepEqual(
			kinds(HBS, '{{#each characters}}{{this.[extra lore].whoever}}{{/each}}'),
			[],
		)
		assert.deepEqual(
			kinds(
				HBS,
				'{{#each characters as |c i|}}{{#each (lookup ../characters i)}}{{this.x}}{{/each}}{{/each}}',
			),
			[],
		)
		assert.deepEqual(kinds(LIQUID, '{% assign k = "name" %}{{ postHistory[k] }}'), [])
	})

	test('loop bindings, locals, @data and forloop are never scope names', () => {
		assert.deepEqual(
			kinds(
				HBS,
				'{{#each characters as |c i|}}{{c.name}}{{i}}{{@index}}{{@root.scenario}}{{/each}}',
			),
			[],
		)
		assert.deepEqual(
			kinds(
				LIQUID,
				'{% for c in characters %}{{ c.name }}{{ forloop.index0 }}{% endfor %}{% assign z = scenario %}{{ z }}',
			),
			[],
		)
	})
})

describe('each/with element scopes', () => {
	test('inside an each, a bare name and this.x resolve against the element', () => {
		assert.deepEqual(kinds(HBS, '{{#each characters}}{{name}}{{this.nickname}}{{/each}}'), [])
		assert.deepEqual(kinds(HBS, '{{#each characters}}{{nmae}}{{/each}}'), ['unknown-path:nmae'])
	})

	test('a block param is bound to the element, the second to nothing checkable', () => {
		assert.deepEqual(
			kinds(HBS, '{{#each characters as |c i|}}{{c.name}}{{i.whatever}}{{/each}}'),
			[],
		)
		assert.deepEqual(kinds(HBS, '{{#each characters as |c|}}{{c.nmae}}{{/each}}'), [
			'unknown-path:c.nmae',
		])
	})

	test('with narrows; ../ climbs back out; an else branch is back outside', () => {
		assert.deepEqual(
			kinds(HBS, '{{#with postHistory}}{{instructions}}{{instrctions}}{{/with}}'),
			['unknown-path:instrctions'],
		)
		assert.deepEqual(kinds(HBS, '{{#each characters}}{{../scenario}}{{../scenaro}}{{/each}}'), [
			'unknown-name:../scenaro',
		])
		assert.deepEqual(
			kinds(HBS, '{{#each characters}}{{name}}{{else}}{{scenario}}{{name}}{{/each}}'),
			['unknown-name:name'],
		)
	})

	test('if keeps the reach it was opened in', () => {
		assert.deepEqual(kinds(HBS, '{{#if scenario}}{{postHistory.instructions}}{{/if}}'), [])
		assert.deepEqual(
			kinds(HBS, '{{#each characters}}{{#if name}}{{nickname}}{{/if}}{{/each}}'),
			[],
		)
	})

	test('the shared reach reads a path as Handlebars does', () => {
		const reach = enterHandlebarsBlock(rootHandlebarsReach(), 'each', SCOPE.characters, ['c'])
		assert.equal(resolveHandlebarsPath(handlebarsPath('c.name'), reach, SCOPE).kind, 'resolved')
		// `this.c` is scoped: never the block param, so it reads the element.
		const scoped = resolveHandlebarsPath(handlebarsPath('this.c'), reach, SCOPE)
		assert.equal(scoped.kind === 'resolved' && scoped.resolution.ok, false)
		assert.equal(
			resolveHandlebarsPath(handlebarsPath('../../x'), reach, SCOPE).kind,
			'unchecked',
		)
	})
})

describe('untyped sources → warnings, never errors', () => {
	const untyped = ["'planner' (core:task/plan@1).templateContext"]

	test('an unknown name is a warning that says who might supply it', () => {
		for (const [engine, src] of [
			[HBS, '{{{mystery}}}'],
			[LIQUID, '{{ mystery }}'],
		] as const) {
			const [f] = checkTemplateSource(engine, src, SCOPE, { ...HOST, untyped })
			assert.equal(f!.severity, 'warning', engine)
			assert.match(f!.message, /It may still come from 'planner'/)
		}
	})

	test('a contradicted path is a warning too; a syntax error stays an error', () => {
		assert.equal(
			checkTemplateSource(HBS, '{{characters.name}}', SCOPE, { untyped })[0]!.severity,
			'warning',
		)
		assert.equal(
			checkTemplateSource(HBS, '{{#if x}}', SCOPE, { untyped })[0]!.severity,
			'error',
		)
	})

	test('with no untyped source the same finding is an error', () => {
		assert.equal(
			checkTemplateSource(HBS, '{{{mystery}}}', SCOPE, { untyped: [] })[0]!.severity,
			'error',
		)
	})
})

describe('helpers are the host’s input', () => {
	test('a helper the host passes is a helper; its arguments are still checked', () => {
		assert.deepEqual(kinds(HBS, '{{{json characters 2}}}{{#if (isSet scenario)}}x{{/if}}'), [])
		assert.deepEqual(kinds(HBS, '{{{json characterz 2}}}'), ['unknown-name:characterz'])
		assert.deepEqual(kinds(HBS, '{{#if (and scenario somethingElse)}}x{{/if}}'), [
			'unknown-name:somethingElse',
		])
	})

	test('without the host’s list, its helpers are unknown — nothing app-specific is hard-coded', () => {
		const f = checkTemplateSource(
			HBS,
			'{{{json scenario 2}}}{{#systemBlock}}x{{/systemBlock}}',
			SCOPE,
		)
		assert.deepEqual(
			f.map((x) => `${x.kind}:${x.name}`),
			['unknown-helper:json', 'unknown-helper:systemBlock'],
		)
		assert.match(f[1]!.message, /"systemBlock" isn't a recognized helper/)
	})

	test('a misspelled block helper suggests the registered one', () => {
		const [f] = checkTemplateSource(HBS, '{{#esch characters}}{{/esch}}', SCOPE, HOST)
		assert.equal(f!.kind, 'unknown-helper')
		assert.equal(f!.suggestion, 'each')
	})

	test('Liquid block tags and filters the host passes parse; their arguments are read', () => {
		assert.deepEqual(
			kinds(LIQUID, '{% systemBlock %}{{ scenario | json }}{% endsystemBlock %}'),
			[],
		)
		assert.deepEqual(
			kinds(LIQUID, '{% assistantBlock id: mistery %}x{% endassistantBlock %}'),
			['unknown-name:mistery'],
		)
		assert.equal(
			checkTemplateSource(LIQUID, '{% systemBlock %}x{% endsystemBlock %}', SCOPE)[0]!.kind,
			'syntax',
		)
	})
})

describe('shape-mismatch: a typed value treated as a shape it is not', () => {
	const DATE: import('@serene-pub/sdk').VarField = {
		type: 'object',
		fields: {
			year: { type: 'object', fields: { number: { type: 'number' } } },
			month: { type: 'object', optional: true, fields: { number: { type: 'number' } } },
		},
	}
	const DELTA: import('@serene-pub/sdk').VarField = {
		type: 'object',
		fields: { sign: { type: 'number' }, year: { type: 'number' } },
	}
	const S: TemplateScope = {
		anything: 'any',
		names: ['a', 'b'],
		scenario: { type: 'string' },
		count: { type: 'number' },
		flag: { type: 'boolean' },
		currentDate: DATE,
		profile: { type: 'object', fields: { name: { type: 'string' } } },
		tags: { type: 'record', of: { type: 'string' } },
		history: {
			type: 'list',
			of: {
				type: 'object',
				fields: {
					date: { ...DATE, optional: true },
					dateDelta: { ...DELTA, optional: true },
					content: { type: 'string' },
				},
			},
		},
	}
	const OPTS = {
		helpers: ['formatDate', 'formatDateDelta', 'pad', 'jsonValue'],
		liquid: { filters: ['formatDate', 'formatDateDelta', 'pad', 'jsonValue'] },
		variableLayout: true,
	}
	const shape = (engine: string, src: string, scope = S) =>
		checkTemplateSource(engine, src, scope, OPTS).filter((f) => f.kind === 'shape-mismatch')

	test('an object, list or record printed bare says what it writes and what to write instead', () => {
		const [o] = shape(HBS, '{{{profile}}}')
		assert.equal(o!.severity, 'warning')
		assert.equal(
			o!.message,
			"'profile' is an object, so printing it writes [object Object]. Print one of its fields, loop over it, or pass it to a helper (formatDate for a date).",
		)
		assert.match(shape(HBS, '{{history}}')[0]!.message, /^'history' is a list/)
		assert.match(shape(HBS, '{{tags}}')[0]!.message, /^'tags' is a record/)
		assert.match(shape(LIQUID, '{{ profile }}')[0]!.message, /^'profile' is an object/)
		assert.match(shape(LIQUID, '{{ history }}')[0]!.message, /^'history' is a list/)
		assert.match(shape(LIQUID, '{{ tags }}')[0]!.message, /^'tags' is a record/)
	})

	test('a bare path to a text, number or boolean field is fine; so is a field reached through a path', () => {
		for (const src of ['{{scenario}}', '{{count}}', '{{flag}}', '{{profile.name}}', '{{currentDate.year.number}}'])
			assert.deepEqual(shape(HBS, src), [], src)
		for (const src of ['{{ scenario }}', '{{ profile.name }}', '{{ history.size }}', '{{ history[0].content }}'])
			assert.deepEqual(shape(LIQUID, src), [], src)
	})

	test('a value with a helper or a filter is not printed bare', () => {
		assert.deepEqual(shape(HBS, '{{{jsonValue profile indent=0}}}'), [])
		assert.deepEqual(shape(LIQUID, '{{ profile | jsonValue }}'), [])
	})

	test('each over a string, number, boolean or fixed-field object warns; lists and records do not', () => {
		for (const x of ['scenario', 'count', 'flag', 'profile'])
			assert.equal(shape(HBS, `{{#each ${x}}}-{{/each}}`)[0]?.path, x, x)
		for (const x of ['scenario', 'count', 'flag', 'profile'])
			assert.equal(shape(LIQUID, `{% for i in ${x} %}-{% endfor %}`)[0]?.path, x, x)
		assert.deepEqual(shape(HBS, '{{#each history}}{{content}}{{/each}}{{#each tags}}{{this}}{{/each}}'), [])
		assert.deepEqual(shape(LIQUID, '{% for h in history %}{{ h.content }}{% endfor %}{% for t in tags %}x{% endfor %}'), [])
		assert.match(shape(HBS, '{{#each profile}}x{{/each}}')[0]!.message, /fixed fields/)
	})

	test("@key inside an each over a list warns once per use; over a record it does not", () => {
		const f = shape(HBS, '{{#each history}}{{{jsonValue @key indent=0}}}:{{@key}}{{/each}}')
		assert.equal(f.length, 2)
		assert.equal(
			f[0]!.message,
			"A list's entries have positions, not keys, so '@key' is the position. A layout written for a keyed value reads like this; read the entry's own fields instead.",
		)
		assert.deepEqual(shape(HBS, '{{#each tags}}{{@key}}{{/each}}'), [])
		assert.deepEqual(shape(HBS, '{{#each anything}}{{@key}}{{/each}}'), [])
		assert.deepEqual(shape(HBS, '{{@key}}'), [])
		// the else branch is not inside the loop
		assert.deepEqual(shape(HBS, '{{#each history}}x{{else}}{{@key}}{{/each}}'), [])
		// the nearest each decides
		assert.deepEqual(shape(HBS, '{{#each history}}{{#each ../tags}}{{@key}}{{/each}}{{/each}}'), [])
	})

	test('the old keyed History layout is flagged; the shipped-style layouts are clean', () => {
		const old = shape(
			HBS,
			'{{#each history}}{{{jsonValue @key indent=0}}}:{{{jsonValue this indent=0}}}{{/each}}',
		)
		assert.equal(old.length, 1)
		assert.match(old[0]!.message, /'@key' is the position/)
		for (const src of [
			'{{#each history}}{{{formatDate date}}} {{{jsonValue content indent=0}}}{{/each}}',
			'{{{pad currentDate.month.number 2}}}',
			'{{{formatDate currentDate}}}',
			'{{#each history}}{{{formatDateDelta dateDelta}}}{{/each}}',
			'{{#each history}}{{{jsonValue content indent=0}}}{{/each}}',
		])
			assert.deepEqual(shape(HBS, src), [], src)
		for (const src of [
			'{% for h in history %}{{ h.date | formatDate }}{% endfor %}{{ currentDate | formatDate }}',
			'{{ currentDate.month.number | pad: 2 }}',
		])
			assert.deepEqual(shape(LIQUID, src), [], src)
	})

	test('formatDate and formatDateDelta given the wrong field warn; the right one and unchecked ones do not', () => {
		const wrong = shape(HBS, '{{{formatDate scenario}}}{{{formatDateDelta currentDate}}}')
		assert.deepEqual(
			wrong.map((f) => f.path),
			['scenario', 'currentDate'],
		)
		assert.match(wrong[0]!.message, /^'scenario' is a string, not a date, so formatDate cannot format it\./)
		assert.match(wrong[1]!.message, /not a date delta/)
		assert.equal(shape(HBS, '{{#each history}}{{formatDate dateDelta}}{{/each}}').length, 1)
		assert.equal(shape(HBS, '{{#each history}}{{formatDate content}}{{/each}}').length, 1)
		// a subexpression is a call too
		assert.equal(shape(HBS, '{{pad (formatDate profile) 2}}').length, 1)
		assert.deepEqual(shape(HBS, '{{formatDate anything}}{{formatDate anything.x}}{{formatDate names}}'), [])
		assert.deepEqual(shape(HBS, '{{formatDate (pad 1 2)}}'), [])
		assert.equal(shape(LIQUID, '{{ scenario | formatDate }}')[0]?.path, 'scenario')
		assert.equal(shape(LIQUID, '{% for h in history %}{{ h.dateDelta | formatDate }}{% endfor %}').length, 0)
		assert.equal(shape(LIQUID, '{{ currentDate | formatDateDelta }}').length, 1)
		assert.deepEqual(shape(LIQUID, '{{ anything | formatDate }}{{ anything.x | formatDate }}'), [])
	})

	test('a plugin-declared date shape is recognised structurally', () => {
		const scope: TemplateScope = { when: DATE, gap: DELTA }
		assert.deepEqual(shape(HBS, '{{formatDate when}}{{formatDateDelta gap}}', scope), [])
		assert.equal(shape(HBS, '{{formatDate gap}}{{formatDateDelta when}}', scope).length, 2)
	})

	test('nothing fires for unchecked scopes', () => {
		const scope: TemplateScope = { a: 'any', b: ['x', 'y'] }
		for (const src of ['{{a}}', '{{b}}', '{{#each a}}{{@key}}{{/each}}', '{{formatDate a}}', '{{b.x}}'])
			assert.deepEqual(shape(HBS, src, scope), [], src)
		for (const src of ['{{ a }}', '{{ b }}', '{% for i in a %}{{ i }}{% endfor %}', '{{ a | formatDate }}'])
			assert.deepEqual(shape(LIQUID, src, scope), [], src)
	})

	test('a Liquid loop variable or assign is never judged against the scope', () => {
		assert.deepEqual(shape(LIQUID, '{% for history in names %}{{ history }}{% endfor %}', S), [])
		assert.deepEqual(shape(LIQUID, '{% assign history = "x" %}{{ history }}', S), [])
	})

	test('a source that is not a variable layout reports no shape-mismatch', () => {
		const { variableLayout: _layout, ...asContextTemplate } = OPTS
		for (const [engine, src] of [
			[HBS, '{{{profile}}}{{#each count}}{{/each}}{{formatDate scenario}}{{#each history}}{{@key}}{{/each}}'],
			[LIQUID, '{{ profile }}{{ history }}{{ scenario | formatDate }}{% for n in count %}{% endfor %}'],
		] as const)
			assert.deepEqual(
				checkTemplateSource(engine, src, S, asContextTemplate).filter(
					(f) => f.kind === 'shape-mismatch',
				),
				[],
			)
	})

	test('it is a warning only: nothing here is an error, with or without untyped sources', () => {
		const src = '{{profile}}{{#each count}}{{/each}}{{formatDate scenario}}{{#each history}}{{@key}}{{/each}}'
		const all = checkTemplateSource(HBS, src, S, OPTS)
		assert.ok(all.length >= 4)
		assert.ok(all.every((f) => f.severity === 'warning'))
		const untyped = checkTemplateSource(HBS, src, S, { ...OPTS, untyped: ['somebody'] })
		assert.ok(untyped.every((f) => f.severity === 'warning'))
	})
})
