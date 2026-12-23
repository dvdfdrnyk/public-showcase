# CardScene.tsx — Tweakable Values Reference

All values below are in `CardScene.tsx`. Line numbers reference the current file.

---

## Card Geometry

| Property | Line | Current Value    | What It Changes                                                                                                                                                                    |
| -------- | ---- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CARD_W` | 10   | `2.4`            | Card width in scene units. This is the master dimension — all other geometry scales from it. Increase to make the card larger on screen.                                           |
| `CARD_H` | 11   | `CARD_W / 1.586` | Card height. The divisor (1.586) is the real credit card aspect ratio — do not change this unless you want a non-standard card shape. Change `CARD_W` instead.                     |
| `CARD_D` | 12   | `0.05`           | Card thickness (depth). Real credit cards are very thin (~0.76mm). Increase for a chunkier, more dramatic silhouette; decrease for a flatter, more realistic profile.              |
| `CARD_R` | 13   | `0.09`           | Corner radius. Real card radius is ~3.7% of width — this value matches that. Increase for more rounded corners; decrease toward `0` for sharp corners. Do not exceed `CARD_H / 2`. |

---

## Camera & Canvas

| Property                | Line | Current Value  | What It Changes                                                                                                                                                                                                                         |
| ----------------------- | ---- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fov`                   | 201  | `42`           | Camera vertical field of view in degrees. Lower (e.g., `28`) = more telephoto — card appears larger and flatter (less perspective distortion). Higher (e.g., `60`) = wider angle — card appears smaller with more dramatic perspective. |
| `position: [0, 0, 4.5]` | 201  | `4.5` (z-axis) | Camera distance from the card. Increase z to move camera back (card appears smaller). Decrease z to move closer (card appears larger). Adjust alongside `fov` — they interact.                                                          |
| `dpr={[1, 2]}`          | 202  | `[1, 2]`       | Device pixel ratio range. `[1, 2]` renders at native resolution on retina screens, capped at 2×. Use `[1, 1]` to force low-res if performance is a concern on older devices.                                                            |

---

## Cursor Tracking & Animation

| Property                             | Line    | Current Value      | What It Changes                                                                                                                                                                                                     |
| ------------------------------------ | ------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mouse.x * 0.32`                     | 148     | `0.32`             | Maximum Y-axis rotation (left/right tilt) in radians when cursor is at the screen edge. `0.32 rad ≈ 18°`. Increase for more dramatic tilt; decrease for subtlety.                                                   |
| `-mouse.y * 0.18`                    | 149     | `0.18`             | Maximum X-axis rotation (up/down tilt) in radians. `0.18 rad ≈ 10°`. Intentionally smaller than Y-axis to match how the eye perceives card tilt naturally.                                                          |
| `* 0.055`                            | 148–149 | `0.055`            | Lerp damping factor for rotation smoothing. Lower (e.g., `0.02`) = more lag, dreamy feel. Higher (e.g., `0.12`) = snappier, tighter tracking. Do not exceed `0.2` or motion feels mechanical.                       |
| `Math.sin(clock.elapsedTime * 0.55)` | 152     | `0.55`             | Float animation speed in radians/second. Lower = slower breathing float; higher = faster oscillation.                                                                                                               |
| `* 0.045`                            | 152     | `0.045`            | Float animation amplitude in scene units. `0.045` moves the card ~3% of its height up and down. Increase for a more dramatic float; decrease toward `0` to disable.                                                 |
| `rotation={[0.08, -0.22, 0]}`        | 157     | `[0.08, -0.22, 0]` | Resting tilt of the card when the cursor is centered. `0.08` = slight downward-forward tilt (X), `-0.22` = slight leftward turn (Y), `0` = no roll (Z). This is the default "at rest" pose before any cursor input. |

---

## Card Body Material

The body material covers the card's edges, back face, and base surface. It is the primary metallic surface that catches environment reflections.

| Property          | Line | Current Value | What It Changes                                                                                                                                                                                           |
| ----------------- | ---- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `metalness`       | 165  | `0.95`        | How metallic the surface is. `1.0` = fully metallic (mirror-like, reflections dominate). `0.0` = fully dielectric (plastic/matte). Keep above `0.9` for a convincing metal card.                          |
| `roughness`       | 166  | `0.22`        | Surface micro-roughness. `0.0` = polished mirror finish. `0.22` = lightly brushed/satin metal. `0.4–0.6` = matte brushed metal. Affects how sharp or blurry the environment reflections appear.           |
| `color`           | 167  | `"#141414"`   | Base tint of the metallic surface. For a black card, keep near `#0A0A0A`–`#1A1A1A`. This multiplies with environment reflections rather than showing as a flat color.                                     |
| `envMapIntensity` | 168  | `1.5`         | Strength of environment reflections on the body. `1.0` = physically accurate. Higher values boost the reflections beyond real-world intensity — useful for making the card pop against a dark background. |

---

## Card Face Material

The face material sits on the plane that carries the card artwork texture. It overlays the body with the branded design.

