import React from 'react';
import { invoke, requestJira } from '@forge/bridge';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalTransition,
  PieChart,
  SectionMessage,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { analyzeHistoricalIssues } from '../analysis/calibration-engine';
import {
  analyzeRetrievedHistoricalIssues,
} from './historical-analysis';
import { retrieveHistoricalIssues, retrieveSingleIssue } from './historical-issues';
import { groupIssuesByPeriod, medianRatioForPeriod } from './trend-grouping';
import { summarizeStoryPoints } from './story-points';
import { formatDuration } from './time-tracking';
import { evidenceStrength, projectionEvidenceStatus } from './presentation';
import { buildCurrentIssueCalibrationModel } from './current-issue-calibration';
import { EMPTY_PROFILE_CONFIGURATION } from '../analysis/work-profiles';
import { EMPTY_TEAM_CONFIGURATION } from '../configuration/team-configuration';
import {
  buildStoryPointPieData,
  buildTimeOutcomePieData,
  hasPieChartData,
} from './chart-data';

const initialState = {
  status: 'idle',
  issues: [],
  currentIssues: [],
  currentIssueKey: null,
  currentIssueSummary: null,
  currentIssueData: null,
  analysis: null,
  diagnostic: null,
  warning: null,
  error: null,
  storyPointsField: null,
  isRetrying: false,
  excludedIssueKeys: [],
  profileConfiguration: EMPTY_PROFILE_CONFIGURATION,
  profileConfigurationError: null,
  teamConfiguration: EMPTY_TEAM_CONFIGURATION,
  teamConfigurationError: null,
};

const evidenceStatusText = (status) => {
  switch (status) {
    case 'Verified':
      return 'Verified';
    case 'Estimate':
      return 'Estimate';
    case 'Assumption':
      return 'Assumption';
    case 'Unknown':
    default:
      return 'Unknown';
  }
};

const formatNumber = (value, digits = 2) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Missing';
  }

  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
};

const formatPercentage = (value) => (
  value === null || value === undefined || !Number.isFinite(value)
    ? 'Missing'
    : `${Math.round(value * 100)}%`
);

const formatRatio = (value) => (
  value === null || value === undefined || !Number.isFinite(value)
    ? 'Missing'
    : `${formatNumber(value)}x`
);

const explainMultiplier = (multiplier) => {
  if (multiplier === null || multiplier === undefined || !Number.isFinite(multiplier)) {
    return null;
  }

  const percentDifference = Math.round((multiplier - 1) * 100);

  if (percentDifference > 0) {
    return `Historically, work takes about ${percentDifference}% longer than originally estimated.`;
  }

  if (percentDifference < 0) {
    return `Historically, work takes about ${Math.abs(percentDifference)}% less time than originally estimated.`;
  }

  return 'Historically, work takes about the same time as originally estimated.';
};

const formatCurrentRisk = (risk) => {
  switch (risk) {
    case 'underestimation-risk':
      return 'May take longer than estimated';
    case 'overestimation-risk':
      return 'May take less time than estimated';
    case 'balanced':
      return 'Close to estimate';
    default:
      return 'Unknown';
  }
};

const formatSeconds = (value) => (
  value === null || value === undefined ? 'Missing' : formatDuration(Math.round(value))
);

const evidenceAppearance = (status) => {
  switch (status) {
    case 'Verified':
      return 'success';
    case 'Estimate':
      return 'inprogress';
    case 'Assumption':
      return 'moved';
    case 'Unknown':
    default:
      return 'default';
  }
};

const EvidenceBadge = ({ evidence, status }) => {
  const value = evidenceStatusText(status ?? evidence?.status);

  return (
    <Lozenge appearance={evidenceAppearance(value)} maxWidth={120}>
      {value}
    </Lozenge>
  );
};

const SectionHeading = ({ title, evidence, status }) => (
  <Inline alignBlock="center" space="space.100">
    <Heading size="small">{title}</Heading>
    {(evidence || status) && <EvidenceBadge evidence={evidence} status={status} />}
  </Inline>
);

const ExpandableDetails = ({ label, children }) => {
  const [isOpen, setIsOpen] = React.useState(false);

  return (
    <Box>
      <Button appearance="subtle" onClick={() => setIsOpen((open) => !open)}>
        {isOpen ? `Hide ${label}` : `Show ${label}`}
      </Button>
      {isOpen && <Box>{children}</Box>}
    </Box>
  );
};

const MetricTable = ({ label, rows, headings = ['Metric', 'Value'] }) => (
  <DynamicTable
    label={label}
    isFixedSize
    head={{
      cells: [
        { key: `${label}-metric`, content: headings[0] },
        { key: `${label}-value`, content: headings[1] },
      ],
    }}
    rows={rows.map((row) => ({
      key: row.key,
      cells: [
        { key: `${row.key}-metric`, content: row.metric },
        { key: `${row.key}-value`, content: row.value },
      ],
    }))}
  />
);

const MetricCards = ({ issues, analysis }) => {
  const time = analysis.time;
  const ratio = time.metrics.actualToEstimatedRatio.value;
  const p50 = time.completionEstimates.p50ActualSeconds.value;

  return (
    <Inline space="space.200">
      <Box padding="space.100">
        <Heading size="medium">{issues.length}</Heading>
        <Text>Completed issues</Text>
      </Box>
      <Box padding="space.100">
        <Heading size="medium">{formatRatio(ratio)}</Heading>
        <Text>Typical adjustment</Text>
      </Box>
      <Box padding="space.100">
        <Heading size="medium">{formatSeconds(p50)}</Heading>
        <Text>Typical actual time</Text>
      </Box>
      <Box padding="space.100">
        <Heading size="medium">{formatPercentage(time.dataCompleteness.originalEstimate)}</Heading>
        <Text>Data completeness</Text>
      </Box>
    </Inline>
  );
};

const TimeOutcomePieChart = ({ analysis }) => {
  const data = buildTimeOutcomePieData(analysis?.time?.patterns);

  if (!hasPieChartData(data)) return null;

  return (
    <Box width="calc(50% - 8px)" minWidth="280px">
      <PieChart
        title="Time estimation outcomes"
        data={data}
        colorAccessor="type"
        valueAccessor="value"
        labelAccessor="label"
        showMarkLabels={true}
        height={220}
      />
    </Box>
  );
};

const StoryPointPieChart = ({ analysis }) => {
  const data = buildStoryPointPieData(analysis?.storyPoints?.distribution?.frequencies);

  if (!hasPieChartData(data)) return null;

  return (
    <Box width="calc(50% - 8px)" minWidth="280px">
      <PieChart
        title="Story Point distribution"
        data={data}
        colorAccessor="type"
        valueAccessor="value"
        labelAccessor="label"
        showMarkLabels={true}
        height={220}
      />
    </Box>
  );
};

const distributionText = (distribution) => (
  distribution.length
    ? distribution.map(({ value, count }) => `${value}: ${count}`).join(' · ')
    : 'None'
);

