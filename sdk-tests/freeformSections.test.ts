/**
 * 🚧 Freeform as it is declared today, before it moves into sections of its own:
 * every reading a host takes of `core:ruleset/freeform@1`, as literals captured
 * from the build, so the rewrite must keep them. What a lorebook shows (the
 * derived entry types), what the editor reads (the document in sections), what
 * the session reads (conventions, selectors, context) and what a genre reads
 * (provides, decides) stay as they are.
 *
 * Not pinned: the raw document, `rulesetDocumentOf(decl)`. The rewrite is
 * expected to move it. Its canonical digest today (`canonicalize` + sha256,
 * first 16 hex) is 37aa7a652994c13e.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

import {
	canonicalize,
	getRuleset,
	normaliseRuleset,
	presetsOf,
	rulesetContext,
	rulesetDecides,
	rulesetDocumentOf,
	rulesetEntryable,
	rulesetEntryTypeDecls,
	rulesetInSections,
	rulesetProvides,
	rulesetSections,
	rulesetSelectors,
	settingsOf,
	type RulesetDecl,
} from '@serene-pub/sdk'
import * as cat from '../core-catalog/src/index.js'

const digest = (v: unknown) =>
	createHash('sha256')
		.update(canonicalize(v as never))
		.digest('hex')
		.slice(0, 16)
/** A reading as plain data: maps and sets as lists, what JSON cannot say dropped. */
const plain = (v: unknown): unknown =>
	JSON.parse(
		JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x)),
	)

const freeform = (): RulesetDecl => getRuleset('core:ruleset/freeform@1')!

