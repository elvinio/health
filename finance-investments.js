// ── Account Settings ──────────────────────────────────────────────────────────
function openAccountSettings() {
  document.getElementById('mainMenu').classList.remove('open');
  const body = document.getElementById('accountSettingsBody');

  const cpfS = data.cpfSettings || {};
  const cpfSection = `
    <div class="settings-section">
      <div class="section-heading">CPF Projection</div>
      <p class="settings-hint">Used to project CPF balances on the Tax › CPF page.</p>
      <div class="field">
        <label>Date of Birth (Husband)</label>
        <input type="date" id="cpfDOB" value="${esc(cpfS.dateOfBirth || '')}">
      </div>
      <div class="field">
        <label>Date of Birth (Wife)</label>
        <input type="date" id="cpfSpouseDOB" value="${esc(cpfS.spouseDob || '')}">
      </div>
    </div>`;

  const depsList = data.dependents || [];
  const depRowHtml = (i, d) => {
    const rel = d.relationship || '';
    const sex = d.sex || '';
    const relOpts = ['Child', 'Spouse', 'Parent', 'Other'].map(o => `<option ${o === rel ? 'selected' : ''}>${o}</option>`).join('');
    return `<div style="display:flex;gap:6px;margin-bottom:8px">
      <input type="text" id="depName${i}" value="${esc(d.name || '')}" placeholder="Name" style="flex:2;min-width:0">
      <select id="depRel${i}" style="flex:1.4;min-width:0"><option value=""></option>${relOpts}</select>
      <input type="number" id="depYear${i}" value="${d.birthYear || ''}" placeholder="Born" style="flex:1;min-width:0" inputmode="numeric">
      <select id="depSex${i}" style="width:3.6rem;flex-shrink:0"><option value=""></option><option value="F" ${sex === 'F' ? 'selected' : ''}>F</option><option value="M" ${sex === 'M' ? 'selected' : ''}>M</option></select>
    </div>`;
  };
  let depRows = '';
  for (let i = 0; i < depsList.length + 2; i++) depRows += depRowHtml(i, depsList[i] || {});
  const dependentsSection = `
    <div class="settings-section">
      <div class="section-heading">Household / Dependents</div>
      <p style="font-size:.8rem;color:var(--muted);margin-bottom:10px">Enriches the AI financial analysis (insurance needs, education planning, tax reliefs). Age is derived from birth year. Leave a name blank to skip a row.</p>
      <div style="display:flex;gap:6px;margin-bottom:4px;font-size:.72rem;color:var(--muted);padding:0 2px">
        <span style="flex:2">Name</span><span style="flex:1.4">Relationship</span><span style="flex:1">Birth yr</span><span style="width:3.6rem;text-align:center;flex-shrink:0">Sex</span>
      </div>
      ${depRows}
    </div>`;

  const td = data.termDates || {};
  const tagsSection = `
    <div class="settings-section">
      <div class="section-heading">School Terms</div>
      <p class="settings-hint">Start date of each term. Used to show current term &amp; week on the events page.</p>
      ${[1,2,3,4].map(n => `
        <div class="field">
          <label>Term ${n} Start</label>
          <input type="date" id="termDate${n}" value="${esc(td['t'+n] || '')}">
        </div>`).join('')}
    </div>
    <div class="settings-section">
      <div class="section-heading">Event Tags</div>
      <p class="settings-hint">Comma-separated list of tags for events (e.g. Work, Personal, Travel).</p>
      <div class="field">
        <input type="text" id="eventTagsInput" value="${esc((data.eventTags || []).join(', '))}" placeholder="Work, Personal, Travel">
      </div>
    </div>
    <div class="settings-section">
      <div class="section-heading">Google Calendar Sync</div>
      <p class="settings-hint">Calendar ID of a shared Google Calendar (Google Calendar → calendar settings → Integrate calendar). Events sync both ways on every Drive sync; tags stay in the app. Saved in the shared file, so the partner device uses the same calendar. Leave blank to turn off.</p>
      <div class="field">
        <input type="text" id="gcalCalendarIdInput" value="${esc(data.gcalCalendarId || '')}" placeholder="xxxx@group.calendar.google.com" autocapitalize="off" autocorrect="off" spellcheck="false">
      </div>
    </div>`;

  const pinSet = !!localStorage.getItem('finance:taxPin');
  const pinSection = `
    <div class="settings-section">
      <div class="section-heading">Tax Page PIN</div>
      <p class="settings-hint">Shows a PIN overlay when you navigate to the Tax tab — prevents casual glances only. To reset a forgotten PIN, open DevTools → Application → Local Storage and delete <code style="font-size:.78rem">finance:taxPin</code>.</p>
      <div class="field" style="margin-bottom:8px">
        <label>New PIN <span style="font-weight:400;color:var(--muted)">(digits only${pinSet ? ', leave blank to keep current' : ''})</span></label>
        <input type="password" id="settingsPinInput" inputmode="numeric" pattern="[0-9]*" placeholder="${pinSet ? 'Enter new PIN to change' : 'e.g. 1234'}" autocomplete="new-password" style="letter-spacing:.15em;font-size:1.1rem">
      </div>
      ${pinSet ? `<div style="display:flex;align-items:center;gap:12px;margin-top:4px"><span style="font-size:.82rem;color:var(--muted)">PIN is currently <strong>set</strong>.</span><button type="button" class="btn btn-secondary" onclick="clearTaxPin()" style="font-size:.78rem;padding:5px 12px">Clear PIN</button></div>` : `<div style="font-size:.82rem;color:var(--muted)">No PIN set.</div>`}
    </div>`;

  body.innerHTML = data.accounts.map((acc, i) => `
    <div style="margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid var(--border)">
      <div class="section-heading">Account ${i + 1}</div>
      <div class="field"><label>Name</label>
        <input type="text" id="accName${i}" value="${esc(acc.name)}" placeholder="Account name">
      </div>
      <div class="field"><label>Starting Balance</label>
        <input type="number" id="accStart${i}" value="${acc.startingBalance}" step="0.01" placeholder="0.00">
      </div>
      <div class="field"><label>As of 1 January</label>
        <input type="number" id="accStartYear${i}" value="${startingBalanceYear(acc)}" step="1" min="2000" max="${new Date().getFullYear()}" inputmode="numeric">
      </div>
      <p class="settings-hint">Later years carry forward automatically, so you only need to change this to correct it.</p>
    </div>
  `).join('') + pinSection + cpfSection + dependentsSection + tagsSection;
  openSheet('settingsSheet');
}

