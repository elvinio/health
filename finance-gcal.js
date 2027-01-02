// ── Google Calendar two-way sync ──────────────────────────────────────────────
// Keeps data.events in step with one shared Google Calendar (data.gcalCalendarId,
// which rides the shared Drive file so both devices use the same calendar).
//
// Ids are pure functions of each other, so nothing is ever written back and two
// devices syncing the same calendar always agree:
//   • PWA-first event  → Calendar id = hex(pwaId)        (valid base32hex)
//   • Calendar-first   → PWA id      = 'gc' + calendarId (e.g. events added by Claude)
// PWA-first events also carry extendedProperties.private.pwaId.
//
// Per-device state lives in localStorage, keyed by calendar id:
//   finance:gcal:token:<cal>  — incremental syncToken
//   finance:gcal:state:<cal>  — { [pwaId]: { h: contentHash at last sync, etag } }
// A record is "locally changed" when its content hash differs from state.h, and
// "remotely changed" when Calendar returns an etag other than state.etag.
// A pulled change is stamped with Calendar's `updated` time, identical content is
// never written, and our own pushes are recognised by etag, so devices don't
// bounce edits back and forth.
//
// Tags stay PWA-only (a pull never touches them). Recurring Calendar events are
// left Calendar-only. Events that started more than GCAL_PUSH_WINDOW_DAYS ago are
// not pushed unless they were already synced.

const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const GCAL_API = 'https://www.googleapis.com/calendar/v3/calendars/';
const GCAL_LAST_SYNC_KEY = 'finance:gcal:lastSync';
const GCAL_QUICK_SYNC_MS = 30 * 60 * 1000;
const GCAL_PUSH_WINDOW_DAYS = 90;
const GCAL_MAX_REMINDER_MIN = 40320; // Calendar's limit (4 weeks)

