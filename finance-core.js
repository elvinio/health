// ── Theme ─────────────────────────────────────────────────────────────────────
const THEMES = [
  { id: 'earth',  label: 'Earth',  bg: '#faf6ee', primary: '#8b5e3c' },
  { id: 'navy',   label: 'Navy',   bg: '#f0f4f8', primary: '#1b3a6b' },
  { id: 'pastel', label: 'Pastel', bg: '#fff5f7', primary: '#d4729a' },
];

function applyTheme(id) {
  document.documentElement.className = 'theme-' + id;
  localStorage.setItem('finance:theme', id);
  document.querySelector('meta[name="theme-color"]').content =
    (THEMES.find(t => t.id === id) || THEMES[0]).primary;
  renderThemePicker();
}

function openThemePicker() {
  document.getElementById('mainMenu').classList.remove('open');
  renderThemePicker();
  openSheet('themeSheet');
}

function renderThemePicker() {
  const el = document.getElementById('themeList');
  if (!el) return;
  const current = localStorage.getItem('finance:theme') || 'navy';
  el.innerHTML = THEMES.map(t => `
    <button class="theme-option${t.id === current ? ' active' : ''}"
            onclick="applyTheme('${t.id}')">
      <div class="theme-swatch"
           style="background:linear-gradient(135deg,${t.bg} 50%,${t.primary} 50%)"></div>
      <span>${t.label}</span>
      ${t.id === current ? '<span class="theme-check">✓</span>' : ''}
    </button>
  `).join('');
}

(function() {
  const saved = localStorage.getItem('finance:theme') || 'navy';
  document.documentElement.className = 'theme-' + saved;
  document.querySelector('meta[name="theme-color"]').content =
    (THEMES.find(t => t.id === saved) || THEMES[0]).primary;
})();

const DEFAULT_CATS = ['Grocery', 'Travel', 'Income Tax', 'Allowance'];

// Asset classes for allocation. "Home (own use)" is counted in net worth but
// excluded from investable assets / retirement drawdown (you can't sell the roof
// over your family's head to fund retirement).
const ASSET_CLASSES = ['Cash', 'Equities', 'Bonds', 'Gold', 'Property (rental)', 'Home (own use)', 'Crypto', 'Commodities', 'CPF', 'SRS', 'Other'];
const NON_INVESTABLE_CLASSES = ['Home (own use)'];
function assetClass(a) { return a.class || 'Other'; }
function isInvestable(a) { return !NON_INVESTABLE_CLASSES.includes(assetClass(a)); }

function parseCatEmojis() {
  const map = {};
  (data.expenseCats || '').split(',').forEach(part => {
    const s = part.trim();
    if (!s) return;
    const sp = s.indexOf(' ');
    if (sp < 1) return;
    const emoji = s.slice(0, sp).trim();
    const name = s.slice(sp + 1).trim();
    if (emoji && name) map[name] = emoji;
  });
  return map;
}

