import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import adonisjs from '@adonisjs/vite/client'

export default defineConfig({
  plugins: [
    vue({
      template: {
        transformAssetUrls: {
          includeAbsolute: false,
        },
      },
    }),
    adonisjs({
      entryPoints: ['inertia/app.ts'],
      serverEntryPoints: ['inertia/ssr.ts'],
      reload: ['resources/views/**/*.edge'],
    }),
  ],

  resolve: {
    alias: {
      '~/': `${import.meta.dirname}/inertia/`,
      '@generated': `${import.meta.dirname}/.adonisjs/client/`,
    },
  },

  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'site-shell',
                  // Consolidate shared layout, navigation chrome, and tiny shared preview styles
                  // into one cached stylesheet instead of emitting many small render-blocking CSS files.
                  test: /inertia[\\/](?:css[\\/](?:fanzines|fonts)\.css|layouts[\\/]fanzines\.vue|components[\\/](?:site_header|site_footer|locale_switch|localized_link|seo_head|pwa_install_modal)\.vue|components[\\/]ui[\\/](?:modal|dropdown_menu|icon|client_only)\.vue|components[\\/]zine[\\/](?:zine_toaster|layout_preview)\.vue)/,
                },
              ],
            },
          },
        },
      },
    },
  },

  optimizeDeps: {
    include: [
      'vue-konva',
      'vue-konva/core',
      'jspdf',
      'konva',
      'konva/lib/Group',
      'konva/lib/Layer',
      'konva/lib/Stage',
      'konva/lib/Shape',
      'konva/lib/shapes/Image',
      'konva/lib/shapes/Rect',
      'konva/lib/shapes/Text',
      'konva/lib/shapes/Transformer',
    ],
  },

  server: {
    watch: {
      ignored: ['**/storage/**', '**/tmp/**'],
    },
  },
})
