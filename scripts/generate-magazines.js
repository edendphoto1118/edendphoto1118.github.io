const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { storySourceDir, storySiteDir } = require('./story-source');

const rootDir = path.resolve(__dirname, '..');
const worksDir = path.join(rootDir, 'images', 'works');
const essentialsDir = path.join(worksDir, 'essentials');
const nightIssueDir = path.join(worksDir, 'night issue');
const outputFile = path.join(rootDir, 'magazines-data.js');
const toneAnalyzer = path.join(__dirname, 'analyze-essentials-tone.py');
const previewGenerator = path.join(__dirname, 'generate-previews.py');
const previewsDir = path.join(rootDir, 'images', 'previews', 'works');
const pythonExecutable = process.env.EDEN_PYTHON || 'C:\\Users\\syding\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\python\\python.exe';
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const videoExtensions = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const mediaExtensions = new Set([...imageExtensions, ...videoExtensions]);

function getIncomingVolumeNumber(folderName) {
  const match = folderName.match(/^(?:vol|cover)[\s._-]*(\d+)$/i);
  const volume = match ? Number(match[1]) : null;
  return Number.isSafeInteger(volume) && volume > 0 ? volume : null;
}

function getVolumeNumber(folderName) {
  if (folderName === 'cover') return 1;
  const match = folderName.match(/^cover(\d+)$/i);
  return match ? Number(match[1]) : null;
}

function getCoverFolderName(volume) {
  return volume === 1 ? 'cover' : `cover${volume}`;
}

function normalizeIncomingFolders() {
  const renamed = [];
  const entries = fs.readdirSync(worksDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());

  entries.forEach((entry) => {
    const volume = getIncomingVolumeNumber(entry.name);
    if (!volume) return;

    const targetName = getCoverFolderName(volume);
    if (entry.name.toLowerCase() === targetName.toLowerCase()) return;

    const sourcePath = path.join(worksDir, entry.name);
    const targetPath = path.join(worksDir, targetName);

    if (fs.existsSync(targetPath)) {
      console.warn(`Skipped ${entry.name}: ${targetName} already exists.`);
      return;
    }

    fs.renameSync(sourcePath, targetPath);
    renamed.push(`${entry.name} -> ${targetName}`);
  });

  return renamed;
}