function expenseCatDefaults() {
  const names = (data.expenseCats || '').split(',').map(part => {
    const s = part.trim();
    const sp = s.indexOf(' ');
    return sp > 0 ? s.slice(sp + 1).trim() : s;
  }).filter(Boolean);
  return names.length ? names : DEFAULT_CATS;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'finance:v1';
const DRIVE_FILE_KEY = 'finance:driveFileId';
const DRIVE_CLIENT_KEY = 'finance:googleClientId';
const DRIVE_LOGIN_HINT_KEY = 'finance:googleLoginHint';
const HISTORY_KEY = 'finance:v1:history';
const WIKI_KEY = 'finance:v1:wiki';
const DRIVE_HISTORY_FILE_KEY = 'finance:driveHistoryFileId';
const BUS_PROXY_URL_STORAGE = 'finance:busProxyUrl';
const BUS_PROXY_TOKEN_STORAGE = 'finance:busProxyToken';
const BUS_STOPS = [
  { code: '83121', name: 'Nature Mansions', services: ['15', '150', '155'] },
  { code: '83129', name: 'Ji Xiang Court',  services: ['15', '150'] },
  { code: '92229', name: 'Blk 53',          services: ['150'] },
  { code: '92049', name: 'Parkway Center',  services: ['15'] },
  { code: '92041', name: 'Opp Parkway',     services: ['15'] },
  { code: '82061', name: 'Eunos Station',   services: ['150', '155'] },
];
// Mini bus-timing bar above the events "Upcoming" list — a compact subset of BUS_STOPS.
const BUS_MINI_STOPS = [
  { code: '83121', label: 'NM', services: ['15', '150'] },
  { code: '83129', label: 'JX', services: ['15', '150'] },
];
// Candidate stops for the mini-bar's dynamic 3rd column — whichever is
// physically nearest the current position is shown, since they're alternate
// stops for the same walk (Eunos Station side).
const BUS_ES_CANDIDATES = [
  { code: '82061', label: 'ES' },     // Eunos Station
  { code: '92229', label: 'BLK53' },  // Blk 53
  { code: '92041', label: 'OPP PK' }, // Opp Parkway
  { code: '92049', label: 'PK CTR' }, // Parkway Center
];
let busPollingInterval = null;
let eventBusMiniPollingInterval = null;

function defaultData() {
  return {
    accounts: [
      { id: 'acc1', name: 'Account 1', startingBalance: 0, startingYear: new Date().getFullYear(), balance: 0, _updatedAt: 0 },
      { id: 'acc2', name: 'Account 2', startingBalance: 0, startingYear: new Date().getFullYear(), balance: 0, _updatedAt: 0 }
    ],
    expenses: [],
    assets: [],
    events: [],
    insurances: [],
    taxRecords: [],
    cpfRecords: [],
    cpfSettings: { dateOfBirth: '', lifeExpectancy: 85, ersGrowthRate: 3.5, mortalityFactor: 1.35 },
    retirementSettings: { inflationRate: 2.5, investmentRate: 5.0, retirementAge: 62, deathAge: 85, monthlyExpenses: 3000, annualSavings: 150000, safeWithdrawalRate: 4.0 },
    _deletedIds: [],
    budgets: {}, // legacy 2026 mirror for re-import; use budgetsByYear for new UI
    budgetsByYear: {}, // { YYYY: { targets: { category: monthly SGD }, _ts } }
    monthlyAgg: {},
    mortgages: [],
    ongoingExpenses: [],
    emailCatMap: [],       // [{ match: string, value: string }]
    emailCatDefault: 'Other',
    netWorthSnapshots: [], // [{ key: 'YYYY-MM-DD', date, liquid, assets, cpf, debt, net, _ts }]
    aiReport: null,        // { markdown, generatedAt, period }
    customAiPrompt: null,  // string | null — user-edited prompt template (null = use default)
    dependents: [],        // [{ id, name, relationship, birthYear, sex, _ts }]
    allocationRatios: {},  // { Cash: 5000 (target $), Equities: 40, Bonds: 20, ... (target % of rest, sum to 100) }
    medicalVisits: [],     // [{ id, title, person, description, date, amount, paymentType, _ts }]
    notes: [],             // [{ id, title, content, _updatedAt }]
    moeInbox: [],          // [{ id, capturedAt, pkg, screen, title, text, _ingestedAt }] — items captured by the Android MOE Bridge app, ingested from Drive (see finance-drive.js fetchMoeInbox)
    moeInboxSeenIds: [],   // ids ever ingested (incl. user-deleted) — tombstones so deleted items never reappear on the next Drive fetch
    wikiFileId: null,      // Drive file ID for the separate wiki file (recipes/shoppingLists/resumes); null = not linked
    wikiUpdatedAt: 0,      // mirror of wikiData._updatedAt — drives wiki Drive sync decisions
    gcalCalendarId: null,  // shared Google Calendar synced with events (see finance-gcal.js); rides the shared file so both devices use it. LWW via _gcalTs.
    historyFileId: null,   // Drive file ID for finance-elvis-history.json. Lives in the main file (not localStorage) so it propagates to a partner and is kept out of the share code.
    _localTs: 0,           // local content version for the main store — bumped by saveData on every real edit; compared against the sync watermark (finance:wm:main) to decide if the main file is dirty. See finance-drive.js.
  };
}

// The undated budget format was replaced in December 2026. Pin its one
// historical snapshot to that year, even if a device first upgrades in January.
const LEGACY_BUDGET_YEAR = '2026';

function cleanBudgetTargets(targets) {
  const entries = Object.entries(targets || {}).filter(([cat, amount]) =>
    cat && cat !== 'TopUp' && Number.isFinite(amount) && amount > 0);
  const clean = Object.fromEntries(entries);
  if (Object.hasOwn(clean, 'Misc')) {
    if (!Object.hasOwn(clean, 'Income Tax')) clean['Income Tax'] = clean.Misc;
    delete clean.Misc;
  }
  return clean;
}

function budgetPlans(d) {
  const plans = Object.fromEntries(Object.entries(d.budgetsByYear || {})
    .filter(([year, plan]) => /^\d{4}$/.test(year) && plan && typeof plan === 'object')
    .map(([year, plan]) => [year, { targets: cleanBudgetTargets(plan.targets), _ts: Number(plan._ts) || 0 }]));
  const legacy = cleanBudgetTargets(d.budgets);
  if (!Object.hasOwn(plans, LEGACY_BUDGET_YEAR) && Object.keys(legacy).length) {
    plans[LEGACY_BUDGET_YEAR] = { targets: legacy, _ts: 0 };
  }
  return plans;
}

function getBudgetTargets(d, year = new Date().getFullYear()) {
  return budgetPlans(d)[String(year)]?.targets || {};
}

function setBudgetTargets(d, year, targets, ts = Date.now()) {
  year = String(year);
  if (!/^\d{4}$/.test(year)) return false;
  const plans = budgetPlans(d);
  plans[year] = { targets: cleanBudgetTargets(targets), _ts: ts };
  d.budgetsByYear = plans;
  d.budgets = { ...(plans[LEGACY_BUDGET_YEAR]?.targets || {}) };
  return true;
}

function mergeBudgetPlans(local, remote) {
  const localPlans = budgetPlans(local), remotePlans = budgetPlans(remote);
  const merged = { ...remotePlans };
  for (const [year, plan] of Object.entries(localPlans)) {
    const other = merged[year];
    // Both sides have only undated legacy data: preserve the old shallow merge.
    // After an explicit save, a whole year's snapshot (including removals) wins.
    if (other && plan._ts === 0 && other._ts === 0) {
      merged[year] = { targets: { ...other.targets, ...plan.targets }, _ts: 0 };
    } else if (!other || plan._ts >= other._ts) {
      merged[year] = plan;
    }
  }
  return merged;
}

function budgetYearOptions(d, now = new Date()) {
  const year = now.getFullYear();
  return [...new Set([String(year), String(year + 1),
    ...Object.keys(budgetPlans(d)),
    ...Object.keys(d.monthlyAgg || {}).filter(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)).map(m => m.slice(0, 4)),
  ])].sort((a, b) => Number(b) - Number(a));
}