function saveAccountSettings() {
  data.accounts.forEach((acc, i) => {
    const name = document.getElementById('accName' + i).value.trim();
    const start = parseFloat(document.getElementById('accStart' + i).value) || 0;
    acc.name = name || acc.name;
    acc.startingBalance = start;
    const year = parseInt(document.getElementById('accStartYear' + i).value, 10);
    acc.startingYear = year >= 2000 && year <= new Date().getFullYear() ? year : startingBalanceYear(acc);
    acc._updatedAt = Date.now();
  });

  const termDates = {};
  [1,2,3,4].forEach(n => {
    const v = document.getElementById('termDate' + n).value;
    if (v) termDates['t' + n] = v;
  });
  data.termDates = termDates;
  data._termDatesTs = Date.now();

  const tagsRaw = (document.getElementById('eventTagsInput').value || '').trim();
  data.eventTags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : [];
  data._eventTagsTs = Date.now();

  const calIdEl = document.getElementById('gcalCalendarIdInput');
  if (calIdEl) {
    const calId = (calIdEl.value || '').trim() || null;
    if (calId !== (data.gcalCalendarId || null)) { data.gcalCalendarId = calId; data._gcalTs = Date.now(); }
  }

  // Dependents — read existing rows plus the two blank ones rendered
  const oldDeps = data.dependents || [];
  const depCount = oldDeps.length + 2;
  const newDeps = [];
  for (let i = 0; i < depCount; i++) {
    const nameEl = document.getElementById('depName' + i);
    if (!nameEl) continue;
    const name = nameEl.value.trim();
    if (!name) continue;
    const existing = oldDeps[i] || {};
    const relationship = document.getElementById('depRel' + i).value || '';
    const birthYear = parseInt(document.getElementById('depYear' + i).value) || null;
    const sex = document.getElementById('depSex' + i).value || '';
    const changed = !existing.id || existing.name !== name || existing.relationship !== relationship ||
      existing.birthYear !== birthYear || existing.sex !== sex;
    newDeps.push({
      id: existing.id || uid(),
      name, relationship, birthYear, sex,
      _ts: changed ? Date.now() : (existing._ts || Date.now())
    });
  }
  // Tombstone any removed dependents so they don't resurrect on sync
  const newDepIds = new Set(newDeps.map(d => d.id));
  if (!data._deletedIds) data._deletedIds = [];
  for (const d of oldDeps) {
    if (!newDepIds.has(d.id) && !data._deletedIds.includes(d.id)) data._deletedIds.push(d.id);
  }
  data.dependents = newDeps;
  data._dependentsTs = Date.now();

  if (!data.cpfSettings) data.cpfSettings = {};
  data.cpfSettings.dateOfBirth = (document.getElementById('cpfDOB')?.value || '').trim();
  data.cpfSettings.spouseDob   = (document.getElementById('cpfSpouseDOB')?.value || '').trim();
  data._cpfSettingsTs = Date.now();

  const newPin = (document.getElementById('settingsPinInput')?.value || '').replace(/\D/g, '');
  if (newPin.length >= 1) {
    localStorage.setItem('finance:taxPin', newPin);
    taxPinUnlocked = false;
  }

  recalcBalances(data, allExpenses());
  saveData(data);
  closeSheet();
  renderAll();
  showToast('Settings saved');
}

