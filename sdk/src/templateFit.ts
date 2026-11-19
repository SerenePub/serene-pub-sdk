/**
 * Does this template fit this node?
 *
 * The template-fit refusals, in one place: a template is checked against the
 * typed scope of the node that renders it (`templateScopeReport`), and a name
 * or path nothing there supplies is REFUSED — at selection (the host), at a
 * spec's save and publish (`validate()`), and at packaging (a plugin's
 * shipped template seeds). Warnings never refuse, and nor does anything while
 * a producer upstream declares no types (`untyped`): its keys may still
 * arrive, so the checker only warns (refuse new selections and new
 * saves; a stored row becomes a notice, never a retroactive refusal).
 *
 * ## The checker is a value
 *
 * The checker parses with the real engines (`@serene-pub/sdk/template-check`,
 * which carries `handlebars` and `liquidjs`); this module is on the barrel,
 * which stays dependency-free. So every door here takes the checker as an
 * argument — `{ check: checkTemplateSourceReport }` — and a caller without one
 * gets the checker-free half of the law (scope collisions, forbidden kinds, a band
 * with no variable) and no name check. One way to check; the engines stay
 * where they were imported on purpose.
 *
 * ## What refuses
 *
 * `SCOPE_FINDING_KINDS` — `unknown-name` and `unknown-path` at error
 * severity. A syntax finding and an unknown helper depend on the host's
 * vocabulary (its helpers, its Liquid tags), which a spec document and a
 * package do not carry; a host that passes its own vocabulary may widen
 * `refuse`.
 * @experimental
 * @ruling typed templates P5 (2026-09-27), design §4, law T1, owner Q6, T1
 */

import { BandCollisionError, rendersAt, type BandSource } from './bands.js'
import { getDefinition, type SlotDecl } from './descriptors.js'
import type { DocEdge, DocNode } from './document.js'
import type { TemplateValue } from './engines.js'
import type {
	TemplateCheckOptions,
	TemplateFinding,
	TemplateFindingKind,
	TemplateScope,
	TemplateSourceCheck,
} from './template.js'
import type { TemplateSeed } from './templateIds.js'
import {
	ForbiddenTemplateFieldError,
	TEMPLATE_ANNEX_PORT,
	templateScopeReport,
	type ScopeSource,
	type TemplateScopeEnv,
	type TemplateScopeReport,
} from './templateScopeAt.js'
import { getVariable } from './variables.js'

/** `checkTemplateSourceReport` from `@serene-pub/sdk/template-check`, as a value. @experimental */
export type TemplateSourceChecker = (
	engine: string,
	source: string,
	scope: TemplateScope,
	options?: TemplateCheckOptions,
) => TemplateSourceCheck

/** How to check a template's names: the checker, the host's vocabulary, what refuses. @experimental */
export interface TemplateChecking {
	check: TemplateSourceChecker
	/** The host's helpers and Liquid vocabulary. `untyped` is filled in per node. */
	options?: TemplateCheckOptions
	/** Error findings of these kinds refuse. Default: {@link SCOPE_FINDING_KINDS}. */
	refuse?: readonly TemplateFindingKind[]
}

/** What a scope decides — a name or a path nothing supplies. @experimental */
export const SCOPE_FINDING_KINDS: readonly TemplateFindingKind[] = ['unknown-name', 'unknown-path']

/** @experimental */
export interface TemplateFit {
	/** False when the checker could not read the engine — nothing was judged. */
	checked: boolean
	/** Producers whose keys reach the template undeclared; non-empty means nothing refuses. */
	untyped: string[]
	/** Error findings of a refusing kind. Non-empty: refuse, with {@link templateFitSentence}. */
	refusals: TemplateFinding[]
	/** Everything else the checker said. Shown, never refused. */
	warnings: TemplateFinding[]
}

type Doc = {
	nodes: readonly DocNode[]
	edges: readonly DocEdge[]
	input?: { genre?: string }
}

