'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadFinance } = require('./harness');

const F = loadFinance();

// Values returned from the vm sandbox carry that realm's prototypes, so
// assert.deepStrictEqual fails on prototype identity. Round-trip through JSON to
// get host-realm plain objects before deep comparison.
const plain = (v) => JSON.parse(JSON.stringify(v));
// calcSGTax returns un-rounded floats; compare with tolerance.
const closeTo = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !≈ ${b}`);

// ─────────────────────────────────────────────────────────────────────────────
// calcSGTax — IRAS resident rates, YA2024+
// ─────────────────────────────────────────────────────────────────────────────
test('calcSGTax: zero/negative income is untaxed', () => {
  assert.equal(F.calcSGTax(0), 0);
  assert.equal(F.calcSGTax(-5000), 0);
});

test('calcSGTax: first $20k band is 0%', () => {
  assert.equal(F.calcSGTax(20000), 0);
});

test('calcSGTax: marginal bands accumulate correctly', () => {
  // 20k@0 + 10k@2% = 200
  closeTo(F.calcSGTax(30000), 200);
  // + 10k@3.5% = 350  → 550
  closeTo(F.calcSGTax(40000), 550);
  // + 40k@7% = 2800   → 3350
  closeTo(F.calcSGTax(80000), 3350);
});

test('calcSGTax: matches published IRAS cumulative figures', () => {
  // These are the totals IRAS publishes for each band ceiling.
  closeTo(F.calcSGTax(320000), 44550);
  closeTo(F.calcSGTax(500000), 84150);
  closeTo(F.calcSGTax(1000000), 199150);
});

test('calcSGTax: top marginal rate (24%) applies above $1M', () => {
  closeTo(F.calcSGTax(1100000), 199150 + 100000 * 0.24);
});

test('calcSGTax: monotonically non-decreasing', () => {
  let prev = -1;
  for (let inc = 0; inc <= 1500000; inc += 12345) {
    const t = F.calcSGTax(inc);
    assert.ok(t >= prev, `tax should not decrease at income ${inc}`);
    prev = t;
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// getOngoingDueInfo — recurring expense date math
// ─────────────────────────────────────────────────────────────────────────────
test('getOngoingDueInfo: no startDate → null', () => {
  assert.equal(F.getOngoingDueInfo({ frequency: 'monthly' }, new Date(2024, 5, 15)), null);
});

test('getOngoingDueInfo: unknown frequency → null', () => {
  assert.equal(
    F.getOngoingDueInfo({ frequency: 'weekly', startDate: '2024-01-01' }, new Date(2024, 5, 15)),
    null
  );
});

test('getOngoingDueInfo: monthly due in current month', () => {
  const r = F.getOngoingDueInfo({ frequency: 'monthly', startDate: '2024-01-10' }, new Date(2024, 2, 15));
  assert.deepEqual(plain(r), { dueDate: '2024-03-10', periodKey: '2024-03' });
});

test('getOngoingDueInfo: monthly before the due day in-month → null', () => {
  // Start day is the 20th; on the 15th it is not yet due.
  const r = F.getOngoingDueInfo({ frequency: 'monthly', startDate: '2024-01-20' }, new Date(2024, 2, 15));
  assert.equal(r, null);
});

test('getOngoingDueInfo: monthly before start date → null', () => {
  const r = F.getOngoingDueInfo({ frequency: 'monthly', startDate: '2024-05-10' }, new Date(2024, 2, 15));
  assert.equal(r, null);
});

test('getOngoingDueInfo: monthly clamps day to last day of short month', () => {
  // Start on the 31st; February 2024 (leap) has 29 days → due 2024-02-29.
  const r = F.getOngoingDueInfo({ frequency: 'monthly', startDate: '2024-01-31' }, new Date(2024, 1, 29));
  assert.deepEqual(plain(r), { dueDate: '2024-02-29', periodKey: '2024-02' });
});

test('getOngoingDueInfo: quarterly only on 3-month multiples from start', () => {
  const o = { frequency: 'quarterly', startDate: '2024-01-15' };
  // April = 3 months after January → due.
  assert.deepEqual(plain(F.getOngoingDueInfo(o, new Date(2024, 3, 20))),
    { dueDate: '2024-04-15', periodKey: '2024-04' });
  // May = 4 months after → not a quarter boundary.
  assert.equal(F.getOngoingDueInfo(o, new Date(2024, 4, 20)), null);
});

test('getOngoingDueInfo: annual only in start month, period keyed by year', () => {
  const o = { frequency: 'annual', startDate: '2024-03-20' };
  assert.deepEqual(plain(F.getOngoingDueInfo(o, new Date(2025, 2, 25))),
    { dueDate: '2025-03-20', periodKey: '2025' });
  // Wrong month → null.
  assert.equal(F.getOngoingDueInfo(o, new Date(2025, 3, 25)), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeData — bidirectional Drive sync, conflict resolution
// ─────────────────────────────────────────────────────────────────────────────
function baseSide(over = {}) {
  return Object.assign({ expenses: [], accounts: [], assets: [] }, over);
}

test('mergeData: expenses union by id, higher _ts wins', () => {
  const local = baseSide({ expenses: [{ id: 'a', ac: 'x', amount: 5, _ts: 1 }] });
  const remote = baseSide({ expenses: [
    { id: 'a', ac: 'x', amount: 9, _ts: 2 },
    { id: 'b', ac: 'x', amount: 3, _ts: 1 },
  ] });
  const m = F.mergeData(local, remote);
  const byId = Object.fromEntries(m.expenses.map(e => [e.id, e]));
  assert.equal(byId.a.amount, 9, 'newer _ts wins');
  assert.equal(byId.b.amount, 3, 'remote-only record kept');
  assert.equal(m.expenses.length, 2);
});

test('mergeData: tombstoned ids are excluded from the merge', () => {
  const local = baseSide({ expenses: [{ id: 'a', ac: 'x', amount: 5, _ts: 1 }], _deletedIds: ['a'] });
  const remote = baseSide({ expenses: [{ id: 'a', ac: 'x', amount: 9, _ts: 99 }] });
  const m = F.mergeData(local, remote);
  assert.equal(m.expenses.find(e => e.id === 'a'), undefined);
  assert.ok(m._deletedIds.includes('a'));
});

test('mergeData: moeInbox union by id, sorted newest-first', () => {
  const local = baseSide({ moeInbox: [{ id: 'a', capturedAt: 10 }], moeInboxSeenIds: ['a'] });
  const remote = baseSide({ moeInbox: [{ id: 'b', capturedAt: 20 }], moeInboxSeenIds: ['b'] });
  const m = F.mergeData(local, remote);
  assert.deepEqual(plain(m.moeInbox.map(i => i.id)), ['b', 'a'], 'union, newest capturedAt first');
  assert.deepEqual(plain([...m.moeInboxSeenIds].sort()), ['a', 'b']);
});

test('mergeData: moeInbox delete wins (seen-but-absent on one side removes it)', () => {
  // 'a' was deleted locally (in seenIds, absent from inbox); remote still has it.
  const local = baseSide({ moeInbox: [], moeInboxSeenIds: ['a'] });
  const remote = baseSide({ moeInbox: [{ id: 'a', capturedAt: 5 }], moeInboxSeenIds: ['a'] });
  const m = F.mergeData(local, remote);
  assert.equal(m.moeInbox.find(i => i.id === 'a'), undefined, 'deleted item stays gone');
  assert.ok(m.moeInboxSeenIds.includes('a'), 'tombstone retained');
});

test('mergeData: accounts prefer higher _updatedAt', () => {
  const local = baseSide({ accounts: [{ id: 'acc1', name: 'Old', startingBalance: 100, _updatedAt: 1 }] });
  const remote = baseSide({ accounts: [{ id: 'acc1', name: 'New', startingBalance: 200, _updatedAt: 2 }] });
  const m = F.mergeData(local, remote);
  assert.equal(m.accounts[0].name, 'New');
  assert.equal(m.accounts[0].startingBalance, 200);
});

test('mergeData: budgets shallow-merge with local keys winning', () => {
  const local = baseSide({ budgets: { Grocery: 500, Travel: 200 } });
  const remote = baseSide({ budgets: { Grocery: 999, Bills: 100 } });
  const m = F.mergeData(local, remote);
  assert.equal(m.budgets.Grocery, 500, 'local key wins');
  assert.equal(m.budgets.Travel, 200);
  assert.equal(m.budgets.Bills, 100, 'remote-only key kept');
});

test('mergeData: asset histories are merged and de-duplicated by _ts', () => {
  const local = baseSide({ assets: [{ id: 'as1', name: 'Stocks', class: 'Equities', units: 1, _nameTs: 2,
    history: [{ date: '2024-01-01', value: 100, _ts: 1 }] }] });
  const remote = baseSide({ assets: [{ id: 'as1', name: 'OldName', class: 'Equities', units: 1, _nameTs: 1,
    history: [{ date: '2024-01-01', value: 100, _ts: 1 }, { date: '2024-02-01', value: 150, _ts: 2 }] }] });
  const m = F.mergeData(local, remote);
  const asset = m.assets.find(a => a.id === 'as1');
  assert.equal(asset.name, 'Stocks', 'local name wins via higher _nameTs');
  assert.equal(asset.history.length, 2, 'duplicate _ts collapsed, new point added');
  assert.deepEqual(plain(asset.history.map(h => h._ts).sort()), [1, 2]);
});

test('mergeData: netWorthSnapshots union by key, higher _ts wins', () => {
  const local = baseSide({ netWorthSnapshots: [{ key: '2024-01-01', net: 100, _ts: 1 }] });
  const remote = baseSide({ netWorthSnapshots: [
    { key: '2024-01-01', net: 999, _ts: 5 },
    { key: '2024-04-01', net: 200, _ts: 1 },
  ] });
  const m = F.mergeData(local, remote);
  const byKey = Object.fromEntries(m.netWorthSnapshots.map(s => [s.key, s.net]));
  assert.equal(byKey['2024-01-01'], 999);
  assert.equal(byKey['2024-04-01'], 200);
});

test('mergeData: recomputes account balances from starting balance + expenses', () => {
  const local = baseSide({
    accounts: [{ id: 'acc1', name: 'A', startingBalance: 1000, startingYear: 2026, _updatedAt: 1 }],
    expenses: [{ id: 'e1', ac: 'acc1', date: '2026-01-05', amount: 30, cat: 'Grocery', _ts: 1 }],
  });
  const remote = baseSide({ accounts: [{ id: 'acc1', name: 'A', startingBalance: 1000, startingYear: 2026, _updatedAt: 1 }] });
  const m = F.mergeData(local, remote);
  assert.equal(m.accounts[0].balance, 970, 'balance = starting - spend');
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeHistoryData — past-year expenses + power records
// ─────────────────────────────────────────────────────────────────────────────
test('mergeHistoryData: union by id across collections, higher _ts wins', () => {
  const local = { expenses: [{ id: 'h1', amount: 5, _ts: 1 }], powerRecords: [{ id: 'p1', _ts: 1 }] };
  const remote = {
    expenses: [{ id: 'h1', amount: 9, _ts: 2 }, { id: 'h2', amount: 1, _ts: 1 }],
    powerRecords: [{ id: 'p1', elecUsage: 50, _ts: 2 }],
  };
  const m = F.mergeHistoryData(local, remote);
  assert.equal(m.expenses.find(e => e.id === 'h1').amount, 9);
  assert.ok(m.expenses.find(e => e.id === 'h2'));
  assert.equal(m.powerRecords.find(p => p.id === 'p1').elecUsage, 50);
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeWikiData — recipes / shoppingLists / resumes (separate wiki file)
// ─────────────────────────────────────────────────────────────────────────────
test('mergeWikiData: union by id across collections, higher _updatedAt wins', () => {
  const local = {
    recipes: [{ id: 'r1', title: 'Old', _updatedAt: 1 }],
    shoppingLists: [{ id: 's1', title: 'List', _updatedAt: 2 }],
    resumes: [],
  };
  const remote = {
    recipes: [{ id: 'r1', title: 'New', _updatedAt: 5 }, { id: 'r2', title: 'Extra', _updatedAt: 1 }],
    shoppingLists: [{ id: 's1', title: 'Stale', _updatedAt: 1 }],
    resumes: [{ id: 'cv1', name: 'Me', _updatedAt: 1 }],
  };
  const m = F.mergeWikiData(local, remote);
  assert.equal(m.recipes.find(r => r.id === 'r1').title, 'New');   // remote newer wins
  assert.ok(m.recipes.find(r => r.id === 'r2'));                   // remote-only kept
  assert.equal(m.shoppingLists.find(l => l.id === 's1').title, 'List'); // local newer wins
  assert.ok(m.resumes.find(r => r.id === 'cv1'));                  // remote-only kept
});

test('mergeWikiData: tolerates missing collections', () => {
  const m = F.mergeWikiData({ recipes: [{ id: 'r1', _updatedAt: 1 }] }, {});
  assert.equal(m.recipes.length, 1);
  assert.deepEqual(plain(m.shoppingLists), []);
  assert.deepEqual(plain(m.resumes), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeData — unionById for all remaining collections
// ─────────────────────────────────────────────────────────────────────────────
test('mergeData: events/taxRecords/cpfRecords/dependents/medicalVisits union-by-id via _ts', () => {
  const local = baseSide({
    events:        [{ id: 'ev1', title: 'Old', _ts: 1 }],
    taxRecords:    [{ id: 'tx1', year: 2023, _ts: 1 }],
    cpfRecords:    [{ id: 'cf1', year: 2023, _ts: 1 }],
    dependents:    [{ id: 'dp1', name: 'Old', _ts: 1 }],
    medicalVisits: [{ id: 'mv1', title: 'Old', _ts: 1 }],
  });
  const remote = baseSide({
    events:        [{ id: 'ev1', title: 'New', _ts: 2 }, { id: 'ev2', title: 'Extra', _ts: 1 }],
    taxRecords:    [{ id: 'tx1', year: 2024, _ts: 2 }],
    cpfRecords:    [{ id: 'cf1', year: 2024, _ts: 2 }],
    dependents:    [{ id: 'dp1', name: 'New', _ts: 2 }],
    medicalVisits: [{ id: 'mv1', title: 'New', _ts: 2 }],
  });
  const m = F.mergeData(local, remote);
  assert.equal(m.events.find(e => e.id === 'ev1').title, 'New', 'newer _ts wins');
  assert.equal(m.events.length, 2, 'remote-only event kept');
  assert.equal(m.taxRecords.find(r => r.id === 'tx1').year, 2024);
  assert.equal(m.cpfRecords.find(r => r.id === 'cf1').year, 2024);
  assert.equal(m.dependents.find(d => d.id === 'dp1').name, 'New');
  assert.equal(m.medicalVisits.find(v => v.id === 'mv1').title, 'New');
});

test('mergeData: insurances/ongoingExpenses/notes union-by-id via _updatedAt', () => {
  const local = baseSide({
    insurances:      [{ id: 'in1', name: 'Old', _updatedAt: 1 }],
    ongoingExpenses: [{ id: 'og1', name: 'Old', _updatedAt: 1 }],
    notes:           [{ id: 'nt1', title: 'Old', _updatedAt: 1 }],
  });
  const remote = baseSide({
    insurances:      [{ id: 'in1', name: 'New', _updatedAt: 2 }],
    ongoingExpenses: [{ id: 'og1', name: 'New', _updatedAt: 2 }],
    notes:           [{ id: 'nt1', title: 'New', _updatedAt: 2 }],
  });
  const m = F.mergeData(local, remote);
  assert.equal(m.insurances.find(i => i.id === 'in1').name, 'New');
  assert.equal(m.ongoingExpenses.find(o => o.id === 'og1').name, 'New');
  assert.equal(m.notes.find(n => n.id === 'nt1').title, 'New');
});

test('mergeData: unionById local wins on equal timestamps', () => {
  const local  = baseSide({ events: [{ id: 'ev1', title: 'Local', _ts: 5 }] });
  const remote = baseSide({ events: [{ id: 'ev1', title: 'Remote', _ts: 5 }] });
  const m = F.mergeData(local, remote);
  assert.equal(m.events[0].title, 'Local');
});

test('mergeData: _deletedIds filters all unionById collections', () => {
  const local = baseSide({
    events:          [{ id: 'ev1', _ts: 1 }],
    insurances:      [{ id: 'in1', _updatedAt: 1 }],
    ongoingExpenses: [{ id: 'og1', _updatedAt: 1 }],
    _deletedIds: ['ev1', 'in1', 'og1'],
  });
  const remote = baseSide({
    events:          [{ id: 'ev1', _ts: 9 }],
    insurances:      [{ id: 'in1', _updatedAt: 9 }],
    ongoingExpenses: [{ id: 'og1', _updatedAt: 9 }],
  });
  const m = F.mergeData(local, remote);
  assert.equal(m.events.length, 0);
  assert.equal(m.insurances.length, 0);
  assert.equal(m.ongoingExpenses.length, 0);
  assert.ok(m._deletedIds.includes('ev1'));
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeData — lww scalar fields
// ─────────────────────────────────────────────────────────────────────────────
test('mergeData: lww — local wins when timestamp is newer', () => {
  const local  = baseSide({ cpfSettings: { dateOfBirth: '1990-01-01' }, _cpfSettingsTs: 10 });
  const remote = baseSide({ cpfSettings: { dateOfBirth: '1985-01-01' }, _cpfSettingsTs: 5 });
  const m = F.mergeData(local, remote);
  assert.equal(m.cpfSettings.dateOfBirth, '1990-01-01');
  assert.equal(m._cpfSettingsTs, 10);
});

test('mergeData: lww — remote wins when timestamp is newer', () => {
  const local  = baseSide({ cpfSettings: { dateOfBirth: '1990-01-01' }, _cpfSettingsTs: 3 });
  const remote = baseSide({ cpfSettings: { dateOfBirth: '1985-01-01' }, _cpfSettingsTs: 7 });
  const m = F.mergeData(local, remote);
  assert.equal(m.cpfSettings.dateOfBirth, '1985-01-01');
  assert.equal(m._cpfSettingsTs, 7);
});

test('mergeData: lww — local wins on equal timestamps', () => {
  const local  = baseSide({ expenseCats: 'Local',  _expenseCatsTs: 5 });
  const remote = baseSide({ expenseCats: 'Remote', _expenseCatsTs: 5 });
  const m = F.mergeData(local, remote);
  assert.equal(m.expenseCats, 'Local');
});

test('mergeData: lww — explicit empty string from winning side is preserved', () => {
  // Uses ?? internally; || would incorrectly fall through to the remote value.
  const local  = baseSide({ expenseCats: '', _expenseCatsTs: 5 });
  const remote = baseSide({ expenseCats: 'Grocery,Travel', _expenseCatsTs: 3 });
  const m = F.mergeData(local, remote);
  assert.equal(m.expenseCats, '');
});

test('mergeData: lww — emailCatMap and emailCatDefault share _emailCatMapTs', () => {
  const local  = baseSide({ emailCatMap: [{ match: 'a', value: 'Grocery' }], emailCatDefault: 'Travel',  _emailCatMapTs: 1 });
  const remote = baseSide({ emailCatMap: [],                                  emailCatDefault: 'Other',   _emailCatMapTs: 5 });
  const m = F.mergeData(local, remote);
  assert.deepEqual(plain(m.emailCatMap), []);
  assert.equal(m.emailCatDefault, 'Other');
  assert.equal(m._emailCatMapTs, 5);
});

test('mergeData: lww — busProxyUrl and busProxyToken share _busProxyTs', () => {
  const local  = baseSide({ busProxyUrl: 'http://local',  busProxyToken: 'tok-l', _busProxyTs: 10 });
  const remote = baseSide({ busProxyUrl: 'http://remote', busProxyToken: 'tok-r', _busProxyTs: 5 });
  const m = F.mergeData(local, remote);
  assert.equal(m.busProxyUrl, 'http://local');
  assert.equal(m.busProxyToken, 'tok-l');
  assert.equal(m._busProxyTs, 10);
});

test('mergeData: lww — retirementSettings merges winner with RS_DEFAULTS', () => {
  const local = baseSide({ retirementSettings: { retirementAge: 60 }, _retirementSettingsTs: 5 });
  const remote = baseSide();
  const m = F.mergeData(local, remote);
  assert.equal(m.retirementSettings.retirementAge, 60, 'local value preserved');
  assert.equal(m.retirementSettings.inflationRate, 2.5, 'default filled in for missing key');
});

test('mergeData: lww — all timestamp fields carried into merged object', () => {
  const ts = { _cpfSettingsTs: 1, _termDatesTs: 2, _eventTagsTs: 3, _expenseCatsTs: 4,
               _emailParsersTs: 5, _emailCatMapTs: 6, _aiReportTs: 7, _allocationRatiosTs: 8,
               _customAiPromptTs: 9, _retirementSettingsTs: 10, _busProxyTs: 11, _dependentsTs: 12 };
  const m = F.mergeData(baseSide(ts), baseSide());
  for (const [k, v] of Object.entries(ts)) {
    assert.equal(m[k], v, `${k} should be ${v}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeData — mortgage entry merging
