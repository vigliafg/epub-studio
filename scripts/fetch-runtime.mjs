import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Prepara il runtime Python che rende EPUB Studio indipendente da Calibre.
 *
 *   node scripts/fetch-runtime.mjs [--force]
 *
 * Produce:
 *   sidecar/runtime/<platform>-<arch>/python/          (python-build-standalone)
 *   sidecar/runtime/<platform>-<arch>/site-packages/   (ebook_convert + dipendenze)
 *
 * `ebook-convert` su PyPI è un'estrazione automatica del motore di Calibre
 * (pipeline di conversione + modulo oeb/polish), puro Python e senza Qt.
 * Con questo runtime il sidecar funziona su macchine dove Calibre non è
 * installato. Se il runtime non c'è, il sidecar usa calibre-debug o python3.
 */

// ebook-convert 5.x richiede Python 3.12+; 3.13 è la versione con più wheel pronte.
const PY_SERIES = ['3.13', '3.12'];
const PACKAGE = 'ebook-convert==5.0.1';
const RELEASES = 'https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest';

const TRIPLES = {
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc',
};

const force = process.argv.includes('--force');
const platformKey = `${process.platform === 'win32' ? 'win32' : process.platform}-${process.arch}`;
const triple = TRIPLES[platformKey];
if (!triple) {
  console.error(`Piattaforma non supportata: ${platformKey}`);
  process.exit(1);
}

const target = path.join('sidecar', 'runtime', platformKey);
const pythonDir = path.join(target, 'python');
const siteDir = path.join(target, 'site-packages');
const marker = path.join(target, '.ready');

const exists = async (p) => {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
};

async function findAsset() {
  // Nelle CI non autenticate l'API GitHub va in rate limit (403): se il token
  // è disponibile lo si usa, come fa actions/setup-node per le release.
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const headers = { 'User-Agent': 'epub-studio-build', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(RELEASES, { headers });
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);
  const release = await response.json();
  for (const series of PY_SERIES) {
    const wanted = new RegExp(`^cpython-${series.replace('.', '\\.')}\\.\\d+\\+\\d+-${triple}-install_only\\.tar\\.gz$`);
    const matches = (release.assets || [])
      .filter((a) => wanted.test(a.name))
      .sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }));
    if (matches.length) return matches[0];
  }
  throw new Error(`nessun asset Python ${PY_SERIES.join('/')} per ${triple} nella release ${release.tag_name}`);
}

async function download(url, destination) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`download ${response.status}`);
  const total = Number(response.headers.get('content-length') || 0);
  const chunks = [];
  let received = 0;
  for await (const chunk of response.body) {
    chunks.push(chunk);
    received += chunk.length;
    if (total) process.stdout.write(`\r  ${((received / total) * 100).toFixed(0)}%  ${(received / 1e6).toFixed(1)} MB   `);
  }
  process.stdout.write('\n');
  await fs.writeFile(destination, Buffer.concat(chunks));
}

/**
 * Riduce il runtime: via i moduli stdlib che il sidecar non usa e i simboli
 * di debug dell'interprete (python-build-standalone li include).
 * `strip` esiste su Linux/macOS; su Windows viene semplicemente saltato.
 */
async function prune(pythonDir) {
  const stdlib = path.join(pythonDir, 'lib');
  const drop = ['test', 'idlelib', 'ensurepip', 'tkinter', 'pydoc_data', 'lib2to3', 'turtledemo', 'site-packages'];
  for (const name of drop) {
    await fs.rm(path.join(stdlib, `python${process.versions ? '' : ''}`, name), { recursive: true, force: true }).catch(() => {});
  }
  // le versioni variano (python3.13, python3.12): si cerca la cartella stdlib reale
  const entries = await fs.readdir(stdlib).catch(() => []);
  for (const entry of entries) {
    if (!/^python\d+\.\d+$/.test(entry)) continue;
    for (const name of drop) {
      await fs.rm(path.join(stdlib, entry, name), { recursive: true, force: true }).catch(() => {});
    }
    for (const sub of await fs.readdir(path.join(stdlib, entry)).catch(() => [])) {
      await fs.rm(path.join(stdlib, entry, sub, '__pycache__'), { recursive: true, force: true }).catch(() => {});
    }
    await fs.rm(path.join(stdlib, entry, '__pycache__'), { recursive: true, force: true }).catch(() => {});
  }
  await fs.rm(path.join(pythonDir, 'share'), { recursive: true, force: true }).catch(() => {})
  await fs.rm(path.join(pythonDir, 'include'), { recursive: true, force: true }).catch(() => {})

  if (process.platform === 'win32') return;
  const binDir = path.join(pythonDir, 'bin');
  const stripTargets = [];
  for (const dir of [binDir, stdlib]) {
    for (const entry of await fs.readdir(dir).catch(() => [])) {
      if (/\.so(\.\d+)*$/.test(entry) || !entry.includes('.')) stripTargets.push(path.join(dir, entry));
    }
  }
  for (const target of stripTargets) {
    try {
      execFileSync('strip', ['--strip-unneeded', target], { stdio: 'ignore' });
    } catch {
      /* già spogliato o non è un ELF */
    }
  }
}

async function main() {
  if (!force && (await exists(marker))) {
    console.log(`Runtime già presente: ${target} (usa --force per rigenerarlo)`);
    return;
  }
  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });

  const python =
    process.platform === 'win32' ? path.join(pythonDir, 'python.exe') : path.join(pythonDir, 'bin', 'python3');
  let assetName = '(già estratto)';

  if (!(await exists(python))) {
    console.log(`Runtime Python per ${platformKey} (${triple})`);
    const asset = await findAsset();
    assetName = asset.name;
    const archive = path.join(target, path.basename(asset.name));
    console.log(`  scarico ${asset.name} (${(asset.size / 1e6).toFixed(1)} MB)`);
    await download(asset.browser_download_url, archive);

    console.log('  estraggo');
    try {
      execFileSync('tar', ['-xzf', archive, '-C', target], { stdio: 'inherit' });
    } catch {
      execFileSync('tar', ['-xf', archive, '-C', target], { stdio: 'inherit' });
    }
    await fs.rm(archive, { force: true });
  } else {
    console.log(`Interprete già presente in ${pythonDir}`);
  }
  if (!(await exists(python))) throw new Error(`interprete non trovato: ${python}`);

  console.log('  installo ebook_convert + dipendenze');
  execFileSync(
    python,
    [
      '-m', 'pip', 'install',
      '--quiet', '--no-cache-dir', '--progress-bar', 'off',
      '--target', siteDir, PACKAGE,
    ],
    { stdio: 'inherit' },
  );

  console.log('  riduco il runtime');
  await prune(pythonDir);

  const pyVersion = execFileSync(python, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], {
    encoding: 'utf8',
  }).trim();
  await fs.writeFile(
    marker,
    JSON.stringify(
      { platform: platformKey, triple, python: pyVersion, package: PACKAGE, asset: assetName, createdAt: new Date().toISOString() },
      null,
      2,
    ),
  );
  console.log(`Runtime pronto in ${target}`);
}

main().catch((error) => {
  console.error(`\nErrore: ${error.message}`);
  process.exit(1);
});