function naturalPageSort(a, b) {
  const pageA = Number.parseInt(path.basename(a, path.extname(a)), 10);
  const pageB = Number.parseInt(path.basename(b, path.extname(b)), 10);

  if (Number.isFinite(pageA) && Number.isFinite(pageB) && pageA !== pageB) {
    return pageA - pageB;
  }

  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function getEssentialNumber(fileName) {
  const match = fileName.match(/^essentials\s*\((\d+)\)\.[^.]+$/i);
  return match ? Number(match[1]) : null;
}

function normalizeEssentialFiles() {
  if (!fs.existsSync(essentialsDir)) return [];

  const renamed = [];
  const files = fs.readdirSync(essentialsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((fileName) => imageExtensions.has(path.extname(fileName).toLowerCase()));

  const usedNumbers = new Set(files.map(getEssentialNumber).filter(Boolean));
  let nextNumber = 1;

  files
    .filter((fileName) => !getEssentialNumber(fileName))
    .sort(naturalPageSort)
    .forEach((fileName) => {
      while (usedNumbers.has(nextNumber)) nextNumber++;

      const extension = path.extname(fileName).toLowerCase();
      const targetName = `essentials (${nextNumber})${extension}`;
      const sourcePath = path.join(essentialsDir, fileName);
      const targetPath = path.join(essentialsDir, targetName);

      if (fs.existsSync(targetPath)) {
        throw new Error(`Cannot rename ${fileName} to ${targetName}: target file already exists.`);
      }

      fs.renameSync(sourcePath, targetPath);
      usedNumbers.add(nextNumber);
      renamed.push(`${fileName} -> ${targetName}`);
      nextNumber++;
    });

  return renamed;
}

function buildEssentials() {
  if (!fs.existsSync(essentialsDir)) return [];

  const files = fs.readdirSync(essentialsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((fileName) => imageExtensions.has(path.extname(fileName).toLowerCase()))
    .sort((a, b) => {
      const numberA = getEssentialNumber(a);
      const numberB = getEssentialNumber(b);
      if (numberA && numberB && numberA !== numberB) return numberA - numberB;
      if (numberA && !numberB) return -1;
      if (!numberA && numberB) return 1;
      return naturalPageSort(a, b);
    });

  return sortEssentialsByTone(files);
}

function buildNightIssue() {
  if (!fs.existsSync(nightIssueDir)) return [];

  return fs.readdirSync(nightIssueDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((fileName) => imageExtensions.has(path.extname(fileName).toLowerCase()))
    .sort(naturalPageSort);
}

function sortEssentialsByTone(files) {
  if (!files.length || !fs.existsSync(toneAnalyzer) || !fs.existsSync(pythonExecutable)) return files;

  const result = spawnSync(pythonExecutable, [toneAnalyzer, essentialsDir, ...files], {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000
  });

  if (result.status !== 0) {
    const errorText = [result.stderr, result.stdout].filter(Boolean).join('\n').trim();
    console.warn(`Tone sorting skipped: ${errorText}`);
    return files;
  }

  try {
    const tones = JSON.parse(result.stdout);
    const sortedFiles = tones.map((item) => item.file).filter((fileName) => files.includes(fileName));
    const missingFiles = files.filter((fileName) => !sortedFiles.includes(fileName));
    return [...sortedFiles, ...missingFiles];
  } catch (error) {
    console.warn(`Tone sorting skipped: ${error.message}`);
    return files;
  }
}

function buildStories() {
  const sourceDir = fs.existsSync(storySourceDir) ? storySourceDir : storySiteDir;
  if (!fs.existsSync(sourceDir)) return [];
  return fs.readdirSync(sourceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => naturalPageSort(a.name, b.name))
    .map((entry) => {
      const folder = path.join(sourceDir, entry.name);
      const pages = fs.readdirSync(folder, { withFileTypes: true })
        .filter((file) => file.isFile() && imageExtensions.has(path.extname(file.name).toLowerCase()))
        .map((file) => file.name).sort(naturalPageSort);
      if (!pages.length) return null;
      if (sourceDir !== storySiteDir) {
        const destination = path.join(storySiteDir, entry.name);
        fs.mkdirSync(destination, { recursive: true });
        pages.forEach((file) => {
          const source = path.join(folder, file);
          const target = path.join(destination, file);
          const stats = fs.statSync(source);
          if (!fs.existsSync(target) || fs.statSync(target).size !== stats.size || fs.statSync(target).mtimeMs < stats.mtimeMs) {
            fs.copyFileSync(source, target);
            fs.utimesSync(target, stats.atime, stats.mtime);
          }
        });
      }
      return { id: entry.name, title: `STORY ${entry.name}`, path: `images/works/the-story/${encodeURIComponent(entry.name)}/`, pages };
    }).filter(Boolean);
}

function generatePreviews() {
  if (!fs.existsSync(previewGenerator) || !fs.existsSync(pythonExecutable)) return;

  const result = spawnSync(pythonExecutable, [previewGenerator, worksDir, previewsDir], {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 600000
  });

  if (result.status !== 0) {
    const errorText = [result.stderr, result.stdout].filter(Boolean).join('\n').trim();
    console.warn(`Preview generation skipped: ${errorText}`);
    return;
  }

  if (result.stdout.trim()) console.log(result.stdout.trim());
}

function buildMagazine(folderName) {
  const volume = getVolumeNumber(folderName);
  if (!volume) return null;

  const folderPath = path.join(worksDir, folderName);
  const pages = fs.readdirSync(folderPath)
    .filter((fileName) => mediaExtensions.has(path.extname(fileName).toLowerCase()))
    .sort(naturalPageSort);

  if (pages.length === 0) return null;

  const paddedVolume = String(volume).padStart(2, '0');
  return {
    id: `vol-${paddedVolume}`,
    volume,
    title: `ISSUE ${paddedVolume}`,
    path: `images/works/${folderName}/`,
    pages,
    noShadow: volume === 3
  };
}

const renamedFolders = normalizeIncomingFolders();
const renamedEssentials = normalizeEssentialFiles();
const stories = buildStories();
generatePreviews();

const magazines = fs.readdirSync(worksDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => buildMagazine(entry.name))
  .filter(Boolean)
  .sort((a, b) => a.volume - b.volume);
const essentials = buildEssentials();
const nightIssue = buildNightIssue();

const output = `// Auto-generated by scripts/generate-magazines.js. Do not edit manually.
// Add folders named VOL.07, VOL.08, etc. under images/works, then run the generator.
globalThis.EDEN_ESSENTIALS = ${JSON.stringify(essentials, null, 2)};
globalThis.EDEN_NIGHT_ISSUE = ${JSON.stringify(nightIssue, null, 2)};
globalThis.EDEN_STORIES = ${JSON.stringify(stories, null, 2)};
globalThis.EDEN_MAGAZINES = ${JSON.stringify(magazines, null, 2)};
`;

fs.writeFileSync(outputFile, output, 'utf8');

if (renamedFolders.length) {
  console.log(`Renamed folders: ${renamedFolders.join(', ')}`);
}
if (renamedEssentials.length) {
  console.log(`Renamed essentials: ${renamedEssentials.join(', ')}`);
}
console.log(`Generated ${path.relative(rootDir, outputFile)} with ${essentials.length} essentials, ${nightIssue.length} night issue images, and ${magazines.length} magazines.`);
