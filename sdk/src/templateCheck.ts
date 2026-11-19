/**
 * The one template checker: does this Handlebars or
 * Liquid source parse, and does every name it reads exist in the scope it will
 * be rendered against?
 *
 * ## Why a separate entry point
 *
 * `@serene-pub/sdk/template-check`, not the barrel. The checker parses with
 * the real engines — `handlebars` and `liquidjs`, parse only — and the
 * barrel is what every node author and plugin bundle imports; it has no
 * dependencies and stays that way. A host (the editor lint, a save, a
 * packager) imports this on purpose. Nothing here renders: the host keeps its
 * own engines with its own helpers, and hands this module their NAMES.
 *
 * ## What it reports, and what it leaves alone
 *
 * - **syntax** — the engine's own words and position. Always an error: a
 *   template that does not parse breaks every pipeline that selects it.
 * - **unknown-name** — a root the scope does not have. Renders as nothing.
 * - **unknown-path** — a field the declared type positively contradicts
 *   (`characters.nmae`, a field read straight off a list).
 * - **unknown-helper** — a Handlebars helper nobody registered.
 * - **layout-argument** — a `layout` call that does not name a variable in
 *   scope that a variable layout writes out, and a layout reference in quotes.
 * - **unknown-layout** — a layout reference that is malformed, or that the
 *   variable does not offer (checked only when the host supplies offers).
 *
 * Conservative by construction: an `'any'` root, a record's author-chosen
 * key, a dynamic lookup (`lookup`, `a[k]`) and a subexpression's result are
 * unchecked, never guessed. Loop items, `{% assign %}`/`{% capture %}`
 * locals, `@data` and `forloop` are never scope names.
 *
 * **Untyped sources.** When `templateScopeReport().untyped` is non-empty some
 * producer supplies keys nobody declared, so a name missing from the scope may
 * still arrive: name and path findings are then WARNINGS, never errors, and
 * say which producer might supply them.
 * @experimental
 */

import Handlebars from 'handlebars'
import {
	ForTag,
	Hash,
	Liquid,
	Output,
	Tag,
	TokenKind,
	Value,
	analyzeSync,
	toValueSync,
} from 'liquidjs'
import type { Context, Emitter, TagToken, Template, TopLevelToken } from 'liquidjs'
import { handlebars as handlebarsEngine, liquid as liquidEngine } from './engines.js'
import {
	asVarField,
	enterHandlebarsBlock,
	nearestName,
	resolveHandlebarsPath,
	rootHandlebarsReach,
	typeOfHandlebarsPath,
	type HandlebarsPath,
	type HandlebarsPathResolution,
	type HandlebarsReach,
} from './handlebarsReach.js'
import { resolvePath } from './template.js'
import {
	FORMAT_DATE_DELTA_HELPER,
	FORMAT_DATE_HELPER,
	VARIABLE_LAYOUT_HELPER,
	parseVariableLayoutReference,
} from './variableLayouts.js'
import type {
	PathResolution,
	TemplateCheckOptions,
	TemplateFinding,
	TemplateSourceCheck,
	TemplateScope,
	VarDecl,
	VarField,
} from './template.js'

export type {
	TemplateCheckOptions,
	TemplateFinding,
	TemplateFindingKind,
	TemplateSourceCheck,
} from './template.js'

/**
 * Helpers Handlebars itself registers. A host's own (`json`, `isSet`, …) are
 * an input — {@link TemplateCheckOptions.helpers} — never hard-coded here.
 * @experimental
 */
export const HANDLEBARS_BUILTIN_HELPERS: readonly string[] = [
	'if',
	'unless',
	'each',
	'with',
	'lookup',
	'log',
	'blockHelperMissing',
	'helperMissing',
]

/** Whether {@link checkTemplateSource} can say anything about this engine. @experimental */
export const canCheckTemplateEngine = (engine: string): boolean =>
	engine === handlebarsEngine.id || engine === liquidEngine.id

/**
 * Check `src` in `engine` against `scope`. The findings only — see
 * {@link checkTemplateSourceReport} for whether anything was checked at all.
 * @experimental
 */
export function checkTemplateSource(
	engine: string,
	src: string,
	scope: TemplateScope,
	options: TemplateCheckOptions = {},
): TemplateFinding[] {
	return checkTemplateSourceReport(engine, src, scope, options).findings
}

/**
 * Check `src` in `engine` against `scope`, and say whether it was checked.
 *
 * A syntax finding short-circuits: nothing useful can be said about the names
 * in a template that does not parse, and saying it anyway buries the one
 * message that matters. Each finding is reported once per place it appears.
 * @experimental
 */
export function checkTemplateSourceReport(
	engine: string,
	src: string,
	scope: TemplateScope,
	options: TemplateCheckOptions = {},
): TemplateSourceCheck {
	if (!canCheckTemplateEngine(engine)) return { checked: false, findings: [] }
	const lines = lineStarts(src)
	const isHandlebars = engine === handlebarsEngine.id

	let parsed: unknown
	try {
		parsed = isHandlebars ? Handlebars.parse(src) : liquidFor(options).parse(src)
	} catch (err) {
		return { checked: true, findings: [syntaxFinding(err, lines)] }
	}

	const sink = new FindingSink(
		scope,
		options.untyped ?? [],
		lines,
		isHandlebars ? 'handlebars' : 'liquid',
		options.variableLayoutOffers,
		options.variableLayout === true,
	)
	try {
		if (isHandlebars) walkHandlebars(parsed as HbsProgram, scope, helperSet(options), sink)
		else walkLiquid(parsed as Template[], src, scope, sink)
	} catch {
		// The source parsed a moment ago, so this is the analyser failing on
		// something it did not expect rather than the template being wrong.
		// Reporting nothing is right; claiming it was checked is not.
		return { checked: false, findings: [] }
	}
	return { checked: true, findings: sink.findings }
}