function clearTaxPin() {
  localStorage.removeItem('finance:taxPin');
  taxPinUnlocked = false;
  closeSheet();
  showToast('PIN cleared');
}

let budgetEditorYear = '';
let budgetEditorCats = [];
let budgetEditorOriginals = {};
let budgetEditorDrafts = {};

function budgetDraft(year) {
  if (!Object.hasOwn(budgetEditorOriginals, year)) {
    budgetEditorOriginals[year] = getBudgetTargets(data, year);
  }
  return budgetEditorDrafts[year] || budgetEditorOriginals[year];
}

function sameBudgetTargets(a, b) {
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([cat, amount]) => b[cat] === amount);
}

function captureBudgetDraft() {
  const targets = Object.fromEntries(budgetEditorCats.map((cat, i) =>
    [cat, parseFloat(document.getElementById('budgetCat' + i)?.value)])
    .filter(([, value]) => Number.isFinite(value) && value > 0));
  if (sameBudgetTargets(targets, budgetEditorOriginals[budgetEditorYear] || {})) {
    delete budgetEditorDrafts[budgetEditorYear];
  } else {
    budgetEditorDrafts[budgetEditorYear] = targets;
  }
}

function renderBudgetYearFields() {
  const targets = budgetDraft(budgetEditorYear);
  budgetEditorCats.forEach((cat, i) => {
    const input = document.getElementById('budgetCat' + i);
    if (input) input.value = targets[cat] || '';
  });
  const previous = String(Number(budgetEditorYear) - 1);
  const clone = document.getElementById('budgetCloneYear');
  clone.textContent = 'Copy ' + previous + ' targets';
  // Never replace a configured year; copying fills a blank draft for review.
  clone.hidden = Object.keys(targets).length > 0 || !Object.keys(budgetDraft(previous)).length;
  document.getElementById('budgetYearHint').textContent =
    'These targets apply to ' + budgetEditorYear + '. Monthly × 12 = annual allowance. Save applies edited years.';
}

function switchExpenseBudgetYear(year) {
  if (!budgetYearOptions(data).includes(String(year))) return;
  captureBudgetDraft();
  budgetEditorYear = String(year);
  renderBudgetYearFields();
}

function copyPreviousExpenseBudget() {
  captureBudgetDraft();
  if (Object.keys(budgetDraft(budgetEditorYear)).length) {
    showToast('Current year draft already has targets'); return;
  }
  const source = budgetDraft(String(Number(budgetEditorYear) - 1));
  if (!Object.keys(source).length) return;
  budgetEditorDrafts[budgetEditorYear] = { ...source };
  renderBudgetYearFields();
  showToast('Copied targets. Review and save.');
}