function buildYearBudgetSummary(monthlyAgg, targets, year, asOf = localDateStr()) {
  const currentYear = Number(asOf.slice(0, 4));
  year = Number(year);
  const monthsElapsed = year < currentYear ? 12 : year > currentYear ? 0 : Number(asOf.slice(5, 7));
  const actuals = new Map();
  for (const [month, cats] of Object.entries(monthlyAgg || {})) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) !== year) continue;
    // The current year is year-to-date; future years can still contain recorded planned expenses.
    if (year === currentYear && month > asOf.slice(0, 7)) continue;
    for (const [cat, amount] of Object.entries(cats || {})) {
      if (cat === 'TopUp' || !Number.isFinite(amount)) continue;
      actuals.set(cat, (actuals.get(cat) || 0) + amount);
    }
  }
  const budgets = cleanBudgetTargets(targets);
  const categories = [...new Set([...Object.keys(budgets), ...actuals.keys()])];
  const rows = categories.map(category => {
    const monthly = Object.hasOwn(budgets, category) ? budgets[category] : 0;
    const actual = actuals.get(category) || 0;
    const annual = monthly * 12, expected = monthly * monthsElapsed;
    return { category, monthly, actual, annual, expected, annualRemaining: annual - actual, paceRemaining: expected - actual };
  }).sort((a, b) => b.monthly - a.monthly || b.actual - a.actual || a.category.localeCompare(b.category));
  const totals = rows.reduce((sum, row) => {
    for (const key of ['actual', 'annual', 'expected', 'annualRemaining', 'paceRemaining']) sum[key] += row[key];
    if (!row.monthly) sum.unbudgeted += row.actual;
    return sum;
  }, { actual: 0, annual: 0, expected: 0, annualRemaining: 0, paceRemaining: 0, unbudgeted: 0 });
  return { year, monthsElapsed, rows, totals, hasBudget: Object.keys(budgets).length > 0 };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultData();
    const d = JSON.parse(raw);
    if (!d.accounts) d.accounts = defaultData().accounts;
    if (!d.expenses) d.expenses = [];
    if (!d.assets) d.assets = [];
    if (!d.events) d.events = [];
    if (!d.insurances) d.insurances = [];
    if (!d.taxRecords) d.taxRecords = [];
    if (!d.cpfRecords) d.cpfRecords = [];
    if (!d.cpfSettings) d.cpfSettings = { dateOfBirth: '' };
    if (d.cpfSettings.lifeExpectancy == null) d.cpfSettings.lifeExpectancy = 85;
    if (d.cpfSettings.ersGrowthRate == null) d.cpfSettings.ersGrowthRate = 3.5;
    if (d.cpfSettings.mortalityFactor == null) d.cpfSettings.mortalityFactor = 1.35;
    if (!d._deletedIds) d._deletedIds = [];
    if (!d.budgets) d.budgets = {};
    if (!d.monthlyAgg) d.monthlyAgg = {};
    if (!d.mortgages) d.mortgages = [];
    if (!d.ongoingExpenses) d.ongoingExpenses = [];
    if (!d.retirementSettings) d.retirementSettings = { inflationRate: 2.5, investmentRate: 5.0, retirementAge: 62, deathAge: 85, monthlyExpenses: 3000 };
    if (d.retirementSettings.inflationRate == null) d.retirementSettings.inflationRate = 2.5;
    if (d.retirementSettings.investmentRate == null) d.retirementSettings.investmentRate = 5.0;
    if (d.retirementSettings.retirementAge == null) d.retirementSettings.retirementAge = 62;
    if (d.retirementSettings.deathAge == null) d.retirementSettings.deathAge = 85;
    if (d.retirementSettings.monthlyExpenses == null) d.retirementSettings.monthlyExpenses = 3000;
    if (d.retirementSettings.annualSavings == null) d.retirementSettings.annualSavings = 150000;
  if (d.retirementSettings.safeWithdrawalRate == null) d.retirementSettings.safeWithdrawalRate = 4.0;
    if (!('expenseCats' in d)) d.expenseCats = '';
    if (!d.emailCatMap) d.emailCatMap = [];
    if (!d.emailCatDefault) d.emailCatDefault = 'Other';
    if (!d.netWorthSnapshots) d.netWorthSnapshots = [];
    if (!('aiReport' in d)) d.aiReport = null;
    if (!('customAiPrompt' in d)) d.customAiPrompt = null;
    if (!d.dependents) d.dependents = [];
    if (!d.allocationRatios) d.allocationRatios = {};
    if (!d.medicalVisits) d.medicalVisits = [];
    if (!d.notes) d.notes = [];
    if (!d.moeInbox) d.moeInbox = [];
    if (!d.moeInboxSeenIds) d.moeInboxSeenIds = [];
    if (!('wikiFileId' in d)) d.wikiFileId = null;
    if (typeof d.wikiUpdatedAt !== 'number') d.wikiUpdatedAt = 0;
    if (!('gcalCalendarId' in d)) d.gcalCalendarId = null;
    // Local content version for the main store (drives the sync watermark). Seed it
    // for pre-existing data so the first post-upgrade sync treats main as dirty.
    if (typeof d._localTs !== 'number') d._localTs = Date.now();
    // History file ID moved from localStorage into the main file; migrate it once.
    if (!('historyFileId' in d) || !d.historyFileId) {
      d.historyFileId = localStorage.getItem(DRIVE_HISTORY_FILE_KEY) || d.historyFileId || null;
    }
    // Wiki collections (recipes/shoppingLists/resumes) used to live here; they now
    // live in wikiData (finance:v1:wiki). loadWiki() migrates + scrubs any legacy copies.
    if (d.expenseCats) d.expenseCats = d.expenseCats.replace(/\bMisc\b/g, 'Income Tax');
    d.expenses.forEach(e => { if (e.cat === 'Misc') e.cat = 'Income Tax'; });
    if (d.budgets && d.budgets['Misc'] !== undefined) {
      if (!d.budgets['Income Tax']) d.budgets['Income Tax'] = d.budgets['Misc'];
      delete d.budgets['Misc'];
    }
    if (d.emailCatMap) d.emailCatMap.forEach(r => { if (r.value === 'Misc') r.value = 'Income Tax'; });
    d.accounts.forEach(a => { if (!a._updatedAt) a._updatedAt = 0; });
    const plans = budgetPlans(d);
    const migrated = !d.budgetsByYear || JSON.stringify(d.budgetsByYear) !== JSON.stringify(plans);
    d.budgetsByYear = plans;
    d.budgets = { ...(plans[LEGACY_BUDGET_YEAR]?.targets || {}) };
    if (migrated) saveData(d); // preserve the dated snapshot and sync it on upgrade
    return d;
  } catch { return defaultData(); }
}

