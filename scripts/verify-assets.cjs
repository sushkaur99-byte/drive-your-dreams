const fs = require('fs');

const dataContent = fs.readFileSync('src/data.ts', 'utf8');
const pagesContent = fs.readFileSync('src/pages.tsx', 'utf8');

const regex = /["'](\/(?:images|videos)\/[^"']+)["']/g;
const paths = new Set();
let match;
while ((match = regex.exec(dataContent)) !== null) {
  paths.add(match[1]);
}
while ((match = regex.exec(pagesContent)) !== null) {
  paths.add(match[1]);
}

const missing = [];
const found = [];

for (const p of paths) {
  const filePath = 'public' + p;
  if (fs.existsSync(filePath)) {
    found.push(p);
  } else {
    missing.push(p);
  }
}

console.log('--- ASSET VERIFICATION REPORT ---');
console.log('Found (' + found.length + '):');
found.forEach(f => console.log('  [OK] ' + f));
if (missing.length > 0) {
  console.log('Missing (' + missing.length + '):');
  missing.forEach(m => console.log('  [FAIL] ' + m));
  process.exit(1);
} else {
  console.log('\nAll ' + found.length + ' assets exist on disk and resolve correctly!');
}