describe('Freeform before sections', () => {
	test('its id', () => {
		assert.equal(freeform().id, 'core:ruleset/freeform@1')
	})

	test('the entry types a lorebook shows: two derived, as registered', () => {
		const derived = cat.RULESET_ENTRY_TYPES.filter((t) =>
			t.id.startsWith('core:entry/freeform.'),
		)
		assert.deepEqual(
			derived.map((t) => t.id),
			['core:entry/freeform.things@1', 'core:entry/freeform.conditions@1'],
		)
		assert.deepEqual(plain(derived), [
			{
				id: 'core:entry/freeform.things@1',
				i18n: {
					name: {
						en: 'Things',
					},
					description: {
						en: 'What a character carries, or what lies in a place.',
					},
				},
				kind: 'entry',
				ports: {},
				entryShape: {
					roles: {
						title: 'title',
						key: 'keys',
						priority: 'priority',
						embedText: ['title', 'content'],
						parent: 'anchorEntryId',
					},
					render: 'core:var/world-lore@1',
					sourceKind: 'worldLore',
					amendMode: 'amend',
					fields: {
						name: {
							type: 'string',
							required: true,
							label: {
								en: 'Name',
							},
						},
						description: {
							type: 'text',
							required: true,
							label: {
								en: 'Description',
							},
						},
						prose: {
							type: 'text',
							label: {
								en: 'Prose',
							},
						},
						traits: {
							type: 'list',
							item: {
								type: 'string',
							},
							default: [],
							label: {
								en: 'Traits',
							},
						},
						equipped: {
							type: 'boolean',
							label: {
								en: 'Equipped',
							},
							description: {
								en: 'Worn, wielded or readied — what equip mechanics and passive gear read.',
							},
						},
						duration: {
							type: 'object',
							label: {
								en: 'Lasts',
							},
							fields: {
								units: {
									type: 'enum',
									of: [
										'round',
										'minute',
										'hour',
										'day',
										'turn',
										'scene',
										'until-removed',
									],
									members: [
										{
											key: 'round',
											label: {
												en: 'Rounds',
											},
										},
										{
											key: 'minute',
											label: {
												en: 'Minutes',
											},
										},
										{
											key: 'hour',
											label: {
												en: 'Hours',
											},
										},
										{
											key: 'day',
											label: {
												en: 'Days',
											},
										},
										{
											key: 'turn',
											label: {
												en: 'Turns',
											},
										},
										{
											key: 'scene',
											label: {
												en: 'Scene',
											},
										},
										{
											key: 'until-removed',
											label: {
												en: 'Until removed',
											},
										},
									],
									required: true,
									label: {
										en: 'Units',
									},
								},
								value: {
									type: 'integer',
									min: 1,
									label: {
										en: 'How many',
									},
								},
								expiry: {
									type: 'enum',
									of: [
										'turn-start',
										'turn-end',
										'rest',
										'scene-end',
										'elapsed',
										'never',
									],
									members: [
										{
											key: 'turn-start',
											label: {
												en: 'Start of turn',
											},
										},
										{
											key: 'turn-end',
											label: {
												en: 'End of turn',
											},
										},
										{
											key: 'rest',
											label: {
												en: 'A rest',
											},
										},
										{
											key: 'scene-end',
											label: {
												en: 'End of scene',
											},
										},
										{
											key: 'elapsed',
											label: {
												en: 'When time runs out',
											},
										},
										{
											key: 'never',
											label: {
												en: 'Never on its own',
											},
										},
									],
									label: {
										en: 'Ends at',
									},
								},
								startedAt: {
									type: 'object',
									label: {
										en: 'Started',
									},
									fields: {
										turn: {
											type: 'integer',
											min: 0,
											label: {
												en: 'Turn',
											},
										},
										messageId: {
											type: 'integer',
											min: 1,
											label: {
												en: 'Message',
											},
										},
										clock: {
											type: 'object',
											label: {
												en: 'Story time',
											},
										},
									},
								},
								spent: {
									type: 'integer',
									min: 0,
									label: {
										en: 'Spent',
									},
								},
							},
						},
						priority: {
							type: 'integer',
							label: {
								en: 'Priority',
							},
							description: {
								en: 'A manual 1–3 boost. Higher wins ties against entries that scored the same.',
							},
							min: 1,
							max: 3,
							default: 1,
							queryable: true,
							sortable: true,
							embedded: false,
							injected: true,
						},
						supply: {
							type: 'enum',
							of: ['unique', 'limited', 'unlimited'],
							label: {
								en: 'Supply',
							},
							description: {
								en: 'How many of it the world has: one, a limited number, or as many as anybody likes.',
							},
							default: 'unlimited',
							queryable: true,
							sortable: false,
							embedded: false,
							injected: false,
						},
						supplyLimit: {
							type: 'integer',
							label: {
								en: 'How many exist',
							},
							description: {
								en: 'For a limited supply: how many of it the world has. Ignored otherwise.',
							},
							min: 1,
							queryable: false,
							sortable: false,
							embedded: false,
							injected: false,
						},
					},
				},
			},
			{
				id: 'core:entry/freeform.conditions@1',
				i18n: {
					name: {
						en: 'Conditions',
					},
					description: {
						en: 'What ails or marks a character — hurt, tired, inspired — and for how long.',
					},
				},
				kind: 'entry',
				ports: {},
				entryShape: {
					roles: {
						title: 'title',
						key: 'keys',
						priority: 'priority',
						embedText: ['title', 'content'],
						parent: 'anchorEntryId',
					},
					render: 'core:var/world-lore@1',
					sourceKind: 'worldLore',
					amendMode: 'amend',
					fields: {
						name: {
							type: 'string',
							required: true,
							label: {
								en: 'Name',
							},
						},
						description: {
							type: 'text',
							required: true,
							label: {
								en: 'Description',
							},
						},
						prose: {
							type: 'text',
							label: {
								en: 'Prose',
							},
						},
						traits: {
							type: 'list',
							item: {
								type: 'string',
							},
							default: [],
							label: {
								en: 'Traits',
							},
						},
						equipped: {
							type: 'boolean',
							label: {
								en: 'Equipped',
							},
							description: {
								en: 'Worn, wielded or readied — what equip mechanics and passive gear read.',
							},
						},
						duration: {
							type: 'object',
							label: {
								en: 'Lasts',
							},
							fields: {
								units: {
									type: 'enum',
									of: [
										'round',
										'minute',
										'hour',
										'day',
										'turn',
										'scene',
										'until-removed',
									],
									members: [
										{
											key: 'round',
											label: {
												en: 'Rounds',
											},
										},
										{
											key: 'minute',
											label: {
												en: 'Minutes',
											},
										},
										{
											key: 'hour',
											label: {
												en: 'Hours',
											},
										},
										{
											key: 'day',
											label: {
												en: 'Days',
											},
										},
										{
											key: 'turn',
											label: {
												en: 'Turns',
											},
										},
										{
											key: 'scene',
											label: {
												en: 'Scene',
											},
										},
										{
											key: 'until-removed',
											label: {
												en: 'Until removed',
											},
										},
									],
									required: true,
									label: {
										en: 'Units',
									},
								},
								value: {
									type: 'integer',
									min: 1,
									label: {
										en: 'How many',
									},
								},
								expiry: {
									type: 'enum',
									of: [
										'turn-start',
										'turn-end',
										'rest',
										'scene-end',
										'elapsed',
										'never',
									],
									members: [
										{
											key: 'turn-start',
											label: {
												en: 'Start of turn',
											},
										},
										{
											key: 'turn-end',
											label: {
												en: 'End of turn',
											},
										},
										{
											key: 'rest',
											label: {
												en: 'A rest',
											},
										},
										{
											key: 'scene-end',
											label: {
												en: 'End of scene',
											},
										},
										{
											key: 'elapsed',
											label: {
												en: 'When time runs out',
											},
										},
										{
											key: 'never',
											label: {
												en: 'Never on its own',
											},
										},
									],
									label: {
										en: 'Ends at',
									},
								},
								startedAt: {
									type: 'object',
									label: {
										en: 'Started',
									},
									fields: {
										turn: {
											type: 'integer',
											min: 0,
											label: {
												en: 'Turn',
											},
										},
										messageId: {
											type: 'integer',
											min: 1,
											label: {
												en: 'Message',
											},
										},
										clock: {
											type: 'object',
											label: {
												en: 'Story time',
											},
										},
									},
								},
								spent: {
									type: 'integer',
									min: 0,
									label: {
										en: 'Spent',
									},
								},
							},
						},
						lasts: {
							type: 'string',
							label: {
								en: 'Lasts',
							},
							description: {
								en: 'How long it lasts, in story time — “until morning”, “three days”.',
							},
						},
						priority: {
							type: 'integer',
							label: {
								en: 'Priority',
							},
							description: {
								en: 'A manual 1–3 boost. Higher wins ties against entries that scored the same.',
							},
							min: 1,
							max: 3,
							default: 1,
							queryable: true,
							sortable: true,
							embedded: false,
							injected: true,
						},
						supply: {
							type: 'enum',
							of: ['unique', 'limited', 'unlimited'],
							label: {
								en: 'Supply',
							},
							description: {
								en: 'How many of it the world has: one, a limited number, or as many as anybody likes.',
							},
							default: 'unlimited',
							queryable: true,
							sortable: false,
							embedded: false,
							injected: false,
						},
						supplyLimit: {
							type: 'integer',
							label: {
								en: 'How many exist',
							},
							description: {
								en: 'For a limited supply: how many of it the world has. Ignored otherwise.',
							},
							min: 1,
							queryable: false,
							sortable: false,
							embedded: false,
							injected: false,
						},
					},
				},
			},
		])
		assert.deepEqual(derived.map(digest), ['2e6c3f18f24326fc', 'ae7a6a748dd5c5e5'])
	})

	test('the entry type declarations derived from it, in full', () => {
		const decls = rulesetEntryTypeDecls(freeform(), cat.ENTRY_UNIVERSAL_PARTS)
		assert.deepEqual(
			decls.map((t) => t.id),
			['core:entry/freeform.things@1', 'core:entry/freeform.conditions@1'],
		)
		assert.deepEqual(plain(decls), [
			{
				roles: {
					title: 'title',
					key: 'keys',
					priority: 'priority',
					embedText: ['title', 'content'],
					parent: 'anchorEntryId',
				},
				render: 'core:var/world-lore@1',
				sourceKind: 'worldLore',
				amendMode: 'amend',
				id: 'core:entry/freeform.things@1',
				i18n: {
					name: {
						en: 'Things',
					},
					description: {
						en: 'What a character carries, or what lies in a place.',
					},
				},
				fields: {
					name: {
						type: 'string',
						required: true,
						label: {
							en: 'Name',
						},
					},
					description: {
						type: 'text',
						required: true,
						label: {
							en: 'Description',
						},
					},
					prose: {
						type: 'text',
						label: {
							en: 'Prose',
						},
					},
					traits: {
						type: 'list',
						item: {
							type: 'string',
						},
						default: [],
						label: {
							en: 'Traits',
						},
					},
					equipped: {
						type: 'boolean',
						label: {
							en: 'Equipped',
						},
						description: {
							en: 'Worn, wielded or readied — what equip mechanics and passive gear read.',
						},
					},
					duration: {
						type: 'object',
						label: {
							en: 'Lasts',
						},
						fields: {
							units: {
								type: 'enum',
								of: [
									'round',
									'minute',
									'hour',
									'day',
									'turn',
									'scene',
									'until-removed',
								],
								members: [
									{
										key: 'round',
										label: {
											en: 'Rounds',
										},
									},
									{
										key: 'minute',
										label: {
											en: 'Minutes',
										},
									},
									{
										key: 'hour',
										label: {
											en: 'Hours',
										},
									},
									{
										key: 'day',
										label: {
											en: 'Days',
										},
									},
									{
										key: 'turn',
										label: {
											en: 'Turns',
										},
									},
									{
										key: 'scene',
										label: {
											en: 'Scene',
										},
									},
									{
										key: 'until-removed',
										label: {
											en: 'Until removed',
										},
									},
								],
								required: true,
								label: {
									en: 'Units',
								},
							},
							value: {
								type: 'integer',
								min: 1,
								label: {
									en: 'How many',
								},
							},
							expiry: {
								type: 'enum',
								of: [
									'turn-start',
									'turn-end',
									'rest',
									'scene-end',
									'elapsed',
									'never',
								],
								members: [
									{
										key: 'turn-start',
										label: {
											en: 'Start of turn',
										},
									},
									{
										key: 'turn-end',
										label: {
											en: 'End of turn',
										},
									},
									{
										key: 'rest',
										label: {
											en: 'A rest',
										},
									},
									{
										key: 'scene-end',
										label: {
											en: 'End of scene',
										},
									},
									{
										key: 'elapsed',
										label: {
											en: 'When time runs out',
										},
									},
									{
										key: 'never',
										label: {
											en: 'Never on its own',
										},
									},
								],
								label: {
									en: 'Ends at',
								},
							},
							startedAt: {
								type: 'object',
								label: {
									en: 'Started',
								},
								fields: {
									turn: {
										type: 'integer',
										min: 0,
										label: {
											en: 'Turn',
										},
									},
									messageId: {
										type: 'integer',
										min: 1,
										label: {
											en: 'Message',
										},
									},
									clock: {
										type: 'object',
										label: {
											en: 'Story time',
										},
									},
								},
							},
							spent: {
								type: 'integer',
								min: 0,
								label: {
									en: 'Spent',
								},
							},
						},
					},
					priority: {
						type: 'integer',
						label: {
							en: 'Priority',
						},
						description: {
							en: 'A manual 1–3 boost. Higher wins ties against entries that scored the same.',
						},
						min: 1,
						max: 3,
						default: 1,
						queryable: true,
						sortable: true,
						embedded: false,
						injected: true,
					},
					supply: {
						type: 'enum',
						of: ['unique', 'limited', 'unlimited'],
						label: {
							en: 'Supply',
						},
						description: {
							en: 'How many of it the world has: one, a limited number, or as many as anybody likes.',
						},
						default: 'unlimited',
						queryable: true,
						sortable: false,
						embedded: false,
						injected: false,
					},
					supplyLimit: {
						type: 'integer',
						label: {
							en: 'How many exist',
						},
						description: {
							en: 'For a limited supply: how many of it the world has. Ignored otherwise.',
						},
						min: 1,
						queryable: false,
						sortable: false,
						embedded: false,
						injected: false,
					},
				},
			},
			{
				roles: {
					title: 'title',
					key: 'keys',
					priority: 'priority',
					embedText: ['title', 'content'],
					parent: 'anchorEntryId',
				},
				render: 'core:var/world-lore@1',
				sourceKind: 'worldLore',
				amendMode: 'amend',
				id: 'core:entry/freeform.conditions@1',
				i18n: {
					name: {
						en: 'Conditions',
					},
					description: {
						en: 'What ails or marks a character — hurt, tired, inspired — and for how long.',
					},
				},
				fields: {
					name: {
						type: 'string',
						required: true,
						label: {
							en: 'Name',
						},
					},
					description: {
						type: 'text',
						required: true,
						label: {
							en: 'Description',
						},
					},
					prose: {
						type: 'text',
						label: {
							en: 'Prose',
						},
					},
					traits: {
						type: 'list',
						item: {
							type: 'string',
						},
						default: [],
						label: {
							en: 'Traits',
						},
					},
					equipped: {
						type: 'boolean',
						label: {
							en: 'Equipped',
						},
						description: {
							en: 'Worn, wielded or readied — what equip mechanics and passive gear read.',
						},
					},
					duration: {
						type: 'object',
						label: {
							en: 'Lasts',
						},
						fields: {
							units: {
								type: 'enum',
								of: [
									'round',
									'minute',
									'hour',
									'day',
									'turn',
									'scene',
									'until-removed',
								],
								members: [
									{
										key: 'round',
										label: {
											en: 'Rounds',
										},
									},
									{
										key: 'minute',
										label: {
											en: 'Minutes',
										},
									},
									{
										key: 'hour',
										label: {
											en: 'Hours',
										},
									},
									{
										key: 'day',
										label: {
											en: 'Days',
										},
									},
									{
										key: 'turn',
										label: {
											en: 'Turns',
										},
									},
									{
										key: 'scene',
										label: {
											en: 'Scene',
										},
									},
									{
										key: 'until-removed',
										label: {
											en: 'Until removed',
										},
									},
								],
								required: true,
								label: {
									en: 'Units',
								},
							},
							value: {
								type: 'integer',
								min: 1,
								label: {
									en: 'How many',
								},
							},
							expiry: {
								type: 'enum',
								of: [
									'turn-start',
									'turn-end',
									'rest',
									'scene-end',
									'elapsed',
									'never',
								],
								members: [
									{
										key: 'turn-start',
										label: {
											en: 'Start of turn',
										},
									},
									{
										key: 'turn-end',
										label: {
											en: 'End of turn',
										},
									},
									{
										key: 'rest',
										label: {
											en: 'A rest',
										},
									},
									{
										key: 'scene-end',
										label: {
											en: 'End of scene',
										},
									},
									{
										key: 'elapsed',
										label: {
											en: 'When time runs out',
										},
									},
									{
										key: 'never',
										label: {
											en: 'Never on its own',
										},
									},
								],
								label: {
									en: 'Ends at',
								},
							},
							startedAt: {
								type: 'object',
								label: {
									en: 'Started',
								},
								fields: {
									turn: {
										type: 'integer',
										min: 0,
										label: {
											en: 'Turn',
										},
									},
									messageId: {
										type: 'integer',
										min: 1,
										label: {
											en: 'Message',
										},
									},
									clock: {
										type: 'object',
										label: {
											en: 'Story time',
										},
									},
								},
							},
							spent: {
								type: 'integer',
								min: 0,
								label: {
									en: 'Spent',
								},
							},
						},
					},
					lasts: {
						type: 'string',
						label: {
							en: 'Lasts',
						},
						description: {
							en: 'How long it lasts, in story time — “until morning”, “three days”.',
						},
					},
					priority: {
						type: 'integer',
						label: {
							en: 'Priority',
						},
						description: {
							en: 'A manual 1–3 boost. Higher wins ties against entries that scored the same.',
						},
						min: 1,
						max: 3,
						default: 1,
						queryable: true,
						sortable: true,
						embedded: false,
						injected: true,
					},
					supply: {
						type: 'enum',
						of: ['unique', 'limited', 'unlimited'],
						label: {
							en: 'Supply',
						},
						description: {
							en: 'How many of it the world has: one, a limited number, or as many as anybody likes.',
						},
						default: 'unlimited',
						queryable: true,
						sortable: false,
						embedded: false,
						injected: false,
					},
					supplyLimit: {
						type: 'integer',
						label: {
							en: 'How many exist',
						},
						description: {
							en: 'For a limited supply: how many of it the world has. Ignored otherwise.',
						},
						min: 1,
						queryable: false,
						sortable: false,
						embedded: false,
						injected: false,
					},
				},
			},
		])
	})

	test('the entry types it makes entryable: exits and notes stay out', () => {
		assert.deepEqual(rulesetEntryable(rulesetSections(freeform())), ['things', 'conditions'])
		assert.deepEqual(rulesetEntryable(freeform() as never), ['things', 'conditions'])
	})

	test('its sections: a digest of the whole, and the literal of each part a host reads', () => {
		const s = rulesetSections(freeform())
		assert.deepEqual(Object.keys(s), ['entryTypes', 'outcomes', 'time'])
		assert.equal(digest(s), '15e6f10aae62f5e6')
		assert.equal(s.options, undefined)
		assert.deepEqual(plain(s.time), {
			unit: 'scene',
		})
		assert.deepEqual(plain(s.outcomes), [
			{
				id: 'disaster',
				label: {
					en: 'It goes badly wrong',
				},
				five: 'crit-fail',
			},
			{
				id: 'setback',
				label: {
					en: 'It fails',
				},
				five: 'fail',
			},
			{
				id: 'cost',
				label: {
					en: 'It works, at a cost',
				},
				five: 'partial',
			},
			{
				id: 'works',
				label: {
					en: 'It works',
				},
				five: 'success',
			},
			{
				id: 'triumph',
				label: {
					en: 'It goes better than hoped',
				},
				five: 'crit',
			},
		])
		const entryTypes = (s.entryTypes ?? []).map((e) => ({
			id: e.id,
			visibility: e.visibility,
			tags: e.tags,
			holders: e.holders,
			renderDepth: e.renderDepth,
			entryable: e.entryable,
		}))
		assert.deepEqual(plain(entryTypes), [
			{
				id: 'things',
				tags: ['gear'],
				holders: ['cast', 'location'],
			},
			{
				id: 'conditions',
				tags: ['condition'],
				renderDepth: 'summary',
			},
			{
				id: 'exits',
				tags: ['exit'],
				holders: ['location'],
				renderDepth: 'index',
				entryable: false,
			},
			{
				id: 'notes',
				tags: ['note'],
				renderDepth: 'index',
				entryable: false,
			},
		])
	})

	test('its options: no settings, no presets', () => {
		assert.equal(rulesetSections(freeform()).options, undefined)
		assert.deepEqual(settingsOf(freeform()), {})
		assert.deepEqual(presetsOf(freeform()), [])
	})

	test('its conventions', () => {
		assert.deepEqual(plain(normaliseRuleset(freeform()).conventions), {
			time: {
				unit: 'scene',
			},
			methods: {},
			degrees: {
				bands: [
					{
						id: 'disaster',
						label: {
							en: 'It goes badly wrong',
						},
						five: 'crit-fail',
					},
					{
						id: 'setback',
						label: {
							en: 'It fails',
						},
						five: 'fail',
					},
					{
						id: 'cost',
						label: {
							en: 'It works, at a cost',
						},
						five: 'partial',
					},
					{
						id: 'works',
						label: {
							en: 'It works',
						},
						five: 'success',
					},
					{
						id: 'triumph',
						label: {
							en: 'It goes better than hoped',
						},
						five: 'crit',
					},
				],
			},
		})
	})

	test('its selectors, whether it decides, what it provides', () => {
		assert.deepEqual(plain([...rulesetSelectors(freeform()).entries()]), [])
		assert.equal(rulesetDecides(freeform()), false)
		assert.deepEqual(plain(rulesetProvides(freeform())), {
			verbs: [],
			slots: [],
			pieces: ['things', 'conditions', 'exits', 'notes'],
			conditions: true,
			casting: false,
			dice: false,
			chance: false,
			methods: [],
			tags: ['gear', 'condition', 'exit', 'note'],
			tagged: true,
			scripted: [],
			decides: false,
			attributeTags: [],
			zoneTags: ['inventory'],
		})
	})

	test('its context: repertoire ids and the time unit', () => {
		const ctx = rulesetContext(freeform())
		assert.deepEqual(plain({ ...ctx, repertoires: [...ctx.repertoires.keys()] }), {
			ruleset: 'core:ruleset/freeform@1',
			selectors: [],
			families: [],
			ownStats: [],
			repertoires: ['things', 'conditions', 'exits', 'notes'],
			timeUnit: 'scene',
			rollsDice: false,
		})
	})

	test('the document the editor reads, in sections', () => {
		assert.equal(digest(rulesetInSections(rulesetDocumentOf(freeform()))), '34369a50fbdf7f3f')
	})
})