const EvidenceQuality = ({ analysis }) => {
  const timeEvidence = analysis.time.metrics.actualToEstimatedRatio.evidence;
  const storyPointEvidence = analysis.storyPoints.variation.evidence;

  return (
  <Box>
    <Heading size="small">Evidence</Heading>
    <DynamicTable
      label="Evidence quality"
      isFixedSize
      head={{
        cells: [
          { key: 'signal', content: 'Signal' },
          { key: 'status', content: 'Status' },
          { key: 'coverage', content: 'Coverage' },
        ],
      }}
      rows={[
        {
          key: 'time-evidence',
          cells: [
            { key: 'time-signal', content: 'Time calibration' },
            { key: 'time-status', content: <EvidenceBadge evidence={timeEvidence} /> },
            { key: 'time-coverage', content: `n=${timeEvidence.sampleSize} · ${formatPercentage(timeEvidence.dataCompleteness)}` },
          ],
        },
        {
          key: 'story-point-evidence',
          cells: [
            { key: 'story-point-signal', content: 'Story Points' },
            { key: 'story-point-status', content: <EvidenceBadge evidence={storyPointEvidence} /> },
            { key: 'story-point-coverage', content: `n=${storyPointEvidence.sampleSize} · ${formatPercentage(storyPointEvidence.dataCompleteness)}` },
          ],
        },
      ]}
    />
    <ExpandableDetails label="evidence and limitations">
      <Text>Time: {timeEvidence.limitations.join(' ')}</Text>
      <Text>Story Points: {storyPointEvidence.limitations.join(' ')}</Text>
      <Text>Recorded time is Jira time, not verified working-time cycle time.</Text>
      <Text>Story Points are analyzed separately from time.</Text>
    </ExpandableDetails>
  </Box>
  );
};

const observedOutcomeLabel = (outcome) => {
  switch (outcome) {
    case 'underestimated':
      return 'Underestimated';
    case 'overestimated':
      return 'Overestimated';
    case 'accurate':
      return 'Accurate';
    case 'unknown':
    default:
      return 'Unknown';
  }
};

const feedbackRow = (feedback) => {
  const originalEstimate = feedback.time?.originalEstimateSeconds;
  const actualTime = feedback.recordedActualSeconds ?? feedback.time?.actualTimeSeconds;

  return {
    key: feedback.issueKey,
    issue: feedback.issueKey,
    outcome: observedOutcomeLabel(feedback.time?.observedOutcome ?? 'unknown'),
    estimate: formatSeconds(originalEstimate),
    actual: formatSeconds(actualTime),
    evidenceStatus: feedback.time?.observedOutcomeEvidence?.status ?? feedback.evidenceStatus,
  };
};

const IndividualIssueFeedback = ({ feedbacks }) => {
  if (!feedbacks || feedbacks.length === 0) {
    return null;
  }

  return (
    <Box>
      <Heading size="small">Historical outcomes</Heading>
      <Text>Recorded outcomes; no projection.</Text>
      <DynamicTable
        label="Historical issue outcomes"
        isFixedSize
        head={{
          cells: [
            { key: 'issue', content: 'Issue' },
            { key: 'outcome', content: 'Observed outcome' },
            { key: 'estimate', content: 'Original estimate' },
            { key: 'actual', content: 'Actual time' },
            { key: 'evidence', content: 'Evidence' },
          ],
        }}
        rows={feedbacks.map((feedback) => {
          const row = feedbackRow(feedback);
          return {
            key: row.key,
            cells: [
              { key: `${row.key}-issue`, content: row.issue },
              { key: `${row.key}-outcome`, content: row.outcome },
              { key: `${row.key}-estimate`, content: row.estimate },
              { key: `${row.key}-actual`, content: row.actual },
              { key: `${row.key}-evidence`, content: <EvidenceBadge status={row.evidenceStatus} /> },
            ],
          };
        })}
      />
    </Box>
  );
};

const Diagnostics = ({ diagnostic }) => {
  if (!diagnostic) {
    return null;
  }

  return (
    <Box>
      <ExpandableDetails label="retrieval diagnostics">
        <Text>{diagnostic.requestSucceeded ? 'Request succeeded' : 'Request failed'} · {diagnostic.issuesCount} issues · field {diagnostic.storyPointsFieldId ?? 'not identified'}</Text>
        {diagnostic.issueDiagnostics.map((diag) => (
          <Text key={diag.issueKey}>
            {diag.issueKey}: field {diag.fieldExists ? 'present' : 'absent'} · value {diag.rawValue === null ? 'null' : String(diag.rawValue)} · type {diag.valueType} · extracted {diag.extractedValue === null ? 'null' : String(diag.extractedValue)}
          </Text>
        ))}
      </ExpandableDetails>
    </Box>
  );
};

const HistoricalTrends = ({ issues, analysis }) => {
  const { periods, excludedCount } = groupIssuesByPeriod(issues);
  const time = analysis.time;

  return (
    <Box>
      <Heading size="small">Historical trends</Heading>
      {periods.length === 0 && (
        <>
          <Text>No issues with valid completion dates available for trend analysis.</Text>
          {excludedCount > 0 && (
            <Text>{excludedCount} issue(s) excluded due to missing or invalid completion date.</Text>
          )}
        </>
      )}
      {periods.length > 0 && (
        <>
          <Text>
            {periods.length} month{periods.length !== 1 ? 's' : ''} with completed issues.
          </Text>
          {excludedCount > 0 && (
            <Text>{excludedCount} issue(s) excluded from trends due to missing or invalid completion date.</Text>
          )}
          <DynamicTable
            label="Monthly calibration trend"
            head={{
              cells: [
                { key: 'month', content: 'Month' },
                { key: 'issues', content: 'Issues' },
                { key: 'ratio', content: 'Median actual-to-estimated multiplier' },
              ],
            }}
            rows={periods.map(([month, periodIssues], idx) => {
              const medianRatio = medianRatioForPeriod(periodIssues);
              return {
                key: `trend-${idx}`,
                cells: [
                  { key: `t-month-${idx}`, content: month },
                  { key: `t-issues-${idx}`, content: periodIssues.length },
                  { key: `t-ratio-${idx}`, content: medianRatio !== null ? `${medianRatio.toFixed(2)}x` : 'Insufficient' },
                ],
              };
            })}
          />
          <Text>
            Trend analysis groups issues by month using the Jira resolution date
            (actual completion date). Issues without a valid resolution date are
            excluded. Trend analysis is descriptive only; a single snapshot does
            not establish direction. Story Points are analyzed separately and
            never converted into time.
          </Text>
        </>
      )}
    </Box>
  );
};

