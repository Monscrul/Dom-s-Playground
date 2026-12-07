import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { capture, empty, runWasi, sourceLimit, stdinLimit } from './worker.mjs';

const { JUDGE_TOKEN, JUDGE_MODE, JUDGE_PORT = '4401', JUDGE_HOST = '127.0.0.1', WASI_SDK, WASMTIME, JUDGE_IMAGE = 'c-workbench-judge:local' } = process.env;
if (!JUDGE_TOKEN || JUDGE_TOKEN.length < 24) throw Error('Set JUDGE_TOKEN to a random secret with at least 24 characters.');
if (JUDGE_MODE !== 'docker' && !(JUDGE_MODE === 'wasi-macos' && process.platform === 'darwin' && WASI_SDK && WASMTIME)) {
  throw Error('Select docker or configure the macOS WASI SDK and Wasmtime paths.');
}

async function run(request) {
  if (JUDGE_MODE === 'wasi-macos') return runWasi(request, { sdk: resolve(WASI_SDK), wasmtime: resolve(WASMTIME), mac: true });
  const name = 'c-workbench-' + randomUUID();
  try {
    const result = await capture('docker', [
      'run', '--rm', '-i', '--pull=never', '--name', name,
      '--network=none', '--read-only', '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=24m,mode=1777',
      '--user', '65532:65532', '--cap-drop=ALL', '--security-opt', 'no-new-privileges',
      '--pids-limit=24', '--memory=384m', '--memory-swap=384m', '--cpus=1',
      '--ulimit', 'nofile=64:64', '--ulimit', 'core=0:0', JUDGE_IMAGE,
    ], { input: JSON.stringify(request), timeout: 12000, limit: 400000 });
    if (result.reason || result.code !== 0) return empty('unavailable');
    return JSON.parse(result.stdout);
  } finally {
    await capture('docker', ['rm', '-f', name], { timeout: 2500, limit: 4000 });
  }
}

let active = 0;
let healthy = false;
const probe = async () => {
  if (active || healthy) return;
  active++;
  try {
    const result = await run({ source: '#include <stdio.h>\nint main(void){ puts("ready"); }\n', stdin: '' });
    healthy = result.status === 'ok' && result.stdout === 'ready\n';
    if (!healthy) console.error('Judge self-check could not run. Check the worker configuration.', result.status, result.stderr, result.diagnostics);
  } catch (error) {
    console.error('Judge self-check failed.', error instanceof Error ? error.message : '');
  } finally { active--; }
};
void probe();
setInterval(probe, 15000).unref();

const secret = Buffer.from('Bearer ' + JUDGE_TOKEN);
const send = (response, code, body) => response.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));

createServer({ requestTimeout: 20000, headersTimeout: 5000 }, async (request, response) => {
  const supplied = Buffer.from(request.headers.authorization ?? '');
  if (supplied.length !== secret.length || !timingSafeEqual(supplied, secret)) return send(response, 401, {});
  if (request.method === 'GET' && request.url === '/health') return send(response, healthy ? 200 : 503, { state: healthy ? 'ready' : 'unavailable' });
  if (request.method !== 'POST' || request.url !== '/run') return send(response, 404, {});
  if (!healthy || active >= 4) return send(response, 503, empty('unavailable'));

  active++;
  try {
    let length = 0;
    const chunks = [];
    request.setTimeout(5000);
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 262144) return send(response, 413, {});
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks)); } catch { return send(response, 400, {}); }
    if (typeof body?.source !== 'string' || typeof body.stdin !== 'string' ||
        Buffer.byteLength(body.source) > sourceLimit || Buffer.byteLength(body.stdin) > stdinLimit) return send(response, 400, {});
    const result = await run({ source: body.source, stdin: body.stdin });
    if (result.status === 'unavailable') healthy = false;
    send(response, 200, result);
  } catch {
    if (!response.writableEnded) send(response, 503, empty('unavailable'));
  } finally { active--; }
}).listen(Number(JUDGE_PORT), JUDGE_HOST, () => console.log('C judge listening on ' + JUDGE_HOST + ':' + JUDGE_PORT));
