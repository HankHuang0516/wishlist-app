// A cloud machine's proxy may want its name and password with the very first request. Node sends them so; a browser first
// asks without, and is refused. This stands between the two, on this machine only, and hands every request to the same
// proxy with what the machine was given for it. It opens no other way out.
import http from 'node:http';
import https from 'node:https';

export async function relay(env = process.env) {
  const value = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY;
  if (!value) return;
  const proxy = new URL(value.includes('://') ? value : 'http://' + value);
  if (!proxy.username || !/^https?:$/.test(proxy.protocol)) return;
  const secret = 'Basic ' + Buffer.from(decodeURIComponent(proxy.username) + ':' + decodeURIComponent(proxy.password)).toString('base64');
  const { request } = proxy.protocol === 'https:' ? https : http, open = new Set();
  const server = http.createServer((_, answer) => answer.writeHead(405).end());   // the published sites are all https
  server.on('connection', socket => { open.add(socket); socket.once('close', () => open.delete(socket)); });
  server.on('connect', (asked, socket, head) => {
    socket.on('error', () => {});
    const refuse = line => socket.end(`HTTP/1.1 ${line}\r\n\r\n`);
    const onward = request({ host: proxy.hostname.replace(/^\[|\]$/g, ''), port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80), method: 'CONNECT', path: asked.url, headers: { Host: asked.url, 'Proxy-Authorization': secret } });
    onward.once('connect', (answer, far, first) => {
      far.on('error', () => socket.destroy()); socket.once('close', () => far.destroy());
      if (answer.statusCode !== 200) { far.destroy(); return refuse(`${answer.statusCode} ${answer.statusMessage}`); }
      socket.write('HTTP/1.1 200 OK\r\n\r\n'); if (first.length) socket.write(first); if (head.length) far.write(head);
      far.pipe(socket).pipe(far);
    });
    onward.once('response', answer => { answer.resume(); refuse(`${answer.statusCode} ${answer.statusMessage}`); });
    onward.once('error', () => refuse('502 Bad Gateway'));
    onward.end();
  });
  await new Promise((done, failed) => server.once('error', failed).listen(0, '127.0.0.1', done));
  return { address: 'http://127.0.0.1:' + server.address().port, close() { server.close(); for (const socket of open) socket.destroy(); } };
}
