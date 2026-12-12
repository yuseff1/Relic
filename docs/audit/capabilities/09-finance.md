# Capability Audit — `09-finance`

**Source Brief**: [`docs/capabilities/09-finance.md`](../../capabilities/09-finance.md)
**Verdict**: **`APPROVED WITH CONDITIONS`** *(Strong core financial discipline in oracle `09`—RFC 4180 + BigInt integer minor units; requires Phase 00A transactional storage fix first, explicit ISO 4217 multi-currency exponents `JPY:0`/`KWD:3`, largest-remainder split conservation, OWASP CSV injection escaping, and zero-network privacy guarantee).*

---

## 1. Present Behavior (`reproduced here`)

- **Present in `src/`**: Not yet implemented.
- **Oracle `09` Verified (`exp-02`)**: RFC 4180 quoted multiline CSV parsing and integer minor-unit (`BigInt`) ledger balance conservation passed `fixtures.json` verification (`reproduced here`).
- **Critical Precondition Exposed by Audit**: Current Phase 00 storage (`CS-01` phantom undo resurrection, `CS-02` unqueued full-workspace rewrites, `CS-05` ambient URL fetch) is **completely unsafe** for financial records. Phase 00A MUST close `INV-001`–`INV-008` before a single financial ledger row is ever stored.

---

## 2. Missing Requirements & Mistaken Assumptions

- **Missing**:
  1. **ISO 4217 Multi-Currency Exponent Registry (`ADR-11`, `INV-022`, `RESEARCH.md` §11.3)**: Oracle `09` currently tests only 2-decimal `USD`. Hardcoding `× 100` corrupts zero-decimal (`JPY`, `KRW`, `VND`) and 3-decimal (`KWD`, `BHD`, `OMR`, `TND`) currencies by `10×`–`100×`. Must enforce an explicit ISO 4217 exponent map and **forbid silent cross-currency addition** (summing `USD + EUR` without an explicit dated FX rate must error or group by currency).
  2. **Largest-Remainder Split Conservation**: Splitting `$1.00` (100 minor units) across 3 categories must allocate `[34n, 33n, 33n]` so `sum(parts) === 100n` (`INV-022`), never dropping or inventing a cent.
  3. **OWASP CSV Injection Sanitization (`INV-022`, `RESEARCH.md` §11.2)**: Bank merchant descriptions or user memos starting with `=`, `+`, `-`, `@`, `\t`, or `\r` execute formulas if opened in Excel/Sheets after export. Every exported CSV cell matching `^[=+\-@\t\r]` MUST be neutralized cleanly (prefixing `'` inside quoted RFC 4180 fields, documented in export metadata).
  4. **Idempotent Statement Import Deduplication**: Re-importing an overlapping monthly bank CSV must detect already-imported rows deterministically via SHA-256 of `(accountId, date, amountMinor, currency, rawDescription, occurrenceIndexOnDate)`—correctly preserving two legitimate identical `$5.00` coffee charges on the same day (`occurrenceIndex = 0, 1`) while skipping duplicate re-imports!
  5. **Hard Local-Only Privacy (`INV-006`)**: Financial CSVs, receipts, and bank URLs must **never** leave the machine or hit `/api/capture-url` or any cloud model.
- **Mistaken Assumptions**:
  1. Assuming `JSON.stringify` handles `BigInt` natively (throws `TypeError` — serialize as decimal string `"12345"` with explicit `amountMinorStr` field and revive to `BigInt` at the storage boundary).
  2. Assuming a naive `(date, amount, description)` hash deduplicates CSV imports safely (collides on two legitimate identical same-day purchases unless `occurrenceIndexOnDate` is tracked).

---

## 3. Design & Data Implications

- **Data (`ARCHITECTURE.md` §4.3)**: `LedgerPayload` (`accounts: [{ id, name, currency: Iso4217Code }]`, `entries: [{ id, accountId, dateIso, amountMinorStr, currency, payee, category, memo, importRowHash, receiptItemId?, reconciled }]`, `fxRates?: [{ from, to, rateNumerator, rateDenominator, asOfDate }]`). Every mutation runs inside a single atomic `VaultPort` transaction (`INV-001`, `INV-002`).
- **UI**: High-opacity matte darkroom **Ledger Board** (`tabular-nums` right-aligned currency columns, clear per-currency subtotals, zero translucency bleed). Users can attach scanned receipt images/PDFs on the canvas directly to ledger entries via `receiptItemId`.

---

## 4. Chosen Approach vs. Rejected Alternatives

