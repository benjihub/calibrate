# Historical issue retrieval

## API calls

Calibrate uses the Forge bridge `requestJira` API from the UI Kit frontend. The
current Jira user supplies authorization, and the app makes only read-only calls:

- `GET /rest/api/3/field/search?type=custom&query=Story%20Point&projectIds=<id>`
  discovers candidate Story Points custom fields for the current project.
- `POST /rest/api/3/search/jql` retrieves completed issues with a project-scoped
  JQL query, an explicit JSON `fields` array, and `maxResults=20`.
- `POST /rest/api/3/search/jql` retrieves current non-Done issues with a
  separate `statusCategory != Done` query. This is current-work context only;
  it is not included in historical calibration statistics and does not assume a
  Scrum sprint exists.

The search requests these fields:

| Jira field | Purpose |
| --- | --- |
| `summary` | Issue summary |
| `issuetype` | Issue type |
| `assignee` | Current Jira assignee, when available |
| `project` | Project metadata |
| `components` | Components |
| `labels` | Labels |
| `status` | Current status |
| `created` | Created timestamp |
| `updated` | Updated timestamp |
| `resolutiondate` | Resolution timestamp, when present |
| `timeoriginalestimate` | Original estimate in seconds |
| `timespent` | Time spent in seconds |
| `timeestimate` | Remaining estimate in seconds |
| `timetracking` | Compatibility fallback for Jira's nested time-tracking response |
| discovered `customfield_*` | Story Points, only when identified without assuming an ID |

When a Story Points field is uniquely identified, its discovered custom field ID
is included in the explicit JSON `fields` array used by the enhanced search
request. Each returned issue is then read from that exact field ID. If enhanced
search omits the field or returns it as `null`, Calibrate makes a read-only
issue-specific fallback request for that one custom field and merges the result
before normalization. The UI shows the value independently from time estimates
and renders both a missing/null value and an absent field as `Missing`; numeric
zero remains `0`.

The UI does not request comments, worklogs, reporters, creators, or other
personal information. Individual calibration uses only the issue's current
assignee account identifier and display name when Jira returns them. It does not
inspect reassignment history or worklog authors.

## JQL and visibility

The current query is:

```text
project = "<current project key>" AND statusCategory = Done ORDER BY updated DESC
```

The current-work query is:

```text
project = "<current project key>" AND statusCategory != Done ORDER BY updated DESC
```

This defines “completed” using Jira's Done status category and selects the most
recently updated results first. Jira still filters the response by the current
user's Browse Projects and issue-security permissions.

## Estimate semantics

The three flat time-tracking fields are retained as seconds in the normalized
issue data. If Jira returns the same values inside `timetracking`, Calibrate uses
that response as a compatibility fallback. Values are formatted for display
using Jira's standard 8-hours-per-day and 5-days-per-week units. An absent field
is rendered as `Missing`; a numeric zero is rendered as `0m`. Calibrate does not
convert story points into time and does not interpret time spent as actual
working-time cycle time.

The enhanced search request uses the supported `nextPageToken` cursor when Jira
returns more than one page. Retrieval is capped at 20 unique issues with
`maxResults=20`; it does not send the older `startAt` parameter, which belongs to
the deprecated standard search shape and causes HTTP 400 responses on the
enhanced endpoint.

The results also report how many retrieved issues have a Story Points value and
how many are missing it. A value of zero counts as available, not missing.
When every retrieved issue has absent time-tracking fields, the panel reports
that no time-tracking data was found instead of implying that more history alone
will resolve the problem. A real zero remains data and is not treated as absent.

## Analysis handoff

After retrieval, `src/frontend/historical-analysis.js` validates the normalized
completed and current-work lists and invokes `analyzeHistoricalIssues` once for
both datasets. Only the completed list contributes to historical ratios,
percentiles, and observed outcomes. The current-work report applies the
historical median ratio to current issues with valid positive estimates; logged
time remains a separate observed field. Its supporting issue keys are current
non-Done issues only. If historical evidence is insufficient, current-work
projections are marked `Unknown` rather than inferred.
Individual time calibration is returned separately from team-level time
calibration. Completed issues are grouped by their current Jira assignee account
identifier, with unassigned issues kept in a separate group. Attribution does
not identify who performed the work and does not rank employees. Individual
groups use the same ratio formula and three-valid-record sufficiency threshold
as team calibration; one or two valid records are labelled preliminary and
remain `Unknown` evidence.
The issue panel stores that result with the retrieved issues and renders the
historical overview, time calibration, Story Point calibration, evidence quality,
and limitations sections. A stable fingerprint avoids rerunning the analysis
when a repeated retrieval returns the same analytical data. Retrieval failures
and analysis failures are shown as separate error states.

## Verification

After the permission scope is deployed and the existing installation is upgraded,
test from a Jira issue in a project containing completed issues. The panel should
show the current issue and project, then retrieve and display only issues visible
to the current user. A project with no matching visible issues should produce a
clear empty-result message rather than fabricated data.
