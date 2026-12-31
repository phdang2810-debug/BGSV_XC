export default function create({ jira }) {
  return {
    title: 'TnR Tickets',
    description: 'Browse Jira tickets and open one in Trigger Integration.',
    page: 'mpc4',
    routes: {
      'GET /list': async () => (await jira.search()).map(({ key, fields }) => ({
        id: key,
        title: fields.summary,
        description: fields.description ?? '',
        status: fields.status.name,
        priority: fields.priority?.name ?? 'none',
        assignee: fields.assignee?.displayName ?? null,
        updatedAt: fields.updated,
        url: jira.issueUrl(key),
      })),
    },
  };
}
