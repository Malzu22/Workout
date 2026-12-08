import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('www', { recursive: true, force: true });
mkdirSync('www', { recursive: true });
cpSync('src/index.html', 'www/index.html');
cpSync('public', 'www', { recursive: true });
const opts = {
  entryPoints: { app: 'src/app.js', styles: 'src/app.css' },
  bundle: true, minify: true, sourcemap: false, outdir: 'www', target: ['chrome100'],
  loader: { '.woff2': 'file', '.woff': 'file' }, assetNames: 'fonts/[name]-[hash]', logLevel: 'info'
};
if (process.argv.includes('--serve')) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: 'www', port: 5173 });
  console.log('http://localhost:' + port);
} else {
  await esbuild.build(opts);
}