// ── Positions ───────────────────────────────────────────────────────────────

function lineStarts(src: string): number[] {
	const out = [0]
	for (let i = 0; i < src.length; i++) if (src[i] === '\n') out.push(i + 1)
	return out
}

/** 1-based line, 1-based column → 0-based offset. */
const offsetOf = (lines: number[], line: number, column: number) =>
	(lines[line - 1] ?? 0) + column - 1

/** 0-based offset → 1-based line and column. */
function positionAtOffset(lines: number[], offset: number) {
	let line = 1
	for (let i = 0; i < lines.length; i++) {
		if (lines[i]! <= offset) line = i + 1
		else break
	}
	return { line, column: offset - lines[line - 1]! + 1 }
}

/**
 * Read a line and column off whatever the engine threw — the engine's own
 * report, never a guess. Handlebars sets `lineNumber` when a block does not
 * match its closer and otherwise states the line in its message; LiquidJS puts
 * the position on the token it failed at. None is guaranteed.
 */
function positionOf(err: unknown): { line?: number; column?: number } {
	const e = err as {
		lineNumber?: unknown
		column?: unknown
		message?: unknown
		token?: { getPosition?: () => [number, number] }
	}
	if (typeof e?.lineNumber === 'number')
		return { line: e.lineNumber, column: (typeof e.column === 'number' ? e.column : 0) + 1 }
	const stated = /^Parse error on line (\d+)/.exec(String(e?.message ?? ''))
	if (stated) return { line: Number(stated[1]) }
	if (e?.token && typeof e.token.getPosition === 'function') {
		const [line, column] = e.token.getPosition()
		if (typeof line === 'number') return { line, column }
	}
	return {}
}

function syntaxFinding(err: unknown, lines: number[]): TemplateFinding {
	const at = positionOf(err)
	const message = String((err as { message?: unknown })?.message ?? err)
	return {
		kind: 'syntax',
		severity: 'error',
		message,
		fix: at.line
			? `fix line ${at.line} so the template parses — the engine names the construct it stopped at`
			: 'fix the template so it parses — the engine names the construct it stopped at',
		...at,
		...(at.line ? { start: offsetOf(lines, at.line, at.column ?? 1) } : {}),
	}
}

// ── Findings ────────────────────────────────────────────────────────────────

interface Span {
	start: number
	end: number
}

/** Where a finding points: 1-based line and column, 0-based offsets. */
interface At extends Span {
	line: number
	column: number
}

const LAYOUT_EXAMPLE = 'core/json@1'

/** The sentences a `layout` call is refused with, by engine. */
const LAYOUT_WORDS = {
	handlebars: {
		shape: 'layout takes a variable in scope and a quoted layout reference: {{{layout characters "core/json@1"}}}.',
		shapeFix: 'write {{{layout characters "core/json@1"}}}',
		reference:
			'layout\'s second argument is a layout reference in quotes, such as "core/json@1" — a path or a subexpression can\'t be checked, or laid out before the template runs.',
		referenceFix: 'write the layout reference in quotes: "core/json@1"',
		plain: (key: string) => `{{{${key}}}}`,
	},
	liquid: {
		shape: 'layout comes straight after the variable\'s name: {{ characters | layout: "core/json@1" }}.',
		shapeFix: 'write {{ characters | layout: "core/json@1" }}',
		reference:
			'layout takes exactly one argument, a layout reference in quotes, such as "core/json@1" — a path or a keyword argument can\'t be checked, or laid out before the template runs.',
		referenceFix: 'write the layout reference in quotes: layout: "core/json@1"',
		plain: (key: string) => `{{ ${key} }}`,
	},
} as const

/** The variable whose layout writes this declaration out, when one does. */
const laidOutByOf = (decl: VarDecl | undefined): string | undefined =>
	decl && decl !== 'any' && !Array.isArray(decl) && typeof decl.laidOutBy === 'string'
		? decl.laidOutBy
		: undefined

/** A date value, by shape: an object whose `year` is an object carrying a numeric `number`. */
const isDateShape = (f: VarField) => {
	const year = f.fields?.year
	return f.type === 'object' && year?.type === 'object' && year.fields?.number?.type === 'number'
}

/** A date delta, by shape: an object with a `sign`. */
const isDateDeltaShape = (f: VarField) => f.type === 'object' && !!f.fields?.sign

/** What the date helper and filter each take, by name. */
const DATE_SHAPES: Record<string, { is: (f: VarField) => boolean; what: string; example: string }> = {
	[FORMAT_DATE_HELPER]: {
		is: isDateShape,
		what: 'a date',
		example: "a row's date or currentDate",
	},
	[FORMAT_DATE_DELTA_HELPER]: {
		is: isDateDeltaShape,
		what: 'a date delta',
		example: "a row's dateDelta",
	},
}

const withArticle = (f: VarField) => (f.type === 'object' ? 'an object' : `a ${f.type}`)

class FindingSink {
	readonly findings: TemplateFinding[] = []
	private readonly seen = new Set<string>()

	constructor(
		private readonly scope: TemplateScope,
		private readonly untyped: readonly string[],
		readonly lines: number[],
		private readonly engine: 'handlebars' | 'liquid' = 'handlebars',
		private readonly offers?: TemplateCheckOptions['variableLayoutOffers'],
		private readonly variableLayout = false,
	) {}

