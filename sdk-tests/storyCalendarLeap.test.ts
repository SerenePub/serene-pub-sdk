/**
 * The real leap rule (`skipEvery` / `keepEvery`) and the `real-calendar` preset,
 * and the proof that `twelve-months` did not move: its table is pinned as
 * literals taken from the code before the rule existed.
 */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'

import {
	advanceStoryTime,
	formatStoryTime,
	parseStoryCalendar,
	STORY_CALENDAR_PRESETS,
	storyCalendarProblems,
	storyDayIndex,
	storyDaysInMonth,
	storyLeapLevels,
	storyTimeOfDayIndex,
	storyTimeProblem,
	STORY_LEAP_MAX_LEVELS,
	type StoryCalendar,
	type StoryLeapRule,
} from '@serene-pub/sdk'

const preset = (id: string) => STORY_CALENDAR_PRESETS.find((p) => p.id === id)!.calendar
const TWELVE = preset('twelve-months')

const MONTHS = [
	{ name: 'January', days: 31 },
	{ name: 'February', days: 28 },
	{ name: 'March', days: 31 },
	{ name: 'April', days: 30 },
	{ name: 'May', days: 31 },
	{ name: 'June', days: 30 },
	{ name: 'July', days: 31 },
	{ name: 'August', days: 31 },
	{ name: 'September', days: 30 },
	{ name: 'October', days: 31 },
	{ name: 'November', days: 30 },
	{ name: 'December', days: 31 },
]
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

describe('twelve-months did not move (owner 2026-11-16: the safest option for existing lorebooks)', () => {
	test('the preset object is pinned', () => {
		assert.deepEqual(TWELVE, {
			months: MONTHS,
			weekdays: WEEK,
			firstWeekday: 0,
			yearLabel: 'Year',
			leap: { every: 4, month: 2 },
		})
	})

	// Literals taken from the code before the rule existed.
	const TABLE = [
		{ t: { year: 1, month: 1, day: 1 }, i: 0, f: 'Monday, 1 January, Year 1' },
		{ t: { year: 4, month: 2, day: 29 }, i: 1154, f: 'Sunday, 29 February, Year 4' },
		{ t: { year: 100, month: 2, day: 29 }, i: 36218, f: 'Monday, 29 February, Year 100' },
		{ t: { year: 1900, month: 2, day: 29 }, i: 693668, f: 'Thursday, 29 February, Year 1900' },
		{ t: { year: 2000, month: 2, day: 29 }, i: 730193, f: 'Wednesday, 29 February, Year 2000' },
		{ t: { year: 2026, month: 11, day: 16 }, i: 739950, f: 'Tuesday, 16 November, Year 2026' },
		{ t: { year: 2100, month: 2, day: 29 }, i: 766718, f: 'Tuesday, 29 February, Year 2100' },
		{ t: { year: 0, month: 12, day: 31 }, i: -1, f: 'Sunday, 31 December, Year 0' },
		{ t: { year: -3, month: 3, day: 1 }, i: -1402, f: 'Saturday, 1 March, Year -3' },
	]
	for (const row of TABLE)
		test(`${row.f}`, () => {
			assert.equal(storyDayIndex(row.t, TWELVE), row.i)
			assert.equal(formatStoryTime(row.t, TWELVE), row.f)
			assert.deepEqual(storyTimeOfDayIndex(row.i, TWELVE), row.t)
		})
})

