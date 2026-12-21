const {
  normaliseProfileConfiguration,
  PROFILE_SCHEMA_VERSION,
} = require('../analysis/work-profiles');

const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');

const withId = (entity, prefix) => ({
  ...entity,
  id: cleanText(entity?.id) || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
});

const replaceById = (items, item) => items.map((current) => (
  current.id === item.id ? item : current
));

const createRole = (configuration, role) => {
  const current = normaliseProfileConfiguration(configuration);
  const next = withId({
    id: role?.id,
    name: cleanText(role?.name),
    description: cleanText(role?.description),
    active: role?.active !== false,
    assignments: Array.isArray(role?.assignments) ? role.assignments : [],
  }, 'role');
  return normaliseProfileConfiguration({ ...current, version: PROFILE_SCHEMA_VERSION, roles: [...current.roles, next] });
};

const updateRole = (configuration, role) => {
  const current = normaliseProfileConfiguration(configuration);
  const next = withId({
    ...(current.roles.find((item) => item.id === role?.id) ?? {}),
    ...role,
    name: cleanText(role?.name),
    description: cleanText(role?.description),
    assignments: Array.isArray(role?.assignments) ? role.assignments : [],
  }, 'role');
  return normaliseProfileConfiguration({ ...current, roles: replaceById(current.roles, next) });
};

const setRoleActive = (configuration, roleId, active) => {
  const current = normaliseProfileConfiguration(configuration);
  return normaliseProfileConfiguration({
    ...current,
    roles: current.roles.map((role) => role.id === roleId ? { ...role, active: Boolean(active) } : role),
  });
};

const removeRole = (configuration, roleId) => {
  const current = normaliseProfileConfiguration(configuration);
  return normaliseProfileConfiguration({
    ...current,
    roles: current.roles.filter((role) => role.id !== roleId),
  });
};

const createCategory = (configuration, category) => {
  const current = normaliseProfileConfiguration(configuration);
  const next = withId({
    id: category?.id,
    name: cleanText(category?.name),
    description: cleanText(category?.description),
    active: category?.active !== false,
    rules: category?.rules ?? {},
  }, 'category');
  return normaliseProfileConfiguration({ ...current, categories: [...current.categories, next] });
};

const updateCategory = (configuration, category) => {
  const current = normaliseProfileConfiguration(configuration);
  const next = withId({
    ...(current.categories.find((item) => item.id === category?.id) ?? {}),
    ...category,
    name: cleanText(category?.name),
    description: cleanText(category?.description),
    rules: category?.rules ?? {},
  }, 'category');
  return normaliseProfileConfiguration({ ...current, categories: replaceById(current.categories, next) });
};

const setCategoryActive = (configuration, categoryId, active) => {
  const current = normaliseProfileConfiguration(configuration);
  return normaliseProfileConfiguration({
    ...current,
    categories: current.categories.map((category) => category.id === categoryId
      ? { ...category, active: Boolean(active) }
      : category),
  });
};

const removeCategory = (configuration, categoryId) => {
  const current = normaliseProfileConfiguration(configuration);
  return normaliseProfileConfiguration({
    ...current,
    categories: current.categories.filter((category) => category.id !== categoryId),
  });
};

const setRoleAssignment = (configuration, roleId, assignment) => {
  const current = normaliseProfileConfiguration(configuration);
  return normaliseProfileConfiguration({
    ...current,
    roles: current.roles.map((role) => role.id === roleId
      ? { ...role, assignments: [...role.assignments, assignment] }
      : role),
  });
};

module.exports = {
  createRole,
  updateRole,
  setRoleActive,
  removeRole,
  createCategory,
  updateCategory,
  setCategoryActive,
  removeCategory,
  setRoleAssignment,
};
