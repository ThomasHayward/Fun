// Builds the site into dist/: copies static files (HTML, CSS, icons, ...) and compiles TypeScript.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';

const SKIP = new Set(['.git', '.github', 'node_modules', 'dist', 'scripts', 'package.json', 'package-lock.json', 'README.md', '.gitignore']);

rmSync('dist', { recursive: true, force: true });
cpSync('.', 'dist', {
  recursive: true,
  filter: (src) => {
    const name = basename(src);
    return src === '.' || (!SKIP.has(name) && !name.endsWith('.ts') && !name.startsWith('tsconfig'));
  },
});

const tsc = (project) => execFileSync('npx', ['tsc', '-p', project], { stdio: 'inherit' });
tsc('tsconfig.json');
tsc('tsconfig.sw.json');

// Version stamp, so a phone always gets a matching set of files after an update.
// The site and the browser each cache files for a while, and one stale file next to a new one
// (say an old sim-data.js beside a new sim.js) stops the whole app from loading. Every link
// between the app's own files gets ?v=<hash of this build>, so a new build uses all-new URLs.
const app = 'dist/shelf-prep';
const files = readdirSync(app, { recursive: true }).map(String).filter((f) => /\.(js|css|html|json)$/.test(f)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(app, f)));
const v = hash.digest('hex').slice(0, 10);
const stamp = (f, re, fn) => writeFileSync(join(app, f), readFileSync(join(app, f), 'utf8').replace(re, fn));
for (const f of files.filter((x) => x.endsWith('.js') && x !== 'sw.js')) {
  stamp(f, /(\bfrom\s*|\bimport\s*\(\s*)(['"])(\.\/[^'"?]+\.js)\2/g, (_, pre, q, path) => `${pre}${q}${path}?v=${v}${q}`);
}
stamp('index.html', /\b(src|href)="([\w./-]+\.(?:js|css))"/g, (_, attr, path) => `${attr}="${path}?v=${v}"`);
// A new cache name per build also makes the service worker update and drop the old copies.
stamp('sw.js', /bugs-and-drugs-v\d+/, `bugs-and-drugs-${v}`);
console.log(`Built to dist/ (version ${v})`);