// bump=true (the default, used by every UI/CRUD caller) stamps a fresh local
// content version onto data._localTs so the next Drive sync sees the main store as
// dirty. The sync itself persists with bump=false — its bookkeeping writes must not
// look like new user edits, or it would re-upload the main file on every run.
function saveData(d, bump = true) {
  if (bump) d._localTs = Date.now();
  if (Array.isArray(d._deletedIds) && d._deletedIds.length > 500) {
    d._deletedIds = d._deletedIds.slice(-500);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Storage full — export your data to avoid losing changes', 8000);
  }
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return { expenses: [], powerRecords: [] };
    const d = JSON.parse(raw);
    if (!Array.isArray(d.expenses)) d.expenses = [];
    if (!Array.isArray(d.powerRecords)) d.powerRecords = [];
    d.expenses.forEach(e => { if (e.cat === 'Misc') e.cat = 'Income Tax'; });
    return d;
  } catch { return { expenses: [], powerRecords: [] }; }
}

function saveHistory(h) {
  h._updatedAt = Date.now();
  data.historyUpdatedAt = h._updatedAt;
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Storage full — export your data to avoid losing changes', 8000);
  }
}

function defaultWikiData() {
  return { recipes: [], shoppingLists: [], resumes: [], _updatedAt: 0 };
}

