import { build } from 'esbuild'; import fs from 'node:fs';
const dev = process.argv.includes('--dev'); fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist', { recursive: true });
const c = { bundle: true, sourcemap: dev, minify: !dev, legalComments: 'none', logLevel: 'warning', define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' } };
const has = f => fs.existsSync(f); const jobs = [];
const add = (i, o, x) => has(i) && jobs.push(build({ ...c, entryPoints: [i], outfile: 'dist/' + o, ...x }));
add('src/main/main.ts', 'main.js', { platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' });
add('src/preload/preload.ts', 'preload.js', { platform: 'node', format: 'cjs', external: ['electron'] });
add('src/ai/worker.ts', 'ai.mjs', { platform: 'node', format: 'esm', external: ['onnxruntime-node'], target: 'node22', alias: { sharp: './src/ai/sharp-stub.ts', 'onnxruntime-web/webgpu': './src/ai/sharp-stub.ts', 'onnxruntime-web': './src/ai/sharp-stub.ts' }, banner: { js: "import{createRequire as __cr}from'node:module';import{fileURLToPath as __fu}from'node:url';import{dirname as __dn}from'node:path';const require=__cr(import.meta.url),__filename=__fu(import.meta.url),__dirname=__dn(__filename);" } });
add('src/render/render.ts', 'render.js', { platform: 'browser', format: 'iife', external: ['electron', 'node:*'], target: 'chrome130' });
add('src/ui/main.tsx', 'app.js', { platform: 'browser', format: 'iife', target: 'chrome130', jsx: 'automatic', loader: { '.svg': 'text' } });
add('src/ui/audio-worker.ts', 'audio-worker.js', { platform: 'browser', format: 'iife', target: 'chrome130' });
add('tests/gl/harness.ts', 'test-gl.js', { platform: 'browser', format: 'iife', target: 'chrome130' });
await Promise.all(jobs);
for (const f of ['index.html', 'render.html', 'style.css']) if (has('src/ui/' + f)) fs.copyFileSync('src/ui/' + f, 'dist/' + f);
if (has('assets')) fs.cpSync('assets', 'dist/assets', { recursive: true });
if (has('node_modules/@mediapipe/tasks-vision/wasm')) { fs.mkdirSync('dist/mediapipe', { recursive: true }); for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) fs.copyFileSync('node_modules/@mediapipe/tasks-vision/wasm/' + f, 'dist/mediapipe/' + f); }

if (has('node_modules/espeak-ng/dist/espeak-ng.wasm')) fs.copyFileSync('node_modules/espeak-ng/dist/espeak-ng.wasm', 'dist/espeak-ng.wasm');
if (!dev) await import('./licenses.mjs');