/** Check one template against a scope report already computed. */
function fitWithin(
	report: TemplateScopeReport,
	template: TemplateValue,
	checking: TemplateChecking,
): TemplateFit {
	const result = checking.check(template.engine, template.source, report.scope, {
		...checking.options,
		...(report.untyped.length ? { untyped: report.untyped } : {}),
	})
	const refuse = new Set(checking.refuse ?? SCOPE_FINDING_KINDS)
	const refusals: TemplateFinding[] = []
	const warnings: TemplateFinding[] = []
	for (const f of result.findings)
		(f.severity === 'error' && f.kind && refuse.has(f.kind) ? refusals : warnings).push(f)
	return { checked: result.checked, untyped: [...report.untyped], refusals, warnings }
}

/**
 * Check `template` against the typed scope of its template slot at `nodeKey`.
 * Throws what `templateScopeReport` throws — a root two declarers claim, a
 * forbidden kind — because then the document is wrong, not the template.
 * @experimental
 */
export function templateFit(
	doc: Doc,
	nodeKey: string,
	template: TemplateValue,
	checking: TemplateChecking,
	env: TemplateScopeEnv = {},
): TemplateFit {
	return fitWithin(templateScopeReport(doc, nodeKey, env), template, checking)
}

const AVAILABLE_SHOWN = 40

const quoted = (names: readonly string[]) => names.map((n) => `\`${n}\``).join(', ')

/** One finding as the clause after "it". */
function clause(f: TemplateFinding): string {
	const written = f.path ?? f.name ?? ''
	switch (f.kind) {
		case 'syntax':
			return `it does not parse (${f.message})`
		case 'unknown-helper':
			return `it calls \`${f.name}\`, which is not a helper here`
		case 'layout-argument':
			return `a \`layout\` call there doesn't name a variable with layouts and a quoted layout reference`
		case 'unknown-layout':
			return `it names the layout "${written}", which isn't a layout of that variable here`
		default:
			return `it uses \`${written}\`, which nothing supplies here`
	}
}

/**
 * The refusal, in the design's words:
 *
 * > 'speakPrompt' can't render 'Riddle layout': it uses `secretEntri`, which
 * > nothing supplies here. Did you mean `secretEntry`? Available: …
 *
 * `where` names the step (a node key); `what` names the template (its name, or
 * "the 'x' preset's template").
 * @experimental
 */
export function templateFitSentence(
	where: string,
	what: string,
	refusals: readonly TemplateFinding[],
): string {
	const [first, ...rest] = refusals
	if (!first) return `'${where}' can render ${what}.`
	let s = `'${where}' can't render ${what}: ${clause(first)}.`
	if (first.suggestion) s += ` Did you mean \`${first.suggestion}\`?`
	const available = first.available ?? []
	if (available.length && first.kind !== 'syntax')
		s +=
			` Available: ${quoted(available.slice(0, AVAILABLE_SHOWN))}` +
			(available.length > AVAILABLE_SHOWN
				? `, and ${available.length - AVAILABLE_SHOWN} more`
				: '') +
			'.'
	const others = [
		...new Set(
			rest
				.map((f) => f.path ?? f.name ?? '')
				.filter((n) => n && n !== (first.path ?? first.name)),
		),
	]
	if (others.length) s += ` It also uses ${quoted(others)}, which nothing supplies either.`
	return s
}

// ── Law T1 — a spec's templates fit where they are rendered ─────────────────

const isTemplateValue = (v: unknown): v is TemplateValue =>
	!!v &&
	typeof v === 'object' &&
	typeof (v as TemplateValue).source === 'string' &&
	typeof (v as TemplateValue).engine === 'string'

/** The finding shape `validate()` returns — structural, so this module does not import it. */
interface LawFinding {
	law: string
	severity: 'error' | 'warning'
	nodeKey?: string
	message: string
	fix: string
}