// Wiki lives in its own localStorage key (and its own Drive file). The main file
// only carries data.wikiFileId + data.wikiUpdatedAt to coordinate the sync.
function loadWiki() {
  let w = null;
  try { w = JSON.parse(localStorage.getItem(WIKI_KEY)); } catch { w = null; }
  const firstRun = !w || typeof w !== 'object';
  if (firstRun) w = defaultWikiData();
  if (!Array.isArray(w.recipes)) w.recipes = [];
  if (!Array.isArray(w.shoppingLists)) w.shoppingLists = [];
  if (!Array.isArray(w.resumes)) w.resumes = [];
  if (typeof w._updatedAt !== 'number') w._updatedAt = 0;
  // One-time local migration: adopt wiki collections that pre-split builds stored
  // inside the main blob, so existing local data keeps showing after the upgrade.
  if (firstRun && typeof data !== 'undefined' && data) {
    const r = data.recipes, s = data.shoppingLists, m = data.resumes;
    if ((r && r.length) || (s && s.length) || (m && m.length)) {
      w.recipes = r || [];
      w.shoppingLists = s || [];
      w.resumes = m || [];
      w._updatedAt = Date.now();
      localStorage.setItem(WIKI_KEY, JSON.stringify(w));
    }
  }
  // Scrub legacy copies out of the main blob so wiki data lives in one place only.
  if (typeof data !== 'undefined' && data) {
    let scrub = false;
    ['recipes', 'shoppingLists', 'resumes'].forEach(k => { if (k in data) { delete data[k]; scrub = true; } });
    data.wikiUpdatedAt = w._updatedAt;
    if (scrub) saveData(data);
  }
  return w;
}

function saveWiki(w) {
  w = w || wikiData;
  w._updatedAt = Date.now();
  wikiData = w;
  if (typeof data !== 'undefined' && data) data.wikiUpdatedAt = w._updatedAt;
  try {
    localStorage.setItem(WIKI_KEY, JSON.stringify(w));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Storage full — export your data to avoid losing changes', 8000);
  }
}

// Default SGD-per-USD exchange rate used when a USD expense is created without
// an explicit rate (manual form default + Gmail parser).
const USD_DEFAULT_RATE = 1.28;