const CurrentIssueCalibration = ({ currentIssueKey, currentIssueSummary, model, excludedIssueKeys, onToggleExclusion }) => {
  if (!currentIssueKey) {
    return null;
  }

  const {
    ratioClaim,
    estimateSeconds,
    storyPointsValue,
  } = model;
  const hasHistoricalRatio = ratioClaim?.value !== null && ratioClaim?.value !== undefined;
  const projectedSeconds = hasHistoricalRatio && estimateSeconds !== null && estimateSeconds > 0
    ? estimateSeconds * ratioClaim.value
    : null;
  const supportingCount = ratioClaim?.evidence?.sampleSize ?? 0;

  return (
    <Box>
      <Heading size="small">Current issue calibration</Heading>
      <DynamicTable
        label="Current issue"
        head={{
          cells: [
            { key: 'field', content: 'Field' },
            { key: 'value', content: 'Value' },
          ],
        }}
        rows={[
          {
            key: 'ci-key',
            cells: [
              { key: 'ci-key-field', content: 'Issue key' },
              { key: 'ci-key-val', content: currentIssueKey },
            ],
          },
          {
            key: 'ci-estimate',
            cells: [
              { key: 'ci-estimate-field', content: 'Original estimate' },
              { key: 'ci-estimate-val', content: formatSeconds(estimateSeconds) },
            ],
          },
          {
            key: 'ci-points',
            cells: [
              { key: 'ci-points-field', content: 'Story Points' },
              { key: 'ci-points-val', content: storyPointsValue !== null ? String(storyPointsValue) : 'Missing' },
            ],
          },
          {
            key: 'ci-projected',
            cells: [
              { key: 'ci-projected-field', content: 'Expected actual time' },
              { key: 'ci-projected-val', content: projectedSeconds !== null ? formatSeconds(projectedSeconds) : 'Missing' },
            ],
          },
          {
            key: 'ci-supporting',
            cells: [
              { key: 'ci-supporting-field', content: 'Supporting issues' },
              { key: 'ci-supporting-val', content: String(supportingCount) },
            ],
          },
        ]}
      />
      {projectedSeconds !== null ? (
        <Box padding="space.100">
          <Text>
            {explainMultiplier(ratioClaim.value)}
          </Text>
          <Text>
            Story Points are analyzed separately and are not converted into time.
            Requires developer approval before any action. Historical patterns do not guarantee
            the outcome for a new issue.
          </Text>
        </Box>
      ) : (
        <SectionMessage title="Insufficient evidence for expected actual time" appearance="warning">
          <Text>
            Cannot project expected actual time for this issue. {hasHistoricalRatio
              ? 'The issue has no valid original estimate.'
              : 'Historical calibration lacks sufficient data (needs at least 3 qualifying completed issues).'}
          </Text>
        </SectionMessage>
      )}
    </Box>
  );
};

const ComparableIssues = ({ comparableMatches, excludedIssueKeys, onToggleExclusion }) => {
  if (!comparableMatches) {
    return null;
  }

  const { matches } = comparableMatches;
  const excludedSet = new Set(excludedIssueKeys);
  const includedMatches = matches.filter((m) => !excludedSet.has(m.issueKey));
  const excludedCount = matches.length - includedMatches.length;
  const includedSufficient = includedMatches.length >= 3;

  return (
    <Box>
      <Heading size="small">Similar completed work</Heading>
      <Text>
        {matches.length} matched · {includedMatches.length} included · {excludedCount} excluded
      </Text>
      {includedSufficient ? (
        <Text>Sample size is sufficient for an estimate based on similar completed work.</Text>
      ) : (
        <SectionMessage title="Insufficient comparable-issue evidence" appearance="warning">
          <Text>
            Only {includedMatches.length} issue(s) included after exclusions.
            At least three matched issues are required for an estimate based on similar completed work.
          </Text>
        </SectionMessage>
      )}
      {matches.length > 0 && (
        <DynamicTable
          label="Comparable issues"
          isFixedSize
          head={{
            cells: [
              { key: 'issue', content: 'Issue' },
              { key: 'type', content: 'Issue type' },
              { key: 'estimate', content: 'Original estimate' },
              { key: 'actual', content: 'Actual time' },
              { key: 'ratio', content: 'Actual time vs estimated time' },
              { key: 'score', content: 'Similarity score' },
              { key: 'reasons', content: 'Selection reasons' },
              { key: 'action', content: 'Action' },
            ],
          }}
          rows={matches.map((match) => {
            const isExcluded = excludedSet.has(match.issueKey);
            return {
              key: match.issueKey,
              cells: [
                { key: `ci-${match.issueKey}-issue`, content: match.issueKey },
                { key: `ci-${match.issueKey}-type`, content: match.issueType ?? 'Missing' },
                { key: `ci-${match.issueKey}-estimate`, content: formatSeconds(match.originalEstimateSeconds) },
                { key: `ci-${match.issueKey}-actual`, content: formatSeconds(match.timeSpentSeconds) },
                { key: `ci-${match.issueKey}-ratio`, content: match.actualToEstimatedRatio !== null ? formatRatio(match.actualToEstimatedRatio) : 'Missing' },
                { key: `ci-${match.issueKey}-score`, content: match.score },
                { key: `ci-${match.issueKey}-reasons`, content: match.matchReasons.join(', ') || 'None' },
                { key: `ci-${match.issueKey}-action`, content: (
                  <Button
                    appearance="subtle"
                    onClick={() => onToggleExclusion(match.issueKey)}
                  >
                    {isExcluded ? 'Restore' : 'Exclude'}
                  </Button>
                )},
              ],
            };
          })}
        />
      )}
      {matches.length === 0 && (
        <Text>No comparable historical issues found.</Text>
      )}
      {matches.length > 0 && (
        <Text>
          Shared attributes do not guarantee identical work or outcomes. Story Points are
          analyzed separately and never converted into time.
        </Text>
      )}
    </Box>
  );
};

const ComparableEstimate = ({ comparableEstimate }) => {
  if (!comparableEstimate) {
    return null;
  }

  const { sampleSize, medianRatio, estimatedActualSeconds, evidence, limitations } = comparableEstimate;

  return (
    <Box>
      <Heading size="small">Estimate from similar completed work</Heading>
      <DynamicTable
        label="Estimate based on similar completed work"
        head={{
          cells: [
            { key: 'field', content: 'Field' },
            { key: 'value', content: 'Value' },
          ],
        }}
        rows={[
          {
            key: 'ce-sample',
            cells: [
              { key: 'ce-sample-field', content: 'Matched issues' },
              { key: 'ce-sample-val', content: String(sampleSize) },
            ],
          },
          {
            key: 'ce-ratio',
            cells: [
              { key: 'ce-ratio-field', content: 'Typical actual-to-estimated multiplier' },
              { key: 'ce-ratio-val', content: medianRatio !== null ? formatRatio(medianRatio) : 'Missing' },
            ],
          },
          {
            key: 'ce-ratio-explanation',
            cells: [
              { key: 'ce-ratio-explanation-field', content: 'What this means' },
              { key: 'ce-ratio-explanation-val', content: explainMultiplier(medianRatio) ?? 'Missing' },
            ],
          },
          {
            key: 'ce-estimate',
            cells: [
              { key: 'ce-estimate-field', content: 'Expected actual time' },
              { key: 'ce-estimate-val', content: estimatedActualSeconds !== null ? formatSeconds(estimatedActualSeconds) : 'Missing' },
            ],
          },
          {
            key: 'ce-evidence',
            cells: [
              { key: 'ce-evidence-field', content: 'Evidence' },
              { key: 'ce-evidence-val', content: <EvidenceBadge evidence={evidence} status={projectionEvidenceStatus(evidence, estimatedActualSeconds !== null)} /> },
            ],
          },
        ]}
      />
      <Text>
        This estimate is calculated using the historical outcomes of similar completed Jira
        issues that share attributes with the current issue.
      </Text>
      {limitations.length > 0 && (
        <Text>
          {limitations.join(' ')}
        </Text>
      )}
    </Box>
  );
};

