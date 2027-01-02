# Finance PWA — Architecture & Internals

> Finance-specific reference. Repo-wide conventions (no-build, service-worker
> cache-bump rule, testing, self-hosted fonts) live in the root `CLAUDE.md`.
> Tracker internals live in `docs/tracker.md`.

The Finance PWA is `finance.html` + `finance.css` + 10 `finance-*.js` domain
files + `sw.js`, all served under `/health/`.

## JS load order (plain `<script src>` tags, no ES modules)

```
finance-core.js → finance-drive.js → finance-gcal.js → finance-expenses.js → finance-investments.js
→ finance-events.js → finance-insurance.js → finance-tax.js → finance-ai.js → finance-wiki.js → finance-app.js → finance-gmail.js
```

All files share a global scope. Each file may reference globals defined in files that load before it.

## Architecture

- **Split-file app**: HTML in `finance.html`, CSS in `finance.css`, JS split across 10 domain files. No build step, no bundler.
- **Icons**: Google Material Symbols Outlined, self-hosted as a subset in `fonts/` (see "Material Symbols font" in root `CLAUDE.md`).
- **Offline-first**: service worker caches all assets; Drive sync is optional.
- **No frameworks**: vanilla JS, no React/Vue/etc.

## Service worker cache

`sw.js` line 1 holds the cache version (`const CACHE = 'finance-v224';`).
**Bump it whenever any file in the ASSETS list changes** — see the root
`CLAUDE.md` "Service worker versioning" section for the ASSETS list and rules.
Leaflet's CSS/JS are cached separately in `EXT_CACHE` (`finance-ext-v1`) and do
not need a bump.

### Tabs

There are **6 top-level tabs** (there is no standalone Investments tab — assets live under Tax › Assets):

| Tab | `data-tab` | Icon | Page ID |
|---|---|---|---|
| Events | `events` | `event` | `page-events` |
| Wiki | `wiki` | `description` | `page-wiki` |
| Expenses | `expenses` | `credit_card` | `page-expenses` |
| Analysis | `analysis` | `bar_chart` | `page-analysis` |
| Insurance | `insurance` | `shield` | `page-insurance` |
| Tax | `tax` | `receipt_long` | `page-tax` |

**Wiki sub-tabs** (switched by `switchWikiSubTab(tab)` in `finance-wiki.js`):
- `notes` — Notes list + tap-to-view detail with free-text content (first/default sub-tab). Data lives in the **main** file (`data.notes`), not the wiki file, so it keeps its existing main-file Drive merge.
- `recipe` — Recipe list + tap-to-view detail with ingredients/steps/notes
- `shopping` — Shopping list list + tap-to-view detail with checkbox items (`toggleShopItem`)
- `resume` — Resume list + tap-to-view detail with read-only render, PDF font/size controls, and Print button (`printResume`); builds content into `#resumePrintRoot` and calls `window.print()`

Interaction: each Wiki card is **tap to view** (opens in-place read-only detail; `wikiView={type,id}`) and **swipe left to edit** (reveals an Edit action button → opens edit sheet). Back button clears `wikiView`.

Tab switching is driven by `data-tab` attributes and the `currentTab` variable (the click handler lives at the bottom of `finance-core.js`). Each tab maps to a `#page-{tab}` div. The FAB (`+` button, id `fabBtn`) action depends on `currentTab` **and the active sub-tab**; it is hidden on Analysis › AI/Expense and Tax › Retirement (see the `fabBtn` handler in `finance-core.js` and `renderAll()` in `finance-app.js`).

> Note: `renderInvestments()` (`finance-investments.js`) is **not currently wired into any tab** — assets are rendered by `renderAssetsSubTab()` on the Tax tab. Treat `renderInvestments()` as dead/legacy unless re-introduced.

### Bottom sheets

| Sheet ID | Purpose |
|---|---|
| `themeSheet` | Theme picker |
| `expenseSheet` | Add/edit expense; categories are always-visible radio pills, including configured and historical categories |
| `eventSheet` | Add/edit event |
| `assetSheet` | Add/edit asset |
| `insuranceSheet` | Add/edit insurance policy |
| `taxSheet` | Add/edit tax record |
| `settingsSheet` | Account settings, budgets, CPF/retirement settings |
| `cpfEntrySheet` | Add/edit CPF balance record |
| `ongoingListSheet` | Recurring expenses list modal |
| `ongoingFormSheet` | Add/edit recurring expense |
| `mortgageListSheet` | Mortgage list modal |
| `mortgageFormSheet` | Add/edit mortgage |
| `mortgageEntrySheet` | Add balance/payment/interest entry to mortgage |
| `parserEditorSheet` | Add/edit expense email parser |
| `evParserEditorSheet` | Add/edit event email parser |
| `aiReportSheet` | Paste/save the AI advisor Markdown report |
| `expenseBudgetSheet` | Expense categories + emojis, monthly budgets, email-keyword map |
| `allocationRatioSheet` | Target asset-allocation percentages |
| `customPromptSheet` | Edit the AI advisor prompt template |
| `medicalSheet` | Add/edit medical visit |
| `noteSheet` | Add/edit note |
| `recipeSheet` | Add/edit recipe (title, ingredients, steps, notes) |
| `shoppingSheet` | Add/edit shopping list (title + dynamic items with checkboxes) |
| `resumeSheet` | Add/edit resume (name, contact, summary, skills, dynamic experience/projects, education) |
| `powerSheet` | Add/edit utility (electricity/water) record |

Modal overlays: `backdrop`, `mortgageOverlay`, `historyOverlay`, `driveOverlay`, plus the `taxPinOverlay` (PIN gate for the Tax tab).

### Data storage

Two localStorage keys:

| Key | Contains |
|---|---|
| `finance:v1` | All main data (see `defaultData()` below) |
| `finance:v1:history` | Past-year expenses + all historyData collections (see below) |
| `finance:v1:wiki` | Wiki tab collections — recipes, shoppingLists, resumes (see wikiData below) |