type Describe = (node: DocNode) => (ScopeSource & BandSource) | undefined

const defaultDescribe: Describe = (n) => getDefinition(`${n.definitionId}@${n.definitionVersion}`)

/**
 * Every template source a document carries for one template slot: the node's
 * own configured value, and each preset's (`p.template(nodeKey, …)` writes
 * slot `'template'`, meaning the node's template slot).
 */
function templateSourcesAt(
	doc: Doc & {
		presets?: ReadonlyArray<{
			slug: string
			values: ReadonlyArray<{ nodeKey: string; slot: string; value: unknown }>
		}>
	},
	node: DocNode,
	slotName: string,
	first: boolean,
): Array<{ what: string; template: TemplateValue }> {
	const out: Array<{ what: string; template: TemplateValue }> = []
	const own = node.config?.[slotName]
	if (isTemplateValue(own)) out.push({ what: 'its configured template', template: own })
	for (const p of doc.presets ?? [])
		for (const v of p.values ?? [])
			if (
				v.nodeKey === node.key &&
				(v.slot === slotName || (first && v.slot === 'template')) &&
				isTemplateValue(v.value)
			)
				out.push({ what: `the '${p.slug}' preset's template`, template: v.value })
	return out
}

/**
 * The template-fit law over one document:
 *
 * - a root two declarers claim at a template node, or a forbidden kind in its
 *   scope — refused, naming both declarers (`templateScopeReport`);
 * - a band reaching a `rendersBands` slot whose variable is not registered —
 *   refused (a band with no variable renders under a name nothing declares);
 * - with `checking`: every template source the document carries (a node's
 *   configured value, each preset's) is checked against the typed scope of
 *   the slot it fills, and a name or path nothing supplies is refused.
 *
 * Also the annex in-port law (`annexPortFindings`).
 *
 * Errors only: a warning is the editor's and the receipt's to say.
 * @experimental
 * @ruling law T1, design §4.2, law T2, P6
 */