// Effective amount in the base currency (SGD). Expenses default to SGD with no
// `cur`/`rate`; a USD expense carries `cur:'USD'` and a `rate`, so its amount is
// multiplied by the rate when summing.
function expSgd(e) {
  return (e.cur === 'USD' && e.rate) ? e.amount * e.rate : e.amount;
}

// The year whose 1 January the account's starting balance refers to. Records saved
// before this was stored are inferred: a figure last saved in 2027 or later is for
// that year, anything older was the 2026 opening balance.
function startingBalanceYear(acc) {
  return acc.startingYear || Math.max(2026, new Date(acc._updatedAt || 0).getFullYear());
}

// Balance at the end of `through` ('YYYY' or 'YYYY-MM'). Counting every expense since
// the starting year carries each year's closing balance into the next, and lets a late
// edit to an old expense flow through to today's balance.
function accountBalance(acc, expenses, through = String(new Date().getFullYear())) {
  const from = String(startingBalanceYear(acc));
  return expenses.reduce((bal, e) => {
    if (e.ac !== acc.id || !e.date || e.date.slice(0, 4) < from || e.date.slice(0, through.length) > through) return bal;
    return bal + (e.cat === 'TopUp' ? expSgd(e) : -expSgd(e));
  }, acc.startingBalance);
}

// One account's calendar year: opening + topUps - spent = closing. Opening and closing
// are null for years before the account's starting balance, where they are unknown.
function accountYearTotals(acc, expenses, year) {
  const rows = expenses.filter(e => e.ac === acc.id && (e.date || '').startsWith(year + '-'));
  const sum = list => list.reduce((s, e) => s + expSgd(e), 0);
  const topUps = sum(rows.filter(e => e.cat === 'TopUp'));
  const spent = sum(rows.filter(e => e.cat !== 'TopUp'));
  const closing = Number(year) >= startingBalanceYear(acc) ? accountBalance(acc, expenses, String(year)) : null;
  return { topUps, spent, closing, opening: closing === null ? null : closing - topUps + spent };
}

// `expenses` must include history (allExpenses()), not just the current year.
function recalcBalances(d, expenses) {
  d.accounts.forEach(acc => { acc.balance = accountBalance(acc, expenses); });
}

function recalcMonthlyAgg(d, expenses) {
  const exps = expenses !== undefined ? expenses : d.expenses;
  d.monthlyAgg = {};
  exps.forEach(e => {
    if (!e.date || !e.cat || e.cat === 'TopUp') return;
    const m = e.date.slice(0, 7);
    if (!d.monthlyAgg[m]) d.monthlyAgg[m] = {};
    d.monthlyAgg[m][e.cat] = (d.monthlyAgg[m][e.cat] || 0) + expSgd(e);
  });
}

let data = loadData();
// Restore bus proxy URL/token from data to localStorage so the bus screen works on
// a new device before the first Drive sync (driveSync() also does this after sync).
if (data.busProxyUrl) localStorage.setItem(BUS_PROXY_URL_STORAGE, data.busProxyUrl);
if (data.busProxyToken) localStorage.setItem(BUS_PROXY_TOKEN_STORAGE, data.busProxyToken);
let historyData = loadHistory();
let wikiData = loadWiki();

function allExpenses() {
  return [...historyData.expenses, ...data.expenses];
}

// Expenses of one calendar year, judged by date rather than by which store holds
// them — the stores can be briefly out of step around New Year.
function expensesForYear(year) {
  return allExpenses().filter(e => (e.date || '').startsWith(year + '-'));
}

// Current-year expenses belong in the main store, all others in history. Keeps the
// newest copy of each id. A store "gained" when it received a row it did not
// already hold in that version, i.e. it has something its Drive file may lack.
function splitExpensesByYear(mainExps, histExps, curYear = String(new Date().getFullYear())) {
  const key = e => e.id ?? e;
  const newest = new Map();
  const collect = (rows, fromMain) => rows.forEach(e => {
    const ex = newest.get(key(e));
    if (!ex || (e._ts || 0) >= (ex.e._ts || 0)) newest.set(key(e), { e, fromMain });
  });
  collect(histExps, false);
  collect(mainExps, true);
  const main = [], history = [];
  newest.forEach(({ e, fromMain }) => {
    const inMain = e.date ? e.date.startsWith(curYear + '-') : fromMain;
    (inMain ? main : history).push(e);
  });
  const gained = (before, after) => {
    const ts = new Map(before.map(e => [key(e), e._ts || 0]));
    return after.some(e => !ts.has(key(e)) || ts.get(key(e)) < (e._ts || 0));
  };
  return { main, history, mainGained: gained(mainExps, main), historyGained: gained(histExps, history) };
}

