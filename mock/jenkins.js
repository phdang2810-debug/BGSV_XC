// Mocks Jenkins running the copy-output pipeline: queue, stages, console log and pages to look at.
// A build fails when SOURCE_URL cannot be downloaded or DEST_PATH is not an absolute path.
// The mock downloads the link but writes nothing to the destination.
import { createMockServer, json, stateOf } from './http.js';
import { renderJenkins, simulateCopy } from './jenkins-page.js';

export function createMockJenkins({ queueMs = 2000, runMs = 8000 } = {}) {
  const builds = [];

  return createMockServer(async ({ req, res, url, origin, body }) => {
    const match = url.pathname.match(/^((?:\/job\/[^/]+)+)\/(buildWithParameters|api\/json|(\d+)\/)?$/);
    if (!match) return false;
    const [, job, action, number] = match;
    const state = (b) => stateOf(b.startedAt, { queueMs, runMs });

    if (action === 'buildWithParameters' && req.method === 'POST') {
      const params = Object.fromEntries(new URLSearchParams(body));
      const queueId = 100 + builds.length;
      const canDownload = await fetch(params.SOURCE_URL).then((r) => r.ok, () => false);
      builds.unshift({ number: builds.length + 1, queueId, startedAt: Date.now(), params, ...simulateCopy(params, canDownload) });
      return res.writeHead(201, { Location: `${origin}/queue/item/${queueId}/` }).end();
    }
    if (action === 'api/json') {
      // Real Jenkins does not create a build while the item is still queued.
      return json(res, {
        builds: builds.filter((b) => state(b) !== 'queued').map((b) => ({
          number: b.number, queueId: b.queueId, timestamp: b.startedAt,
          building: state(b) === 'in_progress',
          result: state(b) === 'completed' ? b.result : null,
          url: `${origin}${job}/${b.number}/`,
        })),
      });
    }
    if (action === 'buildWithParameters' || (number && !builds.some((b) => b.number === Number(number)))) return false;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderJenkins({
      jobUrl: origin + job, jobPath: job.split('/job/').slice(1).map(decodeURIComponent).join('/'),
      builds: builds.map((b) => ({ ...b, state: state(b) })), number: Number(number),
    }));
  });
}