	private get nameSeverity(): TemplateFinding['severity'] {
		return this.untyped.length ? 'warning' : 'error'
	}

	/** The sentence an untyped source earns a warning, or nothing. */
	private get untypedNote(): string {
		if (!this.untyped.length) return ''
		const who = this.untyped.join(', ')
		return ` It may still come from ${who}, which ${this.untyped.length === 1 ? 'declares' : 'declare'} no types.`
	}

	private push(f: TemplateFinding) {
		const key = `${f.kind}:${f.path ?? f.name}:${f.start}`
		if (this.seen.has(key)) return
		this.seen.add(key)
		this.findings.push(f)
	}

	private where(line: number, column: number, length: number, tag?: Span) {
		const start = offsetOf(this.lines, line, column)
		return { line, column, start, end: start + length, ...(tag ? { tag } : {}) }
	}

	unknownRoot(
		root: string,
		path: string,
		available: string[],
		line: number,
		column: number,
		tag?: Span,
	) {
		const suggestion = nearestName(root, available)
		this.push({
			kind: 'unknown-name',
			severity: this.nameSeverity,
			name: root,
			path,
			message:
				`"${root}" isn't a recognized field at this scope, so it renders as nothing.` +
				(suggestion ? ` Did you mean "${suggestion}"?` : '') +
				this.untypedNote,
			fix: suggestion
				? `use "${suggestion}"`
				: available.length
					? `available here: ${available.join(', ')}`
					: 'nothing is declared here — check the node this template belongs to',
			available,
			...(suggestion ? { suggestion } : {}),
			...this.where(line, column, path.length, tag),
		})
	}

	badPath(
		r: PathResolution,
		root: string,
		path: string,
		line: number,
		column: number,
		tag?: Span,
	) {
		const suggestion = r.at && r.available?.length ? nearestName(r.at, r.available) : undefined
		this.push({
			kind: 'unknown-path',
			severity: this.nameSeverity,
			name: root,
			path,
			message:
				// A sentence, so the did-you-mean after it reads as one too.
				(r.message ?? 'that path does not exist.').replace(/([^.?!])$/, '$1.') +
				(suggestion ? ` Did you mean "${suggestion}"?` : '') +
				this.untypedNote,
			fix: suggestion
				? `use "${suggestion}"`
				: r.available?.length
					? `'${r.at}' is not one of: ${r.available.join(', ')}`
					: 'check the shape this template declares — the path does not exist on it',
			...(r.available ? { available: r.available } : {}),
			...(suggestion ? { suggestion } : {}),
			...this.where(line, column, path.length, tag),
		})
	}

	unknownHelper(
		name: string,
		known: readonly string[],
		line: number,
		column: number,
		tag?: Span,
	) {
		const suggestion = nearestName(name, known)
		this.push({
			kind: 'unknown-helper',
			severity: 'error',
			name,
			message:
				`"${name}" isn't a recognized helper.` +
				(suggestion ? ` Did you mean "${suggestion}"?` : ''),
			fix: suggestion ? `use "${suggestion}"` : `helpers here: ${known.join(', ')}`,
			available: [...known],
			...(suggestion ? { suggestion } : {}),
			...this.where(line, column, name.length, tag),
		})
	}

	/** A typed value treated as a shape it is not. Always a warning: the engines render it anyway. */
	shapeMismatch(path: string, message: string, fix: string, at: At, tag?: Span) {
		// Only a variable layout is read against its variable's declared shapes.
		if (!this.variableLayout) return
		this.push({
			kind: 'shape-mismatch',
			severity: 'warning',
			name: path,
			path,
			message,
			fix,
			...at,
			...(tag ? { tag } : {}),
		})
	}

	/** A value written bare whose declared type is not text. */
	printedBare(field: VarField, path: string, at: At, tag?: Span) {
		if (field.type !== 'object' && field.type !== 'list' && field.type !== 'record') return
		const [what, fix] =
			field.type === 'object'
				? [
						'an object, so printing it writes [object Object]',
						'print one of its fields, loop over it, or pass it to a helper (formatDate for a date)',
					]
				: field.type === 'list'
					? [
							'a list, so printing it writes its entries run together, not their fields',
							'loop over it, print one of its entries, or pass it to a helper',
						]
					: [
							'a record, so printing it writes [object Object]',
							'loop over it, print one of its entries, or pass it to a helper',
						]
		const sentence = fix[0]!.toUpperCase() + fix.slice(1)
		this.shapeMismatch(path, `'${path}' is ${what}. ${sentence}.`, fix, at, tag)
	}

	/** A loop over a value that is not a list. */
	loopOver(field: VarField, path: string, at: At, tag?: Span) {
		if (field.type === 'list' || field.type === 'record') return
		const message =
			field.type === 'object'
				? `'${path}' is an object with fixed fields, not a list, so looping over it walks its field names and values, not entries. Print its fields by name, or loop over a list.`
				: `'${path}' is ${withArticle(field)}, not a list, so looping over it does not visit entries. Loop over a list, or print it directly.`
		this.shapeMismatch(path, message, 'loop over a list, or print the value directly', at, tag)
	}

	/** `@key` where the loop is over a list. */
	listKey(at: At, tag?: Span) {
		this.shapeMismatch(
			'@key',
			"A list's entries have positions, not keys, so '@key' is the position. A layout written for a keyed value reads like this; read the entry's own fields instead.",
			"read the entry's own fields instead of '@key'",
			at,
			tag,
		)
	}

