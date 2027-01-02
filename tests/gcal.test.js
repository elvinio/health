'use strict';

// Google Calendar two-way sync (finance-gcal.js) against an in-memory fake of the
// Calendar events API. Each loadFinance() call is one device with its own
// localStorage; both talk to the same fake calendar, as two phones would.

process.env.TZ = 'Asia/Singapore';

const test = require('node:test');
const assert = require('node:assert');
const { loadFinance } = require('./harness');

const CAL = 'family-test@group.calendar.google.com';
const plain = (v) => JSON.parse(JSON.stringify(v));

// ── Fake Calendar API ─────────────────────────────────────────────────────────
function fakeCalendar() {
  const events = new Map();
  let seq = 0, etagN = 0, clock = Date.parse('2027-01-02T00:00:00Z');
  const tick = () => (clock += 1000);
  const stamp = (e) => { e.etag = '"e' + (++etagN) + '"'; e.updated = new Date(tick()).toISOString(); e._seq = ++seq; };
  const out = (e) => { const c = { ...e }; delete c._seq; return c; };
  const res = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });

  async function fetch(url, opts = {}) {
    const u = new URL(url);
    const m = u.pathname.match(/\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
    if (!m || decodeURIComponent(m[1]) !== CAL) return res(404, { error: { message: 'no calendar' } });
    const id = m[2] ? decodeURIComponent(m[2]) : null;
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    const ifMatch = opts.headers && opts.headers['If-Match'];
    if (method === 'GET' && !id) {
      const since = Number(u.searchParams.get('syncToken') || 0);
      const items = [...events.values()].filter((e) => e._seq > since).map(out);
      return res(200, { items, nextSyncToken: String(seq) });
    }
    if (method === 'GET') return events.has(id) ? res(200, out(events.get(id))) : res(404, {});
    if (method === 'POST') {
      if (events.has(body.id)) return res(409, { error: { message: 'duplicate' } });
      const e = { ...body, status: 'confirmed' }; stamp(e); events.set(e.id, e); return res(200, out(e));
    }
    if (method === 'PUT') {
      const cur = events.get(id);
      if (!cur) return res(404, {});
      if (ifMatch && ifMatch !== cur.etag) return res(412, { error: { message: 'precondition' } });
      const e = { ...body, id, status: body.status || cur.status }; stamp(e); events.set(id, e); return res(200, out(e));
    }
    if (method === 'DELETE') {
      const cur = events.get(id);
      if (!cur || cur.status === 'cancelled') return res(410, {});
      cur.status = 'cancelled'; stamp(cur); return res(204, null);
    }
    return res(400, {});
  }
  // What Claude does through the Calendar connector: an event with a Google id.
  function addExternal(fields) {
    const id = 'x' + (++etagN).toString(32) + 'abc';
    const e = { id, status: 'confirmed', ...fields }; stamp(e); events.set(id, e); return id;
  }
  function editExternal(id, patch) { const e = events.get(id); Object.assign(e, patch); stamp(e); }
  function deleteExternal(id) { const e = events.get(id); e.status = 'cancelled'; stamp(e); }
  return { fetch, events, addExternal, editExternal, deleteExternal };
}

function device(cal) {
  const f = loadFinance({ fetch: cal.fetch });
  const d = f.defaultData();
  d.gcalCalendarId = CAL;
  f.setData(d);
  return f;
}

const pwaEvent = (id, extra = {}) => ({
  id, title: 'Dentist', description: 'Bring card', startDate: '2099-01-10',
  startTime: { hour: 9, minute: 30, ampm: 'AM' }, endDate: '2099-01-10',
  endTime: { hour: 10, minute: 0, ampm: 'AM' }, tags: ['Family'], reminderHours: 2, _ts: 1000, ...extra,
});

// ── Pure mapping ──────────────────────────────────────────────────────────────
test('ids map both ways without a lookup table', () => {
  const f = loadFinance();
  const uuid = '3f2a1c9e-1b2c-4d5e-8f90-a1b2c3d4e5f6';
  const gid = f.gcalIdForPwaId(uuid);
  assert.match(gid, /^[0-9a-v]{5,1024}$/);
  assert.strictEqual(f.gcalPwaIdFor({ id: gid }, new Set([uuid])), uuid);
  assert.strictEqual(f.gcalPwaIdFor({ id: 'abc123def' }, new Set()), 'gcabc123def');
  assert.strictEqual(f.gcalIdForPwaId('gcabc123def'), 'abc123def');
});

