import { readFileSync, realpathSync } from 'node:fs'
import { posix, resolve, sep } from 'node:path'
import { defineConfig } from 'vite'
import { projects, assetPaths } from './src/catalog.js'

// Dev serves public/ normally. Production ships only the declared task inputs.
function taskAssets() {
  let root
  return {
    name: 'roboink-task-assets',
    apply: 'build',
    configResolved(config) { root = realpathSync(config.publicDir) },
    buildStart() {
      const files = ['mark.svg', 'licenses/mujoco.txt', 'licenses/three.txt', ...projects.flatMap(assetPaths)]
      for (const path of new Set(files)) {
        if (/[:\\\0]/.test(path) || path.startsWith('/') || path.split('/').includes('..')) {
          throw new Error('Expected a relative asset path inside public/: ' + path)
        }
        const file = realpathSync(resolve(root, path))
        if (!file.startsWith(root + sep)) throw new Error('Asset resolves outside public/: ' + path)
        this.emitFile({ type: 'asset', fileName: posix.normalize(path), source: readFileSync(file) })
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [taskAssets()],
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 850, copyPublicDir: false },
})
