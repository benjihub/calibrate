import React from 'react';
import { invoke } from '@forge/bridge';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  LoadingButton,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import {
  createCategory,
  createRole,
  removeCategory,
  removeRole,
  setCategoryActive,
  setRoleActive,
  updateCategory,
  updateRole,
} from '../configuration/profile-configuration';
import {
  createTeam,
  removeTeam,
  setTeamActive,
  updateTeam,
} from '../configuration/team-configuration';

const emptyRole = { id: null, name: '', description: '', assignmentsText: '' };
const emptyCategory = {
  id: null,
  name: '',
  description: '',
  projectKeys: '',
  issueTypes: '',
  labels: '',
  components: '',
};
const emptyTeam = { id: null, name: '', description: '', membersText: '', projectsText: '' };

const csv = (value) => String(value ?? '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const parseAssignments = (value) => String(value ?? '')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const [accountId, effectiveFrom, effectiveTo] = line.split('|').map((item) => item.trim());
    return { accountId, effectiveFrom: effectiveFrom || null, effectiveTo: effectiveTo || null };
  })
  .filter((assignment) => assignment.accountId);

const assignmentsText = (assignments) => (assignments ?? [])
  .map((assignment) => [assignment.accountId, assignment.effectiveFrom, assignment.effectiveTo]
    .filter(Boolean)
    .join(' | '))
  .join('\n');

const categoryDraftFrom = (category) => ({
  id: category?.id ?? null,
  name: category?.name ?? '',
  description: category?.description ?? '',
  projectKeys: category?.rules?.projectKeys?.join(', ') ?? '',
  issueTypes: category?.rules?.issueTypes?.join(', ') ?? '',
  labels: category?.rules?.labels?.join(', ') ?? '',
  components: category?.rules?.components?.join(', ') ?? '',
});