	/** A date helper or filter given a typed value that is not the shape it takes. */
	dateInput(helper: string, field: VarField, path: string, at: At, tag?: Span) {
		const shape = DATE_SHAPES[helper]
		if (!shape || shape.is(field)) return
		this.shapeMismatch(
			path,
			`'${path}' is ${withArticle(field)}, not ${shape.what}, so ${helper} cannot format it. Pass ${shape.what} (${shape.example}).`,
			`pass ${shape.what} to ${helper}`,
			at,
			tag,
		)
	}

	/** Report whatever a resolution says is wrong. */
	resolution(
		r: HandlebarsPathResolution,
		path: string,
		line: number,
		column: number,
		tag?: Span,
	) {
		if (r.kind === 'unknown-root')
			this.unknownRoot(r.root, path, r.available, line, column, tag)
		else if (r.kind === 'resolved' && !r.resolution.ok)
			this.badPath(r.resolution, r.label, path, line, column, tag)
	}

	get scopeNames() {
		return Object.keys(this.scope)
	}

	/** A `layout` call written wrongly: which argument, and the sentence that says how. */
	layoutArgument(kind: 'shape' | 'reference', at: At, tag?: Span) {
		const words = LAYOUT_WORDS[this.engine]
		this.push({
			kind: 'layout-argument',
			severity: 'error',
			name: VARIABLE_LAYOUT_HELPER,
			message: kind === 'shape' ? words.shape : words.reference,
			fix: kind === 'shape' ? words.shapeFix : words.referenceFix,
			...at,
			...(tag ? { tag } : {}),
		})
	}

	/**
	 * Judge a well-formed `layout` call: the key, then the reference. One
	 * judgement for both engines. `keyReported` is true when the ordinary walk
	 * already says the key is missing (an unknown name), so it is not said twice.
	 */
	layoutCall(
		key: string,
		keyAt: At,
		reference: string,
		referenceAt: At,
		keyReported: boolean,
		tag?: Span,
	) {
		const laidBy = laidOutByOf(this.scope[key])
		if (laidBy === undefined) {
			if (keyReported) return
			const laidKeys = Object.keys(this.scope).filter((k) => laidOutByOf(this.scope[k]))
			const suggestion = nearestName(key, laidKeys)
			this.push({
				kind: 'layout-argument',
				severity: 'error',
				name: key,
				path: key,
				message:
					`"${key}" is not written out by a variable layout, so it has no layout to name. ` +
					`Write ${LAYOUT_WORDS[this.engine].plain(key)}.` +
					(suggestion ? ` Did you mean "${suggestion}"?` : ''),
				fix: suggestion
					? `use "${suggestion}"`
					: laidKeys.length
						? `variables with layouts here: ${laidKeys.join(', ')}`
						: 'no variable here has layouts — drop the layout call',
				available: laidKeys,
				...(suggestion ? { suggestion } : {}),
				...keyAt,
				...(tag ? { tag } : {}),
			})
			return
		}
		const refs = (this.offers?.[laidBy] ?? []).map((o) => o.reference)
		const base = { name: reference, path: reference, ...referenceAt, ...(tag ? { tag } : {}) }
		if (!parseVariableLayoutReference(reference)) {
			const suggestion = this.offers ? nearestName(reference, refs) : undefined
			this.push({
				kind: 'unknown-layout',
				severity: 'error',
				message:
					`"${reference}" isn't a layout reference — write <owner>/<slug>@<major>, such as "${LAYOUT_EXAMPLE}".` +
					(suggestion ? ` Did you mean "${suggestion}"?` : ''),
				fix: suggestion
					? `use "${suggestion}"`
					: `write <owner>/<slug>@<major>, such as "${refs[0] ?? LAYOUT_EXAMPLE}"`,
				...(this.offers ? { available: refs } : {}),
				...(suggestion ? { suggestion } : {}),
				...base,
			})
		} else if (this.offers) {
			if (refs.includes(reference)) return
			const suggestion = nearestName(reference, refs)
			this.push({
				kind: 'unknown-layout',
				severity: 'error',
				message:
					`"${reference}" isn't a layout of ${key}.` +
					(suggestion ? ` Did you mean "${suggestion}"?` : ''),
				fix: suggestion
					? `use "${suggestion}"`
					: refs.length
						? `layouts here: ${refs.join(', ')}`
						: `${key} offers no layouts here`,
				available: refs,
				...(suggestion ? { suggestion } : {}),
				...base,
			})
		}
		// No offers (the packager, or any check with no host in view): a
		// well-formed reference passes silently. The host always supplies
		// offers at save, select and in the editor, so a warning here would
		// fire on every reference a plugin writes and say nothing new.
	}
}

// ── Handlebars ──────────────────────────────────────────────────────────────

/** The slice of Handlebars' AST this reads. */
interface HbsLoc {
	start: { line: number; column: number }
	end: { line: number; column: number }
}
interface HbsNode {
	type: string
	loc?: HbsLoc
}
interface HbsPath extends HbsNode {
	type: 'PathExpression'
	data: boolean
	depth: number
	parts: string[]
	original: string
}
interface HbsCall extends HbsNode {
	path: HbsNode
	params?: HbsNode[]
	hash?: { pairs?: { value: HbsNode; loc?: HbsLoc }[] }
}
interface HbsString extends HbsNode {
	type: 'StringLiteral'
	value: string
}
interface HbsBlock extends HbsCall {
	program?: HbsProgram
	inverse?: HbsProgram
}
interface HbsProgram extends HbsNode {
	body?: HbsNode[]
	blockParams?: string[]
}

function helperSet(options: TemplateCheckOptions): Set<string> {
	return new Set([...HANDLEBARS_BUILTIN_HELPERS, ...(options.helpers ?? [])])
}