// ─────────────────────────────────────────────────────────────────────────────
test('mergeData: mortgages merge entries from both sides, deduplicating by id', () => {
  const local = baseSide({ mortgages: [{ id: 'm1', name: 'Home', _updatedAt: 2,
    entries: [{ id: 'e1', type: 'payment', amount: 100, _ts: 1 }] }] });
  const remote = baseSide({ mortgages: [{ id: 'm1', name: 'Home', _updatedAt: 1,
    entries: [{ id: 'e1', type: 'payment', amount: 100, _ts: 1 },
              { id: 'e2', type: 'interest', amount: 50, _ts: 2 }] }] });
  const m = F.mergeData(local, remote);
  const mort = m.mortgages.find(x => x.id === 'm1');
  assert.equal(mort.entries.length, 2, 'duplicate entry collapsed, unique entry from remote kept');
  assert.ok(mort.entries.find(e => e.id === 'e2'));
});

test('mergeData: mortgage top-level fields prefer higher _updatedAt', () => {
  const local  = baseSide({ mortgages: [{ id: 'm1', name: 'Local Name',  _updatedAt: 5, entries: [] }] });
  const remote = baseSide({ mortgages: [{ id: 'm1', name: 'Remote Name', _updatedAt: 3, entries: [] }] });
  const m = F.mergeData(local, remote);
  assert.equal(m.mortgages[0].name, 'Local Name');
});

