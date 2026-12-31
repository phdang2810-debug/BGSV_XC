// Stands in for the Node.js modules that the server code imports but the demo does not use.
const unavailable = () => { throw new Error('Not available in the demo'); };
export const randomUUID = () => crypto.randomUUID();
export { unavailable as existsSync, unavailable as readFileSync, unavailable as writeFileSync, unavailable as join };
