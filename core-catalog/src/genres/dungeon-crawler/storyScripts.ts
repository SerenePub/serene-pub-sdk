/**
 * 🚧 What the story turn's scripts share (PLAN-dungeon-crawler-2026-10-14,
 * features 5–14): the genre's ONE preamble (`preamble.ts`, AUDIT C7) and the
 * story turn's own rules on top of it — the round's declarations, who is out
 * of it, the clock, the leads and the Planner's answer checked — so
 * `story.ts`, `dice.ts`, `rest.ts` and `goal.ts` read one document one way.
 * No imports from those files (they import this), so no cycle.
 */

import { DUNGEON_CRAWLER_LEAD_WORDS } from './names.js'
import { DUNGEON_CRAWLER_NOT_FOR_DELTAS, DUNGEON_CRAWLER_PREAMBLE, seedScript } from './preamble.js'
export { DUNGEON_CRAWLER_NOT_FOR_DELTAS } from './preamble.js'
import { DUNGEON_CRAWLER_EXITS_JS } from './lore.js'

export { DUNGEON_CRAWLER_LEAD_WORDS }

/** A seeded data-transform row, reading and returning `value`. @internal */
export const storySeed = seedScript

/**
 * 🚧 How many round summaries the Planner's crib keeps (feature 5): the
 * newest forty lines of the Journal folio (`travelogue`), which already
 * holds one line a round — the crib reads them, it keeps no copy.
 * @experimental
 */
export const DUNGEON_CRAWLER_CRIB_ROUNDS = 40


/**
 * 🚧 The ops a delta may carry — the handler's (`set`, `add`, `spend`,
 * `remove`) and its checks (`hit`, `use`, `traverse`: the model asks for a
 * check, the handler rolls it). @internal
 */
export const DUNGEON_CRAWLER_DELTA_OPS = Object.freeze(['add', 'spend', 'set', 'remove', 'hit', 'use', 'traverse'] as const)

/**
 * The story turn's rules over the preamble: `CRIB_ROUNDS` (⏳ `HP_PER_LEVEL`
 * retired 2026-10-23: what a level brings is the session's rules', the
 * books' `levelHp`);
 * `sinceReply(msgs)` — this round's declarations; `fatesAfter` /
 * `keepFates` — who is out of the round; the clock (`storyNowClock`,
 * `addMinutes`, `clockLabel`); `hooks` — the open leads; the exit model
 * (`DUNGEON_CRAWLER_EXITS_JS`); and `checkPlan(raw)` — the Planner's answer
 * normalised, or `null` when it is unusable (no `narratorBrief`), its deltas
 * read from the session's rules' grammar (`asDelta`, S1) into the handler's.
 * The JSON schema is trusted for every enum (AUDIT C7): no op, attribute or
 * entry type is re-validated here. @internal
 */
