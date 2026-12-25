import { createServer } from '../backend/http.mjs';

export function serve(id, backend) {
  const server = createServer(id, backend);
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}
