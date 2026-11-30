// Host elements 1.8: `audio` takes `playing`, core's alone (heading audio control, 2026-10-29).
// Imports the source, not dist, so it holds before the SDK is rebuilt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { receiverAttribute } from '../sdk/src/receiverRules.js'

test('audio `playing` is core\'s alone', () => {
	assert.deepEqual(receiverAttribute('audio', 'playing', '', 'core'), { value: '' })
	assert.ok('refused' in receiverAttribute('audio', 'playing', '', 'some-plugin'))
	assert.deepEqual(receiverAttribute('audio', 'playing', null, 'core'), { value: null })
})

test('no other element takes `playing`', () => {
	assert.ok('refused' in receiverAttribute('div', 'playing', '', 'core'))
})

// Host elements 1.10: `audio` takes `playlist`, a space-separated list of app media (spk-1, 2026-11-24).
test('audio `playlist` takes app media, space-separated, in core\'s box and a plugin\'s', () => {
	for (const owner of ['core', 'some-plugin']) {
		assert.deepEqual(receiverAttribute('audio', 'playlist', '/media/1 /media/2?v=x /session-assets/3', owner), {
			value: '/media/1 /media/2?v=x /session-assets/3',
		})
	}
	assert.deepEqual(receiverAttribute('audio', 'playlist', '  /media/1 /media/2  ', 'core'), { value: '/media/1 /media/2' })
})

test('audio `playlist` refuses another host, a dot segment and an empty list', () => {
	assert.ok('refused' in receiverAttribute('audio', 'playlist', '/media/1 https://example.com/a.mp3', 'core'))
	assert.ok('refused' in receiverAttribute('audio', 'playlist', '/media/1 ../etc/passwd', 'some-plugin'))
	assert.ok('refused' in receiverAttribute('audio', 'playlist', '/media/1 /media/../x', 'core'))
	assert.ok('refused' in receiverAttribute('audio', 'playlist', '   ', 'core'))
	assert.ok('refused' in receiverAttribute('audio', 'playlist', '', 'core'))
	assert.deepEqual(receiverAttribute('audio', 'playlist', null, 'core'), { value: null })
})

test('no other element takes `playlist`', () => {
	assert.ok('refused' in receiverAttribute('div', 'playlist', '/media/1', 'core'))
	assert.ok('refused' in receiverAttribute('video', 'playlist', '/media/1', 'core'))
})
