# dev-tools

One-shot build utilities. Not bundled by Vite (lives outside `public/` and `src/`), so contents do **not** ship to production.

## `_bake-engraving-normal.html`

Bakes the card-face composite normal map (`public/card/standard-card-engraving-normal.png`) from the source artwork (`public/card/standard-card-engraved-web.webp`) and the brushed-metal pattern (`public/card/brush-normal.png`).

Pipeline: downsample → alpha mask → luma threshold → height field → Gaussian blur → central-difference Sobel → Whiteout-blend with pre-scaled brush normal → PNG (lossless). Replaces the runtime `createEngravingBumpMap()` JS pixel loop that used to run on every page load.

### When to re-bake

- Card artwork source (`standard-card-engraved-web.webp`) is updated
- Brushed-metal normal (`brush-normal.png`) is updated
- You want to retune engraving depth, blur sharpness, or brush balance

### How to re-bake

The tool fetches both source images via absolute `/card/...` paths, so it must be served from the same origin as the `public/` folder. The Vite dev server doesn't serve files outside `public/`, so:

```powershell
# 1. Temporarily copy the tool into public/
copy dev-tools\_bake-engraving-normal.html public\

# 2. Run the dev server
npm run dev

# 3. Open the tool in your browser
#    → http://localhost:5173/_bake-engraving-normal.html

# 4. Tune the sliders. Defaults are calibrated against the current source:
#    Strength       0.50   — engraving intensity (Sobel multiplier)
#    Luma           105    — pixel luma must exceed this to engrave
#    Alpha          240    — pixel alpha must exceed this (masks card edges)
#    Blur           1.50   — Gaussian blur radius (px at downsampled res)
#    Brush X        0.45   — pre-scaled into the composite (matches face look)
#    Brush Y        0.04   — anisotropic — brush stripes are horizontal
#    Composite      ON     — whiteout-blend brush into engraving (single texture)

# 5. Click "Download standard-card-engraving-normal.png"
#    Save over public/card/standard-card-engraving-normal.png

# 6. Remove the copy from public/ so it does NOT ship to prod
del public\_bake-engraving-normal.html

# 7. Hard-reload the homepage to verify the new normal map renders correctly
```

### What's tuned where

| Tweak | How |
|---|---|
| Overall engraving depth | `Strength` slider in bake page, OR runtime `normalScale` on face material in `src/components/CardScene.tsx` |
| Engraving halo width | `Blur` slider in bake page (low = tight to letter outlines, high = wide dish) |
| Letter coverage (avoid gaps) | Lower `Luma` slider in bake page |
| Card-edge halo | `Alpha` slider in bake page (240 masks the anti-aliased outer perimeter) |
| Brushed-metal stripe strength on the face | `Brush X` / `Brush Y` sliders in bake page (re-bake required) |
| Brushed-metal stripe strength on the body | `normalScale` on body material in `src/components/CardScene.tsx` (runtime, no re-bake) |

### Inversion fallback

If the engraving renders as **raised** instead of **recessed**, toggle "Flip Y" in the bake page and re-download. (This shouldn't happen with the current pipeline, but the option is there.)

---

## `_resize-image.html`

Generic in-browser image resizer for assets in `public/`. Loads any image by absolute path, scales it via canvas `drawImage` (with `imageSmoothingQuality: 'high'` for clean downsamples), re-encodes as lossy WebP, and previews the estimated output file size before download.

### When to use

- Source images at higher resolution than the displayed size warrants (over-sampled for retina)
- Want to trade a quality slider against file size for non-critical assets (backgrounds at low opacity, decorative elements)
- One-off — not for normal maps, lookup textures, or anything precision-sensitive (lossy WebP corrupts those; use the bake tool instead)

### How to use

Same workflow as the bake tool:

```powershell
copy dev-tools\_resize-image.html public\
npm run dev
# Open http://localhost:5173/_resize-image.html
# Adjust Source path, Target width, Quality. Watch right-panel preview.
# Click "Download WebP" → save over the original
del public\_resize-image.html
```

### Defaults

- Source path: `/backgrounds/silk_material_bg_2.webp`
- Target width: 2560 px (height auto-computed from aspect)
- Quality: 0.85

### Guardrails

- Slider max is capped to the source's natural width — no accidental upsampling.
- File-size estimate is the actual encoded blob (not a heuristic).
- "Reload" button re-fetches the source if you change the path mid-session.
