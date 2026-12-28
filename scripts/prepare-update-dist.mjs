// SPDX-FileCopyrightText: 2026 Valcyle
// SPDX-License-Identifier: MIT

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function getArg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && index + 1 < process.argv.length) {
    return process.argv[index + 1];
  }
  return fallback;
}

const rawVersion = getArg('version');
if (!rawVersion) {
  console.error('Usage: node scripts/prepare-update-dist.mjs --version <version> --exe <path> [--out update-dist] [--notes <file>] [--keep 5]');
  process.exit(1);
}

const version = rawVersion.replace(/^v/i, '');
if (!/^\d+\.\d+\.\d+/.test(version)) {
  console.error(`Invalid version: ${rawVersion}`);
  process.exit(1);
}

const exePath = path.resolve(getArg('exe', 'build_cmake/Release/launcher.exe'));
const outDir = path.resolve(getArg('out', 'update-dist'));
const repo = getArg('repo', 'Valcyle/Cursor-Launcher');
const cdnBase = getArg('cdn-base', 'https://cdn.mcsmash.net').replace(/\/+$/, '');
const keepCount = Math.max(1, Number(getArg('keep', '5')) || 5);
const notesPath = path.resolve(getArg('notes', path.join('docs', 'releases', `${version}.md`)));

if (!fs.existsSync(exePath)) {
  console.error(`Executable not found: ${exePath}`);
  process.exit(1);
}

function parseSemver(value) {
  const clean = String(value).replace(/^v/i, '').split('+')[0];
  const dashIndex = clean.indexOf('-');
  const mainPart = dashIndex === -1 ? clean : clean.slice(0, dashIndex);
  const prerelease = dashIndex === -1 ? null : clean.slice(dashIndex + 1);
  const numbers = mainPart.split('.').map((part) => Number(part) || 0);
  return { numbers, prerelease };
}

function comparePrerelease(left, right) {
  const leftParts = left.split('.');
  const rightParts = right.split('.');
  const length = Math.max(leftParts.length, rightParts.length);
  for (let i = 0; i < length; i += 1) {
    if (leftParts[i] === undefined) return -1;
    if (rightParts[i] === undefined) return 1;
    const leftNumeric = /^\d+$/.test(leftParts[i]);
    const rightNumeric = /^\d+$/.test(rightParts[i]);
    if (leftNumeric && rightNumeric) {
      const leftNumber = Number(leftParts[i]);
      const rightNumber = Number(rightParts[i]);
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    } else {
      if (leftParts[i] < rightParts[i]) return -1;
      if (leftParts[i] > rightParts[i]) return 1;
    }
  }
  return 0;
}

function compareSemver(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  for (let i = 0; i < 3; i += 1) {
    const n1 = a.numbers[i] || 0;
    const n2 = b.numbers[i] || 0;
    if (n1 !== n2) return n1 < n2 ? -1 : 1;
  }
  if (a.prerelease && !b.prerelease) return -1;
  if (!a.prerelease && b.prerelease) return 1;
  if (!a.prerelease && !b.prerelease) return 0;
  return comparePrerelease(a.prerelease, b.prerelease);
}

function isPrereleaseVersion(value) {
  return parseSemver(value).prerelease !== null;
}

function hashFile(filePath) {
  const data = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    size: data.length
  };
}

async function fetchGithubJson(url) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'cursor-launcher-update-publisher',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub API returned HTTP ${response.status}`);
  }
  return response.json();
}

async function downloadFile(url) {
  const headers = { 'User-Agent': 'cursor-launcher-update-publisher' };
  if (process.env.GITHUB_TOKEN && url.startsWith('https://github.com/')) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(url, { headers, redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

const currentNotes = fs.existsSync(notesPath)
  ? fs.readFileSync(notesPath, 'utf8')
  : `Release ${version}`;
const currentHash = hashFile(exePath);

const candidates = new Map();
candidates.set(version, {
  version,
  prerelease: isPrereleaseVersion(version),
  notes: currentNotes,
  localExe: exePath,
  sha256: currentHash.sha256,
  size: currentHash.size,
  publishedAt: new Date().toISOString()
});

let remoteReleases = [];
try {
  remoteReleases = await fetchGithubJson(`https://api.github.com/repos/${repo}/releases?per_page=30`);
} catch (err) {
  console.warn(`[warn] Could not list GitHub releases (${err.message}); continuing with the current release only.`);
}