| Property          | Line | Current Value | What It Changes                                                                                                                                                                      |
| ----------------- | ---- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `metalness`       | 176  | `0.60`        | Metalness of the face surface. Lower than the body so the card artwork texture remains readable. Increase toward `0.9` for a more reflective face (text becomes harder to read).     |
| `roughness`       | 177  | `0.18`        | Roughness of the face. Slightly lower than the body gives the face a slightly more polished look than the edges, which is realistic for printed card faces.                          |
| `color`           | 178  | `"#ffffff"`   | Tint multiplied with the face texture. White (`#ffffff`) = no tint, texture shows as designed. Darken (e.g., `"#888888"`) to make the face appear dimmer/more recessed.              |
| `envMapIntensity` | 179  | `0.9`         | Reflection strength on the face. Lower than body (`1.5`) so reflections don't obscure the text. Increase if you want the face to catch more light; decrease if text is hard to read. |

---

## Lighting

| Property                     | Line | Current Value | What It Changes                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ---- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ambientLight intensity`     | 205  | `0.06`        | Fills in shadows uniformly. Very low intentionally — the environment map provides most of the illumination. Increase if the card's dark areas look too black.                                                                                                                                                       |
| `directionalLight position`  | 207  | `[4, 5, 4]`   | Position of the warm key light (upper-right, in front of card). Adjust to change the angle of the direct highlight. `[0, 10, 5]` = top-front; `[-4, 3, 4]` = upper-left.                                                                                                                                            |
| `directionalLight intensity` | 207  | `0.22`        | Brightness of the key light. Low by design — the HDRI environment handles most lighting. Increase if you want a more defined single-light highlight on the card face.                                                                                                                                               |
| `directionalLight color`     | 207  | `"#F0EDE8"`   | Key light color. Warm ivory to match the brand palette and avoid blue-tinted highlights that would feel cold.                                                                                                                                                                                                       |
| `Environment preset`         | 210  | `"city"`      | HDRI environment used for metallic reflections. Options: `"apartment"`, `"city"`, `"dawn"`, `"forest"`, `"lobby"`, `"night"`, `"park"`, `"studio"`, `"sunset"`, `"warehouse"`. `"city"` gives a dark skyline with soft building-light reflections. `"studio"` gives controlled even lighting. `"night"` is darkest. |

---

## Card Face Texture (Canvas 2D)

These values control the code-generated placeholder artwork. All coordinates are in pixels on a 2048 × 1291px canvas.

| Property                    | Line  | Current Value            | What It Changes                                                                                                                                                                                      |
| --------------------------- | ----- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `W = 2048`                  | 20    | `2048`                   | Texture resolution (width). Higher = sharper text on the card face. `2048` is sufficient for any screen. Increase to `4096` for extreme close-up renders; decrease to `1024` to reduce memory usage. |
| Chip `cX, cY`               | 62–63 | `96, H * 0.37`           | Chip position — left edge and vertical position as a fraction of canvas height. `H * 0.37` places it at 37% from the top (just above center).                                                        |
| Chip `cW, cH`               | 64–65 | `164, 128`               | Chip dimensions in pixels (at 2048px canvas scale). Real EMV chips are about 25 × 18mm. Adjust proportionally if needed.                                                                             |
| `"23 STREET"` y-position    | 49    | `138`                    | Vertical position of the wordmark baseline from the top of the canvas.                                                                                                                               |
| `"THE STANDARD"` y-position | 112   | `H - 200`                | Vertical position from the bottom. Increase the offset (e.g., `H - 240`) to move it higher.                                                                                                          |
| Card number y-position      | 118   | `H - 118`                | Vertical position of the card number from the bottom.                                                                                                                                                |
| `"VISA"` y-position         | 125   | `H - 118`                | Same baseline as the card number — they sit on the same horizontal line across the bottom of the card.                                                                                               |
| Sheen gradient stop 0       | 38    | `rgba(44, 42, 38, 0.30)` | Brightness of the top-left diagonal sheen on the card face background. Increase opacity (`0.30` → `0.50`) for a more visible surface sheen.                                                          |

---

## Hero Layout (Hero.tsx)

These values are in `src/presets/standard/Hero.tsx` and control how the card canvas sits within the hero section.

| Property                | Line                | Current Value  | What It Changes                                                                                                                                                                |
| ----------------------- | ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `w-[55%]`               | card container      | `55%`          | Width of the card canvas div as a percentage of the viewport. Increase to give the card more horizontal space (and appear larger); decrease to constrain it to the right edge. |
| GSAP card fade duration | `cardRef` animation | `1.6s`         | How long the card takes to fade in. Currently starts slightly before the headline finishes animating in.                                                                       |
| GSAP card fade offset   | `'-=0.9'`           | `0.9s` overlap | How early the card starts fading in relative to the CTA animation completing. Increase overlap (e.g., `'-=1.2'`) to start the card earlier.                                    |
| `pointer-events-none`   | card container      | enabled        | Prevents the WebGL canvas from intercepting scroll and click events. Remove only if you want the canvas to be interactive (e.g., for click events on the card).                |
