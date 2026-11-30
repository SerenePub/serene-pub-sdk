/**
 * `core:query/earlier-scenes@1` reads the story channel named by its optional
 * in-port `channel`; absent, `main` (CP8, owner 2026-11-20).
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { compile, sessionEvents, spec, suppliesOf, use, validate } from '@serene-pub/sdk'
import * as C from '@serene-pub/contracts'

const build = (wireChannel: boolean) => {
	const b: any = spec('acme.scenes:reply', { version: '1.0.0' })
		.inlet('input', C.userMessage.v1(), {
			genre: use('core:genre/story'),
			event: sessionEvents.messageRespond,
		})
		.query('scenes', ($: any) =>
			C.earlierScenes.v1({
				scope: $.input.sessionScope,
				...(wireChannel ? { channel: $.input.channel } : {}),
			}),
		)
	return compile(b.build())
}

const errors = (wireChannel: boolean) => validate(build(wireChannel)).filter((f) => f.severity === 'error')

describe('earlier-scenes · channel', () => {
	test('declares channel as an in-port', () => {
		assert.ok(suppliesOf(C.earlierScenes).ports.includes('channel'))
	})
	test('a node built without channel validates', () => {
		assert.deepEqual(errors(false), [])
	})
	test('a node wiring channel to a text value validates', () => {
		assert.deepEqual(errors(true), [])
	})
})