test('timed and all-day events map to Calendar and back', () => {
  const f = loadFinance();
  const ev = pwaEvent('p1');
  const body = plain(f.gcalToBody(ev, 'Asia/Singapore'));
  assert.deepStrictEqual(body.start, { dateTime: '2099-01-10T09:30:00', timeZone: 'Asia/Singapore' });
  assert.deepStrictEqual(body.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 120 }] });
  assert.strictEqual(body.extendedProperties.private.pwaId, 'p1');
  assert.ok(!('tags' in body) && !JSON.stringify(body).includes('Family'));

  const allDay = pwaEvent('p2', { startTime: { hour: 12, minute: 0, ampm: 'AM' }, endTime: { hour: 12, minute: 0, ampm: 'AM' }, endDate: '2099-01-11' });
  const b2 = plain(f.gcalToBody(allDay, 'Asia/Singapore'));
  assert.deepStrictEqual(b2.start, { date: '2099-01-10' });
  assert.deepStrictEqual(b2.end, { date: '2099-01-12' });

  const back = plain(f.gcalFromEvent({ summary: 'X', start: { date: '2027-01-10' }, end: { date: '2027-01-12' }, reminders: { useDefault: true } }, null));
  assert.strictEqual(back.endDate, '2027-01-11');
  const timed = plain(f.gcalFromEvent({ summary: 'Y', description: 'a<br>b', start: { dateTime: '2027-01-10T01:30:00Z' }, end: { dateTime: '2027-01-10T02:00:00Z' }, reminders: { useDefault: false, overrides: [] } }, null));
  assert.deepStrictEqual(timed.startTime, { hour: 9, minute: 30, ampm: 'AM' });
  assert.strictEqual(timed.description, 'a\nb');
});

test('an end before the start is pushed as a one-hour event', () => {
  const f = loadFinance();
  const body = plain(f.gcalToBody(pwaEvent('p3', { endTime: { hour: 9, minute: 0, ampm: 'AM' } }), 'Asia/Singapore'));
  assert.strictEqual(body.end.dateTime, '2099-01-10T10:30:00');
});

// ── Sync ──────────────────────────────────────────────────────────────────────
test('a PWA event is pushed once and its echo is not pulled back', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  a.getData().events.push(pwaEvent('p1'));
  const s1 = await a.gcalSync('t');
  assert.strictEqual(s1.pushed, 1);
  assert.strictEqual(cal.events.size, 1);
  const s2 = await a.gcalSync('t');
  assert.deepStrictEqual([s2.pulled, s2.pushed, s2.changed], [0, 0, false]);
  assert.deepStrictEqual(plain(a.getData().events[0].tags), ['Family']);
});

test('an event added in Calendar gets the same PWA id on both devices', async () => {
  const cal = fakeCalendar();
  const a = device(cal), b = device(cal);
  cal.addExternal({ summary: 'Swim class', start: { dateTime: '2027-01-12T10:00:00+08:00' }, end: { dateTime: '2027-01-12T11:00:00+08:00' }, reminders: { useDefault: true } });
  await a.gcalSync('t');
  await b.gcalSync('t');
  const ea = plain(a.getData().events), eb = plain(b.getData().events);
  assert.strictEqual(ea.length, 1);
  assert.deepStrictEqual(ea, eb); // same id, same _ts → Drive merge keeps one record
  assert.ok(ea[0].id.startsWith('gc'));
  // Neither device wrote anything back to Calendar.
  const e = [...cal.events.values()][0];
  assert.ok(!e.extendedProperties);
  // Drive merge of the two copies stays one event.
  const merged = a.mergeData(a.getData(), b.getData());
  assert.strictEqual(merged.events.length, 1);
});

test('a Calendar edit updates the PWA record but keeps its tags', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  a.getData().events.push(pwaEvent('p1'));
  await a.gcalSync('t');
  cal.editExternal(a.gcalIdForPwaId('p1'), { summary: 'Dentist (moved)' });
  const s = await a.gcalSync('t');
  assert.strictEqual(s.pulled, 1);
  const ev = a.getData().events[0];
  assert.strictEqual(ev.title, 'Dentist (moved)');
  assert.deepStrictEqual(plain(ev.tags), ['Family']);
  assert.strictEqual((await a.gcalSync('t')).changed, false);
});

