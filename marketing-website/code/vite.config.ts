import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

/**
 * The response headers vercel.json sets on every path (source "/(.*)"): the
 * security headers and the noindex header. `npm run preview` sends the same
 * ones, so the Content Security Policy can be checked locally before a deploy.
 */
function vercelHeaders(): Record<string, string> {
  const config = JSON.parse(
    readFileSync(path.resolve(__dirname, 'vercel.json'), 'utf8'),
  ) as { headers?: { source: string; headers: { key: string; value: string }[] }[] }
  const everyPath = config.headers?.find((rule) => rule.source === '/(.*)')
  return Object.fromEntries((everyPath?.headers ?? []).map((h) => [h.key, h.value]))
}

/**
 * Fail the build when an inline script in the built index.html is not allowed
 * by the Content Security Policy, so a changed script can't ship and then be
 * blocked by the browser without anyone noticing. JSON-LD blocks are data, not
 * scripts, so the policy doesn't apply to them and they are skipped.
 */
function checkCspScriptHashes(csp: string): Plugin {
  return {
    name: 'check-csp-script-hashes',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const live = html.replace(/<!--[\s\S]*?-->/g, '')
        for (const [, attrs, body] of live.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
          if (/\bsrc=/.test(attrs) || /type="application\/ld\+json"/.test(attrs)) continue
          const source = `'sha256-${createHash('sha256').update(body).digest('base64')}'`
          if (!csp.includes(source)) {
            throw new Error(
              `An inline script in index.html is not allowed by the Content-Security-Policy in vercel.json. Add ${source} to its script-src.`,
            )
          }
        }
        return html
      },
    },
  }
}

/**
 * Inject a <link rel="modulepreload"> for a code-split chunk that Vite would
 * otherwise only fetch when an import() statement executes. The chunk's
 * filename includes a content hash, so we look it up by prefix during the
 * generateBundle hook (build-time only).
 *
 * Use this for chunks that are reachable from a route on the user's critical
 * path (Hero's <CardScene>) but are imported via React.lazy — without this
 * hint the fetch is gated on the entry bundle parsing + executing the import.
 */
function preloadDynamicChunk(chunkPrefix: string): Plugin {
  let assetPath: string | null = null
  return {
    name: `preload-dynamic-${chunkPrefix}`,
    apply: 'build',
    generateBundle(_, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (fileName.startsWith(`assets/${chunkPrefix}-`) && fileName.endsWith('.js')) {
          assetPath = fileName
          return
        }
      }
    },
    transformIndexHtml(html) {
      if (!assetPath) return html
      // The existing 2 spaces preceding </head> + our 2 leading spaces here
      // yields the 4-space indent the surrounding <link>s already use.
      // A replacer function, so a `$` in the inserted text is never read as
      // a replacement pattern.
      const tag = `  <link rel="modulepreload" crossorigin href="/${assetPath}">\n  </head>`
      return html.replace('</head>', () => tag)
    },
  }
}

/**
 * Inline the entry CSS chunk directly into <head> as a <style> block, then
 * remove its emitted asset file and the <link rel="stylesheet"> Vite injected.
 *
 * Eliminates one render-blocking request (`assets/index-*.css`) from the
 * critical path. Trade: HTML grows by ~7 kB gzipped; CSS no longer caches as
 * a separate hashed asset. Acceptable because the entry CSS is small and the
 * HTML response is already `Cache-Control: no-cache` per the deploy config.
 *
 * Only matches `assets/index-*.css` (the entry chunk) — other CSS chunks
 * emitted by future code splits remain on disk as normal assets.
 */
function inlineEntryCss(): Plugin {
  let cssFileName: string | null = null
  let cssSource: string | null = null
  return {
    name: 'inline-entry-css',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (fileName.startsWith('assets/index-') && fileName.endsWith('.css')) {
          const asset = bundle[fileName]
          if (asset.type === 'asset' && typeof asset.source === 'string') {
            cssFileName = fileName
            cssSource = asset.source
            delete bundle[fileName]
          }
          return
        }
      }
    },
    // `order: 'post'` runs this after Vite's built-in HTML transformation
    // which is what injects the <link rel="stylesheet"> tag — so our regex
    // has something to match. Without it our hook runs first and the link
    // is added later, leaving a stale request for the deleted CSS file.
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!cssFileName || !cssSource) return html
        const escapedName = cssFileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const linkRegex = new RegExp(
          `\\s*<link[^>]*href="/${escapedName}"[^>]*>`,
          'g',
        )
        // `</style` inside the CSS (in a string or a comment) would end the
        // <style> element early and turn the rest into HTML, so it is escaped
        // as `<\/style`, which CSS reads the same. The replacer function keeps
        // a `$` in the CSS (`$&`, `$'`) from being read as a replacement pattern.
        const css = cssSource.replace(/<\/style/gi, '<\\/style')
        const block = `  <style>${css}</style>\n  </head>`
        return html.replace(linkRegex, '').replace('</head>', () => block)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig(() => {
  const headers = vercelHeaders()
  return {
  plugins: [react(), preloadDynamicChunk('CardScene'), preloadDynamicChunk('vendor-three'), preloadDynamicChunk('vendor-react'), inlineEntryCss(), checkCspScriptHashes(headers['Content-Security-Policy'] ?? '')],
  // `npm run preview` serves the build with the production headers, the
  // Content Security Policy included. The dev server doesn't: its hot-reload
  // client needs inline scripts the policy would block.
  preview: { headers },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Three.js + R3F + drei are inherently ~1.1 MB combined and can't be split
    // further without removing functionality. Raise limit to suppress the noise.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          // Three.js ecosystem — largest contributor (~900 kB). Split so the
          // browser can fetch it in parallel with app code and cache it separately.
          'vendor-three': ['three', '@react-three/fiber', '@react-three/drei'],
          // GSAP — heavy but changes less often than app code; benefits from
          // long-lived cache separate from the main bundle.
          'vendor-gsap': ['gsap'],
          // React + Router — long-lived, rarely changes. Splitting it out
          // shrinks the entry bundle (~45 kB gz saved) and gives the browser
          // a separate cacheable chunk for the framework. modulepreload hint
          // injected via preloadDynamicChunk('vendor-react') above.
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
  }
})
