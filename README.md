# Calibrate

**Evidence-based estimation calibration for Jira teams.**

Calibrate helps Jira teams improve estimation decisions using evidence from their own historical Jira issues.

## Core capabilities

- Individual issue estimation calibration.
- Sprint estimation-risk analysis.
- Historical comparison of time estimates and story points.
- Evidence-backed recommendations requiring developer approval.

## Project status

Phase Three: optional administrator-managed roles and work categories now sit on
top of the Jira data-access and deterministic calibration engine. The issue panel
continues to retrieve up to 20 recently completed issues visible in the current
Jira project and displays evidence-separated team, individual, and role results.

## Technology

- Atlassian Forge
- Jira
- JavaScript / TypeScript
- UI Kit
- Rovo (not configured)

## Guiding principle

Calibrate provides evidence and recommendations. It never changes a Jira estimate without the developer's approval.

## Forge setup

The current development environment has Forge CLI 16.2.0, Node.js 22.23.4, and
working Atlassian authentication. On another machine, install and authenticate
before running Forge commands:

```bash
npm install -g @forge/cli
forge --version
forge login
```

`forge login` is interactive. Create an Atlassian API scoped token through your
Atlassian account when prompted; do not commit the token or place it in this
repository. The CLI stores credentials outside the project.

This app is already registered; do not run `forge register` again because that
would create a new app identity. The project uses Node.js 22 locally. The manifest
targets the supported Forge Node.js 26 runtime; the local runtime and Forge runtime
are separate.

## Install dependencies and validate locally

From the repository root:

```bash
npm install
forge lint
```

The app uses UI Kit and makes read-only Jira API calls. It keeps `read:jira-work`
for Jira search and field discovery and adds `storage:app` only for persistent
administrator-managed role/category configuration. It does not write Jira
issues.

## Roles and work categories

Jira administrators can open **Jira settings → Apps → Calibrate profiles** to
create, edit, deactivate, or remove roles and optional work categories. Role
members are mapped with stable Jira account IDs and can have effective dates.
Categories use explicit administrator-configured matches for project keys, issue
types, labels, and components. A category with no rules does not match anything;
multiple matches are marked ambiguous and excluded from role analysis.

Role calibration uses the existing actual-time-to-original-estimate ratio and the
same three-valid-record evidence threshold. It is reported separately from team
and individual calibration, does not rank people, and uses the issue's current
assignee plus the configured effective date. Unclassified work remains visible
but is not silently assigned to a role category.

## Historical issue retrieval

Open a Jira issue in the new issue view, then select Calibrate from the issue's
Apps menu. The panel uses the current issue/project context and the **Load
historical issues** button to query completed issues in that project with:

```text
project = <current project> AND statusCategory = Done ORDER BY updated DESC
```

The enhanced Jira search endpoint is limited to 20 results and requests only the
fields needed for Phase One. Story Points is not assumed to have a fixed custom
field ID: Calibrate searches the current project's custom fields by name, uses a
unique match when available, and reports when the field cannot be identified.
The discovered field ID is included in the Jira search request, and each issue's
Story Points value is displayed separately from time estimates. Missing Story
Points are shown as `Missing`, an actual zero is shown as `0`, and the results
include counts for available and missing Story Points. Missing time estimates
are shown as `Missing`; time-tracking values are requested from Jira as seconds
and displayed as Jira-style durations such as `2w 4d 6h 45m`. An actual zero is
shown as `0m`.
The app does not request comments, worklogs, or other user identity fields. The
individual calibration view uses the current Jira assignee account identifier
and display name only for grouping completed issues; it does not inspect
reassignment history, identify who performed the work, or rank employees.

## Calibration engine

The deterministic analysis engine is implemented under `src/analysis` and is
connected to the issue-panel flow through `src/frontend/historical-analysis.js`.
It analyzes raw Jira time values in seconds and Story Points as a separate unit.
It excludes missing or zero original estimates from ratio calculations, never
treats missing time spent as zero, and returns explicit insufficient-data
statuses when there is not enough evidence. See
[docs/calibration-engine.md](docs/calibration-engine.md) for formulas,
evidence statuses, and limitations.

## Deploy and install in a development Jira site

These commands make external changes and are not run automatically by this setup:

```bash
forge deploy -e development
forge install --upgrade --site one-atlas-cneo.atlassian.net --product Jira --environment development
```

Because `read:jira-work` was added for historical retrieval, the existing Jira
installation must be upgraded after deployment. The upgrade will ask you to
confirm the new read-only scope:

Stop the existing tunnel with `Ctrl+C`, then restart it from the repository root
with:

```bash
forge tunnel
```

Deployment must happen before the installation upgrade. After the upgrade, open
a Jira issue in the new issue view and
select Calibrate from the issue's Apps menu. The `jira:issuePanel` module is not
available in Jira's old issue view and is visible only to users who can edit the
issue.

See [docs/forge-foundation.md](docs/forge-foundation.md) for the manifest decisions,
security boundaries, and the next implementation stages.
See [docs/work-profiles.md](docs/work-profiles.md) for role/category rules,
effective dates, persistence, and evidence separation.
