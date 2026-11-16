/**
 * 🚧 Beginning and Decay defaults on entry types, and the two params of the
 * lore-writing outlet. An entry type may declare what an entry a session
 * creates starts with; a type that says nothing behaves as it always did.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
	defineRepertoire,
	describeEntryType,
	getDefinition,
	rulesetEntryTypeDecls,
	rulesetFindings,
	RulesetError,
} from '@serene-pub/sdk'
import * as cat from '../core-catalog/src/index.js'

describe('core entry types', () => {
	test('world lore, character lore and place are perpetual facts', () => {
		for (const t of [cat.worldLoreEntryType, cat.characterLoreEntryType, cat.locationEntryType]) {
			assert.equal(t.entryShape.defaultBeginning, 'perpetual', t.id)
			assert.equal(t.entryShape.defaultDecayRate, 0, t.id)
		}
	})
	test('an item began, a fact', () => {
		assert.equal(cat.itemEntryType.entryShape.defaultBeginning, 'began')
		assert.equal(cat.itemEntryType.entryShape.defaultDecayRate, 0)
	})
	test('history declares neither', () => {
		assert.equal('defaultBeginning' in cat.historyEntryType.entryShape, false)
		assert.equal('defaultDecayRate' in cat.historyEntryType.entryShape, false)
	})
	test("the universal parts declare neither, so a ruleset's types default to absent", () => {
		assert.equal('defaultBeginning' in cat.ENTRY_UNIVERSAL_PARTS, false)
		assert.equal('defaultDecayRate' in cat.ENTRY_UNIVERSAL_PARTS, false)
	})
})

describe('what describeEntryType refuses', () => {
	const refuses = (decl: object, pattern: RegExp) =>
		assert.throws(() => describeEntryType({ roles: {}, sourceKind: 'worldLore', ...decl } as never), pattern)

	test('a Beginning that is neither perpetual nor began', () => {
		refuses(
			{ id: 'core:entry/bad-beginning@1', defaultBeginning: 'written' },
			/core:entry\/bad-beginning@1 declares defaultBeginning 'written'\. Say 'perpetual' or 'began', or leave it out\./,
		)
	})
	test('a Decay rate outside 0 to 1', () => {
		refuses(
			{ id: 'core:entry/bad-decay@1', defaultDecayRate: 1.5 },
			/core:entry\/bad-decay@1 declares defaultDecayRate 1\.5\. A Decay rate is a number from 0 to 1: 0 is a fact, above 0 a living entry\./,
		)
		refuses({ id: 'core:entry/bad-decay-nan@1', defaultDecayRate: Number.NaN }, /declares defaultDecayRate NaN/)
	})
	test('a Beginning on a type whose entries carry their own date', () => {
		refuses(
			{
				id: 'core:entry/bad-dated@1',
				defaultBeginning: 'began',
				fields: { year: { type: 'integer', label: { en: 'Year' } }, day: { type: 'integer', label: { en: 'Day' } } },
			},
			/declares defaultBeginning, but its entries carry their own date \(its fields declare year, day\), so a Beginning default would do nothing\. Leave it out\./,
		)
	})
	test('a declaration with neither field registers as before', () => {
		const t = describeEntryType({ id: 'core:entry/defaults-plain@1', roles: {}, sourceKind: 'worldLore' } as never)
		assert.equal('defaultBeginning' in t.entryShape, false)
		assert.equal('defaultDecayRate' in t.entryShape, false)
	})
})

describe('a ruleset entry type', () => {
	const rid = 'acme:ruleset/keeps@1'
	const sections = (extra: object) => ({
		name: 'Keeps',
		entryTypes: [{ id: 'keepsakes', name: 'Keepsakes', prose: 'Something given or found.', ...extra }],
	})

	test('in sections, derives a type carrying the two defaults', () => {
		const [t] = rulesetEntryTypeDecls({ id: rid, entryTypes: sections({ defaultBeginning: 'began', defaultDecayRate: 0.25 }).entryTypes }, cat.ENTRY_UNIVERSAL_PARTS)
		assert.equal(t!.defaultBeginning, 'began')
		assert.equal(t!.defaultDecayRate, 0.25)
	})
	test('in the repertoire shape, derives a type carrying the two defaults', () => {
		const rep = defineRepertoire('blades', { label: { en: 'Blades' }, prose: 'Blades.', entryable: true, defaultBeginning: 'perpetual', defaultDecayRate: 0.5 })
		assert.equal(rep.defaultBeginning, 'perpetual')
		const [t] = rulesetEntryTypeDecls({ id: rid, repertoires: [rep] }, cat.ENTRY_UNIVERSAL_PARTS)
		assert.equal(t!.defaultBeginning, 'perpetual')
		assert.equal(t!.defaultDecayRate, 0.5)
	})
	test('one that declares neither derives a type with neither', () => {
		const [a] = rulesetEntryTypeDecls({ id: rid, entryTypes: sections({}).entryTypes }, cat.ENTRY_UNIVERSAL_PARTS)
		const rep = defineRepertoire('blades', { label: { en: 'Blades' }, prose: 'Blades.', entryable: true })
		const [b] = rulesetEntryTypeDecls({ id: rid, repertoires: [rep] }, cat.ENTRY_UNIVERSAL_PARTS)
		for (const t of [a!, b!]) {
			assert.equal('defaultBeginning' in t, false)
			assert.equal('defaultDecayRate' in t, false)
		}
	})
	test('a rate of 1.5 or a beginning of written is a finding', () => {
		const rate = rulesetFindings(rid, sections({ defaultDecayRate: 1.5 }) as never)
		assert.ok(rate.some((f) => f.startsWith('[bad-entry-type]') && f.includes('declares defaultDecayRate 1.5. A Decay rate is a number from 0 to 1')), rate.join('\n'))
		const beg = rulesetFindings(rid, sections({ defaultBeginning: 'written' }) as never)
		assert.ok(beg.some((f) => f.startsWith('[bad-entry-type]') && f.includes("declares defaultBeginning 'written'. Say 'perpetual' or 'began'")), beg.join('\n'))
	})
	test('a repertoire refuses them with bad-entry-default', () => {
		assert.throws(
			() => defineRepertoire('blades', { label: { en: 'Blades' }, prose: 'Blades.', defaultDecayRate: 2 } as never),
			(e: unknown) => e instanceof RulesetError && e.findings.some((f) => f.startsWith('[bad-entry-default]')),
		)
		assert.throws(
			() => defineRepertoire('blades', { label: { en: 'Blades' }, prose: 'Blades.', defaultBeginning: 'written' } as never),
			(e: unknown) => e instanceof RulesetError && e.findings.some((f) => f.startsWith('[bad-entry-default]')),
		)
	})
})

describe('the lore-writing outlet', () => {
	test('its params declare both, and neither is an in-port', () => {
		const d = getDefinition('core:outlet/create-lore-entry@1') as any
		const schema = d.slots.params.schema
		assert.equal(schema.defaultBeginning.type, 'enum')
		assert.deepEqual(schema.defaultBeginning.of, ['perpetual', 'began'])
		assert.equal(schema.defaultBeginning.default, undefined)
		assert.equal(schema.defaultDecayRate.type, 'number')
		assert.equal(schema.defaultDecayRate.min, 0)
		assert.equal(schema.defaultDecayRate.max, 1)
		assert.equal(schema.defaultDecayRate.default, undefined)
		assert.equal(schema.defaultBeginning.quick, undefined)
		assert.equal(schema.defaultDecayRate.quick, undefined)
		assert.equal('defaultBeginning' in d.ports.in, false)
		assert.equal('defaultDecayRate' in d.ports.in, false)
	})
})
