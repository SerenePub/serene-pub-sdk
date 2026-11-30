/**
 * TQ1, TQ2, TQ4 (owner 2026-11-19) — a plugin adds a turn order option to a
 * genre it names: the declaration (`ExtensionDecl.turnOrderOptions`), its
 * findings at build and at the install door (`turnOrderOptionFindings`), the
 * manifest it travels in, and conformance C42. TA1: a genre that says nothing
 * of Auto-advance is warned, never refused.
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
	autoAdvanceWarnings,
	coreEvents,
	defineExtension,
	describeOracleDefinition,
	eventIdOf,
	ExtensionError,
	genre,
	genreWarnings,
	genres,
	pin,
	register,
	spec,
	storedTurnOrderOption,
	turnOrderOptionFindings,
	withGenreDefaults,
} from '@serene-pub/sdk'
import type { AnnouncedSpec, ExtensionDecl } from '@serene-pub/sdk'
import { conform } from '@serene-pub/conformance'
import type { HostUnderTest } from '@serene-pub/conformance'
import * as C from '@serene-pub/contracts'
import { AUTO_ADVANCE_FIELD, modelTurnOrder, roundRobinTurnOrder, storyGenre } from '../core-catalog/src/index.js'
import { compilePlugin } from '../cli/src/compiler.js'

const SLUG = 'acme.tq'
const natural = roundRobinTurnOrder(storyGenre, { id: `${SLUG}:spec/natural` })
const advised = modelTurnOrder(storyGenre, { id: `${SLUG}:spec/advised` })
const pipelines = (...docs: AnnouncedSpec[]) => new Map(docs.map((d) => [d.id, d]))
const opt = (pipeline: AnnouncedSpec = natural, props: Record<string, unknown> = { label: 'Natural hand-off' }) =>
	register(coreEvents.turnOrderAsked, pipeline as never, props as never)
const find = (
	options: Parameters<typeof turnOrderOptionFindings>[0],
	ctx: Partial<Parameters<typeof turnOrderOptionFindings>[1]> = {},
) => turnOrderOptionFindings(options, { pipelines: pipelines(natural, advised), ns: SLUG, ...ctx })
const extension = (turnOrderOptions: unknown[], extra: Record<string, unknown> = {}) =>
	defineExtension({
		slug: SLUG,
		name: 'Turn orders',
		version: '0.1.0',
		pipelines: [natural, advised],
		turnOrderOptions,
		...extra,
	} as unknown as ExtensionDecl)

describe('the declaration', () => {
	test('a valid option is accepted by value and by id, stored with the genre as id and the same option object', () => {
		const a = opt()
		const b = opt(advised, { label: 'Model decides' })
		const e = extension([
			{ genre: storyGenre, option: a },
			{ genre: 'core:genre/story', option: b },
		])
		assert.deepEqual(
			e.turnOrderOptions!.map((o) => o.genre),
			['core:genre/story', 'core:genre/story'],
		)
		assert.equal(e.turnOrderOptions![0]!.option, a)
		assert.equal(e.turnOrderOptions![1]!.option, b)
	})

	test('storedTurnOrderOption reads defensively', () => {
		assert.deepEqual(storedTurnOrderOption({} as never), { genre: '', option: undefined })
	})
})

describe('the findings', () => {
	const stored = (genre: string, option: unknown) => [{ genre, option }] as never
	const errorsOf = (...args: Parameters<typeof find>) => find(...args).errors

	test('1 · not a registration', () => {
		const errors = errorsOf(stored('core:genre/story', { label: 'x' }))
		assert.equal(errors.length, 1)
		assert.match(errors[0]!, /is not a registration — make it with register\(coreEvents\.turnOrderAsked/)
	})

	test('2 · the genre is not a genre id', () => {
		assert.match(errorsOf(stored('story', opt())).join('\n'), /'story' is not a genre id/)
		assert.match(errorsOf(stored('', opt())).join('\n'), /is not a genre id/)
	})

	test("3 · this package's own genre", () => {
		const own = `${SLUG}:genre/table`
		assert.match(errorsOf(stored(own, opt()), { genres: new Set([own]) }).join('\n'), /own genre.*withGenreDefaults.*default: true/)
		assert.match(errorsOf(stored(own, opt())).join('\n'), /own genre/)
	})

	test('4 · a core genre core does not ship; knownGenre decides when given; other packages are accepted and not required', () => {
		assert.match(errorsOf(stored('core:genre/nope', opt())).join('\n'), /core ships no genre 'core:genre\/nope'/)
		assert.deepEqual(errorsOf(stored('core:genre/nope', opt()), { knownGenre: () => true }), [])
		assert.match(errorsOf(stored('core:genre/story', opt()), { knownGenre: () => false }).join('\n'), /core ships no genre/)
		const requires = new Set<string>()
		const far = find(stored('other.pkg:genre/far', opt()), { requires })
		assert.deepEqual(far, { errors: [], warnings: [] })
		assert.ok(![...requires].some((r) => r.includes('far')))
	})

	test('5 · not registered on Turn order asked', () => {
		const wrong = register(coreEvents.messageRespond, natural as never, { label: 'x' } as never)
		assert.match(errorsOf(stored('core:genre/story', wrong)).join('\n'), /registers on Turn order asked/)
	})

	test('6 · marking a default', () => {
		const marked = opt(natural, { label: 'Natural', default: true })
		assert.match(errorsOf(stored('core:genre/story', marked)).join('\n'), /never changes a genre's default.*drop default/)
	})

	test('7 · a missing or blank label', () => {
		assert.match(errorsOf(stored('core:genre/story', opt(natural, {}))).join('\n'), /option\.label is required/)
		assert.match(errorsOf(stored('core:genre/story', opt(natural, { label: '  ' }))).join('\n'), /option\.label is empty/)
	})

	test('8 · a pipeline the package does not ship', () => {
		const away = roundRobinTurnOrder(storyGenre, { id: 'other.pkg:spec/away' })
		assert.match(errorsOf(stored('core:genre/story', opt(away))).join('\n'), /runs 'other\.pkg:spec\/away', which this package does not ship — add it to pipelines/)
	})

	test("9 · a pipeline locked to another genre; a spec with no genre in its lock passes", () => {
		const locked = { ...natural, input: { genre: 'core:genre/chat', event: eventIdOf(coreEvents.turnOrderAsked) } } as unknown as AnnouncedSpec
		const o = opt(locked)
		const errors = errorsOf(stored('core:genre/story', o), { pipelines: pipelines(locked) })
		assert.match(errors.join('\n'), /locked to genre 'core:genre\/chat' — build the option for the genre it names/)
		assert.deepEqual(errorsOf(stored('core:genre/chat', o), { pipelines: pipelines(locked) }).filter((m) => /locked/.test(m)), [])
		assert.deepEqual(errorsOf(stored('core:genre/story', opt())), [])
	})

	test("10 · R53: a plugin's own model call is refused; core's turn advise is accepted", () => {
		const speak = pin(
			describeOracleDefinition({ ...(C.generateText as any).descriptor, id: `${SLUG}:oracle/speak@1` }),
		)
		const own = spec(`${SLUG}:spec/own-model`, { version: '1.0.0' })
			.inlet('input', C.userMessage.v1(), { suits: [] })
			.oracle('ask', () => (speak as any).v1({}))
			.build()
		const errors = errorsOf(stored('core:genre/story', opt(own)), { pipelines: pipelines(own) })
		assert.match(errors.join('\n'), /the step 'ask' uses a connection \(acme\.tq:oracle\/speak@1\).*core:oracle\/turn-advise.*\(R53\).*plugin-permissions\.md#connections/)
		assert.deepEqual(
			errorsOf(stored('core:genre/story', opt(advised, { label: 'Model decides' }))).filter((m) => /connection/.test(m)),
			[],
		)
	})

	test('11 · the same genre and option twice', () => {
		const o = opt()
		const errors = errorsOf([
			{ genre: 'core:genre/story', option: o },
			{ genre: 'core:genre/story', option: o },
		] as never)
		assert.equal(errors.filter((m) => /already added/.test(m)).length, 1)
		assert.match(errors.find((m) => /already added/.test(m))!, /turnOrderOptions\[1\]/)
		assert.deepEqual(
			errorsOf([
				{ genre: 'core:genre/story', option: o },
				{ genre: 'core:genre/chat', option: o },
			] as never),
			[],
		)
	})

	test('12 · the registration door runs over the option', () => {
		const odd = register(coreEvents.turnOrderAsked, natural as never, { label: 'x', order: 1.5 } as never)
		assert.match(errorsOf(stored('core:genre/story', odd)).join('\n'), /order is a whole number/)
		assert.deepEqual(find(stored('core:genre/story', opt())).warnings, [])
	})

	test('13 · the core event is a requirement', () => {
		const requires = new Set<string>()
		find(stored('core:genre/story', opt()), { requires })
		assert.deepEqual([...requires], [eventIdOf(coreEvents.turnOrderAsked)])
	})

	test('through defineExtension: an error throws ExtensionError naming the rule', () => {
		assert.throws(
			() => extension([{ genre: storyGenre, option: opt(natural, { label: 'x', default: true }) }]),
			(e: Error) => e instanceof ExtensionError && /never changes a genre's default/.test(e.message),
		)
		assert.throws(() => extension([{ genre: 'core:genre/story', option: opt(natural, {}) }]), /invalid extension.*option\.label is required/s)
		assert.throws(() => extension([{ genre: 'story', option: opt() }]), /not a genre id/)
	})

	test('through defineExtension: a genre of another package is accepted', () => {
		const e = extension([{ genre: 'other.pkg:genre/far', option: opt() }])
		assert.equal(e.turnOrderOptions![0]!.genre, 'other.pkg:genre/far')
	})
})

describe('the manifest', () => {
	const build = (extra: Record<string, unknown>) =>
		compilePlugin({
			sources: [{ path: 'index.ts', text: 'genre(' }],
			extension: defineExtension({ slug: SLUG, name: 'Turn orders', version: '0.1.0', ...extra } as never),
		})

	test('carries turnOrderOptions with the genre as id and requires the event; a package declaring none has no key', () => {
		const o = opt()
		const r = build({ pipelines: [natural], turnOrderOptions: [{ genre: storyGenre, option: o }] })
		const m = r.manifest as unknown as { turnOrderOptions?: unknown[]; requires?: unknown }
		assert.deepEqual(m.turnOrderOptions, [{ genre: 'core:genre/story', option: o }])
		assert.ok(JSON.stringify(m.requires).includes('core:event/turn-order-asked@1'))
		const none = build({}).manifest as unknown as Record<string, unknown>
		assert.equal('turnOrderOptions' in none, false)
	})
})

describe('TA1 · Auto-advance', () => {
	const NO_FIELD = /declares no Auto-advance, so nothing starts by itself/
	const NO_EXTENT = /says nothing of how far it runs, so it never fires/
	const g = (id: string, props: Record<string, unknown> = {}) =>
		genre(id, {
			name: 'Table',
			family: 'x',
			...props,
		} as never)
	const fields = (more: Record<string, unknown> = {}) => ({ shape: { fields: { autoAdvance: AUTO_ADVANCE_FIELD, ...more } } })

	test('a genre without autoAdvance gets the first sentence from genreWarnings', () => {
		const w = genreWarnings(g(`${SLUG}:genre/bare`)).filter((m) => NO_FIELD.test(m))
		assert.deepEqual(w, [
			`genre '${SLUG}:genre/bare': This genre declares no Auto-advance, so nothing starts by itself in its sessions; the session's owner is told so on the Turn line. Declare the field to offer the switch.`,
		])
	})

	test('compilePlugin warns W_AUTO_ADVANCE and refuses nothing for it', () => {
		const r = compilePlugin({
			sources: [{ path: 'index.ts', text: 'genre(' }],
			extension: Object.assign(defineExtension({ slug: SLUG, name: 'T', version: '0.1.0' }), {
				genres: [g(`${SLUG}:genre/bare`)],
			}) as never,
		})
		const f = r.findings.find((x) => x.code === 'W_AUTO_ADVANCE')
		assert.ok(f)
		assert.equal(f.severity, 'warning')
		// The warning refuses nothing: the only errors are the bare genre's missing create pipeline and preset.
		const errors = r.findings.filter((x) => x.severity === 'error')
		assert.ok(errors.every((x) => /no create pipeline|no preset/.test(x.message)), errors.map((x) => x.message).join('\n'))
	})

	test('a genre with the field and no extent gets the second sentence', () => {
		const w = autoAdvanceWarnings(g(`${SLUG}:genre/some`, fields()))
		assert.equal(w.length, 1)
		assert.match(w[0]!, NO_EXTENT)
	})

	test('autoAdvanceRuns in settings, in defaults.settings, or as a field gives neither', () => {
		assert.deepEqual(autoAdvanceWarnings(g(`${SLUG}:genre/a`, { ...fields(), settings: { autoAdvanceRuns: 'next' } })), [])
		const pinned = withGenreDefaults(g(`${SLUG}:genre/b`, fields()), {
			registrations: [],
			settings: { autoAdvanceRuns: 'next' },
		} as never)
		assert.deepEqual(autoAdvanceWarnings(pinned), [])
		assert.deepEqual(
			autoAdvanceWarnings(g(`${SLUG}:genre/c`, fields({ autoAdvanceRuns: { type: 'integer', label: { en: 'Runs' } } }))),
			[],
		)
	})

	test('core’s five genres produce neither warning', () => {
		const core = genres().filter((x) => x.id.startsWith('core:'))
		assert.equal(core.length, 5)
		for (const x of core) assert.deepEqual(autoAdvanceWarnings(x), [], x.id)
	})
})

describe('C42', () => {
	const run = async (shipped?: unknown) =>
		(await conform({ name: 'c42', ...(shipped ? { shipped: () => shipped } : {}) } as unknown as HostUnderTest, {} as never, { only: ['C42'] }))[0]!
	const catalogue = (option: unknown) => ({
		genres: [],
		presets: [],
		pipelines: [natural],
		turnOrderOptions: [{ genre: 'core:genre/story', option }],
	})

	test('passes for a valid catalogue', async () => {
		const r = await run(catalogue(opt()))
		assert.equal(r.pass, true, r.error)
		assert.equal(r.skipped, undefined)
	})

	test('fails naming the rule for a marked-default option', async () => {
		const r = await run(catalogue(opt(natural, { label: 'Natural', default: true })))
		assert.equal(r.pass, false)
		assert.match(r.error!, /never changes a genre's default/)
	})

	test('skips with no turnOrderOptions', async () => {
		const r = await run({ genres: [], presets: [] })
		assert.equal(r.pass, true)
		assert.match(r.skipped!.join(' '), /turnOrderOptions/)
		const none = await run()
		assert.match(none.skipped!.join(' '), /turnOrderOptions/)
	})
})
