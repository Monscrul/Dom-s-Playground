import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Buffer } from 'node:buffer';

export const empty = status => ({ status, stdout: '', stderr: '', diagnostics: '', durationMs: 0 });
export const sourceLimit = 32768;
export const stdinLimit = 8192;
export const outputLimit = 16384;

export function capture(command, args, { input = '', cwd, env, timeout = 5000, limit = outputLimit } = {}) {
  return new Promise(resolveResult => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const buffers = { stdout: [], stderr: [] };
    let bytes = 0;
    let reason = '';
    const kill = value => {
      if (reason) return;
      reason = value;
      try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    };
    const timer = setTimeout(() => kill('timeout'), timeout);
    for (const key of ['stdout', 'stderr']) {
      child[key].on('data', chunk => {
        if (bytes < limit) buffers[key].push(chunk.subarray(0, limit - bytes));
        bytes += chunk.length;
        if (bytes > limit) kill('output_limit');
      });
    }
    child.once('error', () => { reason = 'unavailable'; });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    child.once('close', code => {
      clearTimeout(timer);
      resolveResult({
        reason, code,
        stdout: Buffer.concat(buffers.stdout).toString('utf8'),
        stderr: Buffer.concat(buffers.stderr).toString('utf8'),
      });
    });
  });
}

function macCompiler(sdk, directory) {
  const subpath = path => '(subpath ' + JSON.stringify(path) + ')';
  const fileAccess = ['/' + 'usr/lib', '/System/Library', sdk, directory].map(subpath).join(' ');
  return [
    '/usr/bin/sandbox-exec',
    ['-p', `(version 1)
      (deny default)
      (allow process-exec (subpath ${JSON.stringify(sdk)}))
      (allow process-fork)
      (allow sysctl-read)
      (allow mach-lookup (global-name "com.apple.system.logger"))
      (allow file-read-metadata)
      (allow file-read* ${fileAccess} (literal "/") (literal "/dev/null"))
      (allow file-write* (subpath ${JSON.stringify(directory)}) (literal "/dev/null"))`],
  ];
}

export async function runWasi({ source, stdin }, config) {
  const started = Date.now();
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'c-workbench-')));
  const env = { PATH: '/usr/bin:/bin', HOME: directory, TMPDIR: directory, LC_ALL: 'C' };
  try {
    const sdk = await realpath(resolve(config.sdk));
    const clang = join(sdk, 'bin', 'clang');
    await writeFile(join(directory, 'main.c'), source, { mode: 0o600 });
    const compilerArgs = [
      '--target=wasm32-wasip1', '-std=c17', '-Wall', '-Wextra', '-Wpedantic', '-Wformat=2', '-ferror-limit=12',
      '-fno-color-diagnostics', '-fno-asm', '-Wl,--max-memory=67108864', 'main.c', '-lm', '-o', 'program.wasm',
    ];
    const [compiler, prefix] = config.mac ? macCompiler(sdk, directory) : [clang, []];
    const compile = await capture(compiler, [...prefix, ...(config.mac ? [clang] : []), ...compilerArgs], { cwd: directory, env });
    const diagnostics = compile.stderr;
    if (compile.reason || compile.code !== 0) {
      const sandboxFailed = /sandbox_(?:apply|init):|deny.*process-exec|operation not permitted:.*sandbox/i.test(diagnostics);
      const status = sandboxFailed || compile.reason === 'unavailable' ? 'unavailable' : compile.reason || 'compile_error';
      return { ...empty(status), diagnostics: sandboxFailed ? '' : diagnostics, durationMs: Date.now() - started };
    }
    const runtime = await capture(config.wasmtime, [
      'run', '-C', 'cache=n', '-W', 'max-memory-size=67108864', '-S', 'inherit-network=n,inherit-env=n,tcp=n,udp=n,allow-ip-name-lookup=n', 'program.wasm',
    ], { input: stdin, cwd: directory, env, timeout: 1800 });
    const status = runtime.reason || (runtime.code === 0 ? 'ok' : 'runtime_error');
    return { status, stdout: runtime.stdout, stderr: runtime.stderr, diagnostics, durationMs: Date.now() - started };
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}
