# 08 · Decision workspace

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Compare apartments or products without hiding missing information. Show what would change your choice when priorities shift.

## Interaction

Select three references → Compare. A locally editable table shows options, criteria, units and sources. Pin requirements above preferences. Clicking a value reveals its source or manual override. Adjust a weight and show which trade-off changed the outcome. Keep an unranked view and a keyboard-friendly stacked layout.

## Implementation order

1. Store raw observations with source ID, observed date, original unit, normalized value and verification status. Require explicit mapping of ambiguous fields. A listing price and a monthly cost need distinct fields. Avoid hidden assumptions about exchange rates.
2. Apply hard constraints first. Separate failed and unknown requirements. Only rank eligible, complete candidates by default. Let users compare partial options with score intervals, never silently impute zero. Preserve ties.
3. Define fixed best/worst anchors for each quantitative criterion. For increasing preference use clamp((x−worst)/(best−worst),0,1). The same formula handles decreasing preferences. Reject equal anchors, invalid units, negative weights and a zero total. Ask users how valuable a full swing across each scale is. Flag duplicate criteria.
4. Compute sum(weight × utility)/sum(weight). Keep full precision until display. Explain each contribution. For missing optional values, bound their utility between 0 and 1 while retaining the denominator. Do not infer a preference from saved references.
5. Vary one normalized weight while preserving the other weights’ ratios. Report crossover points, ties and robustness. Snapshot each scenario with its sources and assumptions. Always allow manual choice without changing scores.

## Acceptance tests

- Cost best 800, worst 1200. Commute best 10 minutes, worst 50. A=(900,40), B=(1100,20). At cost weight 0.6 expect A=0.55 and B=0.45. They tie at 0.5. At 0.4 B wins. Adding an unrelated dominated option must not change their scores.
- C=(800,unknown) has interval [0.6,1] at the original weights. Do not declare an overall winner. A hard cost cap of 1000 excludes B regardless of weighting. An unknown mandatory field is pending.
- Test inconsistent units, stale evidence, all-zero weights, duplicate labels, text zoom, source removal and reproducible export. Undo a committed slider change in one action.

## Release boundary

Ship an explainable comparison and saved scenarios. No autonomous purchases or applications. Keep subjective value judgments visible and user-controlled.

## Engineering references

- [UK government MCDA guide](https://www.gov.uk/government/publications/green-book-supplementary-guidance-multi-criteria-decision-analysis) — Use explicit criteria and assumptions.
- [Decision analysis manual](https://www.gov.uk/government/publications/multi-criteria-analysis-manual-for-making-government-policy) — Review scoring and weighting trade-offs.
- [Sensitivity analysis](https://www.gov.uk/government/publications/green-book-supplementary-guidance-multi-criteria-decision-analysis/use-of-multi-criteria-decision-analysis-in-options-appraisal-of-economic-cases) — Check sensitivity rather than announcing a single definitive winner.