export function templateLawFindings(
	doc: Doc & {
		presets?: ReadonlyArray<{
			slug: string
			values: ReadonlyArray<{ nodeKey: string; slot: string; value: unknown }>
		}>
	},
	checking?: TemplateChecking,
	env: Omit<TemplateScopeEnv, 'slot'> = {},
): LawFinding[] {
	const f: LawFinding[] = []
	const describe = (env.describe as Describe | undefined) ?? defaultDescribe
	const variable = env.variable ?? getVariable
	for (const node of doc.nodes) {
		const d = describe(node)
		if (!d) continue
		const slots = (d.slots ?? {}) as Record<string, SlotDecl>

		// The spec's own `renders` on this node (owner ruling 2026-10-13): each
		// key one of the definition's `variables` slots renders, each variable
		// registered with the key in its scope — the builder refuses the same
		// at authoring; this is the same check for a document from anywhere
		// else (the canvas editor, an import).
		const rendered = Object.values(slots)
			.filter((s) => s.kind === 'variables')
			.flatMap((s) => Object.keys(s.renders ?? {}))
		for (const [key, id] of Object.entries(node.renders ?? {})) {
			// Every lookup through `variable` — the caller's registry — and only
			// that; the key is one the definition renders, so it is already an
			// identifier and not one of Assemble's names (`register()` checked).
			const v = variable(id)
			const problem = !rendered.includes(key)
				? `'${key}', which '${node.definitionId}' does not render — a spec says what a key means, it does not add one`
				: !v
					? `'${key}' as '${id}', which is not registered here`
					: !Object.prototype.hasOwnProperty.call(v.scope, key)
						? `'${key}' as '${id}', whose scope does not declare '${key}'`
						: undefined
			if (problem)
				f.push({
					law: 'T1',
					severity: 'error',
					nodeKey: node.key,
					message: `'${node.key}' renders ${problem}`,
					fix: rendered.includes(key)
						? `name a registered variable whose scope declares '${key}', or drop '${key}' from the node's renders`
						: `drop '${key}' from the node's renders — '${node.definitionId}' renders ${rendered.map((r) => `'${r}'`).join(', ') || 'nothing'}`,
				})
		}

		for (const slot of Object.values(slots)) {
			if (slot.kind !== 'variables' || !slot.rendersBands) continue
			let renders: Record<string, string>
			try {
				renders = rendersAt(doc, node.key, slot, describe)
			} catch (e) {
				if (!(e instanceof BandCollisionError)) throw e
				f.push({
					law: 'T1',
					severity: 'error',
					nodeKey: node.key,
					message: e.message,
					fix: 'rename one of the two bands — a band key is a top-level template name and means one thing',
				})
				continue
			}
			for (const [band, id] of Object.entries(renders))
				if (!(slot.renders ?? {})[band] && !variable(id))
					f.push({
						law: 'T1',
						severity: 'error',
						nodeKey: node.key,
						message: `band '${band}' reaches '${node.key}' with variable '${id}', which is not registered — a template would read {{{${band}}}} with no layout and no type`,
						fix: `declare '${id}' with definePluginVariable() (defineVariable() in core) and register it before the definition that names it`,
					})
		}

		const templateSlots = Object.entries(slots).filter(([, s]) => s.kind === 'template')
		templateSlots.forEach(([slotName], i) => {
			let report: TemplateScopeReport
			try {
				report = templateScopeReport(doc, node.key, { ...env, slot: slotName })
			} catch (e) {
				if (e instanceof BandCollisionError || e instanceof ForbiddenTemplateFieldError)
					f.push({
						law: 'T1',
						severity: 'error',
						nodeKey: node.key,
						message: e.message,
						fix:
							e instanceof BandCollisionError
								? 'rename one of the two declarers — a top-level template name means one thing'
								: 'take the forbidden value out of what reaches this template; it may never enter a prompt',
					})
				// Anything else (an unknown definition) is another law's to say.
				return
			}
			if (!checking) return
			for (const { what, template } of templateSourcesAt(doc, node, slotName, i === 0)) {
				const fit = fitWithin(report, template, checking)
				if (!fit.refusals.length) continue
				f.push({
					law: 'T1',
					severity: 'error',
					nodeKey: node.key,
					message: templateFitSentence(node.key, what, fit.refusals),
					fix: fit.refusals[0]!.fix,
				})
			}
		})
	}
	f.push(...annexPortFindings(doc, describe))
	return f
}

// ── Law T2 — the annex reaches a template on one road ───────────────────────

/** The one query that may feed a template's annex in-port, and the view it must read. @experimental */
export const TEMPLATE_ANNEX_QUERY = 'core:query/session-annex'
/** @experimental */
export const TEMPLATE_ANNEX_VIEW = 'template'

const headOf = (p: string) => p.split('.')[0]!

const isDataRef = (v: unknown): boolean =>
	!!v && typeof v === 'object' && (v as { __ref?: unknown }).__ref === 'data'

/**
 * The annex in-port law: a template node's `annex`
 * in-port is fed only by `core:query/session-annex@1` reading `view:
 * 'template'` — every declared key of every owner in scope, and nothing a
 * declaration does not cover — and a template-view read feeds nothing but
 * such a port. Either half broken would put undeclared data into a prompt, or
 * the prompt's data somewhere a prompt is not. Errors only.
 * @experimental
 * @ruling law T2, typed templates P6, owner ruling Q1
 */
