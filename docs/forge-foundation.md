# Forge foundation notes

## App shape

Calibrate uses a Jira `jira:issuePanel` module with modern UI Kit rendering. The
panel is attached to a single UI Kit resource at `src/frontend/index.jsx`. Phase
Historical Jira requests remain read-only and are made from the UI Kit frontend.
Role/category configuration uses a small Forge resolver and installation-scoped
KVS storage; there is no remote service, Rovo module, or AI integration.

The Atlassian-hosted issue-panel icon is used to avoid adding an image asset before
the product has a visual identity. Replace it with a project-owned icon only when
we have an approved asset and a reason to do so.

## Manifest and permissions

- `app.id` is the registered Calibrate app identity. Do not run `forge register`
  again for this project; registering again creates a new app identity.
- The Forge runtime is `nodejs26.x`, the currently recommended runtime in the Forge
  manifest reference.
- `read:jira-work` supports the read-only Jira enhanced search and custom-field
  discovery calls.
- `storage:app` is required by `@forge/kvs` for persistent role/category
  configuration. No Jira write scope was added.

## Historical retrieval flow

1. `useProductContext()` provides the current issue and project context from the
   Jira issue panel.
2. The user clicks **Load historical issues**.
3. Calibrate calls `GET /rest/api/3/field/search` with `type=custom`, a
   `Story Point` query, and the current project ID. It does not hard-code a
   `customfield_*` ID.
4. Calibrate calls `POST /rest/api/3/search/jql` with a project-scoped query for
   `statusCategory = Done`, ordered by `updated DESC`, with `maxResults=20`.
   It makes a separate read-only search for `statusCategory != Done` to identify
   current work; this does not assume that the project has Scrum sprints.
5. The requested issue fields are `summary`, `issuetype`, `project`, `components`,
   `labels`, `status`, `created`, `updated`, `resolutiondate`, `timetracking`, and
   the discovered Story Points field when there is one unambiguous match.
6. The UI displays issue count, key, summary, status, original estimate, time
   spent, and remaining estimate. Missing values remain `Missing`; they are not
   coerced to zero.

The search is performed as the current Jira user, so Jira Browse Projects and
issue-security permissions still control which issues are returned. A completed
issue is defined here by Jira's `statusCategory = Done`; its resolution date may
still be absent if the Jira workflow did not set one. Time spent is reported from
Jira's timetracking field and is not treated as working-time cycle time.

## Important Jira behavior

The issue panel appears in Jira's new issue view when the user opens the issue's
Apps menu. Atlassian documents that users need permission to edit the issue to see
the configured issue-panel button, and that the module does not work in the old
issue view.

## Development boundaries

Keep the first implementation deliberately small:

1. Register the app and validate the manifest with the Forge CLI.
2. Deploy and install only after choosing a development Jira site.
3. Verify the welcome panel in Jira before adding Jira API access.
4. Add read-only historical issue access before any estimation calculations.
5. Add recommendations as reviewable output; never write an estimate without an
   explicit developer approval action.

No credentials, API tokens, or site-specific secrets should be committed to this
repository. The registered app ID in `manifest.yml` is public app configuration;
Forge CLI credentials are stored outside the project, and `.forge/` is ignored
because it contains local CLI working data.

## Profile configuration boundaries

The admin page stores only role names/descriptions, stable Jira account IDs,
effective dates, and category rules. The resolver checks the calling user's Jira
`ADMINISTER` permission before any write. The issue panel can read configuration
through the resolver, but ordinary users cannot save it. Storage is scoped by
Forge to the app installation, preserving tenant separation.

## Official references

- [Jira issue panel module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/)
- [Forge manifest reference](https://developer.atlassian.com/platform/forge/manifest-reference/)
- [Forge permissions](https://developer.atlassian.com/platform/forge/manifest-reference/permissions/)
- [Forge UI Kit overview](https://developer.atlassian.com/platform/forge/ui-kit/overview/)
- [Forge CLI getting started](https://developer.atlassian.com/platform/forge/getting-started/)