test('mergeData: mortgage deleted entry is excluded', () => {
  const local = baseSide({
    mortgages:   [{ id: 'm1', _updatedAt: 1, entries: [{ id: 'e1', _ts: 1 }, { id: 'e2', _ts: 2 }] }],
    _deletedIds: ['e1'],
  });
  const m = F.mergeData(local, baseSide());
  const mort = m.mortgages[0];
  assert.equal(mort.entries.find(e => e.id === 'e1'), undefined, 'tombstoned entry removed');
  assert.ok(mort.entries.find(e => e.id === 'e2'));
});

// ─────────────────────────────────────────────────────────────────────────────
// mergeData — file ID propagation
// ─────────────────────────────────────────────────────────────────────────────
test('mergeData: wikiFileId and historyFileId prefer non-empty from either side', () => {
  const local  = baseSide({ wikiFileId: null,       historyFileId: 'hist-123' });
  const remote = baseSide({ wikiFileId: 'wiki-456', historyFileId: null });
  const m = F.mergeData(local, remote);
  assert.equal(m.wikiFileId, 'wiki-456');
  assert.equal(m.historyFileId, 'hist-123');
});

test('mergeData: wikiUpdatedAt always taken from local', () => {
  const local  = baseSide({ wikiUpdatedAt: 999 });
  const remote = baseSide({ wikiUpdatedAt: 1 });
  const m = F.mergeData(local, remote);
  assert.equal(m.wikiUpdatedAt, 999);
});