function openExpenseBudget(year = new Date().getFullYear()) {
  document.getElementById('mainMenu').classList.remove('open');
  const body = document.getElementById('expenseBudgetBody');
  const years = budgetYearOptions(data);
  budgetEditorYear = years.includes(String(year)) ? String(year) : String(new Date().getFullYear());
  budgetEditorOriginals = {};
  budgetEditorDrafts = {};
  const allCats = [...new Set([
    ...expenseCatDefaults(),
    'Other',
    ...allExpenses().filter(e => e.cat && e.cat !== 'TopUp').map(e => e.cat),
    ...Object.values(budgetPlans(data)).flatMap(plan => Object.keys(plan.targets)),
  ])].filter(cat => cat !== 'TopUp').sort();
  budgetEditorCats = allCats;
  const budgets = budgetDraft(budgetEditorYear);
  const catEmojis = parseCatEmojis();
  const catKeywordsMap = {};
  (data.emailCatMap || []).forEach(rule => {
    if (!catKeywordsMap[rule.value]) catKeywordsMap[rule.value] = [];
    catKeywordsMap[rule.value].push(rule.match);
  });

  body.innerHTML = `
    <div style="padding-bottom:16px;border-bottom:1px solid var(--border)">
      <div class="section-heading">Expense Categories</div>
      <p class="settings-hint">Comma-separated, emoji first. Sets the emoji shown per category. E.g. 🎬 Entertainment, 🛒 Grocery</p>
      <div class="field">
        <input type="text" id="expenseCatsInput" value="${esc(data.expenseCats || '')}" placeholder="🎬 Entertainment, 🛒 Grocery, 🚗 Transport">
      </div>
    </div>
    <div style="padding-top:4px">
      <div class="section-heading">Monthly Budget by Category</div>
      <div class="budget-year-controls">
        <label for="expenseBudgetYear">Budget year</label>
        <select id="expenseBudgetYear" onchange="switchExpenseBudgetYear(this.value)">
          ${years.map(y => `<option value="${y}" ${y === budgetEditorYear ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-secondary" id="budgetCloneYear" onclick="copyPreviousExpenseBudget()" hidden>Copy previous year</button>
      </div>
      <p id="budgetYearHint" class="settings-hint"></p>
      <p style="font-size:.8rem;color:var(--muted);margin-bottom:8px">Leave blank for no budget limit. Category emojis and email keywords apply to all years.</p>
      <div class="field" style="margin-bottom:12px">
        <label style="font-size:.8rem">Default category (no keyword match)</label>
        <input type="text" id="emailCatDefault" value="${esc(data.emailCatDefault || 'Other')}" placeholder="Other" style="font-size:.82rem">
      </div>
      <div style="display:flex;gap:8px;margin-bottom:4px;font-size:.75rem;color:var(--muted);padding:0 2px">
        <span style="width:3.2rem;text-align:center;flex-shrink:0">Emoji</span>
        <span style="flex:1;min-width:0">Budget/mo</span>
        <span style="flex:2;min-width:0">Email keywords</span>
      </div>
      ${allCats.map((cat, ci) => `
        <div class="field">
          <label><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${catColor(cat, ci)};margin-right:6px;vertical-align:middle"></span>${esc(cat)}</label>
          <div style="display:flex;gap:8px">
            <input type="text" id="budgetEmoji${ci}" value="${esc(catEmojis[cat] || '')}" placeholder="😀" style="width:3.2rem;text-align:center;font-size:1.1rem;padding:8px 4px;flex-shrink:0">
            <input type="number" id="budgetCat${ci}" value="${budgets[cat] || ''}" step="0.01" min="0" placeholder="No limit" style="flex:1;min-width:0">
            <input type="text" id="budgetKeywords${ci}" value="${esc((catKeywordsMap[cat] || []).join(', '))}" placeholder="grab, gojek" style="flex:2;min-width:0;font-size:.82rem;font-family:monospace">
          </div>
        </div>`).join('')}
    </div>`;
  renderBudgetYearFields();
  openSheet('expenseBudgetSheet');
}

function saveExpenseBudget() {
  const allCats = budgetEditorCats;
  captureBudgetDraft();

  const expCatsRaw = (document.getElementById('expenseCatsInput').value || '').trim();
  const entries = expCatsRaw.split(',').map(p => {
    const s = p.trim(); if (!s) return null;
    const sp = s.indexOf(' ');
    return sp > 0 ? { emoji: s.slice(0, sp).trim(), name: s.slice(sp + 1).trim() } : { emoji: '', name: s };
  }).filter(e => e && e.name);
  const entryMap = Object.fromEntries(entries.map(e => [e.name, e]));
  allCats.forEach((cat, ci) => {
    const em = (document.getElementById(`budgetEmoji${ci}`)?.value || '').trim();
    if (!em) return;
    if (entryMap[cat]) entryMap[cat].emoji = em;
    else entryMap[cat] = { emoji: em, name: cat };
  });
  const seen = new Set();
  const rebuilt = entries.map(e => { seen.add(e.name); return entryMap[e.name] || e; });
  allCats.forEach(cat => { if (!seen.has(cat) && entryMap[cat]) rebuilt.push(entryMap[cat]); });
  data.expenseCats = rebuilt.length
    ? rebuilt.map(e => e.emoji ? `${e.emoji} ${e.name}` : e.name).join(', ')
    : expCatsRaw;
  data._expenseCatsTs = Date.now();

  const ts = Date.now();
  Object.entries(budgetEditorDrafts).forEach(([year, targets]) => setBudgetTargets(data, year, targets, ts));

  const newCatMap = [];
  allCats.forEach((cat, ci) => {
    const kwText = (document.getElementById(`budgetKeywords${ci}`)?.value || '').trim();
    if (!kwText) return;
    kwText.split(',').map(k => k.trim()).filter(Boolean).forEach(kw => {
      newCatMap.push({ match: kw, value: cat });
    });
  });
  data.emailCatMap = newCatMap;
  data.emailCatDefault = (document.getElementById('emailCatDefault')?.value || 'Other').trim() || 'Other';
  data._emailCatMapTs = Date.now();

  saveData(data);
  closeSheet();
  renderAll();
  showToast('Expense budget saved');
}


function currentValue(a) {
  const units = a.units != null ? a.units : 1;
  const hist = a.history || [];
  return hist.length ? hist[hist.length - 1].value * units : 0;
}

// ── CPF balance helper (used here and in finance-ai.js) ──────────────────────
function latestCpfBalances() {
  const recs = data.cpfRecords || [];
  const byPerson = {};
  for (const r of recs) {
    const p = r.forPerson || 'husband';
    if (!byPerson[p] || r.year > byPerson[p].year) byPerson[p] = r;
  }
  const persons = Object.values(byPerson);
  if (!persons.length) return { year: null, oa: 0, sa: 0, ma: 0, total: 0 };
  const oa = persons.reduce((s, r) => s + (r.oaBalance || 0), 0);
  const sa = persons.reduce((s, r) => s + (r.saBalance || 0), 0);
  const ma = persons.reduce((s, r) => s + (r.maBalance || 0), 0);
  const maxYear = Math.max(...persons.map(r => r.year));
  return { year: maxYear, oa, sa, ma, total: oa + sa + ma };
}

// ── Asset allocation ──────────────────────────────────────────────────────────
const ASSET_CLASS_COLORS = {
  'Cash': '#16a085', 'Equities': '#2980b9', 'Bonds': '#8e44ad',
  'Gold': '#f1c40f', 'Property (rental)': '#d35400', 'Home (own use)': '#7f8c8d',
  'Crypto': '#f39c12', 'Commodities': '#c0392b', 'CPF': '#27ae60', 'SRS': '#1abc9c', 'Other': '#95a5a6'
};
function assetClassColor(c) { return ASSET_CLASS_COLORS[c] || '#95a5a6'; }

const ALLOCATION_CATS = ['Equities', 'Bonds', 'Gold', 'Crypto', 'Cash', 'CPF', 'SRS'];

function computeAllocationAmounts() {
  const byClass = {};
  (data.assets || []).forEach(a => {
    if (!isInvestable(a)) return;
    const c = assetClass(a);
    byClass[c] = (byClass[c] || 0) + currentValue(a);
  });
  return byClass;
}

function renderAssetAllocation() {
  const byClass = computeAllocationAmounts();
  const total = Object.values(byClass).reduce((s, v) => s + v, 0);
  if (total <= 0) return '';

  const ratios = data.allocationRatios || {};
  const cashTargetAmt = ratios['Cash'] || 0;
  const pctCats = ALLOCATION_CATS.filter(c => c !== 'Cash');
  const hasTarget = cashTargetAmt > 0 || pctCats.some(c => (ratios[c] || 0) > 0);
  const remainingTotal = Math.max(0, total - cashTargetAmt);

  const sortedForBar = Object.entries(byClass).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const bar = sortedForBar.map(([c, v]) =>
    `<div style="width:${(v / total * 100).toFixed(2)}%;background:${assetClassColor(c)}" title="${esc(c)}: ${(v / total * 100).toFixed(1)}%"></div>`
  ).join('');

  const otherClasses = Object.keys(byClass).filter(c => !ALLOCATION_CATS.includes(c) && byClass[c] > 0);
  const displayCats = [...ALLOCATION_CATS, ...otherClasses];

  const td = 'padding:5px 6px;border-top:1px solid var(--border)';
  const tableRows = displayCats.map(c => {
    const amt = byClass[c] || 0;
    const isCash = c === 'Cash';
    const hasCatTarget = isCash ? cashTargetAmt > 0 : (ALLOCATION_CATS.includes(c) && (ratios[c] || 0) > 0);
    if (amt <= 0 && !hasCatTarget) return '';
    const curPct = total > 0 ? (amt / total * 100) : 0;
    const targetAmt = isCash ? cashTargetAmt : (hasCatTarget ? ((ratios[c] || 0) / 100) * remainingTotal : 0);
    const targetPct = isCash ? (total > 0 ? (cashTargetAmt / total * 100) : 0) : (ratios[c] || 0);
    const diff = targetAmt - amt;
    const diffEl = hasCatTarget
      ? `<div style="font-size:.7rem;color:${diff >= 0 ? 'var(--green)' : 'var(--red)'}">${diff >= 0 ? '+' : ''}${fmtDollar(diff)}</div>`
      : '';
    return `<tr>
      <td style="${td};white-space:nowrap">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${assetClassColor(c)};margin-right:4px;vertical-align:middle"></span>${esc(c)}
      </td>
      <td style="${td};text-align:right">${fmtDollar(amt)}</td>
      <td style="${td};text-align:right">${curPct.toFixed(1)}%</td>
      <td style="${td};text-align:right">${hasCatTarget ? targetPct.toFixed(1) + '%' : '<span style="color:var(--muted)">—</span>'}</td>
      <td style="${td};text-align:right">${hasCatTarget ? fmtDollar(targetAmt) + diffEl : '<span style="color:var(--muted)">—</span>'}</td>
    </tr>`;
  }).filter(Boolean).join('');

  const totalTargetPct = pctCats.reduce((s, c) => s + (ratios[c] || 0), 0);
  const thStyle = 'text-align:right;padding:0 6px 6px;font-size:.72rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;white-space:nowrap';

  return `<div class="chart-wrap">
    <div class="chart-title">Asset Allocation</div>
    <div class="alloc-bar">${bar}</div>
    <div class="scroll-x">
      <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:.82rem">
        <thead><tr>
          <th style="text-align:left;padding:0 6px 6px 0;${thStyle.slice(thStyle.indexOf(';')+1)}">Type</th>
          <th style="${thStyle}">Amount</th>
          <th style="${thStyle}">Current</th>
          <th style="${thStyle}">Target %</th>
          <th style="${thStyle}">Target $</th>
        </tr></thead>
        <tbody>${tableRows}</tbody>
        <tfoot><tr style="font-weight:700">
          <td style="padding:6px 6px 0 0;border-top:2px solid var(--border)">Total</td>
          <td class="td-total">${fmtDollar(total)}</td>
          <td class="td-total">100%</td>
          <td class="td-total">${hasTarget ? totalTargetPct.toFixed(1) + '%' : '—'}</td>
          <td style="border-top:2px solid var(--border)"></td>
        </tr></tfoot>
      </table>
    </div>
    ${!hasTarget ? '<div style="font-size:.78rem;color:var(--muted);margin-top:6px">Tap ··· → Allocation Ratios to set targets.</div>' : ''}
  </div>`;
}

// ── Allocation Ratio Sheet ────────────────────────────────────────────────────
function openAllocationRatioSheet() {
  document.getElementById('mainMenu').classList.remove('open');
  const ratios = data.allocationRatios || {};
  const pctCats = ALLOCATION_CATS.filter(c => c !== 'Cash');
  const cashField = `
    <div class="field">
      <label>Cash</label>
      <div style="display:flex;align-items:center;gap:8px">
        <span style="color:var(--muted);font-weight:600">$</span>
        <input type="number" id="allocRatio_Cash" value="${ratios['Cash'] || ''}" min="0" step="1" placeholder="0" inputmode="decimal" style="flex:1">
      </div>
    </div>`;
  const pctFields = pctCats.map(cat => `
    <div class="field">
      <label>${esc(cat)}</label>
      <div style="display:flex;align-items:center;gap:8px">
        <input type="number" id="allocRatio_${cat}" value="${ratios[cat] || ''}" min="0" max="100" step="0.1" placeholder="0" inputmode="decimal" oninput="updateAllocTotal()" style="flex:1">
        <span style="color:var(--muted);font-weight:600;min-width:1.2rem">%</span>
      </div>
    </div>`).join('');
  document.getElementById('allocationRatioFields').innerHTML = cashField + pctFields;
  updateAllocTotal();
  openSheet('allocationRatioSheet');
}

function updateAllocTotal() {
  const pctCats = ALLOCATION_CATS.filter(c => c !== 'Cash');
  const total = pctCats.reduce((s, cat) => {
    return s + (parseFloat(document.getElementById('allocRatio_' + cat)?.value) || 0);
  }, 0);
  const el = document.getElementById('allocationRatioTotal');
  if (!el) return;
  el.textContent = total.toFixed(1) + '%';
  el.style.color = Math.abs(total - 100) < 0.05 ? 'var(--green)' : 'var(--red)';
}

function saveAllocationRatios() {
  const pctCats = ALLOCATION_CATS.filter(c => c !== 'Cash');
  let total = 0;
  const ratios = {};
  ratios['Cash'] = Math.max(0, parseFloat(document.getElementById('allocRatio_Cash')?.value) || 0);
  pctCats.forEach(cat => {
    const v = parseFloat(document.getElementById('allocRatio_' + cat)?.value) || 0;
    ratios[cat] = v;
    total += v;
  });
  if (Math.abs(total - 100) > 0.1) {
    showToast(`Percentages must total 100% (currently ${total.toFixed(1)}%)`);
    return;
  }
  data.allocationRatios = ratios;
  data._allocationRatiosTs = Date.now();
  saveData(data);
  closeSheet();
  renderAll();
  showToast('Allocation targets saved');
}

// ── Render: Assets sub-tab (Tax page) ────────────────────────────────────────
function renderAssetsSubTab() {
  const el = document.getElementById('taxAssetsContent');
  const total = data.assets.reduce((s, a) => s + (isInvestable(a) ? currentValue(a) : 0), 0);
  const prevTotal = data.assets.reduce((s, a) => s + (isInvestable(a) ? prevValue(a) : 0), 0);
  const diff = total - prevTotal;
  const pct = prevTotal ? (diff / prevTotal * 100) : 0;
  const homeTotal = data.assets.reduce((s, a) => s + (!isInvestable(a) ? currentValue(a) : 0), 0);

  if (!data.assets.length) {
    el.innerHTML = `<div class="empty-state"><div class="icon"><span class="material-symbols-outlined">account_balance</span></div>No assets yet.<br>Tap + to add one.</div>`;
    return;
  }

  el.innerHTML = `
    ${data.assets.length && prevTotal !== total ? `<div style="font-size:.8rem;color:var(--muted);margin-bottom:8px;padding:0 4px">${diff >= 0 ? '+' : ''}${fmtDollar(diff)} (${diff >= 0 ? '+' : ''}${pct.toFixed(2)}%) from last update</div>` : ''}
    ${renderAssetAllocation()}
    ${[...data.assets].sort((a, b) => {
      const ORDER = ['Equities','Cash','Gold','SRS','CPF','Bonds','Crypto'];
      const ai = ORDER.indexOf(assetClass(a)); const bi = ORDER.indexOf(assetClass(b));
      return (ai === -1 ? ORDER.length : ai) - (bi === -1 ? ORDER.length : bi);
    }).map(a => {
      const cur = currentValue(a);
      const prev = prevValue(a);
      const d2 = cur - prev;
      const p2 = prev ? (d2 / prev * 100) : 0;
      const deltaClass = d2 > 0 ? 'up' : d2 < 0 ? 'down' : 'flat';
      const deltaText = prev > 0 ? `${d2 >= 0 ? '+' : ''}${fmtDollar(d2)} (${d2 >= 0 ? '+' : ''}${p2.toFixed(2)}%)` : 'No prior value';
      const lastDate = a.history.length ? a.history[a.history.length - 1].date : '';
      const unitsLabel = (a.units != null && a.units !== 1) ? `<span style="color:var(--muted);font-size:.75rem;font-weight:500"> ×${a.units}</span>` : '';
      const classChip = `<span class="asset-class-chip" style="background:${assetClassColor(assetClass(a))}1f;color:${assetClassColor(assetClass(a))}">${esc(assetClass(a))}</span>`;
      return `
        <div class="asset-card" onclick="openAssetSheet('${a.id}')">
          <div class="asset-row-main">
            <div class="asset-name">${esc(a.name)}${unitsLabel}</div>
            <div style="display:flex;align-items:center;gap:4px">
              <div class="asset-value">${fmtDollar(cur)}</div>
              <button class="iconbtn" style="font-size:.9rem;color:var(--muted)" onclick="event.stopPropagation();openHistory('${a.id}')"><span class="material-symbols-outlined">history</span></button>
            </div>
          </div>
          <div class="asset-meta">
            ${classChip} <span class="asset-delta ${deltaClass}">${deltaText}</span>${lastDate ? ` <span style="color:var(--muted)">· ${formatDate(lastDate)}</span>` : ''}
          </div>
        </div>`;
    }).join('')}`;
}

function prevValue(a) {
  const units = a.units != null ? a.units : 1;
  return a.history.length > 1 ? a.history[a.history.length - 2].value * units : currentValue(a);
}

// ── Asset Sheet ───────────────────────────────────────────────────────────────
function openAssetSheet(id) {
  const form = document.getElementById('assetForm');
  form.reset();
  document.getElementById('assetId').value = '';
  document.getElementById('assetDate').value = today();
  document.getElementById('assetUnits').value = '';
  document.getElementById('assetDeleteBtn').style.display = 'none';

  const classSel = document.getElementById('assetClass');
  classSel.innerHTML = ASSET_CLASSES.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  classSel.value = 'Other';

  if (id) {
    const asset = data.assets.find(a => a.id === id);
    if (!asset) return;
    document.getElementById('assetSheetTitle').textContent = 'Update Asset';
    document.getElementById('assetId').value = id;
    document.getElementById('assetName').value = asset.name;
    classSel.value = assetClass(asset);
    document.getElementById('assetUnits').value = asset.units != null ? asset.units : 1;
    const lastEntry = asset.history[asset.history.length - 1];
    document.getElementById('assetValue').value = lastEntry ? lastEntry.value : '';
    document.getElementById('assetDeleteBtn').style.display = '';
  } else {
    document.getElementById('assetSheetTitle').textContent = 'Add Asset';
  }
  openSheet('assetSheet');
  setTimeout(() => document.getElementById('assetValue').focus(), 350);
}

document.getElementById('assetForm').addEventListener('submit', e => {
  e.preventDefault();
  const id = document.getElementById('assetId').value;
  const name = document.getElementById('assetName').value.trim();
  const cls = document.getElementById('assetClass').value || 'Other';
  const value = parseFloat(document.getElementById('assetValue').value);
  if (!Number.isFinite(value)) { showToast('Enter a valid value'); return; }
  const unitsRaw = document.getElementById('assetUnits').value;
  const units = unitsRaw !== '' ? parseFloat(unitsRaw) : 1;
  if (!Number.isFinite(units)) { showToast('Enter valid units'); return; }
  const date = document.getElementById('assetDate').value;

  if (id) {
    const asset = data.assets.find(a => a.id === id);
    if (!asset) return;
    asset.name = name;
    asset.class = cls;
    asset.units = units;
    asset._metaTs = Date.now();
    const last = asset.history[asset.history.length - 1];
    if (last && last.date === date) {
      if (last.value !== value) { last.value = value; last._ts = Date.now(); }
    } else {
      asset.history.push({ date, value, _ts: Date.now() });
    }
  } else {
    data.assets.push({ id: uid(), name, class: cls, units, history: [{ date, value, _ts: Date.now() }] });
  }
  saveData(data);
  closeSheet();
  renderAll();
  showToast(id ? 'Asset updated' : 'Asset added');
});

function deleteAsset() {
  const id = document.getElementById('assetId').value;
  if (!id) return;
  if (!confirm('Delete this asset and all its history?')) return;
  if (!data._deletedIds) data._deletedIds = [];
  if (!data._deletedIds.includes(id)) data._deletedIds.push(id);
  data.assets = data.assets.filter(a => a.id !== id);
  saveData(data);
  closeSheet();
  renderAll();
  showToast('Asset deleted');
}

// ── History Modal ─────────────────────────────────────────────────────────────
function openHistory(id) {
  const asset = data.assets.find(a => a.id === id);
  if (!asset) return;
  document.getElementById('historyTitle').textContent = asset.name + ' — History';
  const rows = [...asset.history].reverse();
  document.getElementById('historyBody').innerHTML = `
    <table class="hist-table">
      <thead><tr><th>Date</th><th>Value</th><th>Change</th></tr></thead>
      <tbody>${rows.map((h, i) => {
        const prev = rows[i + 1];
        const diff = prev ? h.value - prev.value : null;
        const pct = prev && prev.value ? (diff / prev.value * 100) : null;
        const changeStr = diff !== null
          ? `<span style="color:${diff >= 0 ? 'var(--green)' : 'var(--red)'}">
              ${diff >= 0 ? '+' : ''}${fmtCurrency(diff)}<br>
              <small>${diff >= 0 ? '+' : ''}${pct.toFixed(2)}%</small>
            </span>`
          : '<span style="color:var(--muted)">—</span>';
        return `<tr><td>${formatDate(h.date)}</td><td>${fmtCurrency(h.value)}</td><td>${changeStr}</td></tr>`;
      }).join('')}</tbody>
    </table>
    <div class="btn-row" style="margin-top:12px">
      <button class="btn btn-danger" style="font-size:.82rem;padding:8px 14px" onclick="deleteLatestHistory('${id}')">Remove Latest Entry</button>
    </div>`;
  document.getElementById('historyOverlay').classList.add('open');
}

function closeHistory() {
  document.getElementById('historyOverlay').classList.remove('open');
}

function deleteLatestHistory(id) {
  const asset = data.assets.find(a => a.id === id);
  if (!asset || asset.history.length < 2) { showToast('Cannot remove only entry'); return; }
  if (!confirm('Remove the latest value entry?')) return;
  const removed = asset.history[asset.history.length - 1];
  // Tombstone the entry so Drive sync doesn't resurrect it from the remote copy.
  if (removed._ts) {
    if (!asset._deletedHistoryTs) asset._deletedHistoryTs = [];
    if (!asset._deletedHistoryTs.includes(removed._ts)) asset._deletedHistoryTs.push(removed._ts);
  }
  asset.history.pop();
  saveData(data);
  closeHistory();
  renderAll();
  showToast('Entry removed');
}

document.getElementById('historyOverlay').addEventListener('click', e => {
  if (e.target === document.getElementById('historyOverlay')) closeHistory();
});