`saveData(data)` / `loadData()` handle the main key. Always call `saveData(data)` after mutating `data`, then `renderAll()` to refresh the UI.

#### `defaultData()` shape

```js
{
  accounts: [{ id, name, startingBalance, startingYear, balance, _updatedAt }],
                         // startingBalance = user-entered balance on 1 January of startingYear (inferred by
                         // startingBalanceYear() on older records that lack it).
                         // balance = startingBalance less all expenses since startingYear, up to the current year, so
                         // closing balances carry forward with no year-end step. Always recalcBalances(data, allExpenses()).
  expenses: [],          // { id, ac, date, desc, amount, cat, cur?, rate?, _ts } — current year only; past years live in historyData.expenses. Default currency is SGD (no cur/rate); cur:'USD' carries a rate (default 1.28) and aggregation uses amount×rate (see expSgd() in finance-core.js)
  assets: [],            // { id, name, class, units, history: [{ date, value, _ts }] } — class ∈ ASSET_CLASSES; "Home (own use)" is non-investable
  events: [],            // { id, title, description, startDate, startTime, endDate, endTime, tags, reminderHours, _ts }
  gcalCalendarId: null,  // shared Google Calendar id for two-way event sync (finance-gcal.js); LWW via _gcalTs
  insurances: [],        // { id, name, personInsured, startDate, contractId, details, paymentAmount, paymentFrequency, agentContacts, _updatedAt }
  taxRecords: [],        // { id, year, isHistorical, basicSalary, bonus, otherIncome, cpfEmployee, reliefs, taxRebate, _ts }
  cpfRecords: [],        // { id, year, oaBalance, saBalance, maBalance, oaInterest, saInterest, maInterest, _ts }
  cpfSettings: { dateOfBirth, spouseDob, retirementAge, lifeExpectancy, ersGrowthRate, mortalityFactor, monthlyMortgage },
  retirementSettings: { inflationRate, investmentRate, retirementAge, deathAge, monthlyExpenses, annualSavings, safeWithdrawalRate },
  _deletedIds: [],
  budgets: {},           // legacy 2026 compatibility mirror; not used by the new UI
  budgetsByYear: {},     // { YYYY: { targets: { [category]: monthly SGD }, _ts } }
  monthlyAgg: {},        // { [YYYY-MM]: { [category]: total } }
  mortgages: [],         // { id, name, principal, startDate, interestRate, tenorYears, entries: [{ id, date, type, amount, note, _ts }], _updatedAt }
  ongoingExpenses: [],   // { id, name, amount, frequency, startDate, category, accountId, note, lastAutoGenPeriod, _updatedAt }
  emailCatMap: [],       // [{ match, value }]
  emailCatDefault: 'Other',
  netWorthSnapshots: [], // { key, date, liquid, assets, investableAssets, cpf, debt, net, _ts } — key is the capture date (YYYY-MM-DD); auto ≤1/quarter + manual per-day
  aiReport: null,        // { markdown, generatedAt, period } — latest AI advisor report
  customAiPrompt: null,  // string | null — user-edited AI prompt template (null = use DEFAULT_AI_PROMPT)
  dependents: [],        // { id, name, relationship, birthYear, sex, _ts } — household, enriches AI analysis
  allocationRatios: {},  // { Equities: 40, Bonds: 20, ... } target allocation % per class
  medicalVisits: [],     // { id, title, person, description, date, amount, paymentType, _ts }
  notes: [],             // { id, title, content, _updatedAt }
  wikiFileId: null,      // Drive file ID for the separate wiki file (recipes/shoppingLists/resumes); null = not linked. Lives in main file so it propagates to partners; entered/created via the Drive menu.
  wikiUpdatedAt: 0,      // mirror of wikiData._updatedAt — sole signal driveSync uses to sync the wiki file (parallels historyUpdatedAt)
  // recipes/shoppingLists/resumes USED to live here; they now live in wikiData (finance:v1:wiki) — see "wikiData" section below.
  _localTs: 0,           // local content version for the main store — bumped by saveData(d, bump=true) on every real edit; compared against the finance:wm:main watermark to decide if the main bulk file is dirty (see Drive sync v2).
}
```

> `historyUpdatedAt`/`wikiUpdatedAt` still mirror the history/wiki local versions for legacy/UI use, but the **authoritative** sync signals are now the metadata file's `*UpdatedAt` versions plus the `finance:wm:*` watermarks — see "Google Drive sync (v2)".

Per-field sync timestamps (set on write, consumed by `mergeData` for last-writer-wins): `_termDatesTs`, `_eventTagsTs`, `_expenseCatsTs`, `_emailParsersTs`, `_emailCatMapTs`, `_cpfSettingsTs`, `_aiReportTs`, `_dependentsTs`, `_allocationRatiosTs`, `_customAiPromptTs`, `_retirementSettingsTs`.

`ASSET_CLASSES` (in `finance-core.js`): Cash, Equities, Bonds, Gold, Property (rental), Home (own use), Crypto, Commodities, CPF, Other. `isInvestable(a)` excludes `Home (own use)` — counted in net worth but excluded from investable allocation and `calcRetirementPlan()` drawdown. ⚠️ A `CPF`-class asset is **also** summed on top of `cpfRecords` in `computeNetWorth()`, so CPF should live in only one place to avoid double-counting.

**Adding a new data collection to `data` (main key):**
1. Add `myCollection: []` to `defaultData()`
2. Add `if (!d.myCollection) d.myCollection = [];` in `loadData()`
3. Write `renderMyCollection()` and call it from `renderAll()`
4. Add a sheet, form, and CRUD functions following the insurance pattern
5. Add a union-by-ID merge block in `mergeData()` in `finance-drive.js`

---

