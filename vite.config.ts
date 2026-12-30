import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { prePaintThemes } from './src/theme/themes'

/**
 * Puts every theme's variables into the pre-paint script in index.html, read
 * from the module the app uses, so the two cannot drift apart.
 */
function appearanceDefaults(): Plugin {
  return {
    name: 'appearance-defaults',
    transformIndexHtml: (html) =>
      html.replace(
        '/*__APPEARANCE_THEMES__*/ null',
        JSON.stringify(prePaintThemes()),
      ),
  }
}

/**
 * The bug report form shows this build's id. CI builds on GitHub Actions, which
 * sets GITHUB_SHA; local builds keep "Not available" unless VITE_APP_BUILD_ID
 * is set by hand.
 */
const buildId =
  process.env.VITE_APP_BUILD_ID ?? process.env.GITHUB_SHA?.slice(0, 12) ?? ''

export default defineConfig({
  plugins: [react(), tailwindcss(), appearanceDefaults()],
  define: {
    'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(buildId),
    // The catalog files are read just before this bundle is built.
    __CATALOG_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
