import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.WORKBENCH_TEST_URL || 'http://127.0.0.1:3000';
const home = await fetch(new URL('/', base)).catch(error => {
  throw new Error('Start the workbench with npm run dev before running acceptance checks.', { cause: error });
});
assert.equal(home.status, 200, 'The home page must load');

const html = await home.text();
assert.match(html, /C Finals/);
const stylesheet = html.match(/href="([^"]+\.css(?:\?[^"]*)?)"/)?.[1];
assert.ok(stylesheet, 'The root layout must link a stylesheet');
const css = await fetch(new URL(stylesheet, base));
assert.equal(css.status, 200, 'The stylesheet must load');
assert.match(await css.text(), /\.sidebar\s*\{/);

const api = new URL('/api/workbench', base);
const bootstrap = await fetch(api);
assert.equal(bootstrap.status, 200, 'The workbench API must load');
const data = await bootstrap.json();
assert.equal(data.judge, true, 'Start the compiler with npm run judge before running acceptance checks');

const cookie = bootstrap.headers.getSetCookie()
  .find(value => value.startsWith('cw_guest='))?.split(';')[0];
assert.ok(cookie, 'Run the acceptance checks against a local-mode workbench');

const result = await fetch(api, {
  method: 'POST',
  headers: { Cookie: cookie, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    action: 'run',
    jobId: randomUUID(),
    stdin: '',
    source: '#include <stdio.h>\nint main(void) { puts("Workbench ready"); return 0; }',
  }),
});
assert.equal(result.status, 200, 'The workbench API must accept a C program');
const { run } = await result.json();
assert.equal(run?.status, 'ok', 'The judge must compile and run the program');
assert.equal(run.stdout, 'Workbench ready\n');
console.log('Workbench home, stylesheet, API, and C compiler passed.');
