# 09 · Private finance

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Import a statement locally and explain exactly where a monthly total came from. Prioritize arithmetic, reconciliation and privacy over automatic categorization.

## Interaction

Create a private workspace after explaining storage, backup and shared-device limits. Show an import preview with column mapping, debit signs, date locale and currency. Keep amounts out of global suggestions, screenshots, demo fixtures and default exports. Select any total to inspect its contributing and excluded rows.

## Implementation order

1. Begin with opt-in local CSV. Build a streaming parser or use a reviewed parser for quoted commas, embedded newlines, byte order marks and alternate delimiters. Reject undecidable dates and amounts. Preserve import hash, source row and mapping version. Stage all rows before commit.
2. Use currency codes and a validated scale per account. Parse decimal strings into signed integer minor units with exact arithmetic. Serialize as decimal integer strings. Never aggregate different currencies into one total. Reconcile opening + all posted signed movements = closing per account. Pending entries remain separate.
3. Make file repeats idempotent by account and digest. Prefer provider transaction IDs when available. Similar date, merchant and amount are review candidates, never sufficient to delete a row. Match transfers tentatively and require confirmation. Count confirmed transfers in balances but exclude them from spending. Distinguish refunds from income.
4. Use opt-in local merchant rules with preview, undo and category overrides. Maintain an uncategorized bucket. Store sensitive records separately from generic ReferenceItem text and assets. Use an opaque local handle and redacted thumbnail. Enforce exclusions in search, model retrieval, outgoing calls, library snapshots, logs and errors. Provide a deliberate private backup and restore path. Browser storage alone provides no app-level encryption.
5. Run imports offline with local assets only. Provide delete and verify removal of local derivatives. Warn about prior exported files. For spreadsheet export prevent formula execution in text fields, preserve signed numeric fields, and test the actual target application. Prefer a typed export if safety is uncertain.

## Acceptance tests

- Synthetic EUR opening 1000.00, pay +1200.00, groceries −45.30 twice, grocery refund +5.00, confirmed transfer out −200.00. Closing 1914.40, net groceries 85.60, income 1200.00. A pending −9.99 changes none of these. Import twice without double counting. Keep the two genuine purchases.
- Add a separate JPY account and a three-decimal fixture. Reject mixed-currency totals, unsupported precision and ambiguous 03/04 dates. A one-cent discrepancy must be visible.
- Test an interrupted batch, quoted newline and text beginning with a formula marker. Inspect downloads, default backups, console, DOM outside the private view and network logs for synthetic canaries. Require zero unintended disclosures.
- Use only fabricated data in CI. Restore private backup in a fresh profile and reproduce balances before accepting real data.

## Release boundary

No bank login, account linking, tax advice, automatic transfers or provider calls. If the host cannot establish local isolation, restrict it to synthetic examples and identify the gap. Revisit the threat model before live use.

## Engineering references

- [CSV conventions](https://www.rfc-editor.org/rfc/rfc4180) — Quoted fields may contain line breaks and separators.
- [Exact integers](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/BigInt) — Design explicit persistence for large exact integers.
- [CSV export safety](https://owasp.org/www-community/attacks/CSV_Injection) — Test spreadsheet formula handling beyond delimiter escaping.
