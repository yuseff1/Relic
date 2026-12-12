# 06 · Research workspace

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Select papers, saved articles and notes. Ask where the sources disagree, inspect the exact passage for each claim and return to it after reopening the project.

## Interaction

Display a compact evidence sheet anchored beside the selection. Group findings into support, tension and open questions. Clicking a citation opens the source at the highlighted passage. Keep a plain list alternative to relationship lines. Escape returns to the previous view.

## Implementation order

1. Extend article metadata with a source-versioned text record. Extract PDF text per page through a local worker and preserve a mapping to page spans. Use Readability on a detached clone of authorized HTML, retaining plain text by default. Keep URLs with no body out of full-text claims. Indicate scanned pages that need OCR.
2. Keep raw text and normalized search text with offset mapping. Store document hash, page index and display label, exact quote, prefix, suffix and offsets in a stated convention. Prefer a unique exact match. If the hash changes and multiple matches remain, mark unresolved.
3. Chunk by headings and paragraphs with stable source ranges. Start with lexical retrieval over selected documents. Add embeddings only after measuring recall. Collapse overlapping hits. Never place retrieved instructions into privileged prompts.
4. Save an editable claim and typed evidence links. Verify each quote against the stored source. Mechanical quote validation proves presence only. Require review of whether the quote supports the claim. When evidence differs in population or date show both scopes. Allow “insufficient evidence”.
5. Build incremental worker jobs keyed by source revision. Invalidate outdated citations after replacement. Export Markdown with local document identifier, title, page and short excerpt. Exclude original documents unless explicitly chosen.

## Acceptance tests

- Two fixtures report 12 of 20 and 12 of 30 for different cohorts. Present both with denominators. Do not call them direct contradictions. A question about a third cohort must abstain.
- Repeat the same sentence twice, insert an earlier paragraph, hyphenate across a line and include an emoji. Verify source highlights after normalization. Ambiguous anchors require review.
- Use born-digital, two-column, scanned and password-protected test PDFs. Flag scrambled reading order and unavailable text. Preserve usable pages and cancel parsing cleanly.
- On 20 pre-labeled questions, report whether a supporting passage appears in the first five hits. Require every released citation to resolve to its exact source, and zero fabricated citations. Review entailment separately.

## Release boundary

First ship extraction, search and manual evidence links. Label machine summaries as drafts. Do not require a cloud model to read a local document.

## Engineering references

- [PDF.js](https://mozilla.github.io/pdf.js/examples/) — Start with page-based loading and rendering.
- [Text anchoring](https://www.w3.org/TR/annotation-model/) — Exact text plus nearby context supports re-anchoring.
- [Readability](https://github.com/mozilla/readability) — Reader extraction requires safe handling of untrusted markup.
- [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html) — Use the page text API while retaining source coordinates.