- **Chosen**: Pure-TS **BigInt Minor-Unit Accounting Kernel** (`src/capabilities/09-finance/core/ledger.ts`) with ISO 4217 exponent table, strict RFC 4180 parser/serializer, OWASP CSV injection sanitizer, largest-remainder splitter, occurrence-indexed idempotent CSV importer, and per-currency reconciliation rollups. 100% local, zero cloud bank aggregators (Plaid/etc.).
- **Rejected**: JavaScript IEEE-754 `number` floats for money; hardcoded `× 100` cents; silent FX conversion; third-party bank-login OAuth aggregators in v1.

---

## 5. Dependencies, Budgets, Failure Cases & Release Criteria

- **Dependencies**: **Hard blocker: Phase 00A (`INV-001`–`INV-008`)** — transactional commit, serialized write queue, SHA-256 blobs, streaming backup, and zero ambient network. For `> 50,000` ledger rows, benefits from Phase 00B SQLite WASM.
- **Budgets**: Lazy chunk `<= 30 kB` gzip (`0 kB` boot cost, `INV-024`); importing and deduplicating `10,000` CSV rows `<= 250 ms` in Worker; `0` outbound network calls across all finance workflows.
- **Failure Cases**: Malformed/unterminated quotes in bank CSV (exact line-number error, zero partial rows committed); mixed-currency total attempt without FX rate (grouped per currency, never blindly summed); CSV cell `=CMD|' /C calc'!A0` (escaped safely on export); `BigInt` JSON serialization (tested round-trip via `amountMinorStr`).

---

## 6. Concrete Replacement Wording (Keyed to Original Headings)

### ## Interaction
Drop a bank CSV statement or create a private Ledger Board (`/ledger`) on the canvas to track expenses, budgets, and receipts 100% locally with zero cloud sync or ambient network requests (`INV-006`). Ledger tables render on an opaque matte darkroom surface with right-aligned `tabular-nums`, explicit per-currency totals (never silently adding mismatched currencies), and direct links to receipt images or PDF invoices stored on your canvas. Re-importing overlapping bank CSVs highlights exact duplicate rows while preserving legitimate identical same-day transactions, and CSV exports are strictly RFC 4180 compliant and sanitized against spreadsheet formula injection.

### ## Implementation order
1. Confirm Phase 00A transactional storage (`INV-001`–`INV-008`) is complete, then register lazy `09-finance` `CapabilityModule` (`<= 30 kB` gzip, `0 kB` boot cost) and `LedgerPayload` store (serializing `BigInt` minor units as decimal strings).
2. Implement pure-TS **Financial Core** (`INV-022`): ISO 4217 minor-unit exponent registry (`USD:2`, `EUR:2`, `JPY:0`, `KWD:3`, etc.), strict `BigInt` arithmetic & largest-remainder split allocator, strict RFC 4180 parser/writer, OWASP CSV formula-injection sanitizer, and occurrence-indexed idempotent CSV deduplicator.
3. Build the matte canvas **Ledger Board**, category/reconciliation views, receipt canvas-item linking, and atomic CSV import preview (preview diff → single atomic commit → single Undo step).
4. Add streaming backup/export verification ensuring `BigInt` minor-unit sums survive export → wipe → import byte-identically.

### ## Acceptance tests
- **BigInt & Multi-Currency Conservation (`INV-022` / `fixtures.json` `09`)**: Parse & reconcile `USD` (`2` decimals), `JPY` (`0` decimals, `¥1000` = `1000n`), and `KWD` (`3` decimals, `1.250 KWD` = `1250n`); split `100n` 3 ways → assert exact `[34n, 33n, 33n]` sum `=== 100n`; assert mixed-currency sum refuses silent addition.
- **RFC 4180 & OWASP CSV Safety (`INV-022`)**: Parse multiline quoted fields with embedded commas/escaped quotes losslessly; export cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` → assert every payload is safely neutralized.
- **Idempotent Re-Import & Same-Day Duplicates**: Import a CSV containing two legitimate identical `$5.00` rows on `2026-01-10` → assert `2` rows created; re-import same file + 1 new row → assert `0` duplicates added and total `=== 3` rows.
- **Transactional Rollback & Zero Network (`INV-001`, `INV-006`)**: Inject storage failure mid-import → assert `0` partial rows committed; assert `0` outbound network calls during import, edit, and export.

### ## Release boundary
Ships 100% offline in Browser Preview v1 (with full streaming local backup) after Phase 00A passes `INV-001`–`INV-008`, `INV-022`, and `INV-024`. Automated bank API connectors (Plaid/Open Banking) and multi-user accounting remain explicitly out of scope.

### ## Engineering references
- `docs/audit/RESEARCH.md` (§11 RFC 4180, OWASP CSV Injection, ISO 4217 Minor Units)
- `docs/audit/DECISIONS.md` (`ADR-11`)
- `docs/audit/INVARIANTS.md` (`INV-001`, `INV-006`, `INV-022`, `INV-024`)
- `docs/audit/experiments/results/exp-02-fixtures-verify.json` (Oracle `09`)
