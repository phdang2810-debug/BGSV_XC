import { callApi } from './call-api.js';
import { HttpError } from './errors.js';

export function createJira({ config, env }) {
  const { baseUrl, searchPath, jql } = config.jira;
  // Jira Cloud: email + API token. Jira Server/Data Center: personal access token only.
  const auth = env.JIRA_USER
    ? `Basic ${Buffer.from(`${env.JIRA_USER}:${env.JIRA_TOKEN}`).toString('base64')}`
    : `Bearer ${env.JIRA_TOKEN}`;
  const headers = { Accept: 'application/json', ...(env.JIRA_TOKEN && { Authorization: auth }) };
  const get = async (path, notFound) => (await callApi('Jira', baseUrl + path, { headers, notFound })).json();
  const fields = 'summary,description,status,priority,assignee,updated';

  const getIssue = (key) =>
    get(`/rest/api/2/issue/${key}?fields=${fields}`, `Ticket ${key} was not found in Jira, or you do not have access to it`);

  return {
    issueUrl: (key) => `${baseUrl}/browse/${key}`,
    getIssue,
    async search() {
      return (await get(`${searchPath}?${new URLSearchParams({ jql, fields, maxResults: 50 })}`)).issues;
    },
    // Commits shown in the ticket's Development panel. This is an internal Jira API without official
    // documentation, so it needs testing against the real Jira.
    async getLinkedCommits(key) {
      const { id } = await getIssue(key);
      // The name of the GitHub connection differs per Jira, for example "GitHub", "githube" or "oAuth-com.github...".
      const { summary } = await get(`/rest/dev-status/1.0/issue/summary?issueId=${id}`);
      const types = Object.keys(summary?.repository?.byInstanceType ?? {});
      const answers = await Promise.all(types.map((applicationType) =>
        get(`/rest/dev-status/1.0/issue/detail?${new URLSearchParams({ issueId: id, applicationType, dataType: 'repository' })}`)));
      return answers.flatMap(({ detail = [] }) => detail).flatMap((d) => d.repositories ?? []).flatMap((r) => r.commits ?? []);
    },
  };
}

export function parseTicketKey(value) {
  const key = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new HttpError(400, 'Invalid ticket number. Example: TNR-101', 'ticket');
  return key;
}
