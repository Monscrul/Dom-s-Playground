import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const envFile = '.env.local';
if (existsSync(envFile)) {
  console.log('.env.local already exists. Use its WORKBENCH_OWNER_EMAIL and WORKBENCH_OWNER_PASSWORD to sign in.');
} else {
  const token = () => randomBytes(32).toString('base64url');
  let settings = readFileSync('.env.example', 'utf8')
    .replace('WORKBENCH_OWNER_PASSWORD=', 'WORKBENCH_OWNER_PASSWORD=' + token())
    .replace('WORKBENCH_SESSION_SECRET=', 'WORKBENCH_SESSION_SECRET=' + token())
    .replace('WORKBENCH_MAINTENANCE_TOKEN=', 'WORKBENCH_MAINTENANCE_TOKEN=' + token())
    .replace('JUDGE_TOKEN=', 'JUDGE_TOKEN=' + token());
  const tools = '.workbench/toolchains';
  if (process.platform === 'darwin' && existsSync(tools)) {
    const dirs = readdirSync(tools);
    const sdk = dirs.find(name => name.startsWith('wasi-sdk-') && existsSync(resolve(tools, name, 'bin/clang')));
    const wasmtime = dirs.find(name => name.startsWith('wasmtime-') && existsSync(resolve(tools, name, 'wasmtime')));
    if (sdk && wasmtime) settings = settings.replace('JUDGE_MODE=docker', 'JUDGE_MODE=wasi-macos')
      .replace('WASI_SDK=', 'WASI_SDK=' + JSON.stringify(resolve(tools, sdk)))
      .replace('WASMTIME=', 'WASMTIME=' + JSON.stringify(resolve(tools, wasmtime, 'wasmtime')));
  }
  writeFileSync(envFile, settings, { mode: 0o600, flag: 'wx' });
  console.log('Created .env.local. It contains the local owner email and password.');
}