const isPath = (n: HbsNode | undefined): n is HbsPath => n?.type === 'PathExpression'

/** `this.x`, `./x` — Handlebars' own `scopedId` test. */
const scopedOf = (p: HbsPath) => /^\.|this\b/.test(p.original)

const readPath = (p: HbsPath): HandlebarsPath => ({
	depth: p.depth ?? 0,
	scoped: scopedOf(p),
	data: !!p.data,
	parts: p.parts ?? [],
})

/** A one-segment, unclimbed, unscoped name — what a helper call is spelled with. */
const simpleName = (p: HbsNode | undefined): string | undefined =>
	isPath(p) && !p.data && !p.depth && p.parts?.length === 1 && !scopedOf(p)
		? p.parts[0]
		: undefined

function walkHandlebars(
	ast: HbsProgram,
	scope: TemplateScope,
	helpers: Set<string>,
	sink: FindingSink,
	layoutCalls?: VariableLayoutCall[],
) {
	const knownHelpers = [...helpers].sort()
	const lines = sink.lines
	const spanOf = (loc: HbsLoc | undefined): Span | undefined =>
		loc
			? {
					start: offsetOf(lines, loc.start.line, loc.start.column + 1),
					end: offsetOf(lines, loc.end.line, loc.end.column + 1),
				}
			: undefined

	const atOf = (loc: HbsLoc | undefined): At => {
		const s = spanOf(loc)
		return {
			line: loc?.start.line ?? 1,
			column: (loc?.start.column ?? 0) + 1,
			start: s?.start ?? 0,
			end: s?.end ?? 0,
		}
	}

	/** The nearest `each` is over a declared list: `@key` there is a position. */
	let eachOverList = false

	const ref = (node: HbsNode | undefined, reach: HandlebarsReach, tag: Span | undefined) => {
		if (!node) return
		if (node.type === 'SubExpression') return call(node as HbsCall, reach, tag)
		if (!isPath(node)) return
		const path = readPath(node)
		if (path.data && eachOverList && !path.depth && path.parts.join('.') === 'key')
			sink.listKey(atOf(node.loc), tag)
		if (path.data || !path.parts.length) return
		const r = resolveHandlebarsPath(path, reach, scope)
		const written = node.original || path.parts.join('.')
		sink.resolution(
			r,
			written,
			node.loc?.start.line ?? 1,
			(node.loc?.start.column ?? 0) + 1,
			tag,
		)
	}

	const args = (node: HbsCall, reach: HandlebarsReach, tag: Span | undefined) => {
		for (const p of node.params ?? []) ref(p, reach, tag)
		for (const pair of node.hash?.pairs ?? []) ref(pair.value, reach, tag)
	}

	/** `{{{layout characters "core/json@1"}}}` — in a mustache, a subexpression or (wrongly) a block. */
	const layoutCall = (
		node: HbsCall,
		reach: HandlebarsReach,
		tag: Span | undefined,
		block: boolean,
	) => {
		const params = node.params ?? []
		const pairs = node.hash?.pairs ?? []
		const [first, second] = params
		const key = simpleName(first)
		let bad: At | undefined
		let which: 'shape' | 'reference' = 'shape'
		if (block || params.length !== 2 || pairs.length)
			bad = atOf(pairs.length && params.length === 2 ? pairs[0]!.loc : node.path.loc)
		else if (key === undefined) bad = atOf(first!.loc)
		else if (second!.type !== 'StringLiteral') {
			bad = atOf(second!.loc)
			which = 'reference'
		}
		if (bad) {
			sink.layoutArgument(which, bad, tag)
			args(node, reach, tag)
			return
		}
		const reference = (second as HbsString).value
		ref(first, reach, tag)
		layoutCalls?.push({ key: key!, reference })
		const r = resolveHandlebarsPath(readPath(first as HbsPath), reach, scope)
		const quote = atOf(second!.loc)
		sink.layoutCall(
			key!,
			atOf(first!.loc),
			reference,
			{
				...positionAtOffset(lines, quote.start + 1),
				start: quote.start + 1,
				end: quote.start + 1 + reference.length,
			},
			r.kind === 'unknown-root',
			tag,
		)
	}

	/** A helper invocation — `(eq a b)`, `{{pad x 2}}`: the name is a helper, the rest are values. */
	const call = (node: HbsCall, reach: HandlebarsReach, tag: Span | undefined) => {
		const name = simpleName(node.path)
		if (name === VARIABLE_LAYOUT_HELPER) return layoutCall(node, reach, tag, false)
		if (name !== undefined && !helpers.has(name))
			sink.unknownHelper(
				name,
				knownHelpers,
				node.path.loc?.start.line ?? 1,
				(node.path.loc?.start.column ?? 0) + 1,
				tag,
			)
		else if (name === undefined) ref(node.path, reach, tag)
		args(node, reach, tag)
		const first = node.params?.[0]
		if (name !== undefined && name in DATE_SHAPES && isPath(first)) {
			const field = asVarField(typeOfHandlebarsPath(readPath(first), reach, scope))
			if (field) sink.dateInput(name, field, first.original, atOf(first.loc), tag)
		}
	}

	const program = (p: HbsProgram | undefined, reach: HandlebarsReach) => {
		for (const stmt of p?.body ?? []) statement(stmt, reach)
	}

	const statement = (node: HbsNode, reach: HandlebarsReach) => {
		const tag = spanOf(node.loc)
		switch (node.type) {
			case 'MustacheStatement': {
				const m = node as HbsCall
				if (simpleName(m.path) === VARIABLE_LAYOUT_HELPER)
					return layoutCall(m, reach, tag, false)
				if (m.params?.length || m.hash?.pairs?.length) return call(m, reach, tag)
				// `{{log}}`-style: a bare name that IS a helper is a call, not a read.
				const name = simpleName(m.path)
				if (name !== undefined && helpers.has(name)) return
				ref(m.path, reach, tag)
				if (isPath(m.path)) {
					const field = asVarField(typeOfHandlebarsPath(readPath(m.path), reach, scope))
					if (field) sink.printedBare(field, m.path.original, atOf(m.path.loc), tag)
				}
				return
			}
			case 'BlockStatement': {
				const b = node as HbsBlock
				// `{{#foo}}` is always an invocation, never a variable.
				const name = simpleName(b.path)
				if (name === VARIABLE_LAYOUT_HELPER) layoutCall(b, reach, tag, true)
				else {
					if (name !== undefined && !helpers.has(name))
						sink.unknownHelper(
							name,
							knownHelpers,
							b.path.loc?.start.line ?? 1,
							(b.path.loc?.start.column ?? 0) + 1,
							tag,
						)
					args(b, reach, tag)
				}
				const helper = name ?? ''
				const first = b.params?.[0]
				const target: VarDecl | undefined =
					(helper === 'each' || helper === 'with') && isPath(first)
						? typeOfHandlebarsPath(readPath(first), reach, scope)
						: undefined
				if (helper === 'each' && isPath(first)) {
					const field = asVarField(target)
					if (field) sink.loopOver(field, first.original, atOf(first.loc), tag)
				}
				const outerEachOverList = eachOverList
				if (helper === 'each') eachOverList = asVarField(target)?.type === 'list'
				program(
					b.program,
					enterHandlebarsBlock(reach, helper, target, b.program?.blockParams ?? []),
				)
				eachOverList = outerEachOverList
				// An `{{else}}` runs in the reach the block was opened in: an
				// `each` over nothing, a `with` of nothing — never the element.
				program(
					b.inverse,
					enterHandlebarsBlock(reach, 'if', undefined, b.inverse?.blockParams ?? []),
				)
				return
			}
			case 'PartialStatement':
			case 'PartialBlockStatement': {
				const p = node as HbsBlock
				for (const x of p.params ?? []) ref(x, reach, tag)
				for (const pair of p.hash?.pairs ?? []) ref(pair.value, reach, tag)
				program(p.program, reach)
				return
			}
			default:
				return
		}
	}

	program(ast, rootHandlebarsReach())
}

