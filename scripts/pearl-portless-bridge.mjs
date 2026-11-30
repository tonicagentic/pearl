import http from 'node:http';
import { request as httpRequest } from 'node:http';

const LISTEN = Number(process.env.BRIDGE_PORT || 1355);
const UPSTREAM = Number(process.env.UPSTREAM_PORT || 3040);

const server = http.createServer((req, res) => {
  const headers = { ...req.headers, host: `127.0.0.1:${UPSTREAM}` };
  const proxy = httpRequest(
    {
      hostname: '127.0.0.1',
      port: UPSTREAM,
      path: req.url,
      method: req.method,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  proxy.on('error', (err) => {
    res.writeHead(502, { 'content-type': 'text/plain' });
    res.end(`bad gateway: ${err.message}`);
  });
  req.pipe(proxy);
});

server.on('upgrade', (req, socket, head) => {
  const headers = { ...req.headers, host: `127.0.0.1:${UPSTREAM}` };
  const proxy = httpRequest({
    hostname: '127.0.0.1',
    port: UPSTREAM,
    path: req.url,
    method: req.method,
    headers,
  });
  proxy.on('upgrade', (upRes, upSocket, upHead) => {
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\n` +
        Object.entries(upRes.headers)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
          .join('\r\n') +
        '\r\n\r\n',
    );
    if (upHead.length) socket.write(upHead);
    upSocket.pipe(socket);
    socket.pipe(upSocket);
  });
  proxy.on('error', () => socket.destroy());
  proxy.end(head);
});

server.listen(LISTEN, '0.0.0.0', () => {
  console.log(`[pearl-bridge] http://pearl.localhost:${LISTEN} -> 127.0.0.1:${UPSTREAM}`);
});