### historyData — structure, persistence, and sync

`historyData` is a separate in-memory object (global in `finance-core.js`) backed by `finance:v1:history` in localStorage.

**Current shape:**
```js
{
  expenses: [],      // { id, ac, date, desc, amount, cat, _ts } — past-year expenses
  powerRecords: [],  // { id, year, month, elecUsage, elecUnitCost, waterUsage, waterUnitCost, _ts }
  _updatedAt: number // timestamp of last local write — drives Drive sync decisions
}
```

**Key functions (`finance-core.js`):**
- `loadHistory()` — parses localStorage, ensures every collection is an array, returns the object
- `saveHistory(h)` — sets `h._updatedAt = Date.now()`, mirrors it to `data.historyUpdatedAt`, writes to localStorage. **Always call `saveHistory` then `saveData(data)` together when mutating `historyData`.**

`data.historyUpdatedAt` is stored in the main Drive file and is the sole signal `driveSync()` uses to decide whether to download/upload the history file. It must always equal `historyData._updatedAt` after any write.

**History file ID lives in the main file** (`data.historyFileId`), not localStorage — same as `data.wikiFileId`. This keeps it out of the share code and lets a partner adopt it automatically from the main file on their first sync. (`driveSync()`/`forceSyncHistory()` read `data.historyFileId`; the upload helper passes no `storageKey` and callers persist the returned ID back into `data.historyFileId`.) The legacy `finance:driveHistoryFileId` localStorage key is migrated into the main file once on load by `loadData()`.

#### Drive sync invariant — NEVER upload without merging first

