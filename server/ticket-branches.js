import { HttpError } from './errors.js';
import { parseTicketKey } from './jira.js';

// Ticket -> commits linked to it in Jira -> branches that currently point at those commits.
export async function findTicketBranches({ jira, github, webUrl }, ticket) {
  const key = parseTicketKey(ticket);
  const commits = (await jira.getLinkedCommits(key))
    .filter((c) => c.url.toLowerCase().startsWith(`${webUrl.toLowerCase()}/`))
    .sort((a, b) => Date.parse(b.authorTimestamp) - Date.parse(a.authorTimestamp))
    .slice(0, 10);
  if (!commits.length) throw new HttpError(404, `${key} has no commits linked to this repo yet`);

  const found = await Promise.all(commits.map((c) => github.getBranchesAtHead(c.id)));
  const branches = new Map(found.flat().map((b) => [b.name, { name: b.name, sha: b.commit.sha }]));
  if (!branches.size) {
    throw new HttpError(404, `No branch has a latest commit that belongs to ${key}`);
  }
  return [...branches.values()];
}

export async function getTicketBranch(services, ticket, name) {
  const branch = (await findTicketBranches(services, ticket)).find((b) => b.name === name);
  if (!branch) throw new HttpError(400, 'This branch does not belong to the ticket');
  return branch;
}