describe('the real calendar preset', () => {
	const REAL = preset('real-calendar')

	test('is the twelve months with the real leap rule', () => {
		assert.deepEqual(REAL, {
			months: MONTHS,
			weekdays: WEEK,
			firstWeekday: 0,
			yearLabel: '',
			leap: { every: 4, month: 2, skipEvery: 100, keepEvery: 400 },
		})
		assert.deepEqual(storyCalendarProblems(REAL), [])
	})

	test('firstWeekday 0: 1 January, year 1 is a Monday (proleptic Gregorian)', () => {
		const d = new Date(Date.UTC(2000, 0, 1))
		d.setUTCFullYear(1, 0, 1)
		assert.equal(d.getUTCDay(), 1)
		assert.equal(formatStoryTime({ year: 1, month: 1, day: 1 }, REAL), 'Monday, 1 January, 1')
	})

	test('prints today’s real weekday for an injected instant, year as the bare number', () => {
		const cases: Array<[string, string]> = [
			['2026-11-16T12:00:00Z', 'Monday, 16 November, 2026'],
			['2000-02-29T00:00:00Z', 'Tuesday, 29 February, 2000'],
			['2100-03-01T00:00:00Z', 'Monday, 1 March, 2100'],
		]
		for (const [iso, spelled] of cases) {
			const d = new Date(iso)
			const t = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
			assert.equal(formatStoryTime(t, REAL), spelled)
		}
	})

	test('29 February: 2000 and 2400 yes, 1900 and 2100 no', () => {
		for (const y of [2000, 2400]) assert.equal(storyTimeProblem({ year: y, month: 2, day: 29 }, REAL), null)
		for (const y of [1900, 2100]) assert.notEqual(storyTimeProblem({ year: y, month: 2, day: 29 }, REAL), null)
	})

	test('year 0 is a leap year, as in astronomical counting', () => {
		assert.equal(storyDaysInMonth(0, 2, REAL), 29)
		assert.equal(storyDaysInMonth(-100, 2, REAL), 28)
		assert.equal(storyDaysInMonth(-400, 2, REAL), 29)
	})

	test('agrees with JavaScript’s Date, 1600–2400', () => {
		const utc = (y: number, m: number, d: number) => {
			const x = new Date(Date.UTC(2000, 0, 1))
			x.setUTCFullYear(y, m, d)
			return x
		}
		const fixed = [1600, 1700, 1800, 1899, 1900, 2000, 2024, 2026, 2100, 2399, 2400]
		const years = new Set(fixed)
		for (let y = 1600; y <= 2400; y += 7) years.add(y)
		const anchor = utc(2000, 0, 1).getTime()
		const idx0 = storyDayIndex({ year: 2000, month: 1, day: 1 }, REAL)!
		for (const y of [...years].sort((a, b) => a - b)) {
			const feb = (utc(y, 2, 0).getUTCDate())
			assert.equal(storyDaysInMonth(y, 2, REAL), feb, `February ${y}`)
			let prev: number | null = null
			for (let m = 0; m < 12; m++) {
				const len = utc(y, m + 1, 0).getUTCDate()
				assert.equal(storyDaysInMonth(y, m + 1, REAL), len)
				for (let d = 1; d <= len; d++) {
					const t = { year: y, month: m + 1, day: d }
					const i = storyDayIndex(t, REAL)!
					assert.deepEqual(storyTimeOfDayIndex(i, REAL), t)
					const js = utc(y, m, d)
					assert.equal(i - idx0, Math.round((js.getTime() - anchor) / 86400000), `${y}-${m + 1}-${d}`)
					if (prev !== null) assert.equal(i - prev, 1)
					prev = i
					const weekday = WEEK[(js.getUTCDay() + 6) % 7]
					assert.ok(formatStoryTime(t, REAL).startsWith(`${weekday}, `), `${y}-${m + 1}-${d}`)
				}
			}
		}
	})

	test('advances across 28 Feb 2100 and 28 Feb 2000', () => {
		assert.deepEqual(advanceStoryTime({ year: 2100, month: 2, day: 28 }, 1, 'days', REAL), {
			time: { year: 2100, month: 3, day: 1 },
		})
		assert.deepEqual(advanceStoryTime({ year: 2000, month: 2, day: 28 }, 1, 'days', REAL), {
			time: { year: 2000, month: 2, day: 29 },
		})
	})
})