// ─────────────────────────────────────────────────────────────────────────────
// calcRetirementPlan — depends on global `data`
// ─────────────────────────────────────────────────────────────────────────────
function retirementData() {
  const d = F.defaultData();
  d.cpfSettings = { dateOfBirth: '1985-06-15', retirementAge: 65 };
  d.retirementSettings = {
    inflationRate: 2.5, investmentRate: 5.0, retirementAge: 62, deathAge: 85,
    monthlyExpenses: 3000, annualSavings: 120000, safeWithdrawalRate: 4.0,
  };
  return d;
}

test('calcRetirementPlan: currentAssets sums only investable non-CPF/SRS assets', () => {
  const d = retirementData();
  d.assets = [
    { id: 'a1', name: 'Stocks', class: 'Equities', units: 1, history: [{ date: '2024-01-01', value: 100000, _ts: 1 }] },
    { id: 'a2', name: 'Home', class: 'Home (own use)', units: 1, history: [{ date: '2024-01-01', value: 800000, _ts: 1 }] },
    { id: 'a3', name: 'CPF lump', class: 'CPF', units: 1, history: [{ date: '2024-01-01', value: 50000, _ts: 1 }] },
  ];
  F.setData(d);
  const plan = F.calcRetirementPlan();
  assert.equal(plan.currentAssets, 100000, 'own-home and CPF excluded from investable assets');
});

test('calcRetirementPlan: produces a yearly drawdown projection', () => {
  const d = retirementData();
  d.assets = [];
  F.setData(d);
  const plan = F.calcRetirementPlan();
  assert.ok(Array.isArray(plan.rows) && plan.rows.length > 0);
  assert.equal(plan.annualSavings, 120000);
  assert.equal(typeof plan.currentAge, 'number');
});

// ─────────────────────────────────────────────────────────────────────────────
// Expense currency conversion — SGD default, optional USD with a rate
// ─────────────────────────────────────────────────────────────────────────────
test('expSgd: SGD (no cur/rate) returns the raw amount', () => {
  assert.equal(F.expSgd({ amount: 10 }), 10);
  assert.equal(F.expSgd({ amount: 10, cur: 'SGD' }), 10);
});

test('expSgd: USD multiplies amount by rate', () => {
  closeTo(F.expSgd({ amount: 10, cur: 'USD', rate: 1.28 }), 12.8);
});

test('expSgd: USD without a rate falls back to the raw amount', () => {
  assert.equal(F.expSgd({ amount: 10, cur: 'USD' }), 10);
});

test('recalcMonthlyAgg: converts USD expenses to SGD, leaves SGD as-is', () => {
  const d = F.defaultData();
  d.expenses = [
    { id: 's1', ac: 'acc1', date: '2026-03-04', cat: 'Food', amount: 20 },
    { id: 'u1', ac: 'acc1', date: '2026-03-10', cat: 'Food', amount: 10, cur: 'USD', rate: 1.28 },
  ];
  F.recalcMonthlyAgg(d, d.expenses);
  closeTo(d.monthlyAgg['2026-03'].Food, 20 + 12.8); // 32.8
});

test('recalcBalances: USD expense reduces balance by the converted amount', () => {
  const d = F.defaultData();
  d.accounts = [{ id: 'acc1', name: 'Cash', startingBalance: 1000 }];
  d.expenses = [
    { id: 'u1', ac: 'acc1', date: '2026-03-10', cat: 'Food', amount: 10, cur: 'USD', rate: 1.28 },
  ];
  F.recalcBalances(d, d.expenses);
  closeTo(d.accounts[0].balance, 1000 - 12.8); // 987.2
});

// ── Spending filters ────────────────────────────────────────────────────────
test('spending category choices include custom and uncategorized expenses without duplicates', () => {
  assert.deepEqual(plain(F.expenseCategoryOptions([
    { cat: 'Meals' }, { cat: '  Meals ' }, { cat: 'Hobbies & Toys' }, { cat: '' }, {},
  ])), ['Hobbies & Toys', 'Meals', 'Uncategorized']);
});

test('spending category filter combines with account and description search', () => {
  const expenses = [
    { id: 1, ac: 'cash', cat: 'Meals', desc: 'Lunch near office' },
    { id: 2, ac: 'card', cat: 'Meals', desc: 'Lunch near office' },
    { id: 3, ac: 'cash', cat: 'Grocery', desc: 'Lunch ingredients' },
    { id: 4, ac: 'cash', cat: 'Meals', desc: 'Dinner at home' },
    { id: 5, ac: 'cash', desc: 'Lunch' },
  ];
  const ids = filters => plain(F.filterExpenseRows(expenses, filters)).map(e => e.id);
  assert.deepEqual(ids({ account: 'cash', category: 'Meals', search: 'lunch' }), [1]);
  assert.deepEqual(ids({ account: 'cash', category: '', search: 'lunch' }), [1, 3, 5]);
  assert.deepEqual(ids({ category: 'Uncategorized' }), [5]);
  assert.deepEqual(ids({ category: 'Travel' }), []);
  assert.deepEqual(ids({}), [1, 2, 3, 4, 5]);
});

test('spending export contains this year’s transactions and only last year’s category totals', () => {
  const expense = (date, cat, amount, extras = {}) => ({
    date, cat, amount, id: 'private-id', desc: 'private merchant', ac: 'private-account', ...extras,
  });
  const actual = F.buildSpendingCsv([
    expense('2026-01-03', 'Meals', 12.5, { cur: 'USD', rate: 1.35 }),
    expense('2026-01-01', 'TopUp', 100),
    expense('2026-02-01', 'Meals', -5),
    expense('2025-05-12', 'Travel', 12, { cur: 'USD', rate: 1.25 }),
    expense('2025-01-10', 'Travel', 5.25),
    expense('2025-01-09', 'TopUp', 300),
    expense('2024-02-02', 'Older', 90),
    expense('2027-02-02', 'Future', 100),
  ], 2026);
  assert.deepEqual(actual.trimEnd().split('\r\n'), [
    'row_type,year,date,category,amount,currency,amount_sgd',
    'transaction,2026,2026-01-01,TopUp,100,SGD,100',
    'transaction,2026,2026-01-03,Meals,12.5,USD,16.88',
    'transaction,2026,2026-02-01,Meals,-5,SGD,-5',
    'category_total,2025,,Travel,20.25,SGD,20.25',
  ]);
  assert.doesNotMatch(actual, /private|2025-05-12|2025-01/);
});