const SupportingDetails = ({ analysis, riskReport }) => {
  const timeKeys = analysis.time.metrics.actualToEstimatedRatio.evidence.supportingIssueKeys;
  const storyPointKeys = analysis.storyPoints.variation.evidence.supportingIssueKeys;
  const similarPatterns = analysis.storyPoints.similarWorkPatterns;
  const hasSimilarWork = similarPatterns.patterns.length > 0 || similarPatterns.insufficientGroups.length > 0;
  const affectedIssueKeys = riskReport?.risks
    ?.filter((risk) => risk.risk !== 'unknown')
    .map((risk) => risk.issueKey)
    .filter(Boolean) ?? [];

  return (
    <ExpandableDetails label="supporting issues and similar work">
      <Text>Time: {timeKeys.length ? timeKeys.join(', ') : 'None'}</Text>
      <Text>Story Points: {storyPointKeys.length ? storyPointKeys.join(', ') : 'None'}</Text>
      {riskReport && <Text>Current work risk: {affectedIssueKeys.length ? affectedIssueKeys.join(', ') : 'None'}</Text>}
      {hasSimilarWork && similarPatterns.patterns.map((pattern) => (
        <Text key={`similar-${pattern.group}`}>
          {pattern.group}: {distributionText(pattern.distribution)}
        </Text>
      ))}
      {hasSimilarWork && similarPatterns.insufficientGroups.map((pattern) => (
        <Text key={`insufficient-${pattern.group}`}>
          {pattern.group}: insufficient ({pattern.sampleSize})
        </Text>
      ))}
    </ExpandableDetails>
  );
};

const OnboardingPanel = () => (
  <Box>
    <Text>Uses completed Jira issues to calibrate estimates. No Jira values are changed.</Text>
  </Box>
);

const individualSufficiencyText = (sufficiency) => {
  switch (sufficiency) {
    case 'sufficient':
      return 'Sufficient';
    case 'preliminary':
      return 'Preliminary';
    default:
      return 'Insufficient';
  }
};

const individualAssigneeText = (assignee) => (
  assignee?.displayName || assignee?.accountId || 'Unassigned'
);

const IndividualCalibration = ({ calibration }) => {
  if (!calibration || calibration.status === 'empty') {
    return <Text>No completed issues are available for individual calibration.</Text>;
  }

  return (
    <Stack space="space.100">
      <Text>
        Attribution uses the issue&apos;s current Jira assignee. It does not identify who performed the work
        and is not a performance score or ranking.
      </Text>
      <DynamicTable
        label="Individual time calibration"
        isFixedSize
        head={{
          cells: [
            { key: 'individual-assignee', content: 'Assignee' },
            { key: 'individual-valid', content: 'Valid records' },
            { key: 'individual-ratio', content: 'Median ratio' },
            { key: 'individual-evidence', content: 'Evidence' },
            { key: 'individual-supporting', content: 'Supporting issues' },
            { key: 'individual-excluded', content: 'Excluded' },
          ],
        }}
        rows={calibration.assignees.map((group, index) => ({
          key: group.assignee?.accountId ?? `unassigned-${index}`,
          cells: [
            {
              key: `${index}-assignee`,
              content: individualAssigneeText(group.assignee),
            },
            {
              key: `${index}-valid`,
              content: `${group.validSampleCount} · ${individualSufficiencyText(group.sufficiency)}`,
            },
            {
              key: `${index}-ratio`,
              content: formatRatio(group.medianRatio),
            },
            {
              key: `${index}-evidence`,
              content: <EvidenceBadge evidence={group.evidence} />,
            },
            {
              key: `${index}-supporting`,
              content: group.supportingIssueKeys.length
                ? group.supportingIssueKeys.join(', ')
                : 'None',
            },
            {
              key: `${index}-excluded`,
              content: group.excludedRecords.length
                ? group.excludedRecords
                  .map((record) => `${record.issueKey}: ${record.reasons.join(', ')}`)
                  .join('; ')
                : 'None',
            },
          ],
        }))}
      />
    </Stack>
  );
};

const RoleCalibration = ({ calibration }) => {
  if (!calibration || calibration.status === 'empty' || calibration.profiles.length === 0) {
    return null;
  }

  return (
    <Stack space="space.100">
      <Text>Role evidence uses configured Jira account IDs, effective dates and one work category at a time. It is not a performance score.</Text>
      <DynamicTable
        label="Role calibration"
        isFixedSize
        head={{
          cells: [
            { key: 'role', content: 'Role' },
            { key: 'category', content: 'Work category' },
            { key: 'eligible', content: 'Eligible issues' },
            { key: 'valid', content: 'Valid records' },
            { key: 'ratio', content: 'Median ratio' },
            { key: 'evidence', content: 'Evidence' },
            { key: 'supporting', content: 'Supporting issues' },
            { key: 'excluded', content: 'Excluded' },
          ],
        }}
        rows={calibration.profiles.map((profile, index) => ({
          key: `${profile.role.id}-${profile.category.id}`,
          cells: [
            { key: `${index}-role`, content: profile.role.name },
            { key: `${index}-category`, content: profile.category.name },
            { key: `${index}-eligible`, content: profile.eligibleIssueCount },
            { key: `${index}-valid`, content: `${profile.validSampleCount} · ${individualSufficiencyText(profile.sufficiency)}` },
            { key: `${index}-ratio`, content: formatRatio(profile.medianRatio) },
            { key: `${index}-evidence`, content: <EvidenceBadge evidence={profile.evidence} /> },
            { key: `${index}-supporting`, content: profile.supportingIssueKeys.length ? profile.supportingIssueKeys.join(', ') : 'None' },
            {
              key: `${index}-excluded`,
              content: profile.excludedRecords.length
                ? profile.excludedRecords.map((record) => `${record.issueKey}: ${record.reasons.join(', ')}`).join('; ')
                : 'None',
            },
          ],
        }))}
      />
    </Stack>
  );
};

const teamSufficiencyText = (sufficiency) => {
  switch (sufficiency) {
    case 'sufficient':
      return 'Sufficient';
    case 'preliminary':
      return 'Preliminary';
    default:
      return 'Insufficient';
  }
};

