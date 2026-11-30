/**
 * M0 declarations the packager emits: `assets`, `rulesets`,
 * `pluginActions` and the two permission keys; a package declaring none emits
 * none; each bad input fires its code.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { S, coreEvents, defineExtension, describeTaskDefinition, genre, pin, register, rulesetDocumentOf, spec, withGenreDefaults } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'
import { freeformRuleset } from '@serene-pub/core-catalog'
import { compilePlugin, type CompileResult } from '../cli/src/compiler.js'

const SLUG = 'acme.lab'
const ruleset = (id = `${SLUG}:ruleset/one@1`) => ({ ...rulesetDocumentOf(freeformRuleset), id }) as never
const build = (extra: Record<string, unknown>): CompileResult =>
	compilePlugin({
		sources: [{ path: 'index.ts', text: '' }],
		extension: defineExtension({ slug: SLUG, name: 'Lab', version: '0.1.0', ...extra } as never),
	})
const codes = (r: CompileResult) => r.findings.map((f) => f.code)

describe('manifest declarations', () => {
	test('assets, rulesets, pluginActions and both permission keys appear', () => {
		const r = build({
			assets: { dir: 'assets' },
			rulesets: [ruleset()],
			permissions: { storage: { serve: ['worlds/**'] }, media: { autoplay: true } },
		})
		const m = r.manifest as unknown as Record<string, unknown> & { permissions: string[] }
		assert.deepEqual(m.assets, { dir: 'assets' })
		assert.equal((m.rulesets as unknown[]).length, 1)
		assert.ok(m.permissions.includes('storage-serve:worlds/**'))
		assert.ok(m.permissions.includes('media:autoplay'))
	})

	test('a prompt filed under a pipeline carries forPipeline into manifest.prompts', () => {
		const r = build({
			prompts: [
				{
					nodeType: 'core:task/summarize',
					slot: 'prompts',
					slug: 'terse',
					label: { en: 'Terse' },
					fields: { system: 'Be brief.' },
					forPipeline: 'other.pkg:spec/x',
				},
			],
		})
		const m = r.manifest as unknown as { prompts: { forPipeline?: string }[] }
		assert.equal(m.prompts[0]!.forPipeline, 'other.pkg:spec/x')
	})

	test('a package declaring none has none of them', () => {
		const r = build({})
		const m = r.manifest as unknown as Record<string, unknown> & { permissions: string[] }
		for (const k of ['assets', 'rulesets', 'pluginActions']) assert.equal(k in m, false, k)
		assert.deepEqual(m.permissions.filter((p) => p.startsWith('storage-serve:') || p === 'media:autoplay'), [])
	})
})

describe('declaration findings', () => {
	test('E_ASSETS_DIR', () => {
		for (const dir of ['/abs', 'a/../b', 'ui', 'dist/x', 'lang'])
			assert.ok(codes(build({ assets: { dir } })).includes('E_ASSETS_DIR'), dir)
	})
	test('E_RULESET_OWNER', () => {
		assert.ok(codes(build({ rulesets: [ruleset('other.owner:ruleset/x@1')] })).includes('E_RULESET_OWNER'))
	})
	test('E_RULESET_DOCUMENT', () => {
		assert.ok(codes(build({ rulesets: [{ id: `${SLUG}:ruleset/x@1`, version: 'nope' }] })).includes('E_RULESET_DOCUMENT'))
	})
	test('E_PLUGIN_ACTION_NAME, _HANDLER and _PARAMS', () => {
		const c = codes(build({ pluginActions: { 'Bad Name': { params: 5, handler: 'acme.lab:query/none@1' } } }))
		assert.ok(c.includes('E_PLUGIN_ACTION_NAME'))
		assert.ok(c.includes('E_PLUGIN_ACTION_HANDLER'))
		assert.ok(c.includes('E_PLUGIN_ACTION_PARAMS'))
	})
	test('E_SERVE_GLOB', () => {
		for (const glob of ['', '/abs', 'a\\b', 'a#b', 'a/../b', 'a//b'])
			assert.ok(codes(build({ permissions: { storage: { serve: [glob] } } })).includes('E_SERVE_GLOB'), glob)
	})

	const tplGenre = () =>
		genre(`${SLUG}:genre/tpl`, { name: 'Tpl', family: 'x', shape: { fields: { template: { type: 'text', reach: 'owner' } } } } as never)

	test('a genre exposing a template warns W_TEMPLATE_EXPOSED, not a layout warning', () => {
		const r = compilePlugin({
			sources: [{ path: 'index.ts', text: '' }],
			extension: Object.assign(defineExtension({ slug: SLUG, name: 'Lab', version: '0.1.0' }), { genres: [tplGenre()] }) as never,
		})
		assert.equal(codes(r).filter((c) => c === 'W_TEMPLATE_EXPOSED').length, 1)
		assert.equal(codes(r).includes('W_LAYOUT_DRAWS_OTHERWISE'), false)
		assert.equal(r.findings.find((f) => f.code === 'W_TEMPLATE_EXPOSED')?.severity, 'warning')
		assert.match(r.findings.find((f) => f.code === 'W_TEMPLATE_EXPOSED')!.fix, /say reach: 'admin'/)
	})

	test('a ruleset document exposing a template warns W_TEMPLATE_EXPOSED once', () => {
		const doc = {
			...rulesetDocumentOf(freeformRuleset),
			id: `${SLUG}:ruleset/one@1`,
			options: { fields: { template: { type: 'enum', label: 'Template', members: [{ key: 'a', label: 'A' }], default: 'a', reach: 'owner' } } },
		} as never
		const r = build({ rulesets: [doc] })
		assert.equal(codes(r).filter((c) => c === 'W_TEMPLATE_EXPOSED').length, 1)
		assert.equal(codes(r).includes('E_RULESET_DOCUMENT'), false)
		const f = r.findings.find((x) => x.code === 'W_TEMPLATE_EXPOSED')!
		assert.match(f.message, /named like a template setting; a ruleset's option is a rules choice and never picks a template\. Rename it\.$/)
		assert.doesNotMatch(f.message, /administrator/)
	})

	test('a ruleset option named like a template warns without a stated reach', () => {
		const doc = {
			...rulesetDocumentOf(freeformRuleset),
			id: `${SLUG}:ruleset/two@1`,
			options: { fields: { template: { type: 'enum', label: 'Template', members: [{ key: 'a', label: 'A' }], default: 'a' } } },
		} as never
		assert.equal(codes(build({ rulesets: [doc] })).filter((c) => c === 'W_TEMPLATE_EXPOSED').length, 1)
	})

	test('a step slot exposing a template warns W_TEMPLATE_EXPOSED, located at its pipeline', () => {
		const Step = pin(
			describeTaskDefinition({
				id: `${SLUG}:task/tpl-step@1`,
				timeoutMs: 1000,
				ports: { in: { a: S.json }, out: { main: S.json } },
				slots: { params: { kind: 'parameters', schema: { template: { type: 'text', reach: 'owner' } } } },
			}),
		)
		const g = genre(`${SLUG}:genre/stepped`, { name: 'Stepped', family: 'x' } as never)
		const pipeline = spec(`${SLUG}:spec/stepped`, { version: '1.0.0' })
			.inlet('input', C.userMessage.v1(), { suits: [] })
			.task('read', (($: any) => (Step as any).v1({ a: $.input.speaker })) as any)
			.build()
		const withDefaults = withGenreDefaults(g, { registrations: [register(coreEvents.messageRespond, pipeline)] })
		const r = compilePlugin({
			sources: [
				{ path: 'index.ts', text: '// header\n' },
				{ path: 'pipelines.ts', text: `\nspec('${SLUG}:spec/stepped')\n` },
			],
			extension: Object.assign(defineExtension({ slug: SLUG, name: 'Lab', version: '0.1.0' }), {
				genres: [withDefaults],
				pipelines: [pipeline],
			}) as never,
		})
		const f = r.findings.find((x) => x.code === 'W_TEMPLATE_EXPOSED')
		assert.equal(f?.severity, 'warning')
		assert.match(f!.message, /slots\.params\.schema\.template exposes a context or variable template/)
		assert.equal(f!.file, 'pipelines.ts')
	})
})