test('spending export escapes CSV labels and treats formula-like categories as text', () => {
  const csv = F.buildSpendingCsv([
    { date: '2026-01-01', cat: 'Food, "Drinks"', amount: 3 },
    { date: '2026-01-02', cat: '=1+1', amount: 8 },
    { date: '2026-01-03', cat: '', amount: 2 },
  ], 2026);
  assert.match(csv, /,"Food, ""Drinks""",3,SGD,3/);
  assert.match(csv, /,'=1\+1,8,SGD,8/);
  assert.match(csv, /,Uncategorized,2,SGD,2/);
  assert.equal(F.buildSpendingCsv([{ date: '2024-01-01', amount: 10 }], 2026), '');
});

test('matching-month spending compares completed months only and ranks category changes', () => {
  const m = F.buildMatchingMonthSpending({
    '2024-01': { Grocery: 88 },
    '2025-01': { Grocery: 100.25, Travel: 400, TopUp: 9000 },
    '2025-11': { Grocery: 50 },
    '2025-12': { Travel: 7000 },
    '2026-01': { Grocery: 120.5, Travel: 100, Lunch: 30 },
    '2026-11': { Grocery: 70 },
    '2026-12': { Grocery: 500 },
    '2026-00': { Grocery: 10 },
  }, '2026-12-06');
  assert.equal(m.lastMonth, 11);
  assert.deepEqual(plain(m.monthsRecorded), { 2025: 2, 2026: 2 });
  assert.deepEqual(plain(m.totals), { 2025: 55025, 2026: 32050 });
  assert.deepEqual(plain(m.categories), [
    { category: 'Travel', previous: 40000, current: 10000, change: -30000 },
    { category: 'Grocery', previous: 15025, current: 19050, change: 4025 },
    { category: 'Lunch', previous: 0, current: 3000, change: 3000 },
  ]);
  assert.deepEqual(plain(m.entries).map(row => row.month), [
    '2025-01', '2025-01', '2025-11', '2026-01', '2026-01', '2026-01', '2026-11',
  ]);
});

test('matching-month comparison still starts after January ends', () => {
  const agg = { '2026-01': { Grocery: 12.34 } };
  const january = F.buildMatchingMonthSpending(agg, '2026-01-31');
  assert.equal(january.lastMonth, 0);
  assert.equal(january.entries.length, 0);
  const february = F.buildMatchingMonthSpending(agg, '2026-02-01');
  assert.equal(february.monthsRecorded[2025], 0);
  assert.equal(february.monthsRecorded[2026], 1);
});

test('monthly CSV includes all recorded months and dated targets', () => {
  const csv = F.buildMonthlyBudgetCsv({
    '2024-12': { Travel: 10 },
    '2025-12': { Travel: 23.45, TopUp: 9000 },
    '2026-01': { Grocery: 20 },
    '2026-12': { Grocery: -5.125, Bad: Infinity },
    '2026-13': { Travel: 15 },
    '2027-01': { Travel: 100 },
  }, { 2025: {targets: {Travel: 200}}, 2026: {targets: {Travel: 250, TopUp: 9000, Grocery: 0, NoLimit: -10}}, 2027: {targets: {Travel: 300}} }, '2026-12-17');
  assert.deepEqual(csv.trimEnd().split('\r\n'), [
    'row_type,year,month,category,amount_sgd,exported_on',
    'monthly_spending,2025,2025-12,Travel,23.45,2026-12-17',
    'monthly_spending,2026,2026-01,Grocery,20,2026-12-17',
    'monthly_spending,2026,2026-12,Grocery,-5.13,2026-12-17',
    'monthly_budget,2025,,Travel,200,2026-12-17',
    'monthly_budget,2026,,Travel,250,2026-12-17',
  ]);
});

test('monthly CSV rolls over in January and escapes both row types', () => {
  const csv = F.buildMonthlyBudgetCsv({
    '2025-12': { Prior: 99 },
    '2026-12': { 'Food, "Drinks"': 12.34 },
  }, {2026: {targets: {Travel: 60}}, 2027: {targets: {'=unsafe': 3}}}, '2027-01-01');
  assert.match(csv, /monthly_spending,2026,2026-12,"Food, ""Drinks""",12\.34,2027-01-01/);
  assert.match(csv, /monthly_budget,2027,,'=unsafe,3,2027-01-01/);
  assert.match(csv, /monthly_budget,2026,,Travel,60,2027-01-01/);
  assert.doesNotMatch(csv, /2025|Prior/);
  assert.match(F.buildMonthlyBudgetCsv({}, { 2027: {targets: {Travel: 50}} }, '2027-01-01'), /monthly_budget,2027,,Travel,50/);
  assert.equal(F.buildMonthlyBudgetCsv({}, {}, '2027-01-01'), '');
});

// ── Income year rollover ──────────────────────────────────────────────────
test('clone income: copies income and itemized reliefs, resets rebate, assigns fresh IDs', () => {
  const source = {
    id: 'year-2026', year: 2026, isHistorical: false, _ts: 1,
    basicSalary: 180000, bonus: 20000, otherIncome: 1000, cpfEmployee: 20400,
    reliefs: [{ id: 'relief-1', name: 'Child relief', amount: 4000 }, { id: 'relief-2', name: 'Course', amount: 0 }],
    taxRebate: 200, taxPaid: 1234
  };
  const before = plain(source);
  const clone = F.buildNextTaxYearRecord(source, [source]);
  assert.equal(clone.year, 2027);
  assert.equal(clone.isHistorical, false);
  for (const key of ['basicSalary', 'bonus', 'otherIncome', 'cpfEmployee']) assert.equal(clone[key], source[key]);
  assert.deepEqual(plain(clone.reliefs.map(({name, amount}) => ({name, amount}))), source.reliefs.map(({name, amount}) => ({name, amount})));
  assert.notEqual(clone.id, source.id);
  assert.notEqual(clone.reliefs[0].id, source.reliefs[0].id);
  assert.notEqual(clone.reliefs[1].id, source.reliefs[1].id);
  assert.notEqual(clone.reliefs[0].id, clone.reliefs[1].id);
  assert.ok(clone._ts > source._ts);
  assert.equal(clone.taxRebate, 0);
  assert.equal('taxPaid' in clone, false);
  clone.reliefs[0].amount = 1;
  assert.deepEqual(source, before);
});

test('clone income: refuses existing next-year estimate or filed record, including legacy string years', () => {
  const source = { id: 'source', year: 2026, isHistorical: false };
  for (const record of [{year: 2027}, {year: '2027', isHistorical: true}]) {
    assert.equal(F.nextTaxYear(source, [source, record]), null);
    assert.equal(F.buildNextTaxYearRecord(source, [source, record]), null);
  }
});

test('clone income: only estimates with a valid next year can be copied', () => {
  for (const source of [undefined, {year: 2026, isHistorical: true}, {year: 2100}, {year: 1999}, {year: 2026.5}]) {
    assert.equal(F.buildNextTaxYearRecord(source, []), null);
  }
  const clone = F.buildNextTaxYearRecord({year: '2026'}, []);
  assert.equal(clone.year, 2027);
  assert.equal(clone.basicSalary, 0);
  assert.deepEqual(plain(clone.reliefs), []);
});

test('clone income: rendered action saves once, refreshes cards, and preserves source', () => {
  const list = { innerHTML: '' };
  const strip = { innerHTML: '' };
  const toast = { classList: { add() {}, remove() {} } };
  const f = loadFinance({
    document: {
      getElementById: id => ({ taxList: list, taxSummaryStrip: strip, toast })[id],
      addEventListener() {},
    },
    esc: String,
    renderAll: () => f.renderTaxRecords(),
    lineChart: () => '',
    setTimeout: () => 0
  });
  const d = f.defaultData();
  d.taxRecords = [{id: 'current', year: 2026, basicSalary: 100000, reliefs: [{id: 'relief', name: 'Example', amount: 5000}], taxRebate: 200}];
  f.setData(d);
  f.renderTaxRecords();
  const action = list.innerHTML.match(/data-record-id="current" onclick="([^"]+)">Clone to 2027/);
  assert.ok(action, 'next-year clone action is rendered');
  let propagationStopped = false;
  new Function('event', 'cloneTaxYear', action[1]).call({dataset: {recordId: 'current'}}, {
    stopPropagation() { propagationStopped = true; }
  }, f.cloneTaxYear);
  assert.ok(propagationStopped);
  assert.match(list.innerHTML, /\(2027 income\)/);
  assert.doesNotMatch(list.innerHTML, />Clone to 2027</);
  assert.equal(f.getSavedData().taxRecords.length, 2);
  f.cloneTaxYear('current');
  assert.equal(f.getSavedData().taxRecords.length, 2);
  const [source, clone] = f.getSavedData().taxRecords;
  assert.equal(source.taxRebate, 200);
  assert.equal(source.reliefs[0].id, 'relief');
  assert.equal(clone.basicSalary, source.basicSalary);
  assert.equal(clone.reliefs[0].amount, source.reliefs[0].amount);
  assert.notEqual(clone.reliefs[0].id, source.reliefs[0].id);
});

// ── Income tax bracket breakdown ─────────────────────────────────────────
test('tax breakdown: first $320k accumulated and remaining $30k taxed at 22%', () => {
  const b = F.calcSGTaxBreakdown(350000);
  assert.equal(b.lowerTierIncome, 320000);
  closeTo(b.accumulatedTax, 44550);
  assert.equal(b.lastTierIncome, 30000);
  assert.equal(b.lastTierRate, 0.22);
  closeTo(b.lastTierTax, 6600);
  closeTo(b.totalTax, 51150);
});

test('tax breakdown: exact threshold uses the last consumed bracket, not the next one', () => {
  const b = F.calcSGTaxBreakdown(320000);
  assert.equal(b.lowerTierIncome, 280000);
  assert.equal(b.lastTierIncome, 40000);
  assert.equal(b.lastTierRate, 0.20);
  closeTo(b.accumulatedTax, 36550);
  closeTo(b.lastTierTax, 8000);
  closeTo(b.totalTax, 44550);
});

test('tax breakdown: zero, tax-free income, fractional income, and top bracket', () => {
  assert.deepEqual(plain(F.calcSGTaxBreakdown(0)), {
    lowerTierIncome: 0, accumulatedTax: 0, lastTierIncome: 0, lastTierRate: 0, lastTierTax: 0, totalTax: 0,
  });
  const free = F.calcSGTaxBreakdown(20000);
  assert.equal(free.lastTierRate, 0);
  assert.equal(free.lastTierIncome, 20000);
  assert.equal(free.totalTax, 0);
  const fractional = F.calcSGTaxBreakdown(30000.50);
  closeTo(fractional.accumulatedTax, 200);
  closeTo(fractional.lastTierTax, 0.0175);
  const top = F.calcSGTaxBreakdown(1100000);
  assert.equal(top.lowerTierIncome, 1000000);
  assert.equal(top.lastTierRate, .24);
  closeTo(top.accumulatedTax, 199150);
  closeTo(top.lastTierTax, 24000);
  closeTo(top.totalTax, 223150);
});

test('tax preview: rendered details reconcile lower tiers, final tier, and rebate after input edits', () => {
  const ids = ['taxPreview', 'taxBasicSalary', 'taxBonus', 'taxOtherIncome', 'taxCpfEmployee', 'taxRebate',
    'pvAssessable', 'pvCpf', 'pvReliefs', 'pvChargeable', 'pvAccumulatedBase', 'pvAccumulatedTax',
    'pvLastTierBase', 'pvLastTierTax', 'pvTaxBefore', 'pvRebate', 'pvTaxPayable', 'pvMonthlyTaxPayable', 'pvEffectiveRate'];
  const fields = Object.fromEntries(ids.map(id => [id, {value: '', textContent: '', style: {}}]));
  Object.assign(fields.taxBasicSalary, {value: '375000'});
  fields.taxCpfEmployee.value = '20000';
  fields.taxRebate.value = '200';
  const f = loadFinance({document: {
    getElementById: id => fields[id],
    querySelectorAll: selector => selector === '#taxReliefsList .tax-relief-row'
      ? [{querySelectorAll: () => [{value: 'Example'}, {value: '5000'}]}] : [],
  }});
  f.updateTaxPreview();
  const dollar = n => '$' + new Intl.NumberFormat(undefined, {maximumFractionDigits: 0}).format(n);
  assert.equal(fields.pvChargeable.textContent, dollar(350000));
  assert.equal(fields.pvAccumulatedBase.textContent, 'First ' + dollar(320000));
  assert.equal(fields.pvAccumulatedTax.textContent, dollar(44550));
  assert.equal(fields.pvLastTierBase.textContent, dollar(30000) + ' × 22%');
  assert.equal(fields.pvLastTierTax.textContent, dollar(6600));
  assert.equal(fields.pvTaxBefore.textContent, dollar(51150));
  assert.equal(fields.pvTaxPayable.textContent, dollar(50950));
  const monthly = n => '$' + new Intl.NumberFormat(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(n / 12);
  assert.equal(fields.pvMonthlyTaxPayable.textContent, monthly(50950));
  fields.taxBasicSalary.value = '345000';
  f.updateTaxPreview();
  assert.equal(fields.pvLastTierBase.textContent, dollar(40000) + ' × 20%');
  assert.equal(fields.pvTaxBefore.textContent, dollar(44550));
  assert.equal(fields.pvTaxPayable.textContent, dollar(44350));
  assert.equal(fields.pvMonthlyTaxPayable.textContent, monthly(44350));
  fields.taxRebate.value = '50000';
  f.updateTaxPreview();
  assert.equal(fields.pvTaxPayable.textContent, dollar(0));
  assert.equal(fields.pvMonthlyTaxPayable.textContent, monthly(0));
});

// ── Year-specific budgets ─────────────────────────────────────────────────
test('year budgets: undated existing targets migrate to 2026 even after New Year', () => {
  const legacy = {...F.defaultData(), budgets: {Travel: 1000, Insurance: 1600, Misc: 3330}};
  const store = new Map([['finance:v1', JSON.stringify(legacy)]]);
  class JanuaryDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2027, 0, 2])); }
    static now() { return new JanuaryDate().getTime(); }
  }
  const f = loadFinance({Date: JanuaryDate, localStorage: {
    getItem: k => store.get(k) || null, setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k)
  }});
  const d = f.getData();
  assert.deepEqual(plain(f.getBudgetTargets(d, 2026)), {Travel: 1000, Insurance: 1600, 'Income Tax': 3330});
  assert.deepEqual(plain(f.getBudgetTargets(d, 2027)), {});
  assert.deepEqual(JSON.parse(store.get('finance:v1')).budgetsByYear['2026'].targets, plain(f.getBudgetTargets(d, 2026)));
  f.setBudgetTargets(d, 2027, {Travel:1600, Insurance:1000}, 100);
  assert.equal(f.getBudgetTargets(d, 2026).Travel, 1000);
  assert.equal(f.getBudgetTargets(d, 2027).Travel, 1600);
  assert.equal(d.budgets.Travel, 1000);
});