const TeamCalibration = ({ calibration }) => {
  if (!calibration || calibration.status === 'empty' || calibration.profiles.length === 0) {
    return null;
  }

  return (
    <Stack space="space.100">
      <Text>Team evidence uses explicit team membership and project configuration. Results are not employee rankings.</Text>
      <DynamicTable
        label="Team calibration"
        isFixedSize
        head={{
          cells: [
            { key: 'team', content: 'Team' },
            { key: 'projects', content: 'Projects' },
            { key: 'members', content: 'Members' },
            { key: 'eligible', content: 'Eligible issues' },
            { key: 'valid', content: 'Valid records' },
            { key: 'ratio', content: 'Median ratio' },
            { key: 'evidence', content: 'Evidence' },
            { key: 'supporting', content: 'Supporting issues' },
            { key: 'retrieval', content: 'Retrieval' },
          ],
        }}
        rows={calibration.profiles.map((profile, index) => ({
          key: profile.team.id,
          cells: [
            { key: `${index}-team`, content: profile.team.name },
            { key: `${index}-projects`, content: profile.configuredProjects.length },
            { key: `${index}-members`, content: profile.configuredMembers.length },
            { key: `${index}-eligible`, content: profile.eligibleIssueCount },
            { key: `${index}-valid`, content: `${profile.validSampleCount} · ${teamSufficiencyText(profile.sufficiency)}` },
            { key: `${index}-ratio`, content: formatRatio(profile.medianRatio) },
            { key: `${index}-evidence`, content: <EvidenceBadge evidence={profile.evidence} /> },
            { key: `${index}-supporting`, content: profile.supportingIssueKeys.length ? profile.supportingIssueKeys.join(', ') : 'None' },
            { key: `${index}-retrieval`, content: profile.truncated ? 'Truncated' : 'Complete' },
          ],
        }))}
      />
      {calibration.profiles.length > 0 && (
        <ExpandableDetails label="team project breakdown">
          {calibration.profiles.map((profile) => (
            <Box key={profile.team.id}>
              <Heading size="small">{profile.team.name}</Heading>
              {profile.projectBreakdown.length > 0 ? (
                <DynamicTable
                  label={`Project breakdown for ${profile.team.name}`}
                  isFixedSize
                  head={{
                    cells: [
                      { key: 'project', content: 'Project' },
                      { key: 'issues', content: 'Issues' },
                      { key: 'valid', content: 'Valid records' },
                      { key: 'supporting', content: 'Supporting issues' },
                    ],
                  }}
                  rows={profile.projectBreakdown.map((project, pIdx) => ({
                    key: `proj-${index}-${pIdx}`,
                    cells: [
                      { key: `p-${index}-${pIdx}-name`, content: `${project.name} (${project.key})` },
                      { key: `p-${index}-${pIdx}-issues`, content: project.issueCount },
                      { key: `p-${index}-${pIdx}-valid`, content: project.validCount },
                      { key: `p-${index}-${pIdx}-supporting`, content: project.supportingIssueKeys.join(', ') || 'None' },
                    ],
                  }))}
                />
              ) : (
                <Text>No project breakdown available.</Text>
              )}
              <Text>{profile.retrievalCompleteness}</Text>
              {profile.limitations.length > 0 && (
                <Text>{profile.limitations.join(' ')}</Text>
              )}
            </Box>
          ))}
        </ExpandableDetails>
      )}
    </Stack>
  );
};


const teamStageText = (teamCalibration, individualCalibration, issuesCount) => {
  if (!teamCalibration || teamCalibration.status === 'empty' || teamCalibration.profiles.length === 0) {
    return { stage: 'A', label: 'New team', description: 'No teams configured yet. Set up a team in Work Profiles to start calibration.' };
  }

  const profile = teamCalibration.profiles[0];
  const validCount = profile.validSampleCount ?? 0;

  if (validCount < 3) {
    return {
      stage: 'B',
      label: 'Building history',
      description: `Only ${validCount} valid record(s) available. At least 3 are needed for a reliable team calibration.`,
    };
  }

  return {
    stage: 'C',
    label: 'Established team',
    description: `Team calibration is established with ${validCount} valid record(s) across ${profile.configuredProjects.length} project(s).`,
  };
};

const TeamInsights = ({ analysis, teamConfiguration }) => {
  const teamCalibration = analysis?.teamCalibration;
  const individualCalibration = analysis?.individualTimeCalibration;
  const roleCalibration = analysis?.roleCalibration;
  const issues = analysis?.time?.sampleSize ?? 0;
  const stage = teamStageText(teamCalibration, individualCalibration, issues);

  return (
    <Stack space="space.200">
      <Heading size="small">Team insights</Heading>
      <Inline alignBlock="center" space="space.100">
        <Heading size="small">{stage.stage}. {stage.label}</Heading>
        <Lozenge appearance="inprogress" maxWidth={120}>{stage.stage}</Lozenge>
      </Inline>
      <Text>{stage.description}</Text>

      <ExpandableDetails label="team calibration details">
        {teamCalibration?.status === 'empty' || teamCalibration?.profiles?.length === 0 ? (
          <Text>No teams configured. Create a team in Work Profiles to view team calibration insights.</Text>
        ) : (
          <TeamCalibration calibration={teamCalibration} />
        )}
      </ExpandableDetails>

      <ExpandableDetails label="calibration trends over time">
        <HistoricalTrends issues={analysis?.time?.perIssue ?? []} analysis={analysis} />
      </ExpandableDetails>

      {roleCalibration?.profiles?.length > 0 && (
        <ExpandableDetails label="role comparison">
          <RoleCalibration calibration={roleCalibration} />
          <Text>Role evidence uses configured Jira account IDs and work categories. It is not a performance score.</Text>
        </ExpandableDetails>
      )}

      {individualCalibration?.assignees?.length > 0 && (
        <ExpandableDetails label="individual comparison">
          <IndividualCalibration calibration={individualCalibration} />
          <Text>Individual attribution uses the issue's current Jira assignee. It is not a performance score or ranking.</Text>
        </ExpandableDetails>
      )}
    </Stack>
  );
};

const IndividualInsights = ({ analysis, currentIssueKey }) => {
  const individualCalibration = analysis?.individualTimeCalibration;
  const teamCalibration = analysis?.teamCalibration;
  const roleCalibration = analysis?.roleCalibration;

  if (!individualCalibration || individualCalibration.status === 'empty') {
    return (
      <Stack space="space.200">
        <Heading size="small">Individual insights</Heading>
        <Text>No individual calibration data available. Complete at least one issue with valid time tracking to see insights.</Text>
      </Stack>
    );
  }

  const currentAssignee = individualCalibration.assignees.find(
    (a) => a.assignee?.accountId === currentIssueKey
  ) || individualCalibration.assignees[0];

  return (
    <Stack space="space.200">
      <Heading size="small">Individual insights</Heading>
      <Text>Individual insights use the issue's current Jira assignee for attribution. This is not a performance score or ranking.</Text>

      {currentAssignee && (
        <Box padding="space.100" backgroundColor="color.background.neutral" borderRadius="radius.medium" padding="space.200">
          <Inline alignBlock="center" space="space.100">
            <Heading size="small">{currentAssignee.assignee?.displayName || currentAssignee.assignee?.accountId || 'Unassigned'}</Heading>
            <Lozenge appearance={individualSufficiencyText(currentAssignee.sufficiency) === 'sufficient' ? 'success' : 'inprogress'} maxWidth={120}>
              {individualSufficiencyText(currentAssignee.sufficiency)}
            </Lozenge>
          </Inline>
          <DynamicTable
            label="Individual calibration"
            isFixedSize
            head={{
              cells: [
                { key: 'field', content: 'Field' },
                { key: 'value', content: 'Value' },
              ],
            }}
            rows={[
              {
                key: 'ind-sample',
                cells: [
                  { key: 'ind-sample-field', content: 'Historical sample count' },
                  { key: 'ind-sample-val', content: String(currentAssignee.validSampleCount) },
                ],
              },
              {
                key: 'ind-ratio',
                cells: [
                  { key: 'ind-ratio-field', content: 'Median ratio' },
                  { key: 'ind-ratio-val', content: formatRatio(currentAssignee.medianRatio) },
                ],
              },
              {
                key: 'ind-evidence',
                cells: [
                  { key: 'ind-evidence-field', content: 'Evidence status' },
                  { key: 'ind-evidence-val', content: <EvidenceBadge evidence={currentAssignee.evidence} /> },
                ],
              },
              {
                key: 'ind-supporting',
                cells: [
                  { key: 'ind-supporting-field', content: 'Supporting issues' },
                  { key: 'ind-supporting-val', content: currentAssignee.supportingIssueKeys.length ? currentAssignee.supportingIssueKeys.join(', ') : 'None' },
                ],
              },
            ]}
          />
        </Box>
      )}

      <ExpandableDetails label="role comparison">
        {roleCalibration?.profiles?.length > 0 ? (
          <RoleCalibration calibration={roleCalibration} />
        ) : (
          <Text>No role calibration data available.</Text>
        )}
      </ExpandableDetails>

      <ExpandableDetails label="team comparison">
        {teamCalibration?.profiles?.length > 0 ? (
          <TeamCalibration calibration={teamCalibration} />
        ) : (
          <Text>No team calibration data available.</Text>
        )}
      </ExpandableDetails>

      <ExpandableDetails label="supporting historical issues">
        {currentAssignee?.supportingIssueKeys?.length > 0 ? (
          <Text>Supporting issues: {currentAssignee.supportingIssueKeys.join(', ')}</Text>
        ) : (
          <Text>No supporting issues available.</Text>
        )}
      </ExpandableDetails>

      <ExpandableDetails label="evidence and limitations">
        {currentAssignee?.evidence?.limitations?.length > 0 ? (
          <Text>{currentAssignee.evidence.limitations.join(' ')}</Text>
        ) : (
          <Text>No evidence limitations recorded.</Text>
        )}
      </ExpandableDetails>
    </Stack>
  );
};

