'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const dataDir = path.join(__dirname, 'data');
const manifestPath = path.join(dataDir, 'manifest.json');
if (!fs.existsSync(manifestPath)) throw new Error('NFL data manifest is missing.');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!manifest.ok) throw new Error('Refusing to pack datasets from a failed fetch manifest.');
const archive = '/tmp/gridiron-edge/raw-data.tar.gz';
fs.mkdirSync(path.dirname(archive), { recursive: true });
execFileSync('tar', ['-czf', archive, '-C', __dirname, 'data'], { stdio: 'inherit' });
const size = fs.statSync(archive).size;
console.log(`Packed validated NFL source bundle: ${(size / 1024 / 1024).toFixed(2)} MB.`);
if (size > 900 * 1024 * 1024) throw new Error('Raw data bundle exceeds the 900 MB safety ceiling for the free storage allowance.');
// Build a deterministic, manifest-free source archive. Its content hash stays
// stable across refreshes when the actual source datasets have not changed,
// allowing multiple game freezes to share one immutable Blob object.
const evidenceArchive = '/tmp/gridiron-edge/pregame-source.tar.gz';
execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner',
  '--exclude=data/manifest.json', '-czf', evidenceArchive, '-C', __dirname, 'data'], { stdio: 'inherit' });
const evidenceSize = fs.statSync(evidenceArchive).size;
console.log(`Packed deterministic pregame source archive: ${(evidenceSize / 1024 / 1024).toFixed(2)} MB.`);
if (evidenceSize > 900 * 1024 * 1024) throw new Error('Pregame source archive exceeds the 900 MB safety ceiling.');