export const DUNGEON_CRAWLER_STORY_PREAMBLE = `${DUNGEON_CRAWLER_PREAMBLE}
${DUNGEON_CRAWLER_EXITS_JS}
var CRIB_ROUNDS = ${DUNGEON_CRAWLER_CRIB_ROUNDS};
// This round's declarations — DUNGEON_CRAWLER_DECLARED_RULE (names.ts), read
// exactly as the host reads it for the round script (\`selection.sentSinceReply\`):
// the person lines after Story's newest visible reply. Hidden rows and
// narration (\`isNarratorResponse\`, a side note) neither end the window nor
// count in it. Oldest first.
function sinceReply(msgs) {
	var out = [];
	for (var i = (Array.isArray(msgs) ? msgs.length : 0) - 1; i >= 0; i--) {
		var m = msgs[i];
		if (!m || m.isHidden || m.isNarratorResponse) continue;
		if (m.role !== "user") break;
		out.unshift(m);
	}
	return out;
}
// The seats out of the round: every seat whose fate is not \`alive\` once
// \`changes\` land — the dead, and the taken out (down until a Rest) — by ref,
// read off the state rows (\`seats\`, \`seatsOf\`) and this turn's changes.
function fatesAfter(seats, changes) {
	var out = {};
	for (var i = 0; i < seats.length; i++) if (seats[i].fate && seats[i].fate !== "alive") out[seats[i].ref] = seats[i].fate;
	for (var j = 0; j < changes.length; j++) {
		var c = changes[j];
		if (!c || c.slot !== SL.fate) continue;
		if (c.value === "alive") delete out[c.owner]; else out[c.owner] = c.value;
	}
	return out;
}
// ⏳ The round script's mirror of \`fatesAfter\` (\`progress.fates\`), until its
// select point is handed the state and reads the fate rows itself
// (\`roundScript.ts\`). Rewritten from the state every turn and every Rest, so
// a retake that undid a death is righted by the next one; never an empty key.
function keepFates(progress, seats, changes) {
	var f = fatesAfter(seats, changes);
	for (var k in f) { progress.fates = f; return; }
	if (progress.fates) progress.fates = f;
}
// The fixed month lengths: only the no-calendar fallback (a free-form book,
// whose cast read delivers no calendar); a declared calendar's months win.
var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function pad(n) { return n < 10 ? "0" + n : String(n); }
function hasMonths(cal) { return Array.isArray(own(cal).months) && own(cal).months.length > 0; }
// A leap rule's levels in order — the SDK's \`storyLeapLevels\`: \`every\`, \`skipEvery\`,
// \`keepEvery\`, then \`more\`, stopping at the first absent level.
function leapLevels(leap) {
	var out = [];
	if (!leap.every) return out;
	out.push(leap.every);
	if (!leap.skipEvery) return out;
	out.push(leap.skipEvery);
	if (!leap.keepEvery) return out;
	out.push(leap.keepEvery);
	if (Array.isArray(leap.more)) {
		for (var i = 0; i < leap.more.length; i++) {
			if (!leap.more[i]) break;
			out.push(leap.more[i]);
		}
	}
	return out;
}
// Whether a year has the calendar's leap day — the SDK's \`isLeapYear\`: the
// leading levels that divide the year, odd in number.
function leapIn(leap, year) {
	var levels = leapLevels(leap);
	var count = 0;
	for (var i = 0; i < levels.length; i++) {
		if (year % levels[i] !== 0) break;
		count++;
	}
	return count % 2 === 1;
}
// A month's length in a year — the SDK's \`storyDaysInMonth\` (the leap day in
// its month when the year has it); the fixed lengths when there is no calendar.
function monthDays(year, mo, cal) {
	if (!hasMonths(cal)) return MONTH_DAYS[(mo - 1) % 12];
	return num(own(cal.months[mo - 1]).days, 0) + (own(cal.leap).month === mo && leapIn(own(cal.leap), year) ? 1 : 0);
}
function addMinutes(clock, minutes, calendar) {
	var m = /^(-?\\d+)-(\\d+)-(\\d+)(?:[ T](\\d{1,2}):(\\d{2}))?$/.exec(text(clock));
	if (!m || !(minutes > 0)) return text(clock) || null;
	var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
	var t = (m[4] ? Number(m[4]) : 0) * 60 + (m[5] ? Number(m[5]) : 0) + Math.round(minutes);
	d += Math.floor(t / 1440);
	t = t % 1440;
	var yearMonths = hasMonths(calendar) ? calendar.months.length : 12;
	while (d > monthDays(y, mo, calendar)) { d -= monthDays(y, mo, calendar); mo++; if (mo > yearMonths) { mo = 1; y++; } }
	return y + "-" + pad(mo) + "-" + pad(d) + " " + pad(Math.floor(t / 60)) + ":" + pad(t % 60);
}
// The session's story now, as the cast read carries it (2026-11-10), as the
// clock line the helpers here read: "<year>-<MM>-<DD>[ HH:MM]" from
// { year, month?, day?, hour?, minute? } — month and day default to 1, the
// time only when hour is a number; empty when there is no numeric year.
function storyNowClock(now) {
	var n = own(now);
	if (typeof n.year !== "number") return "";
	var out = n.year + "-" + pad(typeof n.month === "number" ? n.month : 1) + "-" + pad(typeof n.day === "number" ? n.day : 1);
	if (typeof n.hour === "number") out += " " + pad(n.hour) + ":" + pad(typeof n.minute === "number" ? n.minute : 0);
	return out;
}
// The story clock as the table reads it: "Day N" counts from the crawl's
// first day (the \`start\` clock is day 1; with none it is the clock being
// labelled), and the time — "Day 3, 16:30". The clock is the session's story
// clock (2026-11-10); said this way, never as a calendar date.
function clockDays(clock, calendar) {
	var m = /^(-?\\d+)-(\\d+)-(\\d+)(?:[ T](\\d{1,2}):(\\d{2}))?$/.exec(text(clock));
	if (!m) return null;
	var y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
	var cal = own(calendar);
	if (Array.isArray(cal.months) && cal.months.length) return { day: calendarDay(y, mo, day, cal), m: m };
	// No calendar: the crawl requires a timeline, so the cast read's calendar is
	// null only for a free-form book (never because the timeline is off) — a
	// plain 365-day year and the fixed month lengths.
	day += (y - 1) * 365;
	for (var i = 0; i < mo - 1; i++) day += MONTH_DAYS[i % 12];
	return { day: day, m: m };
}
// A day's ordinal through the book's calendar ({ months: [{ days }], leap? }) —
// the script's port of the SDK's \`storyDayIndex\` arithmetic: whole years of
// month days, the leap days before this year, the months before this one
// (the leap day in its month when this year has it), then the day.
function calendarDay(y, mo, day, cal) {
	var leap = own(cal.leap);
	var yearDays = 0;
	for (var i = 0; i < cal.months.length; i++) yearDays += num(own(cal.months[i]).days, 0);
	function fd(a, b) { return Math.floor(a / b); }
	var yb = y - 1;
	var levels = leapLevels(leap);
	var total = yb * yearDays;
	// The SDK's \`leapDaysThrough\`: the levels alternate in sign.
	for (var j = 0; j < levels.length; j++) total += (j % 2 === 0 ? 1 : -1) * fd(yb, levels[j]);
	for (var k = 1; k < mo; k++) total += num(own(cal.months[k - 1]).days, 0) + (leap.month === k && leapIn(leap, y) ? 1 : 0);
	return total + day - 1;
}
function clockLabel(clock, start, calendar) {
	var c = clockDays(clock, calendar);
	if (!c) return text(clock);
	var s = clockDays(start, calendar);
	var first = s ? s.day : c.day;
	return "Day " + (c.day - first + 1) + (c.m[4] ? ", " + pad(Number(c.m[4])) + ":" + c.m[5] : "");
}
// The crawl's first day as the cast read carries it ({ year, month, day }),
// as a clock line; empty when nothing is stamped yet.
function storyStartClock(start) {
	var n = own(start);
	return typeof n.year === "number" ? storyNowClock({ year: n.year, month: n.month, day: n.day }) : "";
}
// The open leads, as hooks: a lead is a short hook the party could follow
// ("Find the scepter's second fragment"), never what happened. Anything over
// the word cap (DUNGEON_CRAWLER_LEAD_WORDS, the number the prompt says), or
// the round's own summary, is not a lead and is dropped.
function hooks(v0, summary) {
	var said = text(summary).toLowerCase();
	var out = [];
	var all = list(v0, 6);
	for (var i = 0; i < all.length; i++) {
		var lead = all[i];
		if (lead.split(/\\s+/).length > ${DUNGEON_CRAWLER_LEAD_WORDS}) continue;
		if (said && lead.toLowerCase() === said) continue;
		out.push(lead);
	}
	return out;
}
function checkPlan(raw) {
	if (Array.isArray(raw)) {
		for (var a = 0; a < raw.length; a++) { var p = checkPlan(raw[a]); if (p) return p; }
		return null;
	}
	if (raw && typeof raw === "object" && raw.narratorBrief === undefined) {
		if (raw.json !== undefined) return checkPlan(raw.json);
		if (raw.main !== undefined) return checkPlan(raw.main);
	}
	if (!raw || typeof raw !== "object") return null;
	var brief = text(raw.narratorBrief);
	if (!brief) return null;
	// The deltas, in the handler's shape (core:task/ruleset-resolve@1): what
	// the model proposes, never a total (\`deltaOf\`, the preamble's).
	var deltas = [];
	var rd = Array.isArray(raw.deltas) ? raw.deltas : [];
	for (var i = 0; i < rd.length && deltas.length < 16; i++) { var d = deltaOf(asDelta(rd[i])); if (d) deltas.push(d); }
	var w = own(raw.world);
	var npcs = [];
	var rn = Array.isArray(w.npcs) ? w.npcs : [];
	for (var n = 0; n < rn.length && npcs.length < 6; n++) {
		var npc = own(rn[n]);
		if (text(npc.name)) npcs.push({ name: text(npc.name), description: text(npc.description), mood: text(npc.mood) });
	}
	var secrets = [];
	var rs = Array.isArray(raw.secrets) ? raw.secrets : [];
	for (var s = 0; s < rs.length && secrets.length < 8; s++) {
		var sec = own(rs[s]);
		if (text(sec.seat) && text(sec.text)) secrets.push({ seat: text(sec.seat), text: text(sec.text) });
	}
	// 🚧 Companions the story killed or revived this round (bench-L3, owner
	// ★4 2026-11-10); absent in old answers, so \`[]\`.
	function names(l) {
		var o = [], r = Array.isArray(l) ? l : [];
		for (var k = 0; k < r.length && o.length < 4; k++) if (typeof r[k] === "string" && text(r[k])) o.push(text(r[k]));
		return o;
	}
	return {
		deltas: deltas,
		world: { rooms: roomsOf(w.rooms, 6), npcs: npcs, leads: hooks(w.leads, raw.roundSummary), goalProgress: text(w.goalProgress) || "none", notes: text(w.notes) },
		clock: { minutes: clamp(Math.round(num(raw.clock && raw.clock.minutes, 10)), 0, 4320) },
		narratorBrief: brief, roundSummary: text(raw.roundSummary), secrets: secrets,
		fallenCompanions: names(raw.fallenCompanions), revivedCompanions: names(raw.revivedCompanions)
	};
}
`