describe('the leap rule’s exceptions', () => {
	const withLeap = (leap: object) => ({ ...TWELVE, leap }) as unknown as StoryCalendar

	test('the real rule passes; an old { every, month } rule passes unchanged', () => {
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, skipEvery: 100, keepEvery: 400 })), [])
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2 })), [])
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, skipEvery: 100 })), [])
	})

	test('each fault gives its sentence', () => {
		const skipFault = 'A leap rule’s skipped years must be a whole number, a multiple of its leap years.'
		const keepFault = 'A leap rule’s kept years must be a whole number, a multiple of its skipped years.'
		const needsSkip = 'A leap rule can keep years only when it skips some.'
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, skipEvery: 10 })), [skipFault])
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, skipEvery: 0 })), [skipFault])
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, skipEvery: 100, keepEvery: 150 })), [keepFault])
		assert.deepEqual(storyCalendarProblems(withLeap({ every: 4, month: 2, keepEvery: 400 })), [needsSkip])
	})

	test('parseStoryCalendar keeps both exceptions and still drops unknown keys', () => {
		const out = parseStoryCalendar(withLeap({ every: 4, month: 2, skipEvery: 100, keepEvery: 400, junk: 1 }))!
		assert.deepEqual(out.leap, { every: 4, month: 2, skipEvery: 100, keepEvery: 400 })
		const old = parseStoryCalendar(withLeap({ every: 4, month: 2 }))!
		assert.deepEqual(old.leap, { every: 4, month: 2 })
	})
})

describe('a rule of one to three levels counts exactly as before', () => {
	// Literals taken from the code before levels beyond three existed:
	// over years -200…400, each year's day index of 1 January, then the length
	// of month 2, folded into a checksum, a sum, and spot values.
	const checksum = (list: number[]) => {
		let h = 7
		for (const n of list) h = (((h * 31 + n) % 2147483647) + 2147483647) % 2147483647
		return h
	}
	const CASES: { rule: object; h: number; sum: number; spots: number[][] }[] = [
		{
			rule: { every: 3, skipEvery: 9, keepEvery: 27 },
			h: 1422749960,
			sum: 21749320,
			spots: [[-73417, 28], [-731, 28], [-366, 29], [0, 28], [9496, 29], [145738, 28]],
		},
		{
			rule: { every: 4, skipEvery: 4, keepEvery: 4 },
			h: 1240368201,
			sum: 21748763,
			spots: [[-73416, 29], [-731, 28], [-366, 29], [0, 28], [9496, 28], [145734, 29]],
		},
		{
			rule: { every: 2, skipEvery: 6 },
			h: 1032147027,
			sum: 21754097,
			spots: [[-73432, 29], [-730, 28], [-365, 28], [0, 28], [9499, 28], [145768, 29]],
		},
		{
			rule: { every: 4 },
			h: 1240368201,
			sum: 21748763,
			spots: [[-73416, 29], [-731, 28], [-366, 29], [0, 28], [9496, 28], [145734, 29]],
		},
	]
	for (const c of CASES) {
		test(JSON.stringify(c.rule), () => {
			const cal = { ...TWELVE, leap: { ...c.rule, month: 2 } } as unknown as StoryCalendar
			const idx: number[] = []
			const len: number[] = []
			for (let y = -200; y <= 400; y++) {
				idx.push(storyDayIndex({ year: y, month: 1, day: 1 }, cal)!)
				len.push(storyDaysInMonth(y, 2, cal))
			}
			const all = [...idx, ...len]
			assert.equal(checksum(all), c.h)
			assert.equal(
				all.reduce((a, b) => a + b, 0),
				c.sum,
			)
			const spot = (y: number) => [storyDayIndex({ year: y, month: 1, day: 1 }, cal)!, storyDaysInMonth(y, 2, cal)]
			assert.deepEqual([-200, -1, 0, 1, 27, 400].map(spot), c.spots)
		})
	}
})

