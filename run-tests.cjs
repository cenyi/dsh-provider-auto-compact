// Run each suite in a separate process so its module cache and file-mode
// settings cannot leak into the next suite. DSH supplies the runtime packages.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const desktop = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness') : undefined;
const executable = process.env.DSH_NODE_EXECUTABLE || (desktop && path.join(desktop, 'DeepSeek Harness.exe'));
const installDir = process.env.DSH_INSTALL_DIR || (desktop && path.join(desktop, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'));
if (!executable || !installDir) {
  console.error('Set DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR to your DSH runtime and package directory. See README.md.');
  process.exit(1);
}

const suites = ['native', 'loop', 'pressure', 'config', 'resilience', 'continue', 'settings', 'probe', 'http', 'checker'];
for (const suite of suites) {
  const file = `test-${suite}.cjs`;
  console.log(`\nRunning ${file}`);
  const result = spawnSync(executable, [file], {
    cwd: __dirname,
    env: { ...process.env, DSH_INSTALL_DIR: installDir, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) {
    console.error(file, result.error?.message ?? result.signal ?? `exit ${result.status}`);
    process.exit(result.status || 1);
  }
}
console.log(`\n${suites.length} local suites exited successfully.`);
