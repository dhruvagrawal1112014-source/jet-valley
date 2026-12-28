// Bundles src/ and three.js into self-contained pages: dist/index.html to download and play,
// dist/online/index.html to publish as a web page, where saving a recorded video is not possible.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const source = readFileSync('src/index.html', 'utf8');
// Barlow Condensed, SIL Open Font License 1.1, (c) 2017 The Barlow Project Authors.
const fonts = [['italic', 800, '800-italic'], ['normal', 600, '600-normal']].map(([style, weight, file]) =>
  `@font-face{font-family:Barlow Condensed;font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-${file}.woff2`, 'base64')})}`).join('\n  ');
const about = '<meta name="claude:search" content="A 3D jet fighter game. Fly through an endless river valley with cities and bridges, shoot down waves of enemy jets and airships, do loops and rolls for combo points, finish missions and unlock new jets. The sky changes from sunset to night, storm and sunrise, and crashes replay in slow motion. Works with a keyboard or a touch screen.">';
for (const online of [false, true]) {
  const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, define: { ONLINE: String(online) } });
  const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  let html = source.replace('/*FONTS*/', () => `/* Barlow Condensed, SIL Open Font License 1.1, (c) 2017 The Barlow Project Authors */\n  ${fonts}`).replace('<!--BUNDLE-->', () => `<script>${js}</script>`);
  if (online) html = html.replace(',viewport-fit=cover', '').replace('</title>', `</title>\n${about}`);
  const folder = online ? 'dist/online' : 'dist';
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/index.html`, html);
  console.log(`${folder}/index.html ${(html.length / 1024).toFixed(0)} KB`);
}