test('an edit made on one device is not pushed again by the other', async () => {
  const cal = fakeCalendar();
  const a = device(cal), b = device(cal);
  a.getData().events.push(pwaEvent('p1'));
  await a.gcalSync('t');
  await b.gcalSync('t'); // b learns the event
  const ev = a.getData().events[0];
  ev.title = 'Dentist 10am'; ev._ts = Date.now();
  await a.gcalSync('t');
  const etag = cal.events.get(a.gcalIdForPwaId('p1')).etag;
  b.setData(a.mergeData(b.getData(), a.getData())); // Drive brings a's edit to b
  b.getData().gcalCalendarId = CAL;
  const sb = await b.gcalSync('t');
  assert.strictEqual(sb.pushed, 0);
  assert.strictEqual(cal.events.get(a.gcalIdForPwaId('p1')).etag, etag);
});

test('when both sides changed, the newer change wins', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  a.getData().events.push(pwaEvent('p1'));
  await a.gcalSync('t');
  cal.editExternal(a.gcalIdForPwaId('p1'), { summary: 'From Calendar' });
  const ev = a.getData().events[0];
  ev.title = 'From PWA'; ev._ts = Date.parse('2030-01-01T00:00:00Z'); // newer than Calendar's edit
  await a.gcalSync('t');
  assert.strictEqual(a.getData().events[0].title, 'From PWA');
  assert.strictEqual(cal.events.get(a.gcalIdForPwaId('p1')).summary, 'From PWA');
});

test('deletes travel both ways', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  a.getData().events.push(pwaEvent('p1'), pwaEvent('p2', { title: 'Piano' }));
  await a.gcalSync('t');
  // Deleted in the PWA → cancelled in Calendar.
  a.getData().events = a.getData().events.filter((e) => e.id !== 'p1');
  a.getData()._deletedIds.push('p1');
  await a.gcalSync('t');
  assert.strictEqual(cal.events.get(a.gcalIdForPwaId('p1')).status, 'cancelled');
  // Deleted in Calendar → removed and tombstoned in the PWA.
  cal.deleteExternal(a.gcalIdForPwaId('p2'));
  const s = await a.gcalSync('t');
  assert.strictEqual(s.deleted, 1);
  assert.strictEqual(a.getData().events.length, 0);
  assert.ok(a.getData()._deletedIds.includes('p2'));
});

test('a second device inserting an event that already exists reconciles instead of failing', async () => {
  const cal = fakeCalendar();
  const a = device(cal), b = device(cal);
  a.getData().events.push(pwaEvent('p1'));
  b.getData().events.push(pwaEvent('p1'));
  await a.gcalSync('t');
  // b has never pulled; the push sees 409 and adopts the existing copy.
  const s = await b.gcalSync('t');
  assert.strictEqual(s.changed, false);
  assert.strictEqual(cal.events.size, 1);
});

test('recurring Calendar events stay Calendar-only', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  cal.addExternal({ summary: 'Weekly', recurrence: ['RRULE:FREQ=WEEKLY'], start: { dateTime: '2027-01-12T10:00:00+08:00' }, end: { dateTime: '2027-01-12T11:00:00+08:00' } });
  await a.gcalSync('t');
  assert.strictEqual(a.getData().events.length, 0);
});

test('calendar id rides the shared file and asks for the Calendar scope', () => {
  const f = loadFinance();
  const local = f.defaultData(); const remote = f.defaultData();
  remote.gcalCalendarId = CAL; remote._gcalTs = 5;
  const merged = f.mergeData(local, remote);
  assert.strictEqual(merged.gcalCalendarId, CAL);
  f.setData(merged);
  assert.match(f.wantedScopes(), /calendar\.events/);
  f.setData(f.defaultData());
  assert.doesNotMatch(f.wantedScopes(), /calendar/);
});

test('a failure part-way still saves what was pulled', async () => {
  const cal = fakeCalendar();
  const a = device(cal);
  cal.addExternal({ summary: 'Swim class', start: { dateTime: '2027-01-12T10:00:00+08:00' }, end: { dateTime: '2027-01-12T11:00:00+08:00' } });
  a.getData().events.push(pwaEvent('p1'));
  const realFetch = cal.fetch;
  cal.fetch = async (url, opts = {}) => ((opts.method || 'GET') === 'POST' ? { status: 500, ok: false, json: async () => ({}) } : realFetch(url, opts));
  const b = loadFinance({ fetch: (u, o) => cal.fetch(u, o) });
  const d = b.defaultData(); d.gcalCalendarId = CAL; d.events.push(pwaEvent('p1')); b.setData(d);
  await assert.rejects(b.gcalSync('t'));
  const saved = b.getSavedData();
  assert.ok(saved.events.some((e) => e.title === 'Swim class'));
});
