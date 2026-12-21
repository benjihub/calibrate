# Calibration engine

The calibration engine is a deterministic, pure JavaScript analysis layer under
`src/analysis`. The issue panel retrieves and normalizes Jira data through
`src/frontend/historical-issues.js`, validates it through
`src/frontend/historical-analysis.js`, and then runs the engine without making
additional Jira requests. The engine does not write Jira data.

## Time calibration

For an issue with a positive original estimate and a present time-spent value:

```text
actual-to-estimated ratio = timeSpentSeconds / originalEstimateSeconds
relative estimation error = actual-to-estimated ratio - 1
absolute estimation error = timeSpentSeconds - originalEstimateSeconds
```

Ratios classify issues as underestimation (`ratio > 1`), overestimation
(`ratio < 1`), or accurate (`ratio === 1`). Missing time spent is not treated as
zero. Zero original estimates are reported as exclusions because a ratio would
be undefined.

P50 and P80 completion estimates are percentiles of observed
`timeSpentSeconds`. The engine uses linear interpolation and retains the result
in seconds. A minimum of three valid observations is required before aggregate
calibration values are exposed.

## Story Point calibration

Story Points are analyzed independently as numeric values. The engine reports
frequency, distribution, range, median, and standard deviation. A zero Story
Points value is valid; null or absent values are missing. Story Points are never
converted into seconds, hours, or days.

When an issue has `similarityKey` or `issueType`, the engine can report grouped
distributions. Groups with fewer than three populated observations are returned
as insufficient data rather than treated as predictive evidence.

## Evidence

Aggregate calibration claims include sample size, data completeness, supporting
issue keys, confidence level, limitations, and one of the required evidence
statuses: `Verified`, `Estimate`, `Assumption`, or `Unknown`.

Insufficient samples return `status: insufficient-data` and null aggregate
calibration values. The issue panel displays available observations and evidence
limitations rather than fabricating metrics. Historical calibration uses only
completed issues. Current-work risk is a separate report: it applies the
historical median ratio to non-Done issues, keeps already logged time distinct
from the projection, and cites only current-work issue keys. It does not assume
the project has sprints. Individual feedback and current-work risk reports
require developer approval and never modify Jira.

## Individual time calibration

Completed issues are also grouped by the current Jira assignee's stable account
identifier. Unassigned issues remain in a separate group and continue to be part
of team-level calibration. Each group reuses the same time-calibration formula
and reports valid record count, median ratio, evidence, supporting issue keys,
and excluded records with reasons.

The existing three-valid-record threshold remains the sufficient-evidence
threshold. Groups with zero valid records are `insufficient`; groups with one or
two valid records are `preliminary` but retain `Unknown` evidence; groups with
three or more valid records are `sufficient`. Attribution uses the current Jira
assignee and does not identify who performed the work or rank employees.

## Role and work-category calibration

Role and category configuration is optional. Administrators define roles with
stable Jira account IDs and optional effective dates, then define categories with
explicit rules over fields already retrieved from Jira: project key, issue type,
labels, and components. Empty rules do not match; multiple matches are marked
ambiguous; no category is inferred.

For each active role/category pair, completed issues are eligible only when the
issue's assignee belongs to that role during the issue's resolution period and
the issue is classified into that category. The role median uses the same formula
as team calibration (`timeSpentSeconds / originalEstimateSeconds`). Missing or
zero estimates, missing actual time, unclassified issues, ambiguous issues, and
out-of-period role assignments are returned as exclusions with reasons.

Role evidence is separate from individual and team evidence. The existing
three-valid-record threshold remains unchanged: zero valid records are
insufficient, one or two are preliminary but `Unknown`, and three or more are
sufficient. There is no fallback to unrelated team or category evidence and no
employee ranking.