const ProfileAdmin = () => {
  const [configuration, setConfiguration] = React.useState({ roles: [], categories: [] });
  const [teamConfiguration, setTeamConfiguration] = React.useState({ teams: [] });
  const [roleDraft, setRoleDraft] = React.useState(emptyRole);
  const [categoryDraft, setCategoryDraft] = React.useState(emptyCategory);
  const [teamDraft, setTeamDraft] = React.useState(emptyTeam);
  const [isAdministrator, setIsAdministrator] = React.useState(false);
  const [status, setStatus] = React.useState('loading');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [tab, setTab] = React.useState('roles');

  const load = React.useCallback(async () => {
    try {
      const [admin, saved, teams] = await Promise.all([
        invoke('checkProfileAdministrator'),
        invoke('getProfileConfiguration'),
        invoke('getTeamConfiguration'),
      ]);
      setIsAdministrator(admin?.isAdministrator === true);
      setConfiguration(saved ?? { roles: [], categories: [] });
      setTeamConfiguration(teams ?? { teams: [] });
      setStatus('ready');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load profile configuration.');
      setStatus('error');
    }
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const persist = async (next) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await invoke('saveProfileConfiguration', { configuration: next });
      setConfiguration(saved);
      setStatus('saved');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save profile configuration.');
    } finally {
      setSaving(false);
    }
  };

  const persistTeam = async (next) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await invoke('saveTeamConfiguration', { configuration: next });
      setTeamConfiguration(saved);
      setStatus('saved');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save team configuration.');
    } finally {
      setSaving(false);
    }
  };

  const saveRole = async () => {
    const role = {
      id: roleDraft.id,
      name: roleDraft.name,
      description: roleDraft.description,
      assignments: parseAssignments(roleDraft.assignmentsText),
    };
    const next = roleDraft.id ? updateRole(configuration, role) : createRole(configuration, role);
    setRoleDraft(emptyRole);
    await persist(next);
  };

  const saveCategory = async () => {
    const category = {
      id: categoryDraft.id,
      name: categoryDraft.name,
      description: categoryDraft.description,
      rules: {
        projectKeys: csv(categoryDraft.projectKeys),
        issueTypes: csv(categoryDraft.issueTypes),
        labels: csv(categoryDraft.labels),
        components: csv(categoryDraft.components),
      },
    };
    const next = categoryDraft.id
      ? updateCategory(configuration, category)
      : createCategory(configuration, category);
    setCategoryDraft(emptyCategory);
    await persist(next);
  };

  const saveTeam = async () => {
    const team = {
      id: teamDraft.id,
      name: teamDraft.name,
      description: teamDraft.description,
      members: parseTeamMembers(teamDraft.membersText),
      projects: csv(teamDraft.projectsText),
    };
    const next = teamDraft.id ? updateTeam(teamConfiguration, team) : createTeam(teamConfiguration, team);
    setTeamDraft(emptyTeam);
    await persistTeam(next);
  };

  const parseTeamMembers = (value) => String(value ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split('|').map((item) => item.trim()))
    .filter((parts) => parts.length > 0 && parts[0])
    .map(([accountId]) => ({ accountId }))
    .filter((member) => member.accountId);

  const changeRoleActive = async (role) => persist(setRoleActive(configuration, role.id, !role.active));
  const changeCategoryActive = async (category) => persist(setCategoryActive(configuration, category.id, !category.active));
  const changeTeamActive = async (team) => persistTeam(setTeamActive(teamConfiguration, team.id, !team.active));

  if (status === 'loading') return <Text>Loading Calibrate profiles…</Text>;
  if (status === 'error') return <SectionMessage title="Profiles unavailable" appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!isAdministrator) {
    return (
      <SectionMessage title="Administrator access required" appearance="warning">
        <Text>Only Jira administrators can manage Calibrate roles, work categories, and teams.</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.300">
      <Stack space="space.050">
        <Heading size="large">Calibrate profiles</Heading>
        <Text>Configure roles, work categories, and teams for historical calibration.</Text>
      </Stack>

      {error && <SectionMessage title="Save failed" appearance="error"><Text>{error}</Text></SectionMessage>}
      {status === 'saved' && <SectionMessage title="Saved" appearance="confirmation"><Text>Configuration updated.</Text></SectionMessage>}

      <Inline space="space.100">
        <Button appearance={tab === 'roles' ? 'primary' : 'subtle'} onClick={() => setTab('roles')}>Roles</Button>
        <Button appearance={tab === 'categories' ? 'primary' : 'subtle'} onClick={() => setTab('categories')}>Work categories</Button>
        <Button appearance={tab === 'teams' ? 'primary' : 'subtle'} onClick={() => setTab('teams')}>Teams</Button>
      </Inline>

      {tab === 'roles' && (
        <Stack space="space.100">
          <Heading size="medium">Roles</Heading>
          <Text>Use Jira account IDs. One assignment per line: accountId | effective from | effective to.</Text>
          <Textfield label="Role name" value={roleDraft.name} onChange={(event) => setRoleDraft({ ...roleDraft, name: event.target.value })} />
          <TextArea label="Description" value={roleDraft.description} onChange={(event) => setRoleDraft({ ...roleDraft, description: event.target.value })} />
          <TextArea label="Member assignments" value={roleDraft.assignmentsText} onChange={(event) => setRoleDraft({ ...roleDraft, assignmentsText: event.target.value })} />
          <Inline space="space.100">
            <LoadingButton appearance="primary" isLoading={saving} onClick={saveRole}>{roleDraft.id ? 'Save role' : 'Create role'}</LoadingButton>
            {roleDraft.id && <Button appearance="subtle" onClick={() => setRoleDraft(emptyRole)}>Cancel edit</Button>}
          </Inline>
          <DynamicTable
            label="Configured roles"
            head={{ cells: [
              { key: 'role', content: 'Role' },
              { key: 'members', content: 'Members' },
              { key: 'state', content: 'State' },
              { key: 'actions', content: 'Actions' },
            ] }}
            rows={configuration.roles.map((role) => ({
              key: role.id,
              cells: [
                { key: `${role.id}-role`, content: `${role.name}${role.description ? ` — ${role.description}` : ''}` },
                { key: `${role.id}-members`, content: role.assignments.length },
                { key: `${role.id}-state`, content: role.active ? 'Active' : 'Inactive' },
                { key: `${role.id}-actions`, content: (
                  <Inline space="space.050">
                    <Button appearance="subtle" onClick={() => setRoleDraft({ ...role, assignmentsText: assignmentsText(role.assignments) })}>Edit</Button>
                    <Button appearance="subtle" onClick={() => changeRoleActive(role)}>{role.active ? 'Deactivate' : 'Activate'}</Button>
                    <Button appearance="subtle" onClick={() => persist(removeRole(configuration, role.id))}>Remove</Button>
                  </Inline>
                ) },
              ],
            }))}
          />
        </Stack>
      )}

      {tab === 'categories' && (
        <Stack space="space.100">
          <Heading size="medium">Work categories</Heading>
          <Text>Categories are optional. Rules use comma-separated values and must match all fields entered.</Text>
          <Textfield label="Category name" value={categoryDraft.name} onChange={(event) => setCategoryDraft({ ...categoryDraft, name: event.target.value })} />
          <TextArea label="Description" value={categoryDraft.description} onChange={(event) => setCategoryDraft({ ...categoryDraft, description: event.target.value })} />
          <Textfield label="Project keys" value={categoryDraft.projectKeys} onChange={(event) => setCategoryDraft({ ...categoryDraft, projectKeys: event.target.value })} />
          <Textfield label="Issue types" value={categoryDraft.issueTypes} onChange={(event) => setCategoryDraft({ ...categoryDraft, issueTypes: event.target.value })} />
          <Textfield label="Labels" value={categoryDraft.labels} onChange={(event) => setCategoryDraft({ ...categoryDraft, labels: event.target.value })} />
          <Textfield label="Components" value={categoryDraft.components} onChange={(event) => setCategoryDraft({ ...categoryDraft, components: event.target.value })} />
          <Inline space="space.100">
            <LoadingButton appearance="primary" isLoading={saving} onClick={saveCategory}>{categoryDraft.id ? 'Save category' : 'Create category'}</LoadingButton>
            {categoryDraft.id && <Button appearance="subtle" onClick={() => setCategoryDraft(emptyCategory)}>Cancel edit</Button>}
          </Inline>
          <DynamicTable
            label="Configured work categories"
            head={{ cells: [
              { key: 'category', content: 'Category' },
              { key: 'rules', content: 'Rules' },
              { key: 'state', content: 'State' },
              { key: 'actions', content: 'Actions' },
            ] }}
            rows={configuration.categories.map((category) => ({
              key: category.id,
              cells: [
                { key: `${category.id}-category`, content: `${category.name}${category.description ? ` — ${category.description}` : ''}` },
                { key: `${category.id}-rules`, content: Object.entries(category.rules).flatMap(([field, values]) => values.length ? `${field}: ${values.join(', ')}` : []).join(' · ') || 'No rules' },
                { key: `${category.id}-state`, content: category.active ? 'Active' : 'Inactive' },
                { key: `${category.id}-actions`, content: (
                  <Inline space="space.050">
                    <Button appearance="subtle" onClick={() => setCategoryDraft(categoryDraftFrom(category))}>Edit</Button>
                    <Button appearance="subtle" onClick={() => changeCategoryActive(category)}>{category.active ? 'Deactivate' : 'Activate'}</Button>
                    <Button appearance="subtle" onClick={() => persist(removeCategory(configuration, category.id))}>Remove</Button>
                  </Inline>
                ) },
              ],
            }))}
          />
        </Stack>
      )}

      {tab === 'teams' && (
        <Stack space="space.100">
          <Heading size="medium">Teams</Heading>
          <Text>Teams combine explicit Jira account IDs with explicitly configured projects.</Text>
          <Textfield label="Team name" value={teamDraft.name} onChange={(event) => setTeamDraft({ ...teamDraft, name: event.target.value })} />
          <TextArea label="Description" value={teamDraft.description} onChange={(event) => setTeamDraft({ ...teamDraft, description: event.target.value })} />
          <TextArea label="Members (account IDs)" value={teamDraft.membersText} onChange={(event) => setTeamDraft({ ...teamDraft, membersText: event.target.value })} />
          <Textfield label="Project keys" value={teamDraft.projectsText} onChange={(event) => setTeamDraft({ ...teamDraft, projectsText: event.target.value })} />
          <Inline space="space.100">
            <LoadingButton appearance="primary" isLoading={saving} onClick={saveTeam}>{teamDraft.id ? 'Save team' : 'Create team'}</LoadingButton>
            {teamDraft.id && <Button appearance="subtle" onClick={() => setTeamDraft(emptyTeam)}>Cancel edit</Button>}
          </Inline>
          <DynamicTable
            label="Configured teams"
            head={{ cells: [
              { key: 'team', content: 'Team' },
              { key: 'members', content: 'Members' },
              { key: 'projects', content: 'Projects' },
              { key: 'state', content: 'State' },
              { key: 'actions', content: 'Actions' },
            ] }}
            rows={teamConfiguration.teams.map((team) => ({
              key: team.id,
              cells: [
                { key: `${team.id}-team`, content: `${team.name}${team.description ? ` — ${team.description}` : ''}` },
                { key: `${team.id}-members`, content: team.members.filter((m) => m.active).length },
                { key: `${team.id}-projects`, content: team.projects.length },
                { key: `${team.id}-state`, content: team.active ? 'Active' : 'Inactive' },
                { key: `${team.id}-actions`, content: (
                  <Inline space="space.050">
                    <Button appearance="subtle" onClick={() => setTeamDraft({ ...team, membersText: team.members.map((m) => m.accountId).join('\n'), projectsText: team.projects.map((p) => p.key).join(', ') })}>Edit</Button>
                    <Button appearance="subtle" onClick={() => changeTeamActive(team)}>{team.active ? 'Deactivate' : 'Activate'}</Button>
                    <Button appearance="subtle" onClick={() => persistTeam(removeTeam(teamConfiguration, team.id))}>Remove</Button>
                  </Inline>
                ) },
              ],
            }))}
          />
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<ProfileAdmin />);
