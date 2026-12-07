import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    // The three.js vendor chunk is about 0.97 MB minified and the clipper chunk 0.53 MB (WASM embedded). Both are
    // separate chunks; three is only fetched when the 3D preview opens
    // and neither can be split further, so the warning limit is raised for them on purpose.
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React must not end up inside the three chunk (it would then load with the first page).
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 40 },
            { name: 'three', test: /node_modules[\\/](three|@react-three|three-stdlib|@use-gesture|zustand|its-fine|react-use-measure|suspend-react|meshline|troika[^\\/]*|webgl-sdf-generator|bidi-js|maath|camera-controls|stats-gl|tunnel-rat|hls\.js|detect-gpu|three-mesh-bvh|@monogrid)[\\/]/, priority: 30 },
            { name: 'clipper', test: /node_modules[\\/]js-angusj-clipper[\\/]/, priority: 20 },
            { name: 'jszip', test: /node_modules[\\/](jszip|pako|lie|immediate|readable-stream|setimmediate|core-util-is|inherits|isarray|safe-buffer|string_decoder|util-deprecate)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
})