test('year budgets: sync merges different years, newer same-year snapshot wins with deletions', () => {
  const local = baseSide({budgets: {Travel:1000}, budgetsByYear:{
    2026: {targets:{Travel:1000}, _ts:10}, 2027: {targets:{Travel:1600}, _ts:30}
  }});
  const remote = baseSide({budgets: {Travel:1000}, budgetsByYear:{
    2026: {targets:{Travel:1000, Grocery:900}, _ts:20},
    2027: {targets:{Travel:1200, Insurance:1700}, _ts:25},
    2028: {targets:{Travel:1800}, _ts:40}
  }});
  const result = F.mergeData(local, remote);
  assert.deepEqual(plain(F.getBudgetTargets(result, 2026)), {Travel:1000, Grocery:900});
  assert.deepEqual(plain(F.getBudgetTargets(result, 2027)), {Travel:1600});
  assert.deepEqual(plain(F.getBudgetTargets(result, 2028)), {Travel:1800});
  F.setBudgetTargets(result, 2026, {}, 50);
  const stale = F.mergeData(result, baseSide({budgets:{Travel:999}}));
  assert.deepEqual(plain(F.getBudgetTargets(stale, 2026)), {});
  assert.deepEqual(plain(stale.budgets), {});
  assert.deepEqual(plain(F.getBudgetTargets(stale, 2027)), {Travel:1600});
});