// ── Liquid ──────────────────────────────────────────────────────────────────

/**
 * The filesystem the checker's Liquid gets: none. It parses; nothing it does
 * should ever read a file, and a re-registered `include` finds no loader.
 */
const NO_FILESYSTEM = {
	exists: async () => false,
	existsSync: () => false,
	readFile: async (): Promise<string> => {
		throw new Error('templates are rows, not files')
	},
	readFileSync: (): string => {
		throw new Error('templates are rows, not files')
	},
	resolve: (): string => {
		throw new Error('templates are rows, not files')
	},
	contains: async () => false,
	containsSync: () => false,
}

type LiquidOptions = NonNullable<TemplateCheckOptions['liquid']>

/** A tag refused at parse time, with the host's sentence. */
function refusedTag(message: string) {
	return class extends Tag {
		constructor(token: TagToken, remainTokens: TopLevelToken[], liquid: Liquid) {
			super(token, remainTokens, liquid)
			throw new Error(message)
		}
		*render() {}
	}
}

/**
 * A `{% name %}…{% endname %}` tag the host registers, parsed the way the
 * host's is: the body up to the closer, `key: value` arguments as a hash. It
 * exposes both to the analyser, so a name inside the body — or in `id: m.id` —
 * is seen.
 */
function blockTag() {
	return class extends Tag {
		private readonly args: Hash
		private readonly body: Template[] = []
		constructor(
			token: TagToken,
			remainTokens: TopLevelToken[],
			liquid: Liquid,
			parser: { parseStream: (t: TopLevelToken[]) => any },
		) {
			super(token, remainTokens, liquid)
			this.args = new Hash(this.tokenizer, liquid.options.keyValueSeparator)
			const body = this.body
			parser
				.parseStream(remainTokens)
				.on('template', (tpl: Template) => body.push(tpl))
				.on(`tag:end${token.name}`, function (this: { stop(): void }) {
					this.stop()
				})
				.on('end', () => {
					throw new Error(`tag ${token.getText()} not closed`)
				})
				.start()
		}
		*render(_ctx: Context, _emitter: Emitter): Generator<unknown, void, unknown> {}
		*children(): Generator<unknown, Template[]> {
			return this.body
		}
		*arguments(): Generator<any> {
			for (const v of Object.values(this.args.hash)) if (v) yield v
		}
	}
}

const liquidCache = new WeakMap<object, Liquid>()
let defaultLiquid: Liquid | undefined

function liquidFor(options: TemplateCheckOptions): Liquid {
	const o = options.liquid
	if (!o) return (defaultLiquid ??= makeLiquid({}))
	let l = liquidCache.get(o)
	if (!l) liquidCache.set(o, (l = makeLiquid(o)))
	return l
}

function makeLiquid(o: LiquidOptions): Liquid {
	const liquid = new Liquid({
		strictFilters: true,
		strictVariables: false,
		ownPropertyOnly: true,
		cache: false,
		root: [],
		partials: [],
		layouts: [],
		relativeReference: false,
		fs: NO_FILESYSTEM,
		...(o.parseLimit ? { parseLimit: o.parseLimit } : {}),
	})
	for (const [name, message] of Object.entries(o.refusedTags ?? {}))
		liquid.registerTag(name, refusedTag(message) as never)
	for (const name of o.blockTags ?? []) liquid.registerTag(name, blockTag() as never)
	// Parse only: a filter need exist, not work.
	for (const name of o.filters ?? []) liquid.registerFilter(name, (v: unknown) => v)
	// `layout` is always known: the checker judges the call itself.
	liquid.registerFilter(VARIABLE_LAYOUT_HELPER, (v: unknown) => v)
	return liquid
}