// ── Id mapping ────────────────────────────────────────────────────────────────
function gcalHexEncode(str) {
  return [...new TextEncoder().encode(str)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function gcalHexDecode(hex) {
  if (!hex || hex.length % 2 || !/^[0-9a-f]+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}

// Calendar event id for a PWA event id (works for deleted ids too).
function gcalIdForPwaId(pwaId) {
  if (pwaId.startsWith('gc') && /^[0-9a-v]{5,1024}$/.test(pwaId.slice(2))) return pwaId.slice(2);
  return gcalHexEncode(pwaId);
}

// PWA event id for a Calendar event. Cancelled entries in an incremental sync may
// carry only their id, so fall back to decoding it against ids we know about.
function gcalPwaIdFor(e, knownIds) {
  const p = e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.pwaId;
  if (p) return p;
  const decoded = gcalHexDecode(e.id);
  if (decoded && knownIds && knownIds.has(decoded)) return decoded;
  return 'gc' + e.id;
}

// ── Date/time helpers (device-local wall clock) ───────────────────────────────
function gcalTime24(t) {
  if (!t) return '00:00';
  let h = (t.hour || 0) % 12;
  if (t.ampm === 'PM') h += 12;
  return `${String(h).padStart(2, '0')}:${String(t.minute || 0).padStart(2, '0')}`;
}

function gcalTimeObj(h24, minute) {
  const ampm = h24 < 12 ? 'AM' : 'PM';
  let h = h24 % 12;
  if (h === 0) h = 12;
  return { hour: h, minute, ampm };
}

function gcalAddDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

function gcalLocalParts(date) {
  const p = n => String(n).padStart(2, '0');
  return {
    date: `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`,
    time: gcalTimeObj(date.getHours(), date.getMinutes()),
  };
}

function gcalTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Singapore'; }
  catch { return 'Asia/Singapore'; }
}

// Both times at midnight (a blank time in the form) → all-day event.
function gcalIsAllDay(ev) {
  return gcalTime24(ev.startTime) === '00:00' && gcalTime24(ev.endTime) === '00:00';
}

// Calendar descriptions edited on the web can hold HTML; keep plain text.
function gcalPlainText(s) {
  if (!s || !/<[a-z][\s\S]*>/i.test(s)) return s || '';
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
}

// ── Content mapping ───────────────────────────────────────────────────────────
function gcalContentKey(ev) {
  return JSON.stringify([
    ev.title || '', ev.description || '', ev.startDate || '', gcalTime24(ev.startTime),
    ev.endDate || ev.startDate || '', gcalTime24(ev.endTime), Math.round((ev.reminderHours || 0) * 60),
  ]);
}

function gcalHash(ev) {
  const s = gcalContentKey(ev);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + s.length;
}

function gcalToBody(ev, tz) {
  tz = tz || gcalTimeZone();
  const endDate = ev.endDate || ev.startDate;
  const body = {
    summary: ev.title || '(untitled)',
    description: ev.description || '',
    extendedProperties: { private: { pwaId: ev.id } },
    reminders: { useDefault: false, overrides: [] },
  };
  if (ev.reminderHours > 0) {
    body.reminders.overrides = [{ method: 'popup', minutes: Math.min(Math.round(ev.reminderHours * 60), GCAL_MAX_REMINDER_MIN) }];
  }
  if (gcalIsAllDay(ev)) {
    const lastDay = endDate >= ev.startDate ? endDate : ev.startDate;
    body.start = { date: ev.startDate };
    body.end = { date: gcalAddDays(lastDay, 1) }; // Calendar's end date is exclusive
  } else {
    const start = `${ev.startDate}T${gcalTime24(ev.startTime)}:00`;
    let end = `${endDate}T${gcalTime24(ev.endTime)}:00`;
    if (end <= start) {
      // Calendar rejects end <= start; give the event one hour.
      const [y, m, d] = ev.startDate.split('-').map(Number);
      const [hh, mm] = gcalTime24(ev.startTime).split(':').map(Number);
      const p = gcalLocalParts(new Date(y, m - 1, d, hh + 1, mm));
      end = `${p.date}T${gcalTime24(p.time)}:00`;
    }
    body.start = { dateTime: start, timeZone: tz };
    body.end = { dateTime: end, timeZone: tz };
  }
  return body;
}

// Calendar event → the PWA fields Calendar owns. `existing` supplies the reminder
// when the Calendar event uses the calendar's default reminders.
function gcalFromEvent(e, existing) {
  const out = { title: e.summary || '(untitled)', description: gcalPlainText(e.description || '') };
  if (e.start && e.start.date) {
    out.startDate = e.start.date;
    out.endDate = e.end && e.end.date ? gcalAddDays(e.end.date, -1) : e.start.date;
    if (out.endDate < out.startDate) out.endDate = out.startDate;
    out.startTime = { hour: 12, minute: 0, ampm: 'AM' };
    out.endTime = { hour: 12, minute: 0, ampm: 'AM' };
  } else {
    const s = gcalLocalParts(new Date(e.start.dateTime));
    const en = gcalLocalParts(new Date((e.end && e.end.dateTime) || e.start.dateTime));
    out.startDate = s.date; out.startTime = s.time;
    out.endDate = en.date; out.endTime = en.time;
  }
  const r = e.reminders || {};
  if (r.useDefault) {
    out.reminderHours = existing ? (existing.reminderHours || 0) : 0;
  } else {
    const popups = (r.overrides || []).filter(o => o.method === 'popup').map(o => o.minutes);
    out.reminderHours = popups.length ? Math.round(Math.min(...popups) / 60 * 100) / 100 : 0;
  }
  return out;
}

// ── Per-device state ──────────────────────────────────────────────────────────
function gcalStateKey(calId) { return 'finance:gcal:state:' + calId; }
function gcalTokenKey(calId) { return 'finance:gcal:token:' + calId; }
function gcalLoadState(calId) {
  try { return JSON.parse(localStorage.getItem(gcalStateKey(calId))) || {}; } catch { return {}; }
}
function gcalSaveState(calId, st) {
  try { localStorage.setItem(gcalStateKey(calId), JSON.stringify(st)); } catch (e) {}
}

// ── HTTP ──────────────────────────────────────────────────────────────────────
async function gcalFetch(token, calId, path, opts = {}) {
  const url = GCAL_API + encodeURIComponent(calId) + '/events' + (path || '');
  const headers = { Authorization: 'Bearer ' + token };
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (opts.ifMatch) headers['If-Match'] = opts.ifMatch;
  const res = await fetch(url, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let json = null;
  if (res.status !== 204) { try { json = await res.json(); } catch { json = null; } }
  return { status: res.status, ok: res.ok, json };
}

function gcalError(what, r) {
  const msg = (r.json && r.json.error && r.json.error.message) || ('HTTP ' + r.status);
  return new Error('Calendar ' + what + ': ' + msg);
}

// ── Sync ──────────────────────────────────────────────────────────────────────
// Pull then push. Mutates the global `data` (events + _deletedIds), saves it locally
// when anything changed, and returns { changed, pulled, pushed, deleted }. The caller
// publishes to Drive.
async function gcalSync(token) {
  const stats = { changed: false, pulled: 0, pushed: 0, deleted: 0 };
  if (!data.gcalCalendarId) return stats;
  try {
    await gcalSyncRun(token, stats);
  } finally {
    // The per-device state is saved as it goes; persist the events with it so a
    // failure part-way can't leave state claiming a record this device never kept.
    if (stats.changed) saveData(data);
  }
  return stats;
}

async function gcalSyncRun(token, stats) {
  const calId = data.gcalCalendarId;
  if (!data.events) data.events = [];
  if (!data._deletedIds) data._deletedIds = [];
  const state = gcalLoadState(calId);
  const deleted = new Set(data._deletedIds);
  const byId = () => new Map(data.events.map(ev => [ev.id, ev]));
  const toDeleteRemote = new Set();

  const applyRemote = (ev, e) => {
    Object.assign(ev, gcalFromEvent(e, ev));
    ev._ts = Math.max(Date.parse(e.updated) || Date.now(), (ev._ts || 0) + 1);
    state[ev.id] = { h: gcalHash(ev), etag: e.etag };
    stats.changed = true; stats.pulled++;
  };
  const removeLocal = id => {
    data.events = data.events.filter(x => x.id !== id);
    if (!deleted.has(id)) { deleted.add(id); data._deletedIds.push(id); }
    delete state[id];
    stats.changed = true; stats.deleted++;
  };

  // ===== PULL =====
  let syncToken = localStorage.getItem(gcalTokenKey(calId));
  let pageToken = null, nextSyncToken = null;
  for (let guard = 0; guard < 200; guard++) {
    const q = new URLSearchParams({ showDeleted: 'true', singleEvents: 'false', maxResults: '250' });
    if (syncToken) q.set('syncToken', syncToken);
    if (pageToken) q.set('pageToken', pageToken);
    const r = await gcalFetch(token, calId, '?' + q.toString());
    if (r.status === 410) { // sync token expired → full resync
      localStorage.removeItem(gcalTokenKey(calId));
      syncToken = null; pageToken = null; continue;
    }
    if (!r.ok) throw gcalError('read', r);

    const local = byId();
    const known = new Set([...local.keys(), ...Object.keys(state), ...deleted]);
    for (const e of (r.json.items || [])) {
      if (e.recurrence || e.recurringEventId) continue; // recurring stays Calendar-only
      const pwaId = gcalPwaIdFor(e, known);
      const ev = local.get(pwaId);
      const st = state[pwaId];

      if (e.status === 'cancelled') {
        if (ev) removeLocal(pwaId); else delete state[pwaId];
        continue;
      }
      if (deleted.has(pwaId)) { toDeleteRemote.add(pwaId); continue; }
      if (st && st.etag === e.etag) continue; // our own push coming back, or unchanged

      if (!ev) {
        const fresh = { id: pwaId, ...gcalFromEvent(e, null), tags: [], _ts: Date.parse(e.updated) || Date.now() };
        data.events.push(fresh);
        local.set(pwaId, fresh);
        state[pwaId] = { h: gcalHash(fresh), etag: e.etag };
        stats.changed = true; stats.pulled++;
        continue;
      }
      const remoteView = { ...ev, ...gcalFromEvent(e, ev) };
      const localHash = gcalHash(ev);
      if (gcalHash(remoteView) === localHash) { state[pwaId] = { h: localHash, etag: e.etag }; continue; }
      const localChanged = !st || st.h !== localHash;
      if (!localChanged || (Date.parse(e.updated) || 0) >= (ev._ts || 0)) {
        applyRemote(ev, e);
      } else {
        // Local edit is newer: keep it, and let the push overwrite using this etag.
        state[pwaId] = { h: st ? st.h : '', etag: e.etag };
      }
    }
    if (r.json.nextPageToken) { pageToken = r.json.nextPageToken; continue; }
    nextSyncToken = r.json.nextSyncToken || null;
    break;
  }
  gcalSaveState(calId, state);

  // Resolve a Calendar copy that changed under us (409 on insert, 412 on update).
  const reconcile = async (ev, gid) => {
    const g = await gcalFetch(token, calId, '/' + encodeURIComponent(gid));
    if (!g.ok) throw gcalError('read', g);
    const remote = g.json;
    const remoteTs = Date.parse(remote.updated) || 0;
    if (remote.status === 'cancelled') {
      if (remoteTs > (ev._ts || 0)) { removeLocal(ev.id); return; }
      const put = await gcalFetch(token, calId, '/' + encodeURIComponent(gid),
        { method: 'PUT', body: { ...gcalToBody(ev), status: 'confirmed' }, ifMatch: remote.etag });
      if (!put.ok) throw gcalError('write', put);
      state[ev.id] = { h: gcalHash(ev), etag: put.json.etag }; stats.pushed++;
      return;
    }
    if (gcalHash({ ...ev, ...gcalFromEvent(remote, ev) }) === gcalHash(ev)) {
      state[ev.id] = { h: gcalHash(ev), etag: remote.etag }; return;
    }
    if (remoteTs >= (ev._ts || 0)) { applyRemote(ev, remote); return; }
    const put = await gcalFetch(token, calId, '/' + encodeURIComponent(gid),
      { method: 'PUT', body: gcalToBody(ev), ifMatch: remote.etag });
    if (!put.ok) throw gcalError('write', put);
    state[ev.id] = { h: gcalHash(ev), etag: put.json.etag }; stats.pushed++;
  };

  // ===== PUSH =====
  const cutoff = gcalAddDays(localDateStr(new Date()), -GCAL_PUSH_WINDOW_DAYS);
  for (const ev of [...data.events]) {
    if (!ev || !ev.id || !ev.startDate || deleted.has(ev.id)) continue;
    const st = state[ev.id];
    const h = gcalHash(ev);
    if (st && st.h === h && st.etag) continue;
    if (!st && (ev.endDate || ev.startDate) < cutoff) continue;
    const gid = gcalIdForPwaId(ev.id);
    const body = gcalToBody(ev);
    if (st && st.etag) {
      const r = await gcalFetch(token, calId, '/' + encodeURIComponent(gid), { method: 'PUT', body, ifMatch: st.etag });
      if (r.ok) { state[ev.id] = { h, etag: r.json.etag }; stats.pushed++; }
      else if (r.status === 412) await reconcile(ev, gid);
      else if (r.status === 404 || r.status === 410) {
        const ins = await gcalFetch(token, calId, '', { method: 'POST', body: { ...body, id: gid } });
        if (ins.ok) { state[ev.id] = { h, etag: ins.json.etag }; stats.pushed++; }
        else if (ins.status === 409) await reconcile(ev, gid);
        else throw gcalError('write', ins);
      } else throw gcalError('write', r);
    } else {
      const r = await gcalFetch(token, calId, '', { method: 'POST', body: { ...body, id: gid } });
      if (r.ok) { state[ev.id] = { h, etag: r.json.etag }; stats.pushed++; }
      else if (r.status === 409) await reconcile(ev, gid);
      else throw gcalError('write', r);
    }
    gcalSaveState(calId, state);
  }

  // ===== DELETES (PWA → Calendar) =====
  for (const id of Object.keys(state)) if (deleted.has(id)) toDeleteRemote.add(id);
  for (const id of toDeleteRemote) {
    const r = await gcalFetch(token, calId, '/' + encodeURIComponent(gcalIdForPwaId(id)), { method: 'DELETE' });
    if (!(r.ok || r.status === 404 || r.status === 410)) throw gcalError('delete', r);
    delete state[id];
  }
  gcalSaveState(calId, state);
  if (nextSyncToken) localStorage.setItem(gcalTokenKey(calId), nextSyncToken);
  localStorage.setItem(GCAL_LAST_SYNC_KEY, String(Date.now()));
}

function gcalRefreshEventsUi() {
  if (typeof renderEventList === 'function') renderEventList();
  if (typeof eventViewMode !== 'undefined' && eventViewMode === 'calendar' && typeof renderEventCalendar === 'function') renderEventCalendar();
  if (typeof scheduleEventReminders === 'function') scheduleEventReminders();
}

function gcalSummary(s) {
  const parts = [];
  if (s.pulled) parts.push(`${s.pulled} in`);
  if (s.pushed) parts.push(`${s.pushed} out`);
  if (s.deleted) parts.push(`${s.deleted} removed`);
  return parts.length ? 'Calendar: ' + parts.join(', ') : '';
}
