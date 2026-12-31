// Mocks Jira with sample tickets. Linked commits are read from the sample git repo.
import { createMockServer, json, page } from './http.js';
import { gitRead, readPulls } from './sample-repo.js';
import { createTickets } from './tickets.js';

export function createMockJira({ repoDir, webUrl }) {
  const pulls = readPulls(repoDir);
  const tickets = createTickets({
    pr: (number) => `${webUrl}/pull/${number}`,
    commit: (number) => `${webUrl}/commit/${pulls.find((p) => p.number === number).shas.at(-1)}`,
  }).map(({ number, ...ticket }) => {
    const key = `TNR-${number}`;
    return { ...ticket, id: `10${number}`, key };
  });
  const updated = new Date().toISOString();
  const toIssue = ({ id, key, summary, description, status, priority, assignee }) => ({
    id, key,
    fields: {
      summary, description, updated,
      status: { name: status },
      priority: { name: priority },
      assignee: assignee && { displayName: assignee },
    },
  });

  return createMockServer(({ res, url }) => {
    const path = url.pathname;
    if (path === '/rest/api/2/search') return json(res, { issues: tickets.map(toIssue) });
    const key = path.match(/^\/(?:rest\/api\/2\/issue|browse)\/([A-Z]+-\d+)$/)?.[1];
    const ticket = tickets.find((t) => t.key === key || (!key && t.id === url.searchParams.get('issueId')));
    if (!ticket) return false;
    if (path.startsWith('/browse/')) return page(res, `${ticket.key} (mock)\n${ticket.summary}\n\n${ticket.description}`);
    if (key) return json(res, toIssue(ticket));
    if (!/^\/rest\/dev-status\/1\.0\/issue\/(summary|detail)$/.test(path)) return false;

    const log = gitRead(repoDir, 'log', '--branches', '--format=%H%x09%aI%x09%s', '--perl-regexp', `--grep=\\b${ticket.key}\\b`);
    const commits = log.split('\n').filter(Boolean).map((line) => {
      const [id, authorTimestamp, message] = line.split('\t');
      return { id, authorTimestamp, message, url: `${webUrl}/commit/${id}` };
    });
    if (path.endsWith('/summary')) return json(res, { errors: [], summary: { repository: { byInstanceType: commits.length ? { GitHub: { count: 1, name: 'GitHub' } } : {} } } });
    return json(res, { errors: [], detail: [{ repositories: commits.length ? [{ name: 'sample-bsw', url: webUrl, commits }] : [] }] });
  });
}