export function annexPortFindings(
	doc: Doc,
	describe: Describe = defaultDescribe,
): LawFinding[] {
	const f: LawFinding[] = []
	const byKey = new Map(doc.nodes.map((n) => [n.key, n]))
	const annexPortOf = (n: DocNode): boolean => {
		const d = describe(n)
		if (!d) return false
		const takesTemplate = Object.values((d.slots ?? {}) as Record<string, SlotDecl>).some(
			(s) => s.kind === 'template',
		)
		return takesTemplate && Object.prototype.hasOwnProperty.call(d.ports?.in ?? {}, TEMPLATE_ANNEX_PORT)
	}
	const isTemplateView = (n: DocNode | undefined): boolean =>
		!!n && n.definitionId === TEMPLATE_ANNEX_QUERY && n.config?.view === TEMPLATE_ANNEX_VIEW
	const road =
		`wire ${TEMPLATE_ANNEX_QUERY}@1 with view: '${TEMPLATE_ANNEX_VIEW}' (a literal) into the ` +
		`'${TEMPLATE_ANNEX_PORT}' port — nothing else`

	for (const node of doc.nodes) {
		if (annexPortOf(node)) {
			const literal = node.config?.[TEMPLATE_ANNEX_PORT]
			if (literal !== undefined && !isDataRef(literal))
				f.push({
					law: 'T2',
					severity: 'error',
					nodeKey: node.key,
					message: `'${node.key}' sets its '${TEMPLATE_ANNEX_PORT}' port to a value; a template's annex is read from the session, never written into the spec`,
					fix: road,
				})
			for (const e of doc.edges) {
				if (e.to !== node.key || headOf(e.toPort) !== TEMPLATE_ANNEX_PORT) continue
				const from = byKey.get(e.from)
				if (isTemplateView(from) && headOf(e.fromPort) === 'main') continue
				f.push({
					law: 'T2',
					severity: 'error',
					nodeKey: node.key,
					message:
						`'${node.key}.${TEMPLATE_ANNEX_PORT}' is fed by '${e.from}.${e.fromPort}'` +
						(from?.definitionId === TEMPLATE_ANNEX_QUERY
							? `, a session-annex read whose view is not '${TEMPLATE_ANNEX_VIEW}'`
							: '') +
						` — only the declared annex keys of the owners in scope may reach a template`,
					fix: road,
				})
			}
		}
		if (isTemplateView(node))
			for (const e of doc.edges) {
				if (e.from !== node.key || e.implicit) continue
				const to = byKey.get(e.to)
				if (to && annexPortOf(to) && headOf(e.toPort) === TEMPLATE_ANNEX_PORT) continue
				f.push({
					law: 'T2',
					severity: 'error',
					nodeKey: node.key,
					message:
						`'${node.key}' reads the annex with view: '${TEMPLATE_ANNEX_VIEW}' — every owner's declared keys — ` +
						`and feeds '${e.to}.${e.toPort}', which is not a template's '${TEMPLATE_ANNEX_PORT}' port`,
					fix: `read one owner's document with view: 'ai' (or no view) for a pipeline's own use; the template view feeds only a template's '${TEMPLATE_ANNEX_PORT}' port`,
				})
			}
	}
	return f
}

// ── A plugin's template seeds ───────────────────────────────────────────────

/** One variable-layout seed that does not fit its variable. @experimental */
export interface VariableSeedFinding {
	/** The seed's template id. */
	template: string
	variableId: string
	/** `warning` when the variable is not registered here, so nothing could be checked. */
	severity: 'error' | 'warning'
	message: string
	fix: string
}

/**
 * Check a package's **variable layout** seeds (`TemplateSeed` kind
 * `variables`) against the scope of the variable each one lays out (owner
 * ruling 2026-10-13, ★4). A layout is rendered with its variable's scope and
 * nothing else, so a name the scope does not declare renders nothing — the
 * same silent failure the host's editor lints for, caught at packaging.
 *
 * A seed may lay out a variable the package does not own — a "prose cast"
 * layout for `core:var/characters@1` — and is checked against that scope the
 * same way. One whose variable is not registered where the package is built
 * (another package's) is a warning: nothing here can see its scope.
 * @experimental
 */