describe('a rule of many levels', () => {
	const calOf = (leap: object) => ({ ...TWELVE, leap: { ...leap, month: 2 } }) as unknown as StoryCalendar

	// Written independently of the SDK: the last level that divides a year
	// decides; an even position adds the day, an odd one takes it away.
	const bruteLeap = (year: number, levels: number[]) => {
		let last = -1
		levels.forEach((n, i) => {
			if (year % n === 0) last = i
		})
		return last >= 0 && last % 2 === 0
	}
	const bruteYearDays = (year: number, levels: number[]) => 365 + (bruteLeap(year, levels) ? 1 : 0)
	const bruteJan1 = (year: number, levels: number[]) => {
		let n = 0
		if (year >= 1) for (let y = 1; y < year; y++) n += bruteYearDays(y, levels)
		else for (let y = year; y < 1; y++) n -= bruteYearDays(y, levels)
		return n
	}

	const RULES: { name: string; rule: StoryLeapRule }[] = [
		{ name: 'four levels', rule: { every: 4, month: 2, skipEvery: 100, keepEvery: 400, more: [2000] } },
		{ name: 'five levels', rule: { every: 2, month: 2, skipEvery: 6, keepEvery: 18, more: [54, 162] } },
		{ name: 'eight levels', rule: { every: 2, month: 2, skipEvery: 4, keepEvery: 8, more: [16, 32, 64, 128, 256] } },
	]
	for (const { name, rule } of RULES) {
		const levels = storyLeapLevels(rule)
		const cal = calOf(rule)

		test(`${name}: day index of 1 January and the leap month's length, year -200 to 400`, () => {
			for (let y = -200; y <= 400; y++) {
				assert.equal(storyDayIndex({ year: y, month: 1, day: 1 }, cal), bruteJan1(y, levels), `jan 1, year ${y}`)
				assert.equal(storyDaysInMonth(y, 2, cal), 28 + (bruteLeap(y, levels) ? 1 : 0), `February, year ${y}`)
			}
		})

		test(`${name}: a day index reads back as its date`, () => {
			for (let y = -200; y <= 400; y += 7) {
				const feb = 28 + (bruteLeap(y, levels) ? 1 : 0)
				const dates = [
					{ year: y, month: 1, day: 1 },
					{ year: y, month: 2, day: feb },
					{ year: y, month: 12, day: 31 },
				]
				for (const d of dates) {
					const i = storyDayIndex(d, cal)!
					assert.deepEqual(storyTimeOfDayIndex(i, cal), d, `${y}-${d.month}-${d.day}`)
				}
			}
		})
	}

	test('storyLeapLevels lists the levels and stops at the first absent one', () => {
		assert.deepEqual(storyLeapLevels({ every: 4, month: 2 }), [4])
		assert.deepEqual(storyLeapLevels({ every: 4, month: 2, skipEvery: 100 }), [4, 100])
		assert.deepEqual(storyLeapLevels({ every: 4, month: 2, skipEvery: 100, keepEvery: 400 }), [4, 100, 400])
		assert.deepEqual(storyLeapLevels(RULES[1]!.rule), [2, 6, 18, 54, 162])
		assert.deepEqual(storyLeapLevels({ every: 4, month: 2, keepEvery: 400 }), [4])
	})

	test('the leap rule has at most eight levels', () => {
		assert.equal(STORY_LEAP_MAX_LEVELS, 8)
		const nine = { every: 2, skipEvery: 4, keepEvery: 8, more: [16, 32, 64, 128, 256, 512] }
		assert.deepEqual(storyCalendarProblems(calOf(nine)), ['A leap rule has at most 8 levels.'])
		assert.deepEqual(storyCalendarProblems(calOf({ ...nine, more: [16, 32, 64, 128, 256] })), [])
	})

	test('each fault of the further levels gives its sentence', () => {
		const further = 'Each further level of a leap rule must be a whole number, a multiple of the level before.'
		const base = { every: 4, skipEvery: 100, keepEvery: 400 }
		assert.deepEqual(storyCalendarProblems(calOf({ ...base, more: [400] })), [])
		assert.deepEqual(storyCalendarProblems(calOf({ ...base, more: [1000] })), [further])
		assert.deepEqual(storyCalendarProblems(calOf({ ...base, more: [800, 1000, 0] })), [further])
		assert.deepEqual(storyCalendarProblems(calOf({ ...base, more: 'x' })), [further])
		assert.deepEqual(storyCalendarProblems(calOf({ every: 4, skipEvery: 100, more: [400] })), [
			'A leap rule can add more levels only after its kept years.',
		])
	})

	test('parseStoryCalendar copies more, and drops an empty one', () => {
		const more = [2000]
		const out = parseStoryCalendar(calOf({ every: 4, skipEvery: 100, keepEvery: 400, more }))!
		assert.deepEqual(out.leap, { every: 4, month: 2, skipEvery: 100, keepEvery: 400, more: [2000] })
		assert.notEqual(out.leap!.more, more)
		const empty = parseStoryCalendar(calOf({ every: 4, skipEvery: 100, keepEvery: 400, more: [] }))!
		assert.deepEqual(empty.leap, { every: 4, month: 2, skipEvery: 100, keepEvery: 400 })
	})
})
