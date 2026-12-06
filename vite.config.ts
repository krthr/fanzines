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
      'gsap',
      'gsap/ScrollTrigger',
    ],
  },

  server: {
    watch: {
      ignored: ['**/storage/**', '**/tmp/**'],
    },
  },
})
