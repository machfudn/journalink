import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {
    tag: '',
    ref: '',
    repo: '',
    artifactsDir: 'release-artifacts',
    out: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tag' && i + 1 < argv.length) {
      args.tag = argv[++i];
    } else if (arg === '--ref' && i + 1 < argv.length) {
      args.ref = argv[++i];
    } else if (arg === '--repo' && i + 1 < argv.length) {
      args.repo = argv[++i];
    } else if (arg === '--artifacts-dir' && i + 1 < argv.length) {
      args.artifactsDir = argv[++i];
    } else if (arg === '--out' && i + 1 < argv.length) {
      args.out = argv[++i];
    }
  }

  return args;
}

function runGit(gitArgs) {
  return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function tryRunGit(gitArgs) {
  try {
    return runGit(gitArgs);
  } catch {
    return '';
  }
}

function detectRepo() {
  const remoteUrl = tryRunGit(['remote', 'get-url', 'origin']);
  const match = remoteUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return match ? match[1] : 'machfudn/journalink';
}

function refExists(ref) {
  if (!ref) return false;
  try {
    execFileSync('git', ['rev-parse', '--verify', ref], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function categorizeCommits(rawLog) {
  const features = [];
  const fixes = [];
  const others = [];

  if (!rawLog) {
    return { features, fixes, others };
  }

  const conventionalRegex = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i;

  for (const line of rawLog.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\x1f');
    if (parts.length < 3) continue;

    const [, shortSha, subject] = parts;
    const match = subject.match(conventionalRegex);

    if (match) {
      const type = match[1].toLowerCase();
      const scope = match[2] ? match[2].trim() : '';
      const isBreaking = Boolean(match[3]);
      const description = match[4].trim();

      const breakingPrefix = isBreaking ? '**[BREAKING]** ' : '';
      const scopePrefix = scope ? `**${scope}:** ` : '';
      const entry = `- ${breakingPrefix}${scopePrefix}${description} (\`${shortSha}\`)`;

      if (type === 'feat') {
        features.push(entry);
      } else if (type === 'fix') {
        fixes.push(entry);
      } else {
        others.push(entry);
      }
    } else {
      others.push(`- ${subject.trim()} (\`${shortSha}\`)`);
    }
  }

  return { features, fixes, others };
}

function buildArtifactsSection(artifactsDir) {
  if (!artifactsDir || !fs.existsSync(artifactsDir)) return '';

  const entries = fs
    .readdirSync(artifactsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const fullPath = path.join(artifactsDir, entry.name);
      const stat = fs.statSync(fullPath);
      return { name: entry.name, size: stat.size };
    })
    .filter((file) => /\.(apk|aab)$/i.test(file.name) || file.name === 'SHA256SUMS.txt')
    .sort((a, b) => a.name.localeCompare(b.name));

  const hasBinaries = entries.some((file) => /\.(apk|aab)$/i.test(file.name));
  if (!hasBinaries) return '';

  const lines = [
    '## 📦 Unduhan & Verifikasi',
    '',
    '| File | Ukuran | Keterangan |',
    '| :--- | ---: | :--- |',
  ];

  for (const file of entries) {
    let description = 'File rilis';
    if (file.name.endsWith('-debug.apk')) {
      description = 'Installer Android (Debug build)';
    } else if (file.name.endsWith('.apk')) {
      description = 'Installer Android (Signed release)';
    } else if (file.name.endsWith('.aab')) {
      description = 'Android App Bundle (Play Store)';
    } else if (file.name === 'SHA256SUMS.txt') {
      description = 'Checksum SHA-256 untuk verifikasi integritas';
    }
    lines.push(`| \`${file.name}\` | ${formatBytes(file.size)} | ${description} |`);
  }

  if (entries.some((file) => file.name === 'SHA256SUMS.txt')) {
    lines.push(
      '',
      'Verifikasi checksum setelah mengunduh:',
      '```bash',
      '# Linux / macOS',
      'sha256sum -c SHA256SUMS.txt',
      '```',
      '```powershell',
      '# Windows (PowerShell)',
      'Get-FileHash *.apk,*.aab -Algorithm SHA256',
      '```',
    );
  }

  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetRef = args.ref || (refExists(args.tag) ? args.tag : 'HEAD');
  const displayTag =
    args.tag ||
    tryRunGit(['describe', '--tags', '--exact-match', targetRef]) ||
    'dev';
  const repo = args.repo || detectRepo();

  const prevTag = refExists(targetRef)
    ? tryRunGit(['describe', '--tags', '--abbrev=0', `${targetRef}^`])
    : '';

  const logArgs = ['log', '--no-merges', '--format=%H%x1f%h%x1f%s'];
  if (prevTag) {
    logArgs.push(`${prevTag}..${targetRef}`);
  } else {
    logArgs.push(targetRef);
  }

  const rawLog = tryRunGit(logArgs);
  const { features, fixes, others } = categorizeCommits(rawLog);

  const sections = [`# Journalink Mobile ${displayTag}`];

  if (features.length > 0) {
    sections.push('', '## ✨ Fitur Baru', '', ...features);
  }
  if (fixes.length > 0) {
    sections.push('', '## 🐛 Perbaikan Bug', '', ...fixes);
  }
  if (others.length > 0) {
    sections.push('', '## 🔧 Perubahan Lainnya', '', ...others);
  }
  if (features.length === 0 && fixes.length === 0 && others.length === 0) {
    sections.push('', 'Tidak ada perubahan commit baru pada rentang rilis ini.');
  }

  const artifactsSection = buildArtifactsSection(args.artifactsDir);
  if (artifactsSection) {
    sections.push('', artifactsSection);
  }

  const changelogUrl = prevTag
    ? `https://github.com/${repo}/compare/${prevTag}...${displayTag}`
    : `https://github.com/${repo}/commits/${displayTag}`;

  sections.push('', `**Changelog Lengkap:** ${changelogUrl}`, '');

  const output = sections.join('\n');

  if (args.out) {
    fs.writeFileSync(args.out, output, 'utf8');
  } else {
    process.stdout.write(output);
  }
}

main();