export function variableSeedFindings(
	seeds: readonly TemplateSeed[],
	checking: TemplateChecking,
	variable: (id: string) => { scope: TemplateScope } | undefined = getVariable,
): VariableSeedFinding[] {
	const out: VariableSeedFinding[] = []
	for (const seed of seeds) {
		if (seed.kind !== 'variables' || typeof seed.body !== 'string' || !seed.engine || !seed.variableId)
			continue
		const decl = variable(seed.variableId)
		if (!decl) {
			out.push({
				template: seed.id,
				variableId: seed.variableId,
				severity: 'warning',
				message: `lays out '${seed.variableId}', which is not registered here, so its source was not checked`,
				fix: `declare '${seed.variableId}' in this package, or check the layout on an instance that has it`,
			})
			continue
		}
		const result = checking.check(seed.engine, seed.body, decl.scope, {
			...checking.options,
			variableLayout: true,
		})
		const refuse = new Set(checking.refuse ?? SCOPE_FINDING_KINDS)
		// Names and paths the scope does not supply — never a parse finding:
		// the packager does not know the instance's helpers, filters and block
		// tags, so a Liquid layout using core's `jsonValue` would read as a
		// syntax error here and render fine there. The same rule
		// `templateSeedFindings` follows.
		const refusals = result.findings.filter(
			(f) => f.severity === 'error' && f.kind !== undefined && refuse.has(f.kind),
		)
		if (!refusals.length) continue
		out.push({
			template: seed.id,
			variableId: seed.variableId,
			severity: 'error',
			message: refusals.map((f) => f.message).join('; '),
			fix:
				refusals[0]!.fix ||
				`read only what '${seed.variableId}' declares: ${Object.keys(decl.scope).map((k) => `'${k}'`).join(', ')}`,
		})
	}
	return out
}

/** One refused seed: which, where, and the sentence. @experimental */
export interface TemplateSeedFinding {
	/** The seed's template id. */
	template: string
	/** The spec and node it was checked at. */
	specId: string
	nodeKey: string
	message: string
	fix: string
}

/**
 * Check a package's `context template` seeds (`TemplateSeed` kind
 * `template`) against every node of its own specs that renders them — the
 * seed's pool is the node definition, so each such node is a place it can be
 * selected. A seed no spec of the package places is left to the host, whose
 * selection check sees the spec that selects it.
 * @experimental
 */
export function templateSeedFindings(
	seeds: readonly TemplateSeed[],
	documents: ReadonlyArray<Doc & { id: string }>,
	checking: TemplateChecking,
	env: Omit<TemplateScopeEnv, 'slot'> = {},
): TemplateSeedFinding[] {
	const out: TemplateSeedFinding[] = []
	const describe = (env.describe as Describe | undefined) ?? defaultDescribe
	for (const seed of seeds) {
		if (seed.kind !== 'template' || typeof seed.body !== 'string' || !seed.engine) continue
		const template: TemplateValue = { engine: seed.engine, source: seed.body }
		for (const doc of documents)
			for (const node of doc.nodes) {
				if (node.definitionId !== seed.nodeDefinitionId) continue
				const slots = (describe(node)?.slots ?? {}) as Record<string, SlotDecl>
				for (const [slotName, slot] of Object.entries(slots)) {
					if (slot.kind !== 'template') continue
					let report: TemplateScopeReport
					try {
						report = templateScopeReport(doc, node.key, { ...env, slot: slotName })
					} catch {
						// The document's own fault — T1 says it over the document.
						continue
					}
					const fit = fitWithin(report, template, checking)
					if (!fit.refusals.length) continue
					out.push({
						template: seed.id,
						specId: doc.id,
						nodeKey: node.key,
						message: templateFitSentence(
							node.key,
							`'${seed.label ?? seed.id}'`,
							fit.refusals,
						),
						fix: fit.refusals[0]!.fix,
					})
				}
			}
	}
	return out
}