// Re-files expenses into the right store. Needed at load and after every merge:
// another device's file can still hold last year's rows in the main store. Only a
// store that gained rows is marked dirty, so idle devices don't re-upload forever.
function migrateExpenses() {
  const split = splitExpensesByYear(data.expenses, historyData.expenses);
  if (split.main.length === data.expenses.length && split.history.length === historyData.expenses.length &&
      !split.mainGained && !split.historyGained) return;
  data.expenses = split.main;
  historyData.expenses = split.history;
  if (split.historyGained) saveHistory(historyData);
  else try { localStorage.setItem(HISTORY_KEY, JSON.stringify(historyData)); } catch (e) {}
  saveData(data, split.mainGained);
}

migrateExpenses();
recalcBalances(data, allExpenses());
recalcMonthlyAgg(data, allExpenses());

// ── Utilities ────────────────────────────────────────────────────────────────
function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Local YYYY-MM-DD for a Date (avoids the UTC shift that toISOString() introduces,
// which can mis-bucket entries by a day near midnight in timezones like SGT/UTC+8).
function localDateStr(d) {
  const dt = d || new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function today() {
  return localDateStr();
}

function fmt(n) {
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function fmtCurrency(n, cur) {
  const sym = cur === 'USD' ? 'US$' : '$';
  return (n < 0 ? '-' : '') + sym + fmt(Math.abs(n));
}

function fmtDollar(n) {
  const r = Math.round(n);
  return (r < 0 ? '-' : '') + '$' + new Intl.NumberFormat(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.abs(r));
}

function showToast(msg, dur = 2500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), dur);
}

// ── Singapore Income Tax ──────────────────────────────────────────────────────
function calcSGTax(chargeableIncome) {
  return calcSGTaxBreakdown(chargeableIncome).totalTax;
}

function calcSGTaxBreakdown(chargeableIncome) {
  // Keep the total and the two displayed components on the same bracket calculation.
  let lowerTierIncome = 0, accumulatedTax = 0, lastTierIncome = 0, lastTierRate = 0, lastTierTax = 0;
  if (chargeableIncome <= 0) {
    return { lowerTierIncome, accumulatedTax, lastTierIncome, lastTierRate, lastTierTax, totalTax: 0 };
  }
  // IRAS resident rates, YA 2024 onwards. Bands: [width, marginalRate].
  // First $320k taper, then $320k–$500k @ 22%, $500k–$1M @ 23%, >$1M @ 24%.
  const brackets = [
    [20000, 0], [10000, 0.02], [10000, 0.035], [40000, 0.07],
    [40000, 0.115], [40000, 0.15], [40000, 0.18], [40000, 0.19],
    [40000, 0.195], [40000, 0.20], [180000, 0.22], [500000, 0.23],
    [Infinity, 0.24]
  ];
  let remaining = chargeableIncome;
  for (const [band, rate] of brackets) {
    if (remaining <= 0) break;
    lowerTierIncome += lastTierIncome;
    accumulatedTax += lastTierTax;
    lastTierIncome = Math.min(remaining, band);
    lastTierRate = rate;
    lastTierTax = lastTierIncome * rate;
    remaining -= lastTierIncome;
  }
  return { lowerTierIncome, accumulatedTax, lastTierIncome, lastTierRate, lastTierTax,
    totalTax: accumulatedTax + lastTierTax };
}

// ── CPF Singapore Constants ───────────────────────────────────────────────────
// Source: CPF Board official rates (2024)
const CPF_CONTRIB = [
  // [maxAge exclusive, employeeRate, employerRate]
  [55,  0.20, 0.17],
  [60,  0.13, 0.15],
  [65,  0.075, 0.115],
  [70,  0.05, 0.09],
  [999, 0.05, 0.075],
];
const CPF_ALLOC = [
  // [maxAge exclusive, OA% of salary, SA% of salary, MA% of salary]
  // SA fractions within total 37%: age 35-45 → 0.1891, age 46-50 → 0.2162, age 51-55 → 0.3108
  [35,  0.23,  0.06,  0.08 ],  // age < 35
  [46,  0.21,  0.07,  0.09 ],  // age 35-45: SA 7%   (0.1891 × 37%)
  [51,  0.19,  0.08,  0.10 ],  // age 46-50: SA 8%   (0.2162 × 37%)
  [56,  0.15,  0.115, 0.105],  // age 51-55: SA 11.5% (0.3108 × 37%)
  [60,  0.14,  0,     0.14 ],  // SA contributions stop after 55
  [65,  0.10,  0,     0.09 ],
  [70,  0.01,  0,     0.13 ],
  [999, 0.01,  0,     0.115],
];
const CPF_INT_OA = 0.025, CPF_INT_SA = 0.04, CPF_INT_RA = 0.04, CPF_INT_MA = 0.04;
const CPF_BHS = 75500;    // Basic Healthcare Sum (MA cap)
const CPF_FRS = 220400;   // Full Retirement Sum 2026
const CPF_ERS = Math.round(CPF_FRS * 1.5); // Enhanced Retirement Sum = 1.5× FRS
const CPF_OW_CAP = 8000;  // Ordinary Wage monthly ceiling (2026)

// CPF LIFE monthly payout factor per $1 of RA. Payout always starts at age 65.
// Uses annuity formula (4% annual) with configurable life expectancy and mortality-credit multiplier.
function cpfLifeMonthlyFactor(lifeExp, mortalityFactor) {
  const r = 0.04 / 12;
  const n = Math.max(60, (lifeExp - 65) * 12);
  return (r / (1 - Math.pow(1 + r, -n))) * mortalityFactor;
}

function cpfContrib(age) {
  for (const [max, emp, er] of CPF_CONTRIB) if (age < max) return { emp, er };
  return { emp: 0.05, er: 0.075 };
}
function cpfAlloc(age) {
  for (const [max, oa, sa, ma] of CPF_ALLOC) if (age < max) return { oa, sa, ma };
  return { oa: 0.01, sa: 0, ma: 0.115 };
}

// ── Tabs ─────────────────────────────────────────────────────────────────────
let currentTab = 'events';

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    currentTab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + currentTab));
    renderAll();
    if (currentTab === 'tax') maybeShowTaxPin();
  });
});

