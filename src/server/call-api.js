import { HttpError } from './errors.js';

// notFound: message to show when the service answers 404.
export async function callApi(service, url, { notFound, ...options }) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000), ...options });
  } catch {
    throw new HttpError(502, `Could not connect to ${service}`);
  }
  if (res.status === 404 && notFound) throw new HttpError(404, notFound);
  if ([401, 403].includes(res.status)) {
    throw new HttpError(502, `${service} refused access (${res.status}). Check the token set on the server.`);
  }
  if (!res.ok) throw new HttpError(502, `${service} returned error ${res.status}`);
  return res;
}
