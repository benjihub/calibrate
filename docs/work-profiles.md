# Roles and work categories

Calibrate's profile configuration is optional. When no roles or categories are
configured, the existing team, individual, Story Point, and current-work
analysis paths continue unchanged.

## Configuration

Jira administrators manage profiles from **Jira settings → Apps → Calibrate
profiles**. A role contains a name, description, and assignments keyed by stable
Jira account ID. Each assignment may have an effective start and end date. A
work category contains a name, description, and any combination of explicit
rules for project keys, issue types, labels, and components.

The admin page sends configuration to a Forge resolver. The resolver stores it
under one installation-scoped KVS key and checks the current user's Jira
`ADMINISTER` permission before saving. It stores no issue descriptions, comments,
worklogs, or extra personal information.

## Classification

Rules are conjunctive across configured fields: if a category specifies project
keys and labels, both must match. A category with no rules matches no issues.
Exactly one active category match produces `classified`; no match produces
`unclassified`; multiple matches produce `ambiguous`. Only classified issues are
used in role/category calibration, so ambiguous or unrelated work is never
silently included. Deactivating a category removes it from future analysis but
does not alter the raw Jira issues or stored historical evidence.

## Role calibration

For every active role and active category, completed issues are considered when
the issue's current assignee is a member of that role. Effective dates are
checked against the issue resolution date, falling back to updated or created
date when resolution is unavailable. A role/category profile reports eligible
issue count, valid time-record count, median actual-time/original-estimate
ratio, evidence status, supporting issue keys, and excluded records with
reasons.

The formula and three-valid-record threshold are the existing team-calibration
rules. One or two valid records are preliminary and retain `Unknown` evidence;
three or more are sufficient. Role evidence never falls back to team or another
category, does not rank employees, and does not claim that the current assignee
performed all work on the issue.
