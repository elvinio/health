// ── Render: Expenses ─────────────────────────────────────────────────────────
const TOP_CAT_SUMMARY_CATS = ['Grocery', 'Meals', 'Entertainment'];

function renderTopCategorySummary() {
  const curMonth = today().slice(0, 7);
  const monthAgg = (data.monthlyAgg && data.monthlyAgg[curMonth]) || {};
  const budgets = getBudgetTargets(data, curMonth.slice(0, 4));
  const monthLabel = new Date(curMonth + '-01T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return `
    <div style="margin:0 0 14px">
      <div style="font-size:.72rem;font-weight:700;color:var(--muted);text-transform:uppercase;margin-bottom:6px">${monthLabel} Spend</div>
      <table style="width:100%;border-collapse:collapse;background:var(--card);border-radius:var(--radius);overflow:hidden;border:1px solid var(--border)">
        <tr>${TOP_CAT_SUMMARY_CATS.map(c => `<th style="text-align:center;padding:8px 4px;color:var(--muted);font-weight:700;font-size:.68rem;text-transform:uppercase;border-bottom:1.5px solid var(--border)">${esc(c)}</th>`).join('')}</tr>
        <tr>${TOP_CAT_SUMMARY_CATS.map(c => {
          const spent = monthAgg[c] || 0;
          const bud = budgets[c] || 0;
          const color = bud > 0 ? (spent > bud ? 'var(--red)' : 'var(--green)') : 'var(--primary)';
          return `<td style="text-align:center;padding:10px 4px 2px;font-weight:800;font-size:1rem;color:${color}">${balanceHidden ? '••••' : fmtDollar(spent)}</td>`;
        }).join('')}</tr>
        <tr>${TOP_CAT_SUMMARY_CATS.map(c => {
          const bud = budgets[c] || 0;
          return `<td style="text-align:center;padding:0 4px 10px;font-size:.7rem;color:var(--muted)">${bud > 0 ? `of ${balanceHidden ? '••••' : fmtDollar(bud)}` : 'no budget'}</td>`;
        }).join('')}</tr>
      </table>
    </div>`;
}

function renderExpenseList() {
  const el = document.getElementById('expenseList');
  const expenses = allExpenses();
  renderExpenseCategoryFilter(expenses);
  if (!expenses.length) {
    el.innerHTML = `<div class="empty-state"><div class="icon"><span class="material-symbols-outlined">payments</span></div>No expenses yet.<br>Tap + to add one.</div>`;
    return;
  }
  const topSummary = renderTopCategorySummary();
  const curYear = String(new Date().getFullYear());
  const source = filterYear === curYear ? data.expenses : historyData.expenses.filter(e => (e.date || '').startsWith(filterYear + '-'));
  const sorted = filterExpenseRows(source, {
    account: filterAccount, category: filterExpenseCategory, search: filterSearch,
  }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b._ts - a._ts);
  if (!sorted.length) {
    el.innerHTML = topSummary + `<div class="empty-state"><div class="icon"><span class="material-symbols-outlined">search</span></div>No matching expenses.</div>`;
    return;
  }

  // Group by month, then by date within month
  const byMonth = {};
  sorted.forEach(e => {
    const m = e.date.slice(0, 7);
    if (!byMonth[m]) byMonth[m] = {};
    (byMonth[m][e.date] = byMonth[m][e.date] || []).push(e);
  });

  const hidden = balanceHidden;
  const emojiMap = parseCatEmojis();
  const statStyle = 'font-size:.7rem;font-weight:700;color:rgba(255,255,255,.7);text-transform:uppercase';
  const valStyle = 'font-weight:700;color:#fff';
  el.innerHTML = topSummary + Object.entries(byMonth).map(([month, dateGroups]) => {
    const monthLabel = new Date(month + '-01T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const monthExps = Object.values(dateGroups).flat();
    const totalSpend = monthExps.filter(e => e.cat !== 'TopUp').reduce((s, e) => s + expSgd(e), 0);
    const spendDiv = `<div><span style="${statStyle}">Spent</span><br><span style="${valStyle}">${hidden ? '••••' : fmtDollar(totalSpend)}</span></div>`;

    let headerRight;
    if (month.startsWith(curYear)) {
      const balanceAccounts = filterAccount ? data.accounts.filter(a => a.id === filterAccount) : data.accounts;
      const balanceDivs = balanceAccounts.map(acc => {
        const bal = data.expenses
          .filter(e => e.ac === acc.id && e.date && e.date.slice(0, 7) <= month)
          .reduce((s, e) => s + (e.cat === 'TopUp' ? expSgd(e) : -expSgd(e)), acc.startingBalance);
        return `<div><span style="${statStyle}">${esc(acc.name)}</span><br><span style="${valStyle}">${hidden ? '••••' : fmtDollar(bal)}</span></div>`;
      }).join('');
      headerRight = balanceDivs + spendDiv;
    } else {
      headerRight = spendDiv;
    }

    const dateRows = Object.entries(dateGroups).sort(([a], [b]) => b.localeCompare(a)).map(([date, exps]) => `
      <div class="date-group">
        <div class="date-label">${formatDate(date)}</div>
        ${exps.map(e => {
          const emoji = emojiMap[e.cat] || '';
          return `
            <div class="expense-item" onclick="openExpenseSheet('${esc(e.id)}')">
              <span class="cat-emoji">${esc(emoji)}</span>
              <div class="expense-left">
                <span class="expense-desc">${esc(e.desc)}</span>
              </div>
              <div class="expense-amount" style="color:${e.cat === 'TopUp' ? 'var(--green)' : 'var(--red)'}">${e.cat === 'TopUp' ? '+' : '-'}${fmtCurrency(e.amount, e.cur)}</div>
              <div class="acc-dot ${e.ac === 'acc1' ? 'acc1' : 'acc2'}"></div>
            </div>`;
        }).join('')}
      </div>`).join('');

    const isCollapsed = collapsedMonths.has(month);
    return `
      <div style="background:var(--primary);color:#fff;border-radius:var(--radius);padding:12px 16px;margin:16px 0 8px;display:flex;justify-content:space-between;align-items:center">
        <div style="font-weight:700;font-size:.95rem;cursor:pointer;display:flex;align-items:center;gap:4px" onclick="toggleMonth('${month}')">
          <span class="material-symbols-outlined" id="month-chevron-${month}" style="font-size:1.1rem;transition:transform .2s;${isCollapsed ? 'transform:rotate(-90deg)' : ''}">expand_more</span>
          ${monthLabel}
        </div>
        <div style="display:flex;gap:20px;text-align:right">${headerRight}</div>
      </div>
      <div id="month-rows-${month}" style="${isCollapsed ? 'display:none' : ''}">${dateRows}</div>`;
  }).join('');
}

function formatDate(d) {
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

// ── Expense Sheet ─────────────────────────────────────────────────────────────
// Sync the currency select + rate row. Shows the rate input only for USD and
// defaults it to USD_DEFAULT_RATE (or a provided rate when editing).
function setExpCurrency(cur, rate) {
  const curSel = document.getElementById('expCur');
  const rateRow = document.getElementById('expRateRow');
  const rateInp = document.getElementById('expRate');
  curSel.value = cur;
  if (cur === 'USD') {
    rateInp.value = (rate != null && rate !== '') ? rate : USD_DEFAULT_RATE;
    rateRow.style.display = '';
  } else {
    rateInp.value = '';
    rateRow.style.display = 'none';
  }
}

function renderExpenseFormCategories(selected) {
  const categories = [...new Set([
    ...expenseCatDefaults(), 'Other', ...allExpenses().map(e => e.cat),
  ].filter(c => typeof c === 'string' && c.trim() && c !== 'TopUp'))].sort();
  categories.unshift('TopUp');
  const current = categories.includes(selected) ? selected : 'Other';
  const pills = categories.map(category => {
    const pill = document.createElement('label');
    pill.className = 'expense-category-pill';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'expenseCategory';
    radio.value = category;
    radio.required = true;
    radio.checked = category === current;
    const text = document.createElement('span');
    text.textContent = category;
    pill.append(radio, text);
    return pill;
  });
  document.getElementById('expCategoryPills').replaceChildren(...pills);
}

function openExpenseSheet(id, preAcct) {
  const form = document.getElementById('expenseForm');
  form.reset();
  document.getElementById('expenseId').value = '';
  document.getElementById('expDate').value = today();
  document.getElementById('expDeleteBtn').style.display = 'none';
  setExpCurrency('SGD');

  // Populate account select
  const sel = document.getElementById('expAcct');
  sel.innerHTML = data.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');

  if (id) {
    const exp = data.expenses.find(e => e.id === id) || historyData.expenses.find(e => e.id === id);
    if (!exp) return;
    document.getElementById('expenseSheetTitle').textContent = 'Edit Expense';
    document.getElementById('expenseId').value = exp.id;
    sel.value = exp.ac;
    document.getElementById('expDate').value = exp.date;
    document.getElementById('expAmount').value = exp.amount;
    setExpCurrency(exp.cur === 'USD' ? 'USD' : 'SGD', exp.rate);
    document.getElementById('expDesc').value = exp.desc;
    renderExpenseFormCategories(exp.cat);
    document.getElementById('expDeleteBtn').style.display = '';
  } else {
    document.getElementById('expenseSheetTitle').textContent = 'Add Expense';
    const lastAcct = preAcct || localStorage.getItem('finance:lastAcct');
    if (lastAcct && data.accounts.some(a => a.id === lastAcct)) sel.value = lastAcct;
    renderExpenseFormCategories('Grocery');
  }
  openSheet('expenseSheet');
  // A phone keyboard would cover the category choices as soon as the sheet opens.
  if (window.matchMedia('(pointer: fine)').matches) {
    const focusBefore = document.activeElement;
    setTimeout(() => {
      if (document.getElementById('expenseSheet').classList.contains('open') &&
          document.activeElement === focusBefore) document.getElementById('expAmount').focus();
    }, 350);
  }
}

document.getElementById('expenseForm').addEventListener('submit', e => {
  e.preventDefault();
  const id = document.getElementById('expenseId').value;
  const amount = parseFloat(document.getElementById('expAmount').value);
  if (!Number.isFinite(amount)) { showToast('Enter a valid amount'); return; }
  const category = new FormData(e.currentTarget).get('expenseCategory');
  if (!category) { showToast('Select a category'); return; }
  const entry = {
    id: id || uid(),
    ac: document.getElementById('expAcct').value,
    date: document.getElementById('expDate').value,
    desc: document.getElementById('expDesc').value.trim(),
    amount,
    cat: category,
    _ts: Date.now()
  };
  // SGD is the implicit default (no cur/rate stored); USD carries an explicit rate.
  if (document.getElementById('expCur').value === 'USD') {
    entry.cur = 'USD';
    entry.rate = parseFloat(document.getElementById('expRate').value) || USD_DEFAULT_RATE;
  }
  if (!id) localStorage.setItem('finance:lastAcct', entry.ac);
  const curYear = String(new Date().getFullYear());
  const toHistory = !entry.date.startsWith(curYear + '-');

  if (id) {
    const inCurrent = data.expenses.some(e => e.id === id);
    if (inCurrent && !toHistory) {
      const idx = data.expenses.findIndex(e => e.id === id);
      if (idx >= 0) data.expenses[idx] = entry;
    } else if (!inCurrent && toHistory) {
      const idx = historyData.expenses.findIndex(e => e.id === id);
      if (idx >= 0) historyData.expenses[idx] = entry;
      saveHistory(historyData);
    } else if (inCurrent && toHistory) {
      data.expenses = data.expenses.filter(e => e.id !== id);
      historyData.expenses.push(entry);
      saveHistory(historyData);
    } else {
      historyData.expenses = historyData.expenses.filter(e => e.id !== id);
      data.expenses.push(entry);
      saveHistory(historyData);
    }
  } else {
    if (toHistory) {
      historyData.expenses.push(entry);
      saveHistory(historyData);
    } else {
      data.expenses.push(entry);
    }
  }
  recalcBalances(data, data.expenses);
  recalcMonthlyAgg(data, allExpenses());
  saveData(data);
  closeSheet();
  renderAll();
  showToast(id ? 'Expense updated' : 'Expense added');
});

function deleteExpense() {
  const id = document.getElementById('expenseId').value;
  if (!id) return;
  if (!confirm('Delete this expense?')) return;
  if (!data._deletedIds) data._deletedIds = [];
  if (!data._deletedIds.includes(id)) data._deletedIds.push(id);
  const inCurrent = data.expenses.some(e => e.id === id);
  if (inCurrent) {
    data.expenses = data.expenses.filter(e => e.id !== id);
  } else {
    historyData.expenses = historyData.expenses.filter(e => e.id !== id);
    saveHistory(historyData);
  }
  recalcBalances(data, data.expenses);
  recalcMonthlyAgg(data, allExpenses());
  saveData(data);
  closeSheet();
  renderAll();
  showToast('Expense deleted');
}

// ── Expense filters ───────────────────────────────────────────────────────────
let filterAccount = null;
let filterExpenseCategory = '';
let filterSearch = '';
let filterYear = String(new Date().getFullYear());
let currentExpSubTab = 'expenses';
let filterEventTag = null;
let eventViewMode = 'list';
let currentEventListSubTab = 'upcoming';
let eventSearchQuery = '';
let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth();
let analysisYears = new Set([String(new Date().getFullYear())]);
let showHistoryPills = false;

function getExpenseYears() {
  const years = new Set([
    ...data.expenses.map(e => e.date.slice(0, 4)),
    ...historyData.expenses.map(e => e.date.slice(0, 4))
  ]);
  years.add(String(new Date().getFullYear()));
  return [...years].sort((a, b) => Number(b) - Number(a));
}

function renderYearFilterPills() {
  const container = document.getElementById('yearFilterPills');
  if (!container) return;
  const years = getExpenseYears();
  const curYear = String(new Date().getFullYear());
  const prevYears = years.filter(y => y !== curYear);
  const visibleYears = showHistoryPills ? years : [curYear];
  const allCollapsed = visibleYears.every(y => {
    const source = y === curYear ? data.expenses : historyData.expenses.filter(e => e.date.startsWith(y + '-'));
    return source.map(e => e.date.slice(0, 7)).filter((m, i, a) => a.indexOf(m) === i).every(m => collapsedMonths.has(m));
  });
  const collapseLabel = allCollapsed ? 'Expand All' : 'Collapse All';
  const historyActive = showHistoryPills && filterYear !== curYear;
  const historyPill = prevYears.length > 0
    ? `<button class="filter-pill${historyActive ? ' active' : ''}" onclick="toggleHistoryPills()">History ${showHistoryPills ? '▲' : '▼'}</button>`
    : '';
  const prevPills = showHistoryPills
    ? prevYears.map(y => `<button class="filter-pill${filterYear === y ? ' active' : ''}" onclick="setYearFilter('${y}')">${y}</button>`).join('')
    : '';
  container.innerHTML =
    `<button class="filter-pill${filterYear === curYear ? ' active' : ''}" onclick="setYearFilter('${curYear}')">${curYear}</button>` +
    historyPill + prevPills +
    `<button class="filter-pill" onclick="toggleCollapseAll()">${collapseLabel}</button>`;
}

function toggleHistoryPills() {
  showHistoryPills = !showHistoryPills;
  if (!showHistoryPills && filterYear !== String(new Date().getFullYear())) {
    filterYear = String(new Date().getFullYear());
    renderExpenseList();
  }
  renderYearFilterPills();
}


function toggleCollapseAll() {
  const source = filterYear === String(new Date().getFullYear()) ? data.expenses : historyData.expenses.filter(e => e.date.startsWith(filterYear + '-'));
  const months = [...new Set(source.map(e => e.date.slice(0, 7)))];
  const allCollapsed = months.every(m => collapsedMonths.has(m));
  if (allCollapsed) months.forEach(m => collapsedMonths.delete(m));
  else months.forEach(m => collapsedMonths.add(m));
  renderExpenseList();
  renderYearFilterPills();
}

function setYearFilter(y) {
  filterYear = y;
  if (y !== String(new Date().getFullYear())) showHistoryPills = true;
  renderYearFilterPills();
  renderExpenseList();
}

function toggleAnalysisYear(y) {
  if (analysisYears.has(y)) {
    if (analysisYears.size > 1) analysisYears.delete(y);
  } else {
    analysisYears.add(y);
  }
  renderExpenseAggregation();
}

function renderAccountFilterPills() {
  const container = document.getElementById('accountFilterPills');
  if (!container) return;
  const cutoff = localDateStr();
  const ytd = data.expenses.filter(e => e.cat !== 'TopUp' && e.date <= cutoff).reduce((s, e) => s + expSgd(e), 0);
  const ytdPill = `<span class="filter-pill" style="cursor:default">YTD: ${balanceHidden ? '••••' : fmtDollar(ytd)}</span>`;
  const pills = [{ id: null, name: 'All' }, ...data.accounts.map(a => ({ id: a.id, name: a.name }))];
  container.innerHTML = pills.map(p =>
    `<button class="filter-pill${filterAccount === p.id ? ' active' : ''}" onclick="setAccountFilter(${p.id === null ? 'null' : `'${p.id}'`})">${esc(p.name)}</button>`
  ).join('') + ytdPill;
}

function setAccountFilter(id) {
  filterAccount = id;
  renderAccountFilterPills();
  renderExpenseList();
}

function expenseCategoryName(expense) {
  return (typeof expense.cat === 'string' && expense.cat.trim()) || 'Uncategorized';
}

function expenseCategoryOptions(expenses) {
  return [...new Set(expenses.map(expenseCategoryName))].sort((a, b) => a.localeCompare(b));
}

function filterExpenseRows(expenses, { account = null, category = '', search = '' } = {}) {
  return expenses.filter(e =>
    (!account || e.ac === account) &&
    (!category || expenseCategoryName(e) === category) &&
    (!search || (e.desc || '').toLowerCase().includes(search))
  );
}

function renderExpenseCategoryFilter(expenses) {
  const select = document.getElementById('expenseCategoryFilter');
  if (!select) return;
  const categories = expenseCategoryOptions(expenses);
  if (!categories.includes(filterExpenseCategory)) filterExpenseCategory = '';
  // Avoid rebuilding the control when only the search, account or year changes.
  const values = ['', ...categories];
  if (select.options.length !== values.length ||
      values.some((value, i) => select.options[i].value !== value)) {
    select.replaceChildren(new Option('All categories', ''), ...categories.map(c => new Option(c, c)));
  }
  select.value = filterExpenseCategory;
}

function setExpenseCategoryFilter(category) {
  filterExpenseCategory = category;
  renderExpenseList();
}

// ── Privacy-friendly spending CSV ────────────────────────────────────────────
function spendingCsvCell(value) {
  let text = String(value);
  // Only text fields can come from custom categories; keep numeric cells numeric.
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function buildSpendingCsv(expenses, currentYear = new Date().getFullYear()) {
  const previousYear = currentYear - 1;
  const transactions = [];
  const totals = new Map();

  for (const expense of expenses) {
    const date = expense.date || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const year = Number(date.slice(0, 4));
    if (year !== currentYear && year !== previousYear) continue;

    const amount = Number(expense.amount);
    if (expense.amount == null || expense.amount === '' || !Number.isFinite(amount)) continue;
    const sgd = Number(expSgd({ ...expense, amount }));
    if (!Number.isFinite(sgd)) continue;

    const category = expenseCategoryName(expense);
    if (year === currentYear) {
      const currency = expense.cur === 'USD' ? 'USD' : 'SGD';
      transactions.push(['transaction', year, date, category, amount, currency, Number(sgd.toFixed(2))]);
    } else if (category !== 'TopUp') {
      totals.set(category, (totals.get(category) || 0) + sgd);
    }
  }

  if (!transactions.length && !totals.size) return '';
  transactions.sort((a, b) => a[2].localeCompare(b[2]));
  const summaries = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([category, total]) => {
    const amount = Number(total.toFixed(2));
    return ['category_total', previousYear, '', category, amount, 'SGD', amount];
  });
  const header = ['row_type', 'year', 'date', 'category', 'amount', 'currency', 'amount_sgd'];
  return serializeSpendingCsv(header, [...transactions, ...summaries]);
}

function downloadSpendingCsv() {
  const year = new Date().getFullYear();
  const csv = buildSpendingCsv(allExpenses(), year);
  if (!csv) {
    showToast('No spending data to export for this year or last year.');
    return;
  }

  downloadLocalSpendingCsv(csv, 'spending-' + year + '-transactions-' + (year - 1) + '-category-totals.csv');
}

function downloadLocalSpendingCsv(csv, filename) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Matching-month comparison ──────────────────────────────────────────────
// Totals are kept in cents so each displayed period reconciles with its CSV.
function buildMatchingMonthSpending(monthlyAgg, asOf = localDateStr()) {
  const year = Number(asOf.slice(0, 4));
  const lastMonth = Number(asOf.slice(5, 7)) - 1;
  const monthsRecorded = { [year - 1]: 0, [year]: 0 };
  const totals = { [year - 1]: 0, [year]: 0 };
  const byCategory = new Map();
  const entries = [];

  for (const month of Object.keys(monthlyAgg || {}).sort()) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;
    const recordYear = Number(month.slice(0, 4));
    if ((recordYear !== year && recordYear !== year - 1) || Number(month.slice(5)) > lastMonth) continue;
    let recorded = false;
    for (const [category, amount] of Object.entries(monthlyAgg[month] || {}).sort(([a], [b]) => a.localeCompare(b))) {
      if (category === 'TopUp' || !Number.isFinite(amount)) continue;
      const cents = Math.round(Math.abs(amount) * 100) * Math.sign(amount);
      entries.push({ month, category, cents });
      totals[recordYear] += cents;
      if (!byCategory.has(category)) byCategory.set(category, { category, previous: 0, current: 0 });
      byCategory.get(category)[recordYear === year ? 'current' : 'previous'] += cents;
      recorded = true;
    }
    if (recorded) monthsRecorded[recordYear]++;
  }

  const categories = [...byCategory.values()].map(row => ({ ...row, change: row.current - row.previous }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.category.localeCompare(b.category));
  return { year, lastMonth, monthsRecorded, totals, entries, categories };
}

// Unlike the chart, the export includes all recorded months in both calendar years.
function buildMonthlyBudgetCsv(monthlyAgg, plans, asOf = localDateStr()) {
  const year = Number(asOf.slice(0, 4));
  const rows = [];
  const toSgdCents = amount => Math.round(Math.abs(amount) * 100) * Math.sign(amount) / 100;

  for (const month of Object.keys(monthlyAgg || {}).sort()) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) continue;
    const recordYear = Number(month.slice(0, 4));
    if (recordYear !== year && recordYear !== year - 1) continue;
    for (const [category, amount] of Object.entries(monthlyAgg[month] || {}).sort(([a], [b]) => a.localeCompare(b))) {
      if (category === 'TopUp' || !Number.isFinite(amount)) continue;
      rows.push(['monthly_spending', recordYear, month, category, toSgdCents(amount), asOf]);
    }
  }

  // Dated monthly targets for the two exported years, once per category.
  for (const recordYear of [year - 1, year]) {
    for (const [category, amount] of Object.entries(plans?.[recordYear]?.targets || {}).sort(([a], [b]) => a.localeCompare(b))) {
      if (category === 'TopUp' || !Number.isFinite(amount) || amount <= 0) continue;
      rows.push(['monthly_budget', recordYear, '', category, toSgdCents(amount), asOf]);
    }
  }
  return rows.length ? serializeSpendingCsv(['row_type', 'year', 'month', 'category', 'amount_sgd', 'exported_on'], rows) : '';
}

function serializeSpendingCsv(header, rows) {
  return [header, ...rows].map(row => row.map(spendingCsvCell).join(',')).join('\r\n') + '\r\n';
}

function downloadMonthlyBudgetCsv() {
  const asOf = localDateStr();
  const year = Number(asOf.slice(0, 4));
  const csv = buildMonthlyBudgetCsv(data.monthlyAgg, budgetPlans(data), asOf);
  if (!csv) { showToast('No monthly spending or budgets to export.'); return; }
  downloadLocalSpendingCsv(csv, 'spending-and-budget-' + (year - 1) + '-' + year + '.csv');
}

let _searchDebounce;
function onSearchInput() {
  clearTimeout(_searchDebounce);
  _searchDebounce = setTimeout(() => {
    filterSearch = document.getElementById('expenseSearch').value.toLowerCase();
    renderExpenseList();
  }, 150);
}

function switchExpSubTab(tab) {
  currentExpSubTab = tab;
  ['expenses', 'recurring', 'agg', 'emailrules'].forEach(t => {
    document.getElementById(`expSubTab-${t}`).classList.toggle('active', t === tab);
    document.getElementById(`expSubContent-${t}`).style.display = t === tab ? '' : 'none';
  });
  if (tab === 'recurring') renderOngoingListInline();
  if (tab === 'agg') renderExpenseAggregation();
  if (tab === 'emailrules') renderEmailRulesSubTab();
}

let currentTaxSubTab = 'incometax';
function switchTaxSubTab(tab) {
  currentTaxSubTab = tab;
  ['incometax', 'cpf', 'assets', 'retirement'].forEach(t => {
    document.getElementById(`taxSubTab-${t}`).classList.toggle('active', t === tab);
    document.getElementById(`taxSubContent-${t}`).style.display = t === tab ? '' : 'none';
  });
  if (tab === 'cpf') renderCpf();
  if (tab === 'assets') renderAssetsSubTab();
  if (tab === 'retirement') renderRetirement();
}

// ── Balance visibility ────────────────────────────────────────────────────────
let balanceHidden = localStorage.getItem('finance:balanceHidden') === 'true';
let collapsedMonths = new Set();

function toggleMonth(month) {
  if (collapsedMonths.has(month)) collapsedMonths.delete(month);
  else collapsedMonths.add(month);
  const rows = document.getElementById('month-rows-' + month);
  const chevron = document.getElementById('month-chevron-' + month);
  if (rows) rows.style.display = collapsedMonths.has(month) ? 'none' : '';
  if (chevron) chevron.style.transform = collapsedMonths.has(month) ? 'rotate(-90deg)' : '';
}

function recalcAll() {
  recalcBalances(data, data.expenses);
  recalcMonthlyAgg(data, allExpenses());
  saveData(data);
  document.getElementById('mainMenu').classList.remove('open');
  renderExpenseList();

}

function toggleBalanceVisibility() {
  balanceHidden = !balanceHidden;
  localStorage.setItem('finance:balanceHidden', balanceHidden);
  document.getElementById('balanceToggleBtn').innerHTML = balanceHidden
    ? '<span class="material-symbols-outlined">visibility</span> Show Balances'
    : '<span class="material-symbols-outlined">visibility_off</span> Hide Balances';
  document.getElementById('mainMenu').classList.remove('open');
  renderExpenseList();
  renderAccountFilterPills();
}

