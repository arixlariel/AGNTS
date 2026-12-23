// Starts the backend's server for a view on a free port, over a given (usually fake) source of data.
import { createServer } from '../backend/http.mjs';

export function serve(id, backend) {
  const server = createServer(id, backend);
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}