const OnboardingStage = ({ stage, teamCalibration, teamConfiguration }) => {
  if (stage === 'A') {
    return (
      <Stack space="space.100">
        <Heading size="small">New team onboarding</Heading>
        <Text>Welcome to Calibrate! To get started with team calibration:</Text>
        <Inline space="space.100">
          <Button appearance="primary">Configure team in Work Profiles</Button>
        </Inline>
        <Text>
          1. Create a team with a name and description. 2. Add team members using their Jira account IDs. 3. Associate Jira projects with the team. Historical calibration is unavailable until valid completed work exists for the team.
        </Text>
      </Stack>
    );
  }

  if (stage === 'B') {
    return (
      <Stack space="space.100">
        <Heading size="small">Building history</Heading>
        <Text>Your team is building calibration history:</Text>
        <Text>Collect at least 3 valid completed issues with time tracking to establish a reliable team calibration.</Text>
        <Text>Issues missing estimates or actual time are excluded from calibration.</Text>
      </Stack>
    );
  }

  if (stage === 'C') {
    return (
      <Stack space="space.100">
        <Heading size="small">Established team</Heading>
        <Text>Your team calibration is established. You can now view:</Text>
        <Inline space="space.100">
          <Button appearance="primary">View team insights</Button>
        </Inline>
        <Text>Team, role, and individual insights are available with evidence quality indicators.</Text>
      </Stack>
    );
  }

  return null;
};

const Onboarding = ({ analysis, teamConfiguration }) => {
  const teamCalibration = analysis?.teamCalibration;
  const stage = teamStageText(teamCalibration, analysis?.individualTimeCalibration, analysis?.time?.sampleSize ?? 0);

  return (
    <ExpandableDetails label="team onboarding">
      <OnboardingStage stage={stage.stage} teamCalibration={teamCalibration} teamConfiguration={teamConfiguration} />
    </ExpandableDetails>
  );
};



const RetryButton = ({ onRetry, isRetrying, label }) => (
  <LoadingButton
    appearance="primary"
    isLoading={isRetrying}
    onClick={onRetry}
  >
    {label}
  </LoadingButton>
);

const compactProjection = (model) => {
  const comparableValue = model?.comparableEstimate?.estimatedActualSeconds;
  const comparableEvidence = model?.comparableEstimate?.evidence;
  if (comparableValue !== null && comparableValue !== undefined && comparableEvidence?.status === 'Estimate') {
    return {
      value: comparableValue,
      ratio: model.comparableEstimate.medianRatio,
      source: 'Similar completed work',
      sampleSize: comparableEvidence.sampleSize,
      evidence: comparableEvidence,
    };
  }

  const portfolioValue = model?.portfolioEstimate?.expectedActualSeconds?.value;
  const portfolioEvidence = model?.portfolioEstimate?.historicalMedianRatio?.evidence;
  if (portfolioValue !== null && portfolioValue !== undefined && portfolioEvidence) {
    return {
      value: portfolioValue,
      ratio: model.portfolioEstimate.historicalMedianRatio.value,
      source: 'Other completed work',
      sampleSize: portfolioEvidence.sampleSize,
      evidence: portfolioEvidence,
    };
  }

  return null;
};

const DataStatusBadge = ({ verified }) => (
  <Lozenge appearance={verified ? 'success' : 'default'} maxWidth={140}>
    {verified ? 'Verified data' : 'Data not checked'}
  </Lozenge>
);

const CompactMetric = ({ label, value }) => (
  <Box
    width="calc(50% - 4px)"
    minWidth="120px"
    backgroundColor="color.background.neutral"
    borderColor="color.border"
    borderStyle="solid"
    borderWidth="border.width"
    borderRadius="radius.small"
    padding="space.100"
  >
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading size="small">{value}</Heading>
    </Stack>
  </Box>
);

const CompactSummary = ({ state, model, projectKey, onOpenFullAnalysis }) => {
  const projection = compactProjection(model);
  const evidenceStatus = projectionEvidenceStatus(projection?.evidence, Boolean(projection));
  const supportingIssues = projection?.sampleSize ?? 0;
  const dataVerified = state.status === 'success'
    && Boolean(state.analysis)
    && state.diagnostic?.requestSucceeded === true;
  const evidenceSource = projection?.source === 'Similar completed work'
    ? `Based on ${supportingIssues} similar completed issue${supportingIssues === 1 ? '' : 's'}.`
    : `Based on ${supportingIssues} completed historical issue${supportingIssues === 1 ? '' : 's'}.`;
  const interpretation = projection?.ratio !== null && projection?.ratio !== undefined
    ? explainMultiplier(projection.ratio)
    : 'More completed issues with valid estimates are needed for a reliable adjustment.';

  return (
    <Stack space="space.200">
      <Text>{state.currentIssueKey ?? 'Current issue unavailable'} · {projectKey ?? 'Project unavailable'}</Text>

      <Box
        backgroundColor="color.background.neutral"
        borderColor="color.border"
        borderStyle="solid"
        borderWidth="border.width"
        borderRadius="radius.medium"
        padding="space.200"
      >
        <Stack space="space.100">
          <Inline alignBlock="center" space="space.100" shouldWrap>
            <Text>Expected actual time</Text>
            <EvidenceBadge status={projection ? 'Estimate' : 'Unknown'} />
          </Inline>
          <Heading size="medium">{projection ? formatSeconds(projection.value) : 'Missing'}</Heading>
          <Text>Original estimate: {formatSeconds(model.estimateSeconds)}</Text>
          <Text>{interpretation}</Text>
        </Stack>
      </Box>

      <Inline space="space.100" shouldWrap>
        <CompactMetric label="Original estimate" value={formatSeconds(model.estimateSeconds)} />
        <CompactMetric label="Story Points" value={model.storyPointsValue !== null ? String(model.storyPointsValue) : 'Missing'} />
        <CompactMetric label="Completed history" value={state.issues.length} />
        <CompactMetric label="Similar completed" value={model.comparableMatches?.matches?.length ?? 0} />
      </Inline>

      <Box padding="space.100">
        <Inline alignBlock="center" space="space.100" shouldWrap>
          <Text>Evidence strength: {evidenceStrength(supportingIssues)}</Text>
          <Text>·</Text>
          <Text>{evidenceSource}</Text>
        </Inline>
        <Inline alignBlock="center" space="space.100" shouldWrap>
          <Text>Historical data</Text>
          <DataStatusBadge verified={dataVerified} />
          <Text>Result</Text>
          <EvidenceBadge status={evidenceStatus} />
        </Inline>
        <Text>{projection ? projection.source : 'Insufficient history for an estimate.'}</Text>
      </Box>

      <Button appearance="primary" onClick={onOpenFullAnalysis}>Open full analysis</Button>
    </Stack>
  );
};