test('year budget summary: annual remaining and pace include actuals without a target', () => {
  const agg = {
    '2025-12': {Travel: 1000}, '2026-01': {Travel: 2500, School:500, TopUp:9000},
    '2026-02': {Grocery:100, Travel:200}, '2026-03': {Grocery:250}, '2026-04': {Grocery:1000},
    '2027-01': {Travel:3000}
  };
  const s = F.buildYearBudgetSummary(agg,{Travel:1000,Grocery:900},2026,'2026-03-12');
  assert.equal(s.monthsElapsed,3);
  assert.equal(s.totals.actual,3550);
  assert.equal(s.totals.unbudgeted,500);
  assert.equal(s.totals.annual,22800);
  assert.equal(s.totals.annualRemaining,19250);
  assert.equal(s.totals.expected,5700);
  assert.equal(s.totals.paceRemaining,2150);
  const travel=s.rows.find(r=>r.category==='Travel');
  assert.equal(travel.annualRemaining,9300);
  assert.equal(s.rows.find(r=>r.category==='School').monthly,0);
  const past=F.buildYearBudgetSummary(agg,{Travel:1000,Grocery:900},2026,'2027-01-01');
  assert.equal(past.monthsElapsed,12);
  assert.equal(past.totals.actual,4550);
  assert.equal(past.totals.annual,22800);
  const future=F.buildYearBudgetSummary(agg,{Travel:1600},2027,'2026-12-26');
  assert.equal(future.monthsElapsed,0);
  assert.equal(future.totals.annualRemaining,16200);
  const noPlan=F.buildYearBudgetSummary(agg,{},2025,'2026-12-26');
  assert.equal(noPlan.hasBudget,false);
  assert.equal(noPlan.totals.actual,1000);
});

test('budget editor: clone previous year, edit next year, switch safely, and actually save', () => {
  const fields = new Map();
  function elem(id) {
    if (!fields.has(id)) fields.set(id,{value:'',classList:{add(){},remove(){}},style:{},addEventListener(){}});
    return fields.get(id);
  }
  const body = elem('expenseBudgetBody');
  Object.defineProperty(body,'innerHTML',{set(html) {
    for (const match of html.matchAll(/<input[^>]*id="([^"]+)"[^>]*value="([^"]*)"/g)) elem(match[1]).value=match[2];
  }});
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [2026,11,26])); }
    static now(){return new FixedDate().getTime();}
  }
  const f=loadFinance({
    Date:FixedDate, esc:String, catColor:()=> '#123456', renderAll:()=>{}, setTimeout:()=>0,
    document:{getElementById:id=> fields.get(id) || (['mainMenu','budgetCloneYear','budgetYearHint','toast','backdrop','expenseBudgetSheet'].includes(id) ? elem(id) : undefined)}
  });
  const d=f.defaultData();
  f.setBudgetTargets(d,2026,{Travel:1000,Insurance:1600},10);
  f.setData(d);
  f.openExpenseBudget(2027);
  assert.equal(elem('budgetCloneYear').hidden,false);
  f.copyPreviousExpenseBudget();
  const travel=[...fields.values()].find(el=>el.value===1000);
  assert.ok(travel,'cloned Travel target');
  travel.value='1600';
  f.switchExpenseBudgetYear('2026');
  assert.equal(travel.value,1000);
  f.switchExpenseBudgetYear('2027');
  assert.equal(travel.value,1600);
  f.saveExpenseBudget();
  assert.deepEqual(plain(f.getSavedData().budgetsByYear['2026'].targets),{Travel:1000,Insurance:1600});
  assert.deepEqual(plain(f.getSavedData().budgetsByYear['2027'].targets),{Insurance:1600,Travel:1600});
});

test('year budget UI: reconciles actuals and renders distinct year-specific chart guides', () => {
  const f=loadFinance({},true);
  const d=f.defaultData();
  f.setBudgetTargets(d,2026,{Travel:1000},1);
  f.setBudgetTargets(d,2027,{Travel:1600},2);
  const current=new Date().getFullYear();
  f.setBudgetTargets(d,current,{Travel:1000},3);
  d.monthlyAgg={[`${current}-01`]:{Travel:100,School:500}};
  f.setData(d);
  const html=f.renderYearBudgetSummary();
  assert.match(html,/Total includes \$500 of unbudgeted spending/);
  assert.match(html,/\$600/);
  assert.match(html,/\$11,400/);
  f.setBudgetTargets(d,2026,{Travel:1000},4);
  f.setBudgetTargets(d,2027,{Travel:1600},5);
  const chart=f.renderCategoryChart({'2026-12':{Travel:100},'2027-01':{Travel:150}},['2026-12','2027-01'],['Travel']);
  assert.match(chart,/x1="44" y1="[^"]+" x2="108"/);
  assert.match(chart,/x1="108" y1="[^"]+" x2="172"/);
});