// ── Menu ─────────────────────────────────────────────────────────────────────
document.getElementById('menuBtn').addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('mainMenu').classList.toggle('open');
  caches.keys().then(keys => {
    const v = keys.find(k => k.startsWith('finance-v')) || 'uncached';
    document.getElementById('swVersionLabel').textContent = v;
  }).catch(() => {});
});
document.addEventListener('click', () => document.getElementById('mainMenu').classList.remove('open'));

// ── Bottom Sheet helpers ──────────────────────────────────────────────────────
let activeSheet = null;

function openSheet(id) {
  closeSheet();
  activeSheet = document.getElementById(id);
  document.getElementById('backdrop').classList.add('open');
  activeSheet.classList.add('open');
}

function closeSheet() {
  if (activeSheet) {
    activeSheet.classList.remove('open');
    activeSheet = null;
  }
  document.getElementById('backdrop').classList.remove('open');
}

document.getElementById('backdrop').addEventListener('click', closeSheet);

// ── FAB ──────────────────────────────────────────────────────────────────────
document.getElementById('fabBtn').addEventListener('click', () => {
  if (currentTab === 'events') openEventSheet(null);
  else if (currentTab === 'expenses') openExpenseSheet(null);
  else if (currentTab === 'insurance') {
    if (currentInsSubTab === 'medical') openMedicalSheet(null);
    else openInsuranceSheet(null);
  }
  else if (currentTab === 'analysis') {
    if (currentAnalysisSubTab === 'power') openPowerSheet(null);
  }
  else if (currentTab === 'wiki') {
    if (currentWikiSubTab === 'notes') openNoteSheet(null);
    else if (currentWikiSubTab === 'recipe') openRecipeSheet(null);
    else if (currentWikiSubTab === 'shopping') openShoppingSheet(null);
    else if (currentWikiSubTab === 'resume') openResumeSheet(null);
  }
  else if (currentTab === 'tax') {
    if (currentTaxSubTab === 'cpf') openCpfEntrySheet(null);
    else if (currentTaxSubTab === 'assets') openAssetSheet(null);
    else if (currentTaxSubTab === 'retirement') { /* no-op */ }
    else openTaxSheet(null);
  }
});

