import { createAppServer } from '../src/server.js';

let handlerPromise = null;

export default async function handler(req, res) {
  if (!handlerPromise) {
    handlerPromise = createAppServer().then(({ requestHandler }) => requestHandler);
  }
  const requestHandler = await handlerPromise;
  return requestHandler(req, res);
}
