// Each MPC4 run has exactly one project and, where applicable, one variant.
export const projects = {
  BYD: [],
  Chery: ['ev0a', 't18d'],
  DFL: ['pk2c', 'l42p'],
};

export function validSelection({ project, variant = '' }) {
  if (typeof project !== 'string' || !Object.hasOwn(projects, project)) return false;
  const variants = projects[project];
  return variants.length ? variants.includes(variant) : variant === '';
}

export function projectName({ project, variant }) {
  return variant ? `${project} · ${variant}` : project;
}

// Keep the original BYD ticket and draft accessible after upgrading.
export function storageKey(key, selection) {
  if (selection.project === 'BYD') return key;
  return [key, selection.project, selection.variant].join(':');
}
