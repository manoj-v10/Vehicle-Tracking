import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
await mkdir('dist/public', { recursive: true })
await build({
  entryPoints: ['client/app.tsx'],
  outfile: 'dist/public/app.js',
  bundle: true,
  minify: true,
  target: 'es2022',
  jsx: 'automatic',
  loader: { '.woff2': 'file', '.woff': 'file', '.png': 'file' },
  assetNames: 'assets/[name]-[hash]',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
})
await copyFile('client/index.html', 'dist/public/index.html')
await build({
  entryPoints: ['server/main.ts'],
  outfile: 'dist/server.js',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  packages: 'external',
})
