/** Keep only the ONNX Runtime binaries of the packaged platform. */
const fs = require('node:fs'), path = require('node:path');
exports.default = async c => {
  const os = c.electronPlatformName, arch = { 1: 'x64', 3: 'arm64' }[c.arch] ?? 'x64'; const res = c.packager.getResourcesDir(c.appOutDir), d = path.join(res, 'app.asar.unpacked/node_modules/onnxruntime-node/bin/napi-v6');
  for (const o of fs.readdirSync(d)) if (o !== os) fs.rmSync(path.join(d, o), { recursive: true }); else for (const a of fs.readdirSync(path.join(d, o))) if (a !== arch) fs.rmSync(path.join(d, o, a), { recursive: true });
};
