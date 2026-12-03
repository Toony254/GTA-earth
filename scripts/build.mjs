import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import esbuild from 'esbuild';

const root = process.cwd();
const distDir = resolve(root, 'dist');
const assetsDir = resolve(distDir, 'assets');

mkdirSync(assetsDir, { recursive: true });

// 1. Type-check with TypeScript
execFileSync(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit'], {
  stdio: 'inherit',
});

// 2. Bundle with esbuild (pure binary, no blocked .node addons)
await esbuild.build({
  entryPoints: [resolve(root, 'src/main.ts')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  outfile: resolve(assetsDir, 'main.js'),
  loader: {
    '.css': 'css',
  },
});

// 3. Emit production index.html pointing to bundled JS & CSS
const srcHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
const prodHtml = srcHtml
  .replace(
    '</head>',
    '  <link rel="stylesheet" href="./assets/main.css" />\n</head>'
  )
  .replace(
    '<script type="module" src="/src/main.ts"></script>',
    '<script type="module" src="./assets/main.js"></script>'
  );

cpSync(resolve(root, 'public'), distDir, { recursive: true });
writeFileSync(resolve(distDir, 'index.html'), prodHtml, 'utf8');
console.log('Build succeeded -> dist/index.html, dist/assets/main.js, dist/assets/main.css');