`driveSync()` (`finance-drive.js`) uses this rule: **if a `historyFileId` is known and timestamps differ, always download the remote history file and merge it into local before uploading.** Uploading local history without first pulling remote will silently overwrite records that only exist on the remote (e.g. power records added on a partner's device).

Merge path in `driveSync` (simplified):
```
if (historyFileId && timestamps differ) {
  download remote → mergeHistoryData(local, remote) → upload merged
} else if (no historyFileId && local is newer) {
  upload local as-is (creates the history file for the first time)
}
```

`mergeHistoryData(localH, remoteH)` (`finance-drive.js`) does a union-by-ID merge for every collection, preferring the entry with the higher `_ts`. It returns a plain object containing all collections — **it does not carry `_updatedAt`**, which is set by the caller before uploading.

#### Keeping expenses in the right store

`migrateExpenses()` (`finance-core.js`) re-files expenses by date — current year in `data.expenses`, everything else in `historyData.expenses` — keeping the newest copy of each ID. It runs at load and **must also run after any merge**: another device's main file can still contain last year's rows, and the union merge brings them back. UI lists should select by date with `expensesForYear(year)`, not assume a store holds only one year.

#### Deletion propagation for historyData collections

Because `historyData` is synced via merge (union), simply removing a record from the local array is not enough — the next merge with a partner would resurrect it. **Always add the deleted ID to `data._deletedIds`:**

```js
if (!data._deletedIds) data._deletedIds = [];
if (!data._deletedIds.includes(id)) data._deletedIds.push(id);
```

`driveSync` applies `_deletedIds` to `mergedHistory` after the merge, so the deletion propagates to both devices.

#### Adding a new collection to historyData

Follow all five steps or the collection will be silently dropped during syncs and imports:

1. **`loadHistory()` (`finance-core.js`)** — add a guard so old stored data gets the field:
   ```js
   if (!Array.isArray(d.myCollection)) d.myCollection = [];
   ```

2. **`mergeHistoryData(localH, remoteH)` (`finance-drive.js`)** — add a Map-based union block and include the field in the return value:
   ```js
   const myMap = new Map();
   [...(remoteH.myCollection || []), ...(localH.myCollection || [])].forEach(r => {
     const ex = myMap.get(r.id);
     if (!ex || (r._ts || 0) > (ex._ts || 0)) myMap.set(r.id, r);
   });
   return { expenses: [...expMap.values()], powerRecords: [...pwrMap.values()], myCollection: [...myMap.values()] };
   ```

3. **`driveSync()` — deletedIds filter** — add a line after the existing filters:
   ```js
   mergedHistory.myCollection = (mergedHistory.myCollection || []).filter(r => !deletedSet.has(r.id));
   ```

4. **`forceSyncHistory()` — deletedIds filter** — same line as above.

5. **History import handler (`historyImportFile` event, `finance-drive.js`)** — CRITICAL: when replacing `historyData` from an imported file, carry over every existing collection that the file may not contain. **Never** create a plain `{ expenses: ... }` object:
   ```js
   historyData = {
     expenses: d.expenses,
     powerRecords: historyData.powerRecords || [],
     myCollection: historyData.myCollection || [],
     _updatedAt: d._updatedAt || Date.now()
   };
   ```
   Omitting a collection here silently drops all its records from both localStorage and Drive on the next sync.

---

### wikiData — Wiki tab collections in their own file

`wikiData` is a separate in-memory object (global in `finance-core.js`) backed by `finance:v1:wiki` in localStorage **and its own Drive file** `finance-elvis-wiki.json`. It holds the Wiki tab data so the main file doesn't bloat with recipe/resume text.

**Shape:**
```js
{
  recipes: [],       // { id, title, ingredients, steps, notes, _updatedAt } — multiline strings (one item per line)
  shoppingLists: [], // { id, title, items:[{id,text,checked}], _updatedAt }
  resumes: [],       // { id, title, name, contact, summary, coreSkills, experience:[{id,company,period,projects:[{name,points}]}], education, pdfFont, pdfSize, _updatedAt }
  _updatedAt: number // last local write — drives Drive sync decisions
}
```

**Key functions (`finance-core.js`):** `loadWiki()` / `saveWiki(w)` mirror `loadHistory`/`saveHistory`. `saveWiki` sets `w._updatedAt = Date.now()`, mirrors it to `data.wikiUpdatedAt`, and writes localStorage. **Always call `saveWiki(wikiData)` then `saveData(data)` together when mutating wikiData** — all Wiki CRUD in `finance-wiki.js` does this; deletes also push the id to `data._deletedIds`. `loadWiki()` runs a **one-time local migration**: if the main blob still has pre-split `recipes`/`shoppingLists`/`resumes`, it adopts them into wikiData, then scrubs them from the main blob.

**File ID storage differs from history:** the wiki file ID lives **in the main file** (`data.wikiFileId`), not in a `localStorage` key. This means it auto-propagates to a partner via the normal main-file sync (no share-code change needed). `data.wikiUpdatedAt` is the sole signal `driveSync()` uses to decide whether to sync the wiki file (parallels `historyUpdatedAt`).

**Menu:** the Drive panel (`#driveConnected` in `finance.html`) has a wiki file-ID input + **Link** (`linkWikiFile()`), **＋ Create file** (`createWikiFile()` — makes a new `finance-elvis-wiki.json` from local wikiData and links it), and **⟳ Sync wiki** (`forceSyncWiki()`).

**Sync (no auto-creation):** `driveSync()` only syncs wiki when a file ID is known (`data.wikiFileId`, or adopted from `remote.wikiFileId` on a partner's first sync). If timestamps differ it downloads the remote wiki file, `mergeWikiData(local, remote)`, applies `_deletedIds`, uploads, and stamps `merged.wikiUpdatedAt`. `mergeWikiData(localW, remoteW)` is a union-by-ID merge per collection preferring higher `_updatedAt`; like `mergeHistoryData` it does **not** carry `_updatedAt` (the caller stamps it). Upload helper: `uploadWikiToDrive` (passes no `storageKey` — the ID is persisted into `data.wikiFileId` by callers).

#### Other localStorage keys

| Key | Purpose |
|---|---|
| `finance:theme` | Active theme ('navy' / 'earth' / 'pastel') |
| `finance:driveFileId` | Drive file ID of the **metadata file** `elvis-finance-metadata.json` (the share-code target). Pre-v2 this pointed at the main bulk file; `driveSync` migrates it in place on first upgraded sync |
| `finance:driveMainDataFileId` | Local cache of the gzipped main bulk file's ID (`finance-elvis.json`); authoritative copy lives in the metadata file (`mainFileId`) |
| `finance:wm:{main,history,wiki}:{l,r}` | Per-store sync **watermarks** — local version (`l`) and remote/metadata version (`r`) at last reconcile; drive the dirty/new skip logic |
| `finance:driveHistoryFileId` | **Legacy** — history file ID now lives in the metadata file (and mirrored to `data.historyFileId`); this key is migrated once on load and no longer written |
| *(wiki / history file IDs)* | **Not** localStorage keys — stored in the main file as `data.wikiFileId` / `data.historyFileId` (see wikiData / historyData above) |
| `finance:googleClientId` | OAuth2 client ID |
| `finance:googleLoginHint` | Last signed-in Google email |
| `finance:busApiKey` | LTA DataMall API key — **local-only, never synced to Drive** (secret) |
| `finance:busProxyUrl` | Proxy base URL for bus calls (**required** — Apps Script or local; no public-proxy fallback) |
| `finance:busStopCoords` | Cached lat/lng for `BUS_STOPS` (bus map) |
| `finance:balanceHidden` | Bool — hide balance amounts |
| `finance:lastAcct` | Last-used account ID |
| `finance:lastSync` | Timestamp of last Drive sync |
| `finance:taxPin` | PIN gating the Tax tab (digits only) |
| `finance:driveSummaryFileId` | Drive file ID for `finance-elvis-summary.json` (AI summary) |
| `finance:driveReportFileId` | Drive file ID for `finance-elvis-report.json` (AI report) |
| `busMapCenter` | Saved map centre `[lat, lng]` |

### Google Drive sync (v2: metadata file + watermarks + gzip)

**Four Drive files per user.** The file the share code points at (`DRIVE_FILE_KEY` = `finance:driveFileId`) is a small **metadata file** `elvis-finance-metadata.json` (plain JSON). It holds the IDs and last-updated versions of the three **bulk** files, which are stored **app-level gzipped**:

| File | Content | Encoding |
|---|---|---|
| `elvis-finance-metadata.json` | `{ _meta:1, mainFileId, historyFileId, wikiFileId, mainUpdatedAt, historyUpdatedAt, wikiUpdatedAt, _metaTs }` | plain JSON |
| `finance-elvis.json` (main) | all of `data` | gzip |
| `finance-elvis-history.json` | `historyData` | gzip |
| `finance-elvis-wiki.json` | `wikiData` | gzip |

**Why:** a sync first downloads the tiny metadata file, then only downloads/uploads the bulk files that actually changed. A no-op sync (nothing changed on either side) is a single small GET; an unchanged store is skipped entirely.

#### gzip (app-level, magic-byte fallback)

`gzipString()` / `gunzipBlobToText()` (finance-drive.js) use `CompressionStream`/`DecompressionStream`. Uploads of bulk files go through `uploadDataFile`; downloads through `downloadDataFile`, which sniffs the gzip magic bytes (`0x1f 0x8b`) and transparently falls back to plain JSON — so legacy uncompressed files (and the pre-rollout state) still read. The metadata file and the AI summary/report files stay **plain JSON** via `uploadFileToDrive`/`downloadFromDrive` (do **not** gzip those — `finance-ai.js` depends on the plain variants). ⚠️ HTTP/transport gzip is **not** usable from browser `fetch` (`Accept-Encoding`/`User-Agent` are forbidden headers), which is why compression is done at the application level.

#### Watermarks (per-store dirty/new detection)

Each store (main / history / wiki) has a **local content version** and two **watermarks** in localStorage (`finance:wm:<store>:l` and `:r`):

- Local versions: `data._localTs` (main; bumped by `saveData(d, bump=true)` on every real edit), `historyData._updatedAt`, `wikiData._updatedAt`.
- `:l` = local version at last reconcile; `:r` = the metadata file's version at last reconcile.
- `localDirty = (localVer !== :l)`, `remoteNew = (metaVer !== :r)`. **Equality (`!==`), never `>`** — versions are opaque tokens, so cross-device clock skew never matters.

Per store, `syncWithMetadata()` does:
- **localDirty** → download → `mergeData`/`mergeHistoryData`/`mergeWikiData` → upload (gzip) → bump that store's metadata version. (Preserves the "never upload without merging first" invariant.)
- **!localDirty && remoteNew** → download → adopt (no upload). Idle devices never ping-pong versions.
- **neither** → skip the store entirely.

The sync itself persists with `saveData(data, false)` so its bookkeeping writes don't look like user edits (which would re-upload main forever). Edits made *during* the upload window are folded back in and keep the store dirty for the next sync.

#### Metadata write ordering (crash-safe)

The metadata file is written **last**, after the bulk uploads succeed, and only the stores actually published this sync are overwritten (the file is re-downloaded and field-merged first, so a partner's concurrent change to a *different* store isn't clobbered). If a bulk upload succeeds but the metadata write fails, the stale metadata just makes the next sync redo that store — no data loss. The reverse order would risk it.

> **Residual race / limitation:** this is best-effort, lock-free (Drive has no CAS). Two devices syncing the *same* store within the same ~1–2 s window can still race — acceptable for a 2-person personal app, same tolerance the app already had. `localDirty` always merges-before-upload, so the common cases are safe.

#### One-time migration & rollout

On the first sync after upgrading, `driveSync` downloads `DRIVE_FILE_KEY` and detects the **old single-bulk file** (`isOldBulkFile`). `migrateToMetadataFile()` then: merges remote+local, copies the bulk data into a **new** gzipped `finance-elvis.json`, reuses the existing history/wiki file IDs, and **rewrites the old file in place as the metadata file** — so the **share code is unchanged** and partners don't re-pair. ⚠️ **Both devices must run the upgraded code**: old code expects `accounts`/`expenses` at `DRIVE_FILE_KEY` and will fail to read the metadata file. `finance:driveMainDataFileId` caches the main bulk file's ID locally.

Three bulk Drive files plus the metadata file: `finance-elvis.json` (main, gzip), `finance-elvis-history.json` (history, gzip), and `finance-elvis-wiki.json` (wiki — recipes/shoppingLists/resumes; ID tracked in the metadata file and mirrored to `data.wikiFileId`, see wikiData section).

**Merge strategy** (bidirectional, conflict-resolved):

*Main data (`mergeData` in `finance-drive.js`):*
- Expenses/Events/Tax/CPF/Insurance/OngoingExpenses/Dependents/MedicalVisits/Notes: union by ID, prefer higher `_ts` / `_updatedAt`, exclude `_deletedIds`
- Assets: union by ID, merge `history[]`, deduplicate by `_ts`; `name`/`units`/`class` prefer local (via `_nameTs`)
- Mortgages: union by ID, merge `entries[]`, deduplicate by ID
- Accounts: prefer higher `_updatedAt`
- Scalars/objects (termDates, eventTags, expenseCats, emailParsers, emailCatMap+emailCatDefault, cpfSettings, retirementSettings, allocationRatios, customAiPrompt, `aiReport`): last-writer-wins via the matching `_*Ts` timestamp
- `netWorthSnapshots`: union by `key` (the capture date), prefer higher `_ts`
- `budgetsByYear`: union by year, newest whole-year snapshot wins by `_ts` (including empty targets, so deleted categories stay deleted). Two legacy-only snapshots use the old shallow local-wins merge. `budgets` mirrors 2026 for legacy readers, never the new year.

> When you add a new collection/field to `data`, add a matching merge block to `mergeData` (step 5 of "Adding a new data collection") or it will silently fail to sync.

*History data (`mergeHistoryData` in `finance-drive.js`):*
- `expenses` and every other collection (`powerRecords`, …): union by ID, prefer higher `_ts`
- Sync rule: **always download remote and merge before uploading** when a `historyFileId` is known and timestamps differ — never upload local without pulling remote first (see historyData section above)

**Share code**: `makeShareCode(clientId, fileId)` encodes `base64(clientId + "||" + fileId)` — just the OAuth client ID and the **main** file ID. The history and wiki file IDs are no longer included; they ride in the main file (`data.historyFileId` / `data.wikiFileId`) and propagate on the partner's first sync. `applyConnectCode()` parses 2 parts but still tolerates a legacy 3rd part (old history file ID), adopting it into `data.historyFileId`.

### Google Calendar sync (`finance-gcal.js`)

Two-way sync between `data.events` and one shared Google Calendar. Off until a
calendar ID is entered in **Settings → Google Calendar Sync**; the ID is stored in
the shared main file (`data.gcalCalendarId`, LWW via `_gcalTs`), **not** in the
share code, so both devices pick it up on their next Drive sync.

- **Scope**: `getAccessToken()` adds `calendar.events` to the Drive scope only when a
  calendar ID is set (`wantedScopes()`); `driveToken.calendar` records whether the
  user granted it. The Google Cloud project needs the Calendar API enabled.
- **When it runs**: inside `driveSync()` *after* `syncWithMetadata()` (so it sees the
  partner's edits and the shared ID); if it changed anything, `syncCalendarStep()`
  publishes to Drive straight away. Between the daily auto-syncs,
  `maybeCalendarQuickSync()` does an incremental pull on app open (at most every
  30 min) and runs a full `driveSync()` only when that pull changed something.
- **Ids** (no lookup table, nothing written back): PWA-first event → Calendar id
  `hex(pwaId)` plus `extendedProperties.private.pwaId`; Calendar-first event (e.g.
  added by an assistant through Google Calendar) → PWA id `'gc' + calendarId`. Both
  devices derive the same id, so Drive's union-by-id merge never duplicates.
- **Per-device state** (localStorage, keyed by calendar id): `finance:gcal:token:<cal>`
  (incremental `syncToken`; 410 → full resync) and `finance:gcal:state:<cal>`
  (`{ [pwaId]: { h, etag } }` — content hash and etag at last sync).
- **Pull**: same etag → skip (own echo); identical content → record state only;
  otherwise apply Calendar's fields unless the PWA record also changed *and* is
  newer than Calendar's `updated`. Pulled changes take `_ts = max(updated, _ts+1)`.
  Tags are never touched by a pull. Recurring Calendar events are ignored.
- **Push**: records whose content hash differs from state. Update = `PUT` with
  `If-Match`; new = `POST` with the derived id. 412/409 → refetch and resolve by
  timestamp. Events that ended more than 90 days ago are not pushed unless already synced.
- **Deletes**: PWA deletes (`_deletedIds`) → Calendar `DELETE`; a cancelled Calendar
  event → removed from `data.events` and tombstoned in `_deletedIds`.
- **Mapping**: both times at midnight (blank time) ↔ all-day event (Calendar end
  date exclusive); `reminderHours` ↔ one popup override (Calendar default reminders
  keep the PWA's value); descriptions edited on the web are stripped to plain text.

### AI Financial Advisor (`finance-ai.js`)

A card at the top of the **Analysis** tab. It computes derived metrics and a
consolidated, AI-ready summary, then renders a Markdown report.

- **Net-worth snapshots**: `recordNetWorthSnapshot(force)` auto-records at most one
  `netWorthSnapshots` entry per quarter on load; the *📸 Snapshot now* button (`snapshotNetWorthNow()`)
  captures a dated point on demand. (`computeNetWorth()` = accounts + assets + CPF − mortgage debt.)
- **Cash flow**: `computeCashflow()` → avg monthly spend (last 12 months from `monthlyAgg`),
  monthly income (from latest non-historical tax estimate), and savings rate. Shown as a KPI strip
  via `renderAiKpis()` (Net Worth + QoQ delta, Savings Rate).
- **Asset allocation**: `renderAssetAllocation()` (on Tax › Assets) groups assets by `class` with a
  stacked bar; own-home shown but flagged as excluded from the investable total.
- **Net-worth chart**: `renderNetWorthChart()` plots `netWorthSnapshots` by date (single point + hint until a second capture exists).
- **Dependents**: edited in Account Settings (`data.dependents`); ages/sex feed the AI summary.
- **Summary**: `buildAiSummary()` assembles a compact object (net worth + history, cash flow,
  quarterly/YTD expenses, budgets, asset allocation by class, household, mortgages, CPF projection,
  tax, retirement) reusing
  `calcCpfProjection()` / `calcRetirementPlan()` / `currentValue()`. `aiReportPrompt()` wraps it
  with an advisor prompt.
- **Two delivery paths** (see `apps-script/README.md`):
  - **Manual** — *📋 Copy summary* → paste into claude.ai → *✍️ Paste report* (`saveAiReportPaste`).
  - **Automated** — *☁ Summary → Drive* (`pushSummaryToDrive` → `finance-elvis-summary.json`); an
    Apps Script (`apps-script/quarterly-report.gs`) calls the Claude API and writes
    `finance-elvis-report.json`; *⬇ Fetch report* (`fetchAiReportFromDrive`) loads it.
- The report is stored in `data.aiReport` (syncs with normal data). `renderMarkdownLite()` is an
  XSS-safe Markdown→HTML renderer (the report is treated as untrusted).

### Expense categories

Default: `DEFAULT_CATS` = `Grocery` · `Travel` · `Income Tax` · `Allowance` (`finance-core.js`), plus any in `data.expenseCats` and any `.cat` values already on expenses.

`TopUp` is income (adds to balance); all others are expenses (subtract). Categories are open — new ones can be added via import and will appear in the UI. `data.expenseCats` is a comma-separated "emoji name" string parsed by `parseCatEmojis()` / `expenseCatDefaults()`.

### Expense sub-tabs

The Expenses page has four sub-tabs switched by `switchExpSubTab(tab)`:
- `expenses` — main expense list (default)
- `recurring` — renders `renderOngoingListInline()`
- `agg` — category/yearly/asset-mortgage charts + monthly cards + budget summary (`renderExpenseAggregation()`, target `#expenseAggList`). Year pills refresh the monthly category trend and cards; the all-years overview and separately selectable budget-year summary retain their own ranges. **Matching-month spending** independently compares January through the last completed month against the same span one year earlier. It shows recorded-month coverage, sorts categories by absolute change, and uses the app’s monthly aggregates, excluding top-ups. **Export monthly totals CSV** is independent of this chart’s date range and includes all recorded months of the previous and current calendar years, including the current (possibly partial) month. It also lists each available prior/current year’s monthly budget targets in SGD once per category (blank month, `monthly_budget`, year column identifies the plan). No inferred prior-year targets. `monthly_spending` rows use `YYYY-MM`; missing months are not filled with zeroes, and `exported_on` records the device’s local export date. Top-ups and transaction details are excluded. **Export spending CSV** is generated client-side, independently of the list filters or account selection. It contains one row per current-calendar-year transaction (date, category, original amount/currency, and SGD equivalent), plus previous-calendar-year totals by category in SGD. Prior-year top-ups are excluded; the CSV never includes descriptions, account identifiers, or transaction IDs. The download is not uploaded or synced.
- `emailrules` — renders `renderEmailRulesSubTab()`

### Analysis sub-tabs

Switched by `switchAnalysisSubTab(tab)` (`finance-app.js`):
- `ai` — AI Financial Advisor card (`renderAiReport()`, default)
- `mortgage` — renders `renderMortgageListInline()` (list lives in `finance-insurance.js`)
- `power` — utility (electricity/water) records & chart (`renderPower()`); FAB adds a power record

### Spending drill-down

- **Spending → Charts**: tap a monthly category row/total, a data point in the monthly or yearly spending chart, a budget category/total, or an individual year's matching-month spending amount. The native dialog shows the exact matching inclusive date range, category, all accounts, SGD total and transaction details from current and archived data. Top-ups are excluded. USD entries show both base SGD and original USD. When the available transaction total does not match the aggregate, the dialog explicitly warns about missing detail rather than presenting it as complete.
- The read-only view does not change list filters, chart state, shared data or history. **Back to charts** (or Escape) closes it and restores the original page position. When balances are hidden, drill-down amounts are masked. Use `buildSpendingDrilldown()` and `spendingDrillAttrs()` in `finance-expenses.js`; chart triggers are rendered by `finance-app.js`. Dates are local, and individual matching-month links use completed months only.

### Year-specific expense budgets

- Existing undated targets are migrated once to the **2026** plan (the release year), even on late upgrade. No historical budget is inferred and no future year is automatically populated. Keep the legacy flat `budgets` mirror for compatibility, but all current UI, AI summary and exports use `getBudgetTargets(data, year)` or `budgetPlans(data)`.
- **More → Expense Budget** or **Spending → Charts → Edit budget**: select a year; copy the previous year into a blank plan, edit monthly amounts and save. Switching years retains unsaved drafts; Save writes only changed years, and global categories, emojis and email rules are not year-specific. An explicit empty plan remains empty after sync.
- **Spending → Charts**: a separate budget year picker shows all recorded spending, annual allowance (= monthly target × 12), and remaining balance; switch to Budget to date for pacing based on calendar months elapsed. Recorded unbudgeted expenses are included in Total and labeled; top-ups are excluded. Monthly cards and dashed chart guides use the specific month's year, never the latest year's targets.
- Drive sync merges dated plans independently by year. Reopen/update all shared devices before changing year budgets: older clients do not understand the new field and can drop it during their own merge. The upgraded client retains its locally saved plans through subsequent legacy merges. No external data access or automatic year-budget edits are required.

### Insurance sub-tabs

Switched by `switchInsSubTab(tab)` (`finance-insurance.js`):
- `policy` — insurance policies (`renderInsurances()`, default)
- `medical` — medical visits log (`renderMedical()`); FAB adds a visit

### Events features

- **Views** (`setEventView(mode)`): `list` (grouped by week), `calendar` (month grid), `bus` (real-time LTA arrivals), `busmap` (Leaflet interactive map), `rain` (NEA rain-radar overlay — windowed lazy-load with range pills 1d/3d/1w/2w/30d, default 1d; the client generates deterministic 5-min slot keys (`rainGenerateKeys`) and fetches ~4h prefetch windows in parallel via the lta-proxy `RainImg` action (one raw-PNG request per frame, no batch action, no server-side listing); immutable frames persisted in a Cache API store `rain-frames-v1`, whitelisted in sw.js; live last-hour fallback without a proxy; blue location dot; `RAIN_BOUNDS` georeference in finance-events.js), `notes` (free-form notes)
- **Bus stops**: 6 hardcoded stops in `BUS_STOPS` array in `finance-core.js`
- **External APIs**: LTA DataMall (`BUS_API_URL`, via a **required** proxy URL — Apps Script or local; `busProxyFetch` no longer falls back to the public `corsproxy.io`, so the `AccountKey` never transits a third party), Leaflet.js (loaded dynamically), Geolocation API
- **Reminders**: browser notifications via `scheduleEventReminders()`

### Tax tab sub-tabs

Switched by `switchTaxSubTab(tab)` (`finance-expenses.js`):
- `incometax` — income tax estimates + historical records, SVG chart (default)
- `cpf` — CPF projection chart + recorded balances + SA-to-ERS tables
- `assets` — asset list + allocation (same `data.assets` source)
- `retirement` — retirement drawdown projection
- **Tax preview:** estimate details use `calcSGTaxBreakdown()` for accumulated tax on fully consumed lower brackets and the income, marginal rate and tax in the last consumed bracket. Their sum is tax before rebate. The preview also shows the monthly average of annual tax payable after rebate (annual ÷ 12), not a scheduled instalment. Filed tax records remain unchanged.
- **Income:** an estimate card offers **Clone to [next income year]** when that year has no record. It creates an independent estimate with the same salary, bonus, other income, employee CPF and named reliefs, fresh IDs and timestamp. It leaves the source intact and resets the year-specific tax rebate to zero. Filed records have no itemized breakdown and cannot be cloned.
- Optional **PIN gate** (`finance:taxPin`): `maybeShowTaxPin()` shows `taxPinOverlay` on entry until unlocked.

### Themes

Defined in `themes.css` (shared with the tracker), applied as a class on `<html>`. CSS custom properties used throughout:
`--bg`, `--paper`, `--card`, `--primary`, `--primary-light`, `--green`, `--green-light`, `--red`, `--red-light`, `--text`, `--muted`, `--border`, `--radius`, `--tab-h`

| Class | Name | Primary colour |
|---|---|---|
| `theme-navy` | Navy (default) | `#1b3a6b` |
| `theme-earth` | Earth | `#8b5e3c` |
| `theme-pastel` | Pastel | `#d4729a` |

Theme preference stored in `localStorage` under `finance:theme`.

### UI patterns

- **Bottom sheets**: `openSheet(id)` / `closeSheet()`. Each sheet has a `.sheet` div, handle, title, and form.
- **Toast notifications**: `showToast(message, duration?)`.
- **XSS safety**: always use `esc(str)` (defined in `finance-app.js`) when interpolating user data into innerHTML. `esc()` escapes `& < > " '` and `` ` ``, so values passed through it are safe inside both double- and single-quoted inline handlers (e.g. `onclick="fn('${esc(x)}')"`). ⚠️ The remaining risk is interpolating user-controlled values **without** `esc()` — a few raw interpolations of app-generated values (uid/date slices) exist; route any new user-controlled value through `esc()`, or prefer `data-*` attributes + event delegation.
- **IDs**: generated with `uid()` (short random alphanumeric strings).
- **Formatting**: `fmtCurrency(n)` for dollar amounts, `fmt(n)` for plain numbers, `today()` for current date string.
- **Empty states**: use the `.empty-state` + `.icon` pattern (see existing tabs for examples).
- **Date inputs**: enhanced by `makeDmyWidget()` to allow DMY entry.
- **PWA cache reset**: `refreshPwaCache()` clears all caches, unregisters SW, and reloads.

### App init sequence (`finance-app.js` bottom)

1. Attach visibility change handler (pause/resume bus polling + geolocation)
2. Enhance date inputs with DMY widget
3. `renderAll()`
4. Apply balance visibility from localStorage
5. `updateDriveSyncBtn()`
6. `scheduleEventReminders()`
7. `maybeAutoSync()` then `maybeCalendarQuickSync()`
8. Check URL params: `?add=1` → open expense sheet; `?addevent=1` → open event sheet
9. Register service worker (`./sw.js`)
10. Attach `refreshPwaCache()` handler

> Recurring expenses are **never** auto-generated on startup — they are created only via the "Generate this month" button (`manualGenOngoingExpenses()`) on Expenses › Recurring.

### `renderAll()` call chain

`renderAll()` (`finance-app.js`) renders **only the active tab** (it `switch`es on `currentTab`); inactive tabs are rendered when next visited. It also recomputes FAB visibility first.

```
events:    renderEventList()
expenses:  renderAccountFilterPills() + renderYearFilterPills() + renderExpenseList()
             → renderOngoingListInline()     [if currentExpSubTab === 'recurring']
             → renderExpenseAggregation()    [if currentExpSubTab === 'agg']
analysis:  renderAnalysis()  // dispatches on currentAnalysisSubTab → ai | mortgage | power
insurance: currentInsSubTab === 'medical' ? renderMedical() : renderInsurances()
wiki:      renderWiki()  // dispatches on currentWikiSubTab → notes | recipe | shopping | resume
tax:       renderTaxRecords()
             → renderCpf()          [if currentTaxSubTab === 'cpf']
             → renderAssetsSubTab() [if currentTaxSubTab === 'assets']
             → renderRetirement()   [if currentTaxSubTab === 'retirement']
```

> Because each render rebuilds the whole tab's `innerHTML`, an uncaught exception in one render blanks that tab. Guard parsing of imported/legacy data accordingly.

### Gmail email parser (`finance-gmail.js`)

Rules stored in `data.emailParsers.parsers`. Two parser types:

```js
// Expense parser  (currency optional: captures SGD/USD; USD → cur:'USD' + default rate)
{ name, subjectContains, amount: { regex, group }, currency?: { regex, group }, date: { regex, format }, desc: { regex, group } }

// Event parser
{ type: 'event', name, subjectContains, title: { regex, group },
  datetime: { regex, dateFormat, dateGroup, startTimeGroup, endTimeGroup },
  descItems: { regex, nameGroup, qtyGroup } }
```

---

## Material Symbols font (self-hosted subset)

The icon font lives in `fonts/material-symbols-outlined.css` and `fonts/material-symbols-outlined.woff2`.
It is a subset containing only the 31 icons currently used (~286KB vs ~1.5MB for the full font).
Both files are pre-cached by the service worker so icons load instantly offline.

**When you add a new icon**, re-run the subset to include it:

**Step 1 — collect all icon names in use:**
```bash
grep -rh "material-symbols-outlined" finance.html finance-*.js \
  | grep -oP "(?<=>)[a-z_]+(?=<)" | sort -u | tr '\n' ' '
```
Copy the output (space-separated icon names, e.g. `account_balance backspace bolt ...`).

**Step 2 — fetch the subset CSS from Google Fonts** (replace `TEXT` with the names from step 1):
```bash
TEXT="account_balance backspace bolt ..."   # paste icon names here
ENCODED=$(python3 -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))" "$TEXT")
curl -sS \
  -H "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" \
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,300,0,0&text=${ENCODED}"
```
Copy the `url(https://fonts.gstatic.com/...)` value from the output.

**Step 3 — download the new WOFF2** (replace `URL` with the url from step 2):
```bash
curl -sS \
  -H "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" \
  "URL" \
  -o fonts/material-symbols-outlined.woff2
```

**Step 4 — bump the service worker cache version** in `sw.js` (required so users get the new font).

No changes needed to `fonts/material-symbols-outlined.css` or `finance.html`.

> **Note**: pass the full icon **names** (not individual characters) as the `text` parameter.
> Individual characters produce a much smaller file (~83KB) that omits the icon ligature glyphs.

## EB Garamond font (self-hosted)

`fonts/eb-garamond.woff2` is a self-hosted EB Garamond Regular subset used by the Resume PDF feature in the Wiki tab. It is pre-cached by the service worker.

`@font-face` declaration lives in `finance.css`. Font is available as `'EB Garamond'` in the resume PDF font selector. If the file is missing, the selector falls back gracefully to the generic `serif` stack.

To refresh the font file:
```bash
CSS=$(curl -sS -H "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" "https://fonts.googleapis.com/css2?family=EB+Garamond")
URL=$(echo "$CSS" | grep -oP "url\(\Khttps://[^)]+\.woff2")
curl -sS -H "User-Agent: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" "$URL" -o fonts/eb-garamond.woff2
```
Then bump the `sw.js` cache version.