for (const release of Array.isArray(remoteReleases) ? remoteReleases : []) {
  if (!release || release.draft || typeof release.tag_name !== 'string') continue;
  if (!release.tag_name.replace(/^v/i, '').match(/^\d+\.\d+\.\d+/)) continue;

  const releaseVersion = release.tag_name.replace(/^v/i, '');
  if (candidates.has(releaseVersion)) continue;

  const exeAsset = Array.isArray(release.assets)
    ? release.assets.find((asset) => typeof asset?.name === 'string' && asset.name.toLowerCase().endsWith('.exe'))
    : null;
  if (!exeAsset || typeof exeAsset.browser_download_url !== 'string') continue;

  let digest = null;
  if (typeof exeAsset.digest === 'string' && exeAsset.digest.startsWith('sha256:')) {
    const candidateDigest = exeAsset.digest.slice(7).toLowerCase();
    if (/^[0-9a-f]{64}$/.test(candidateDigest)) digest = candidateDigest;
  }

  candidates.set(releaseVersion, {
    version: releaseVersion,
    prerelease: Boolean(release.prerelease) || isPrereleaseVersion(releaseVersion),
    notes: typeof release.body === 'string' && release.body.trim() !== '' ? release.body : `Release ${releaseVersion}`,
    downloadUrl: exeAsset.browser_download_url,
    digest,
    size: typeof exeAsset.size === 'number' && exeAsset.size > 0 ? exeAsset.size : undefined,
    publishedAt: release.published_at || release.created_at || new Date().toISOString()
  });
}

const sortedCandidates = [...candidates.values()].sort((a, b) => compareSemver(b.version, a.version));
const betaPick = sortedCandidates[0] || null;
const stablePick = sortedCandidates.find((candidate) => !candidate.prerelease) || null;
const currentEntry = candidates.get(version);

const toInclude = new Map();
for (const candidate of sortedCandidates.slice(0, keepCount)) {
  toInclude.set(candidate.version, candidate);
}
if (betaPick) toInclude.set(betaPick.version, betaPick);
if (stablePick) toInclude.set(stablePick.version, stablePick);
toInclude.set(currentEntry.version, currentEntry);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'launcher', 'channels'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'launcher', 'releases'), { recursive: true });

const prepared = new Map();

for (const candidate of toInclude.values()) {
  const destDir = path.join(outDir, 'launcher', 'releases', candidate.version);
  fs.mkdirSync(destDir, { recursive: true });
  const destExe = path.join(destDir, 'launcher.exe');

  if (candidate.localExe) {
    fs.copyFileSync(candidate.localExe, destExe);
    prepared.set(candidate.version, candidate);
    continue;
  }

  try {
    const buffer = await downloadFile(candidate.downloadUrl);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    if (candidate.digest && candidate.digest !== sha256) {
      throw new Error('GitHub asset digest mismatch');
    }
    if (candidate.size && candidate.size !== buffer.length) {
      throw new Error('GitHub asset size mismatch');
    }
    fs.writeFileSync(destExe, buffer);
    candidate.sha256 = sha256;
    candidate.size = buffer.length;
    prepared.set(candidate.version, candidate);
  } catch (err) {
    fs.rmSync(destDir, { recursive: true, force: true });
    const isRequired = candidate.version === betaPick?.version ||
      candidate.version === stablePick?.version ||
      candidate.version === currentEntry.version;
    if (isRequired) {
      throw new Error(`Failed to prepare release ${candidate.version}: ${err.message}`);
    }
    console.warn(`[warn] Skipping historical release ${candidate.version}: ${err.message}`);
  }
}

function writeChannelManifest(channel, entry) {
  if (!entry || !prepared.has(entry.version)) return;
  const manifest = {
    version: entry.version,
    url: `${cdnBase}/launcher/releases/${entry.version}/launcher.exe`,
    sha256: entry.sha256,
    size: entry.size,
    notes: entry.notes,
    published_at: entry.publishedAt
  };
  fs.writeFileSync(
    path.join(outDir, 'launcher', 'channels', `${channel}.json`),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
}

writeChannelManifest('beta', betaPick);
writeChannelManifest('stable', stablePick);

const headersContent = [
  '/launcher/channels/*',
  '  ! Cache-Control',
  '  Cache-Control: public, max-age=30, must-revalidate',
  '  Access-Control-Allow-Origin: *',
  '',
  '/launcher/releases/*',
  '  ! Cache-Control',
  '  Cache-Control: public, max-age=31536000, immutable',
  ''
].join('\n');
fs.writeFileSync(path.join(outDir, '_headers'), headersContent);

console.log(`Prepared update distribution in ${outDir}`);
console.log(`  beta:   ${betaPick ? betaPick.version : '(none)'}`);
console.log(`  stable: ${stablePick ? stablePick.version : '(none)'}`);
console.log(`  releases: ${[...prepared.keys()].sort(compareSemver).reverse().join(', ')}`);