/** Liquid answers these on a list (and `size` on a string) without a declaration. */
const LIQUID_LIST_INTRINSICS = new Set(['size', 'first', 'last'])

/**
 * Walk Liquid segments against a declaration, one at a time so `first`/`last`
 * step into the element and `size` ends the walk — the three reads Liquid
 * answers on a list that the schema never declares.
 */
function resolveLiquidPath(
	decl: VarDecl | undefined,
	segs: readonly string[],
	base: string,
): PathResolution {
	let cur: VarDecl | undefined = decl
	let label = base
	for (const seg of segs) {
		const field: VarField | undefined =
			cur && cur !== 'any' && !Array.isArray(cur) ? cur : undefined
		if (
			field &&
			LIQUID_LIST_INTRINSICS.has(seg) &&
			(field.type === 'list' || (field.type === 'string' && seg === 'size'))
		) {
			if (seg === 'size') return { ok: true, checked: true, field: { type: 'number' } }
			if (!field.of) return { ok: true, checked: false }
			cur = field.of
			label = `${label}.${seg}`
			continue
		}
		const r = resolvePath(cur, [seg], label)
		if (!r.ok) return r
		if (!r.field) return { ok: true, checked: false }
		cur = r.field
		label = `${label}.${seg}`
	}
	return {
		ok: true,
		checked: true,
		...(cur && cur !== 'any' && !Array.isArray(cur) ? { field: cur } : {}),
	}
}

/** `a.b['c d']` as written at `start` — a span for the finding, not a parse. */
const WRITTEN_PATH = /^[A-Za-z_][\w-]*(?:\s*(?:\.[\w-]+|\[[^\]]*\]))*/

function walkLiquid(templates: Template[], src: string, scope: TemplateScope, sink: FindingSink) {
	// `globals` is Liquid's own answer to "which names come from outside": loop
	// bindings, assigns, captures and `forloop` are already excluded, which is
	// the conservative line. Loop items are therefore unchecked.
	const analysis = analyzeSync(templates, { partials: false })
	const lines = sink.lines
	for (const { value, tag } of liquidValues(templates))
		value.filters.forEach((filter, index) => {
			if (filter.name !== VARIABLE_LAYOUT_HELPER) return
			const call = liquidLayoutCall(value, index, lines)
			if ('bad' in call) return sink.layoutArgument(call.bad, call.at, tag)
			const key = call.key
			sink.layoutCall(
				key,
				call.keyAt,
				call.reference,
				call.referenceAt,
				scope[key] === undefined && key in analysis.globals,
				tag,
			)
		})
	// A global use by where it starts: loop variables and assigns are not in
	// `globals`, so a shape is only judged on a name the scope supplies.
	const typedAt = new Map<number, VarField>()
	for (const [root, uses] of Object.entries(analysis.globals))
		for (const use of uses) {
			const { row, col } = use.location
			const start = offsetOf(lines, row, col)
			const written = WRITTEN_PATH.exec(src.slice(start))?.[0] ?? root
			// A dynamic segment (`a[k]`) ends what can be checked; `k` is
			// reported on its own, as the analyser lists it separately.
			const segs: string[] = []
			let whole = true
			for (const s of use.segments.slice(1)) {
				if (typeof s === 'string' || typeof s === 'number') segs.push(String(s))
				else {
					whole = false
					break
				}
			}
			const decl = scope[root]
			if (decl === undefined) {
				sink.unknownRoot(root, written, sink.scopeNames, row, col)
				continue
			}
			const r = resolveLiquidPath(decl, segs, root)
			if (!r.ok) sink.badPath(r, root, written, row, col)
			else if (whole && r.checked && r.field) typedAt.set(start, r.field)
		}
	liquidShapes(templates, lines, typedAt, sink)
}

/** The written path a Liquid token spans, when it is a plain property access. */
const liquidPathToken = (t: unknown): { begin: number; end: number; text: string } | undefined => {
	const tok = t as { kind?: number; begin: number; end: number; getText(): string } | undefined
	return tok?.kind === TokenKind.PropertyAccess
		? { begin: tok.begin, end: tok.end, text: tok.getText() }
		: undefined
}

/** Shape mismatches in Liquid: an output with no filter, a `for` collection, a date filter's input. */
function liquidShapes(
	templates: Template[],
	lines: number[],
	typedAt: ReadonlyMap<number, VarField>,
	sink: FindingSink,
) {
	const at = (p: { begin: number; end: number }): At => ({
		...positionAtOffset(lines, p.begin),
		start: p.begin,
		end: p.end,
	})
	const typed = (t: unknown) => {
		const p = liquidPathToken(t)
		const field = p && typedAt.get(p.begin)
		return p && field ? { p, field } : undefined
	}
	liquidNodes(templates, (t, tag) => {
		if (t instanceof Output) {
			const postfix = t.value.initial.postfix as unknown[]
			const first = postfix.length === 1 ? typed(postfix[0]) : undefined
			if (!first) return
			const filter = t.value.filters[0]
			if (!filter) sink.printedBare(first.field, first.p.text, at(first.p), tag)
		} else if (t instanceof ForTag) {
			const c = typed(t.collection)
			if (c) sink.loopOver(c.field, c.p.text, at(c.p), tag)
		}
	})
	for (const { value, tag } of liquidValues(templates)) {
		const postfix = value.initial.postfix as unknown[]
		const first = postfix.length === 1 ? typed(postfix[0]) : undefined
		const filter = value.filters[0]
		if (first && filter && filter.name in DATE_SHAPES)
			sink.dateInput(filter.name, first.field, first.p.text, at(first.p), tag)
	}
}

