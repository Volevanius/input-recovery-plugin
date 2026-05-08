// Build a release zip of the extension. Used both locally (`npm run package`)
// and from the GitHub Actions release workflow.
import { execSync } from 'node:child_process';
import { readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const dist = resolve(root, 'dist');

const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
const version = process.env.RELEASE_VERSION || manifest.version;
const zipName = `input-recovery-plugin-v${version}.zip`;
const zipPath = resolve(dist, zipName);

if (existsSync(dist)) rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Only ship the runtime files. Excludes test/, .github/, scripts/, dist/,
// node_modules/, package*.json - none of which the unpacked extension needs.
const include = ['manifest.json', 'src', 'icons', 'README.md', 'LICENSE'];
const present = include.filter((p) => existsSync(resolve(root, p)));

execSync(`zip -r ${JSON.stringify(zipPath)} ${present.map((p) => JSON.stringify(p)).join(' ')}`, {
  cwd: root,
  stdio: 'inherit',
});

console.log(`\nBuilt ${zipPath}`);
