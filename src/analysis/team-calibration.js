const { readNullableNumber } = require('./data-validation');
const { makeEvidence } = require('./evidence');
const { analyzeTimeCalibration } = require('./time-calibration');
const { normaliseTeamConfiguration } = require('../configuration/team-configuration');

const DEFAULT_MINIMUM_SAMPLE_SIZE = 3;

const isCompletedIssue = (issue) => {
  const category = String(issue?.statusCategory ?? '').toLowerCase();
  const status = String(issue?.status ?? '').toLowerCase();
  if (!category && (!status || status === 'missing status')) {
    return true;
  }
  return category === 'done' || status === 'done';
};

const issueEligibleForCalibration = (issue) => {
  const estimate = readNullableNumber(issue, 'originalEstimateSeconds');
  const actual = readNullableNumber(issue, 'timeSpentSeconds');
  return estimate !== null && estimate > 0 && actual !== null;
};

const memberActiveForIssue = (member, issue) => {
  if (!member?.accountId || member.accountId !== issue?.assigneeAccountId) return false;
  const date = issue?.resolutiondate ?? issue?.updated ?? issue?.created ?? null;
  if (!date) return !member.effectiveFrom && !member.effectiveTo;
  const issueDate = Date.parse(date);
  if (Number.isNaN(issueDate)) return true;
  const from = member.effectiveFrom ? Date.parse(member.effectiveFrom) : null;
  const to = member.effectiveTo ? Date.parse(member.effectiveTo) : null;
  if (from !== null && !Number.isNaN(from) && issueDate < from) return false;
  if (to !== null && !Number.isNaN(to) && issueDate > to) return false;
  return true;
};

const teamMemberIds = (team) => (
  (Array.isArray(team?.members) ? team.members : [])
    .filter((member) => member.active)
    .map((member) => member.accountId)
);

const projectKeysSet = (team) => (
  new Set(
    (Array.isArray(team?.projects) ? team.projects : [])
      .map((project) => project.key)
      .filter(Boolean)
  )
);

const normalizeIssuesWithProject = (issues, team) => {
  const projectKeys = projectKeysSet(team);
  const seenKeys = new Set();
  const normalized = [];

  (Array.isArray(issues) ? issues : []).forEach((issue) => {
    const projectKey = String(issue?.projectKey ?? '').toUpperCase();
    if (!projectKeys.has(projectKey)) return;
    if (seenKeys.has(issue.key)) return;
    seenKeys.add(issue.key);
    normalized.push({
      ...issue,
      _sourceProjectKey: projectKey,
    });
  });

  return normalized;
};

const filterIssuesByTeamMembers = (issues, team) => {
  const memberIdSet = new Set(teamMemberIds(team));
  if (memberIdSet.size === 0) return [];

  return (Array.isArray(issues) ? issues : []).filter((issue) => {
    const assignee = issue?.assigneeAccountId;
    if (!assignee || !memberIdSet.has(assignee)) return false;
    const member = (Array.isArray(team?.members) ? team.members : [])
      .find((m) => m.accountId === assignee && m.active);
    return member ? memberActiveForIssue(member, issue) : false;
  });
};

const sufficiencyFor = (sampleSize, minimumSampleSize) => {
  if (sampleSize === 0) return 'insufficient';
  if (sampleSize < minimumSampleSize) return 'preliminary';
  return 'sufficient';
};

const projectBreakdown = (issues, team) => {
  const projectMap = new Map();
  (Array.isArray(team?.projects) ? team.projects : []).forEach((project) => {
    projectMap.set(project.key, {
      key: project.key,
      id: project.id,
      name: project.name,
      issueCount: 0,
      validCount: 0,
      supportingIssueKeys: [],
    });
  });

  const validKeys = new Set();
  (Array.isArray(issues) ? issues : [])
    .filter((issue) => issueEligibleForCalibration(issue))
    .forEach((issue) => {
      validKeys.add(issue.key);
    });

  (Array.isArray(issues) ? issues : []).forEach((issue) => {
    const key = String(issue?._sourceProjectKey ?? issue?.projectKey ?? '').toUpperCase();
    const entry = projectMap.get(key);
    if (!entry) return;
    entry.issueCount += 1;
    if (validKeys.has(issue.key)) {
      entry.validCount += 1;
      entry.supportingIssueKeys.push(issue.key);
    }
  });

  return [...projectMap.values()].filter((entry) => entry.issueCount > 0);
};