// Spending drill-down uses the exact chart period across current and history.
test('drill-down: exact category/date scope, distinct accounts, FX and top-up exclusion', () => {
  const rows = [
    {id:'a', date:'2026-02-01', cat:'Meals', ac:'acc1', amount:12},
    {id:'b', date:'2026-02-28', cat:'Meals', ac:'acc2', amount:10, cur:'USD', rate:1.3},
    {id:'c', date:'2026-03-01', cat:'Meals', amount:80},
    {id:'d', date:'2026-02-03', cat:'TopUp', amount:250},
    {id:'e', date:'2026-02-03', cat:'Grocery', amount:30},
    {id:'f', date:'2025-02-01', cat:'Meals', amount:4},
    {id:'g', date:'2026-02-28', cat:'Meals', amount:5, _ts:100},
    {id:'h', date:'2026-02-03', cat:'', amount:40},
  ];
  const snapshot = JSON.stringify(rows);
  const month = F.buildSpendingDrilldown(rows, {from:'2026-02-01',to:'2026-02-28',category:'Meals'});
  assert.deepEqual(plain(month.rows.map(e=>e.id)), ['g','b','a']);
  assert.equal(month.total,30);
  const total = F.buildSpendingDrilldown(rows, {from:'2026-02-01',to:'2026-02-28'});
  assert.equal(total.total,60);
  assert.equal(F.buildSpendingDrilldown(rows, {from:'2025-01-01',to:'2025-02-28',category:'Meals'}).total,4);
  assert.equal(JSON.stringify(rows),snapshot);
  assert.equal(F.spendingMonthEnd('2028-02'),'2028-02-29');
  assert.equal(F.spendingMonthEnd('2026-02'),'2026-02-28');
});

test('drill-down: category named Total is distinct from all categories', () => {
  const rows = [{date:'2026-01-01',cat:'Total',amount:3},{date:'2026-01-01',cat:'Other',amount:2}];
  assert.equal(F.buildSpendingDrilldown(rows,{from:'2026-01-01',to:'2026-01-31',category:'Total'}).total,3);
  assert.equal(F.buildSpendingDrilldown(rows,{from:'2026-01-01',to:'2026-01-31',category:null}).total,5);
});

test('drill-down: chart points include correct month, category and escaped text', () => {
  const f=loadFinance({},true);
  const cat='Food " & <b>';
  const chart=f.renderCategoryChart({'2026-02':{[cat]:28},'2026-03':{Other:10}},['2026-02','2026-03'],[cat,'Other']);
  assert.match(chart,/data-spend-from="2026-02-01" data-spend-to="2026-02-28" data-spend-category="Food &quot; &amp; &lt;b&gt;" data-spend-expected="28"/);
  assert.match(chart,/data-spend-from="2026-03-01" data-spend-to="2026-03-31" data-spend-category="Other" data-spend-expected="10"/);
  assert.match(chart,/data-spend-from="2026-02-01" data-spend-to="2026-02-28" data-spend-expected="28"/);
  assert.doesNotMatch(chart,/data-spend-category="Other" data-spend-expected="0"/);
});

// ─────────────────────────────────────────────────────────────────────────────
// Year split between the main and history expense stores
// ─────────────────────────────────────────────────────────────────────────────
test('splitExpensesByYear: files by date, keeps the newest copy, reports gains', () => {
  const s = plain(F.splitExpensesByYear(
    [{ id: 'old', date: '2026-12-30', _ts: 1 }, { id: 'dup', date: '2026-12-31', _ts: 1 }, { id: 'now', date: '2027-01-01', _ts: 1 }],
    [{ id: 'dup', date: '2026-12-31', _ts: 2 }, { id: 'planned', date: '2027-01-05', _ts: 1 }], '2027'));
  assert.deepEqual(s.main.map(e => e.id).sort(), ['now', 'planned']);
  assert.deepEqual(s.history.map(e => [e.id, e._ts]).sort(), [['dup', 2], ['old', 1]]);
  assert.equal(s.mainGained, true);
  assert.equal(s.historyGained, true);
});

test('splitExpensesByYear: dropping a stale duplicate is not a gain', () => {
  const s = F.splitExpensesByYear(
    [{ id: 'a', date: '2026-12-31', _ts: 1 }], [{ id: 'a', date: '2026-12-31', _ts: 2 }], '2027');
  assert.equal(s.main.length, 0);
  assert.equal(s.history[0]._ts, 2);
  assert.equal(s.mainGained || s.historyGained, false);
});

test('expensesForYear: last-year rows still in the main store are listed under their own year', () => {
  const y = new Date().getFullYear();
  F.setData({ ...F.defaultData(), expenses: [{ id: 'a', date: `${y - 1}-12-31`, _ts: 1 }, { id: 'b', date: `${y}-01-01`, _ts: 1 }] });
  F.setHistory({ expenses: [], powerRecords: [] });
  assert.deepEqual(plain(F.expensesForYear(String(y))).map(e => e.id), ['b']);
  assert.deepEqual(plain(F.expensesForYear(String(y - 1))).map(e => e.id), ['a']);
  F.migrateExpenses();
  assert.deepEqual(plain(F.getData().expenses).map(e => e.id), ['b']);
  assert.deepEqual(plain(F.getHistory().expenses).map(e => e.id), ['a']);
});

// ─────────────────────────────────────────────────────────────────────────────
// Balance carry-forward across years
// ─────────────────────────────────────────────────────────────────────────────
test('accountBalance: closing balance carries into the next year', () => {
  const acc = { id: 'acc1', startingBalance: 1000, startingYear: 2026 };
  const exps = [
    { ac: 'acc1', date: '2025-12-31', amount: 999, cat: 'Meals' },
    { ac: 'acc1', date: '2026-03-01', amount: 300, cat: 'Meals' },
    { ac: 'acc1', date: '2026-12-31', amount: 50, cat: 'TopUp' },
    { ac: 'acc1', date: '2027-01-01', amount: 20, cat: 'Meals' },
    { ac: 'acc2', date: '2027-01-01', amount: 7, cat: 'Meals' },
  ];
  assert.equal(F.accountBalance(acc, exps, '2026-03'), 700);
  assert.equal(F.accountBalance(acc, exps, '2026'), 750);
  assert.equal(F.accountBalance(acc, exps, '2027'), 730);
  assert.equal(F.accountBalance({ ...acc, startingYear: 2027 }, exps, '2027'), 980);
});

test('startingBalanceYear: inferred for records without a stored year', () => {
  assert.equal(F.startingBalanceYear({ _updatedAt: 0 }), 2026);
  assert.equal(F.startingBalanceYear({ _updatedAt: new Date(2026, 5, 1).getTime() }), 2026);
  assert.equal(F.startingBalanceYear({ _updatedAt: new Date(2027, 0, 2).getTime() }), 2027);
  assert.equal(F.startingBalanceYear({ _updatedAt: new Date(2027, 0, 2).getTime(), startingYear: 2026 }), 2026);
});

test('accountYearTotals: totals one account and year, and reconciles to the balance', () => {
  const acc = { id: 'acc1', startingBalance: 1000, startingYear: 2026 };
  const exps = [
    { ac: 'acc1', date: '2025-05-01', amount: 5, cat: 'Meals' },
    { ac: 'acc1', date: '2026-03-01', amount: 100, cat: 'Meals', cur: 'USD', rate: 1.5 },
    { ac: 'acc1', date: '2026-04-01', amount: 400, cat: 'TopUp' },
    { ac: 'acc2', date: '2026-04-01', amount: 70, cat: 'TopUp' },
    { ac: 'acc1', date: '2027-01-01', amount: 20, cat: 'Meals' },
  ];
  assert.deepEqual(plain(F.accountYearTotals(acc, exps, '2026')), { topUps: 400, spent: 150, closing: 1250, opening: 1000 });
  assert.deepEqual(plain(F.accountYearTotals(acc, exps, '2027')), { topUps: 0, spent: 20, closing: 1230, opening: 1250 });
  assert.deepEqual(plain(F.accountYearTotals(acc, exps, '2025')), { topUps: 0, spent: 5, closing: null, opening: null });
});