const CalibrateHeader = ({ state }) => {
  const dataVerified = state.status === 'success'
    && Boolean(state.analysis)
    && state.diagnostic?.requestSucceeded === true;

  return (
    <Inline alignBlock="center" space="space.100">
      <Box
        backgroundColor="color.background.accent.blue.subtlest"
        borderRadius="radius.small"
        padding="space.100"
        width="32px"
      >
        <Heading size="small">C</Heading>
      </Box>
      <Stack space="space.050">
        <Heading size="small">Calibrate</Heading>
        <Text>Estimation intelligence</Text>
      </Stack>
      <DataStatusBadge verified={dataVerified} />
    </Inline>
  );
};

const FullAnalysisContent = ({ state, model, onToggleExclusion }) => {
  const analysis = state.analysis;
  const complete = analysis.time.status === 'verified' && analysis.storyPoints.status === 'verified';
  const riskReport = analysis.currentWorkRisk;
  const hasRiskData = riskReport && riskReport.issueCount > 0;

  return (
    <Stack>
      <SectionMessage
        title={complete ? 'Calibration analysis complete' : 'Calibration analysis has partial evidence'}
        appearance={complete ? 'confirmation' : 'warning'}
      >
        <Text>
          {complete
            ? 'Historical metrics meet the minimum sample threshold.'
            : 'Some metrics need more history.'}
        </Text>
      </SectionMessage>

      <MetricCards issues={state.issues} analysis={analysis} />

      <Inline space="space.200" shouldWrap>
        <TimeOutcomePieChart analysis={analysis} />
        <StoryPointPieChart analysis={analysis} />
      </Inline>

      <CurrentIssueCalibration
        currentIssueKey={state.currentIssueKey}
        currentIssueSummary={state.currentIssueSummary}
        model={model}
        excludedIssueKeys={state.excludedIssueKeys}
        onToggleExclusion={onToggleExclusion}
      />

      <ExpandableDetails label="individual calibration">
        <IndividualCalibration calibration={analysis.individualTimeCalibration} />
      </ExpandableDetails>

      {analysis.roleCalibration?.profiles?.length > 0 && (
        <ExpandableDetails label="role calibration">
          <RoleCalibration calibration={analysis.roleCalibration} />
        </ExpandableDetails>
      )}

      {analysis.teamCalibration?.profiles?.length > 0 && (
        <ExpandableDetails label="team calibration">
          <TeamCalibration calibration={analysis.teamCalibration} />
        </ExpandableDetails>
      )}

      {hasRiskData && (
        <Box>
          <Heading size="small">Current work risk</Heading>
          <DynamicTable
            label="Current work risk"
            isFixedSize
            head={{
              cells: [
                { key: 'issue', content: 'Issue' },
                { key: 'estimate', content: 'Original estimate' },
                { key: 'projection', content: 'Projected actual time' },
                { key: 'risk', content: 'Risk' },
              ],
            }}
            rows={riskReport.risks.map((risk) => ({
              key: risk.issueKey,
              cells: [
                { key: `${risk.issueKey}-issue`, content: risk.issueKey },
                { key: `${risk.issueKey}-estimate`, content: formatSeconds(risk.originalEstimateSeconds) },
                { key: `${risk.issueKey}-projection`, content: formatSeconds(risk.projectedExpectedActualSeconds) },
                { key: `${risk.issueKey}-risk`, content: formatCurrentRisk(risk.risk) },
              ],
            }))}
          />
        </Box>
      )}

      <ExpandableDetails label="historical trends">
        <HistoricalTrends issues={state.issues} analysis={analysis} />
      </ExpandableDetails>

      <ExpandableDetails label="similar completed work">
        <ComparableIssues
          comparableMatches={model.comparableMatches}
          excludedIssueKeys={state.excludedIssueKeys}
          onToggleExclusion={onToggleExclusion}
        />
        <ComparableEstimate comparableEstimate={model.comparableEstimate} />
      </ExpandableDetails>

      <ExpandableDetails label="supporting issues">
        <SupportingDetails analysis={analysis} riskReport={riskReport} />
      </ExpandableDetails>

      <ExpandableDetails label="historical outcomes">
        <IndividualIssueFeedback feedbacks={analysis.individualIssueFeedback} />
      </ExpandableDetails>

      <ExpandableDetails label="evidence and limitations">
        <EvidenceQuality analysis={analysis} />
      </ExpandableDetails>


      <Onboarding analysis={analysis} teamConfiguration={state.teamConfiguration} />

      {analysis.teamCalibration?.profiles?.length > 0 && (
        <ExpandableDetails label="team insights">
          <TeamInsights analysis={analysis} teamConfiguration={state.teamConfiguration} />
        </ExpandableDetails>
      )}

      {state.currentIssueKey && (
        <ExpandableDetails label="individual insights">
          <IndividualInsights analysis={analysis} currentIssueKey={state.currentIssueKey} />
        </ExpandableDetails>
      )}
      <Diagnostics diagnostic={state.diagnostic} />
    </Stack>
  );
};