const analyzeTeamCalibrations = ({ teams = [], ...teamConfig } = {}, allIssues, options = {}) => {
  const minimumSampleSize = options.minimumSampleSize ?? DEFAULT_MINIMUM_SAMPLE_SIZE;
  const normalized = normaliseTeamConfiguration({ teams });
  const activeTeams = normalized.teams.filter((team) => team.active);

  const profiles = activeTeams.map((team) => {
    const teamIssues = normalizeIssuesWithProject(allIssues, team);
    const memberIssues = filterIssuesByTeamMembers(teamIssues, team);

    const eligibleIssues = memberIssues.filter((issue) => (
      issueEligibleForCalibration(issue)
      && isCompletedIssue(issue)
    ));

    const excludedRecords = memberIssues
      .filter((issue) => !eligibleIssues.includes(issue))
      .map((issue) => {
        const reasons = [];
        if (!isCompletedIssue(issue)) {
          reasons.push('Issue is not completed');
        }
        const estimate = readNullableNumber(issue, 'originalEstimateSeconds');
        const actual = readNullableNumber(issue, 'timeSpentSeconds');
        if (estimate === null) reasons.push('Missing or invalid original estimate');
        else if (estimate <= 0) reasons.push('Zero original estimate');
        if (actual === null) reasons.push('Missing or invalid time spent');
        return {
          issueKey: issue.key ?? null,
          projectKey: issue?._sourceProjectKey ?? issue?.projectKey ?? null,
          reasons,
        };
      });

    const calibration = analyzeTimeCalibration(eligibleIssues, { minimumSampleSize: 1 });
    const ratioEvidence = calibration.metrics.actualToEstimatedRatio.evidence;
    const validSampleCount = ratioEvidence.sampleSize;
    const medianRatio = validSampleCount >= DEFAULT_MINIMUM_SAMPLE_SIZE ? calibration.metrics.actualToEstimatedRatio.value : null;
    const breakdown = projectBreakdown(memberIssues, team);

    const totalRetrieved = teamIssues.length;
    const truncated = options.truncated ?? false;
    const retrievalCompleteness = truncated
      ? `Retrieved ${totalRetrieved} issue(s); results may be incomplete due to retrieval limits.`
      : `Complete: retrieved ${totalRetrieved} issue(s) across ${team.projects.length} configured project(s).`;

    return {
      team: {
        id: team.id,
        name: team.name,
        description: team.description,
        active: team.active,
      },
      configuredProjects: team.projects.map((p) => ({ id: p.id, key: p.key, name: p.name })),
      configuredMembers: team.members.filter((m) => m.active).map((m) => m.accountId),
      eligibleIssueCount: eligibleIssues.length,
      validSampleCount,
      sufficiency: sufficiencyFor(validSampleCount, minimumSampleSize),
      medianRatio,
      evidence: makeEvidence({
        sampleSize: validSampleCount,
        totalSampleSize: memberIssues.length,
        supportingIssueKeys: ratioEvidence.supportingIssueKeys,
        minimumSampleSize,
        limitations: [
          'Team calibration uses explicit team membership and project configuration.',
          'Issues are attributed to the team based on assignee and configured project.',
          'Team results are not employee rankings or performance scores.',
        ],
        statusWhenSufficient: 'Verified',
      }),
      supportingIssueKeys: ratioEvidence.supportingIssueKeys,
      excludedRecords,
      projectBreakdown: breakdown,
      retrievalCompleteness,
      truncated,
      limitations: [
        'Team calibration requires explicit team and project configuration.',
        'Results are only as complete as the retrieved issue data.',
        'Cross-project deduplication uses issue keys; overlapping projects may share issues.',
      ],
    };
  });

  return {
    status: profiles.length ? 'available' : 'empty',
    minimumSampleSize,
    profiles,
    limitations: [
      'Team membership is explicitly configured; it is not inferred from project membership.',
      'Only active teams are included in team calibration.',
      'Team results combine multiple projects but preserve project provenance.',
    ],
  };
};

module.exports = {
  analyzeTeamCalibrations,
  normalizeIssuesWithProject,
  filterIssuesByTeamMembers,
  issueEligibleForCalibration,
  sufficiencyFor,
  projectBreakdown,
  DEFAULT_MINIMUM_SAMPLE_SIZE,
};
