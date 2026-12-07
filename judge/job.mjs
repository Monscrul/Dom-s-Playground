import { runWasi } from './worker.mjs';

let data = '';
for await (const chunk of process.stdin.setEncoding('utf8')) {
  data += chunk;
  if (data.length > 262144) process.exit(2);
}
const result = await runWasi(JSON.parse(data), { sdk: '/opt/wasi-sdk', wasmtime: '/opt/wasmtime/wasmtime' });
process.stdout.write(JSON.stringify(result));