const Results = ({ state, projectKey, onToggleExclusion }) => {
  const [isFullAnalysisOpen, setIsFullAnalysisOpen] = React.useState(false);
  const model = buildCurrentIssueCalibrationModel({
    currentIssueKey: state.currentIssueKey,
    currentIssueData: state.currentIssueData,
    issues: state.issues,
    excludedIssueKeys: state.excludedIssueKeys,
  });

  return (
    <>
      <CompactSummary
        state={state}
        model={model}
        projectKey={projectKey}
        onOpenFullAnalysis={() => setIsFullAnalysisOpen(true)}
      />
      <ModalTransition>
        {isFullAnalysisOpen && (
          <Modal
            width="x-large"
            shouldScrollInViewport={false}
            title="Calibrate full analysis"
            onClose={() => setIsFullAnalysisOpen(false)}
          >
            <ModalBody>
              <FullAnalysisContent state={state} model={model} onToggleExclusion={onToggleExclusion} />
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setIsFullAnalysisOpen(false)}>
                Close
              </Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </>
  );
};

const HistoricalIssues = ({ context }) => {
  const [state, setState] = React.useState(initialState);
  const analysisCache = React.useRef(null);
  const project = context?.extension?.project;
  const currentIssue = context?.extension?.issue;
  const canLoad = Boolean(project?.key && project?.id);
  const isLoading = state.status === 'loading' || state.status === 'analyzing' || state.isRetrying;

  const loadHistoricalIssues = async () => {
    if (!canLoad) {
      setState((previous) => ({
        ...previous,
        status: 'error',
        error: 'The Jira issue/project context is not available yet. Refresh the issue and try again.',
      }));
      return;
    }

    setState({ ...initialState, status: 'loading', isRetrying: state.status === 'idle' ? false : true });

    const currentIssueKey = currentIssue?.key ?? null;
    const currentIssueSummary = currentIssue?.summary ?? null;

    try {
      const retrieved = await retrieveHistoricalIssues({
        project,
        request: requestJira,
        includeCurrentWork: true,
      });

      let profileConfiguration = EMPTY_PROFILE_CONFIGURATION;
      let profileConfigurationError = null;
      let teamConfiguration = EMPTY_TEAM_CONFIGURATION;
      let teamConfigurationError = null;
      try {
        const [profileResult, teamResult] = await Promise.allSettled([
          invoke('getProfileConfiguration'),
          invoke('getTeamConfiguration'),
        ]);
        if (profileResult.status === 'fulfilled') {
          profileConfiguration = profileResult.value ?? EMPTY_PROFILE_CONFIGURATION;
        } else {
          profileConfigurationError = profileResult.reason instanceof Error
            ? profileResult.reason.message
            : 'Role and work-category configuration could not be loaded.';
        }
        if (teamResult.status === 'fulfilled') {
          teamConfiguration = teamResult.value ?? EMPTY_TEAM_CONFIGURATION;
        } else {
          teamConfigurationError = teamResult.reason instanceof Error
            ? teamResult.reason.message
            : 'Team configuration could not be loaded.';
        }
      } catch (loadError) {
        profileConfigurationError = loadError instanceof Error
          ? loadError.message
          : 'Configuration could not be loaded.';
      }

      let currentIssueData = null;
      if (currentIssue?.key) {
        try {
          const single = await retrieveSingleIssue({
            project,
            request: requestJira,
            issueKey: currentIssue.key,
          });
          currentIssueData = single.issue;
        } catch (singleError) {
          // Current issue fetch is non-fatal; proceed without it.
        }
      }

      setState({
        ...initialState,
        status: 'analyzing',
        issues: retrieved.issues,
        currentIssues: retrieved.currentIssues,
        currentIssueKey,
        currentIssueSummary,
        currentIssueData,
        warning: retrieved.warning,
        storyPointsField: retrieved.storyPointsField,
        diagnostic: retrieved.diagnostic,
        profileConfiguration,
        profileConfigurationError,
        teamConfiguration,
        teamConfigurationError,
        isRetrying: false,
      });

      const analyzed = analyzeRetrievedHistoricalIssues(
        retrieved.issues,
        analyzeHistoricalIssues,
        retrieved.currentIssues,
        { profileConfiguration, teamConfiguration },
      );
      if (analysisCache.current?.fingerprint === analyzed.fingerprint && !analyzed.error) {
        setState({
          ...initialState,
          status: 'success',
          issues: retrieved.issues,
          currentIssues: retrieved.currentIssues,
          currentIssueKey,
          currentIssueSummary,
          currentIssueData,
          analysis: analysisCache.current.analysis,
          warning: retrieved.warning,
          storyPointsField: retrieved.storyPointsField,
          diagnostic: retrieved.diagnostic,
          profileConfiguration,
          profileConfigurationError,
          teamConfiguration,
          teamConfigurationError,
          isRetrying: false,
        });
        return;
      }

      if (analyzed.error) {
        setState({
          ...initialState,
          status: 'analysis-error',
          issues: retrieved.issues,
          currentIssues: retrieved.currentIssues,
          currentIssueKey,
          currentIssueSummary,
          currentIssueData,
          warning: retrieved.warning,
          error: analyzed.error,
          storyPointsField: retrieved.storyPointsField,
          diagnostic: retrieved.diagnostic,
          profileConfiguration,
          profileConfigurationError,
          teamConfiguration,
          teamConfigurationError,
          isRetrying: false,
        });
        return;
      }

      analysisCache.current = {
        fingerprint: analyzed.fingerprint,
        analysis: analyzed.analysis,
      };
      setState({
        ...initialState,
        status: 'success',
        issues: retrieved.issues,
        currentIssues: retrieved.currentIssues,
        currentIssueKey,
        currentIssueSummary,
        currentIssueData,
        analysis: analyzed.analysis,
        warning: retrieved.warning,
        storyPointsField: retrieved.storyPointsField,
        diagnostic: retrieved.diagnostic,
        profileConfiguration,
        profileConfigurationError,
        teamConfiguration,
        teamConfigurationError,
        isRetrying: false,
      });
    } catch (error) {
      setState({
        ...initialState,
        status: 'error',
        error: error instanceof Error ? error.message : 'Jira returned an unexpected error.',
        isRetrying: false,
      });
    }
  };

  const toggleExclusion = (issueKey) => {
    setState((prev) => {
      const isExcluded = prev.excludedIssueKeys.includes(issueKey);
      return {
        ...prev,
        excludedIssueKeys: isExcluded
          ? prev.excludedIssueKeys.filter((k) => k !== issueKey)
          : [...prev.excludedIssueKeys, issueKey],
      };
    });
  };

  const retry = () => {
    setState({ ...initialState, status: 'loading', isRetrying: true });
    loadHistoricalIssues();
  };

  return (
    <Stack>
      <CalibrateHeader state={state} />
      <LoadingButton
        appearance={state.status === 'success' ? 'subtle' : 'primary'}
        isLoading={isLoading}
        isDisabled={!canLoad}
        onClick={loadHistoricalIssues}
      >
        {state.isRetrying || state.status === 'success' ? 'Refresh history' : 'Load historical issues'}
      </LoadingButton>
      {state.status === 'loading' && <Text>Loading up to 20 recently completed issues…</Text>}
      {state.status === 'analyzing' && <Text>Running deterministic calibration analysis…</Text>}
      {state.status === 'error' && state.error && (
        <SectionMessage title="Historical issue retrieval failed" appearance="error">
          <Text>{state.error}</Text>
          <RetryButton onRetry={retry} isRetrying={state.isRetrying} label="Retry retrieval" />
        </SectionMessage>
      )}
      {state.status === 'analysis-error' && state.error && (
        <SectionMessage title="Historical analysis failed" appearance="error">
          <Text>{state.error}</Text>
          <RetryButton onRetry={retry} isRetrying={state.isRetrying} label="Retry analysis" />
        </SectionMessage>
      )}
      {state.warning && (
        <SectionMessage title="Story Points field not selected" appearance="warning">
          <Text>{state.warning}</Text>
        </SectionMessage>
      )}
      {state.profileConfigurationError && state.status === 'success' && (
        <SectionMessage title="Profiles unavailable" appearance="warning">
          <Text>Role and work-category configuration could not be loaded; team and individual calibration remain available.</Text>
        </SectionMessage>
      )}
      {state.teamConfigurationError && state.status === 'success' && (
        <SectionMessage title="Teams unavailable" appearance="warning">
          <Text>Team configuration could not be loaded; team calibration remains unavailable.</Text>
        </SectionMessage>
      )}
      {state.status === 'success' && state.analysis && (
        <Results state={state} projectKey={project?.key} onToggleExclusion={toggleExclusion} />
      )}
      <Box paddingBlockStart="space.100">
        <Text>Calibrate · Estimation intelligence</Text>
      </Box>
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();

  return (
    <Box>
      <HistoricalIssues context={context} />
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