/** A tag or output's `{{ … }}`/`{% … %}` span. */
const tokenSpan = (t: Template): Span | undefined => {
	const token = (t as unknown as { token?: { begin: number; end: number } }).token
	return token ? { start: token.begin, end: token.end } : undefined
}

/**
 * Every filtered value a template writes — `{{ … }}` output and tag arguments
 * such as `{% assign x = … %}` — in source order, nested blocks included. The
 * walk liquidjs's own `analyzeSync` makes: `arguments()`, then `children()`.
 */
function liquidValues(templates: Template[]): { value: Value; tag: Span | undefined }[] {
	const out: { value: Value; tag: Span | undefined }[] = []
	liquidNodes(templates, (t, tag) => {
		const impl = t as unknown as { arguments?: () => Iterable<unknown> }
		if (impl.arguments)
			for (const arg of impl.arguments()) if (arg instanceof Value) out.push({ value: arg, tag })
	})
	return out
}

/** Every node of a parsed template, children after their parent, in source order. */
function liquidNodes(templates: Template[], visit: (t: Template, tag: Span | undefined) => void) {
	const walk = (t: Template) => {
		visit(t, tokenSpan(t))
		const impl = t as unknown as {
			children?: (partials: boolean, sync: boolean) => unknown
		}
		if (impl.children)
			for (const child of (toValueSync(impl.children(false, true)) as Template[]) ?? [])
				walk(child)
	}
	for (const t of templates) walk(t)
}

type LiquidLayoutCall =
	| { bad: 'shape' | 'reference'; at: At }
	| { key: string; keyAt: At; reference: string; referenceAt: At }

/** Judge the shape of the `layout` filter at `index` in `value`. One judgement for the check and the listing. */
function liquidLayoutCall(value: Value, index: number, lines: number[]): LiquidLayoutCall {
	const filter = value.filters[index]!
	const token = (filter as unknown as { token: unknown }).token as { begin: number; end: number }
	const atOffsets = (start: number, end: number): At => ({
		...positionAtOffset(lines, start),
		start,
		end,
	})
	const filterAt = atOffsets(token.begin, token.end)
	const postfix = value.initial.postfix as unknown as {
		kind: number
		begin: number
		end: number
		getText(): string
	}[]
	const initial = postfix.length === 1 ? postfix[0]! : undefined
	const key = initial?.getText()
	if (
		index !== 0 ||
		initial?.kind !== TokenKind.PropertyAccess ||
		!key ||
		!/^[A-Za-z_][\w-]*$/.test(key)
	)
		return { bad: 'shape', at: filterAt }
	const args = filter.args as unknown[]
	if (args.length !== 1) return { bad: 'shape', at: filterAt }
	const arg = args[0] as { kind: number; begin: number; end: number; content?: string }
	if (Array.isArray(arg) || arg.kind !== TokenKind.Quoted || typeof arg.content !== 'string') {
		const t = (Array.isArray(arg) ? arg[1] : arg) as { begin: number; end: number } | undefined
		return {
			bad: 'reference',
			at: t ? atOffsets(t.begin, t.end) : filterAt,
		}
	}
	return {
		key,
		keyAt: atOffsets(initial.begin, initial.end),
		reference: arg.content,
		referenceAt: atOffsets(arg.begin + 1, arg.begin + 1 + arg.content.length),
	}
}

/** One `layout` call in a source, as the render pre-pass reads it. @experimental */
export interface VariableLayoutCall {
	/** The variable's name as written: `characters`. */
	key: string
	/** The layout reference as written, grammatical or not: `core/json@1`. */
	reference: string
}

/**
 * Every `layout` call in `src`, in source order, duplicates kept, calls inside
 * blocks included. A call is listed when its key is a simple root name and its
 * reference a string literal — whether or not the reference is well-formed or
 * offered, because the render pre-pass must see every call it will meet and
 * the check is what refuses. A call written wrongly (a path for a key, a
 * reference that is not a literal, the wrong number of arguments, a Liquid
 * `layout` that is not the first filter) is not listed. Same parser and walk
 * as {@link checkTemplateSource}. A source that does not parse, or an engine
 * this checker does not read, lists nothing.
 * @experimental
 */
export function variableLayoutCalls(
	engine: string,
	src: string,
	options: TemplateCheckOptions = {},
): VariableLayoutCall[] {
	if (!canCheckTemplateEngine(engine)) return []
	const calls: VariableLayoutCall[] = []
	const lines = lineStarts(src)
	try {
		if (engine === handlebarsEngine.id) {
			const ast = Handlebars.parse(src) as unknown as HbsProgram
			const sink = new FindingSink({}, [], lines)
			walkHandlebars(ast, {}, helperSet(options), sink, calls)
		} else {
			const templates = liquidFor(options).parse(src)
			for (const { value } of liquidValues(templates))
				value.filters.forEach((filter, index) => {
					if (filter.name !== VARIABLE_LAYOUT_HELPER) return
					const call = liquidLayoutCall(value, index, lines)
					if (!('bad' in call)) calls.push({ key: call.key, reference: call.reference })
				})
		}
	} catch {
		return []
	}
	return calls
}
