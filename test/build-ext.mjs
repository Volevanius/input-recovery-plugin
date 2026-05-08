// Copy the extension into test/.tmp/ext and patch the manifest so the
// content script auto-loads on the local fixture origin without driving the
// options-page permission dialog. The shipped extension is left untouched.
import { cpSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '..');
const DST = resolve(here, '.tmp/ext');

rmSync(DST, { recursive: true, force: true });
mkdirSync(DST, { recursive: true });

// Only copy the runtime files - skip node_modules, test, .git, .github.
for (const entry of ['manifest.json', 'src', 'icons', 'README.md']) {
  cpSync(resolve(SRC, entry), resolve(DST, entry), { recursive: true });
}

const manifestPath = resolve(DST, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

manifest.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*'];
delete manifest.optional_host_permissions;
manifest.content_scripts = [
  {
    matches: ['http://127.0.0.1/*', 'http://localhost/*'],
    js: ['src/selectors.js', 'src/recorder.js', 'src/content.js'],
    run_at: 'document_idle',
    all_frames: true,
  },
];

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Patched test extension at', DST);
