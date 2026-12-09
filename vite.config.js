import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cp, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const publicBeta = mode === 'public-beta'
  let root, output
  return {
  publicDir: publicBeta ? false : 'public',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'jarloc-public-beta-assets',
      configResolved(config) { root = config.root; output = path.resolve(config.root, config.build.outDir) },
      transformIndexHtml(html) {
        return publicBeta ? html.replace(/\s*<script src="https:\/\/cjrtnc\.leaningtech\.com\/3\.0\/cj3loader\.js"><\/script>/, '') : html
      },
      async writeBundle() {
        for (const name of ['LICENSE', 'LICENSING.md', 'THIRD_PARTY_NOTICES.txt']) {
          await copyFile(path.join(root, name), path.join(output, name))
        }
        if (!publicBeta) return
        // Explicit asset list: no ASM engine, lab files, environment files or repository history.
        await copyFile(path.join(root, 'public/logo.png'), path.join(output, 'logo.png'))
        await mkdir(path.join(output, 'assets'), { recursive: true })
        for (const asset of ['logo-cube.png', 'favicon.png', 'icon-json.png', 'icon-quests.png', 'icon-folder-scan.png', 'icon-key.png', 'og-image.jpg']) {
          await copyFile(path.join(root, 'public/assets', asset), path.join(output, 'assets', asset))
        }
        await cp(path.join(root, 'public/jarloc'), path.join(output, 'jarloc'), { recursive: true })
      },
    },
  ],
  }
})
