# The Standard Card — Physical Print Layout Spec

Reference document for the card manufacturer's .AI artwork file setup.
Companion to `CardScene-tweaks.md` (3D web render values).

---

## Document Setup

| Property                                 | Value                           |
| ---------------------------------------- | ------------------------------- |
| Final card size (die line)               | 85.598mm × 53.975mm             |
| Bleed (2.5mm all sides)                  | 90.598mm × 58.975mm             |
| Corner radius (ISO ID-1 standard)        | ~3.17mm (3.7% of card width)    |
| Color mode                               | CMYK                            |
| Document color profile                   | GRACoL/CRPC6 (Coated)           |
| Photoshop source color space             | AdobeRGB (1998), RGB mode       |
| Min raster resolution                    | 300 dpi at physical output size |

---

## Coordinate System

All measurements below use the **card face top-left corner as origin (0, 0)**.
Bleed area extends 2.5mm beyond this boundary on all sides.

When placing in Illustrator: the artboard is 90.598 × 58.975mm; the card origin is at (2.5mm, 2.5mm) on the artboard.

---

## Element Positions

### Chip Module

Positions below are derived from the `CardScene.tsx` canvas code (`cX`, `cY`, `cW`, `cH`).

| Property                 | Canvas (px)   | Physical (mm)                   |
| ------------------------ | ------------- | ------------------------------- |
| Left edge (cX)           | 96            | 4.01mm from card left           |
| Top edge (cY = H × 0.37) | 477.67        | 19.97mm from card top           |
| Width (cW)               | 164           | 6.85mm                          |
| Height (cH)              | 128           | 5.35mm                          |
| Right edge               | 260           | 10.86mm from card left          |
| Bottom edge              | 605.67        | 25.32mm from card top           |
| Center                   | (178, 541.67) | (7.44mm, 22.64mm) from top-left |

> **⚠️ ISO Compliance Warning:** These coordinates reflect the artistic placement used in the 3D web render and may NOT match the ISO/IEC 7816-1 functional chip position required for a working card. The ISO standard places the EMV chip contact area center at approximately **22mm from left, 14.5mm from top**. Confirm the physical chip module position with the card manufacturer before finalizing the artwork: they embed the chip at an ISO-constrained location and the artwork window must align.

---

### Text Elements

Y-positions are derived from code. X-positions are **not stored in code** (the canvas drawing code was replaced by a pre-baked texture in the current version of `CardScene.tsx`). Measure x-positions directly from the source PNG.

| Element                       | Canvas Y (px)  | Physical Y (mm from top) | Physical Y alt     | X position                      |
| ----------------------------- | -------------- | ------------------------ | ------------------ | ------------------------------- |
| "23 STREET" wordmark baseline | 138            | 5.77mm from top          | —                  | Measure from PNG                |
| "THE STANDARD" baseline       | H − 200 = 1091 | 45.61mm from top         | 8.36mm from bottom | Measure from PNG                |
| Card number baseline          | H − 118 = 1173 | 49.04mm from top         | 4.93mm from bottom | Measure from PNG                |
| VISA logo baseline            | H − 118 = 1173 | 49.04mm from top         | 4.93mm from bottom | Right-aligned; measure from PNG |

> Canvas dimensions used for derivation: **2048 × 1291px** (credit card aspect ratio 1.586:1)
> Scale factor: 85.598mm ÷ 2048px = **0.04180mm/px**

---

## Layer Structure (Illustrator)

Layers ordered bottom to top:

| Layer name        | Contents                                                                        | Printing     |
| ----------------- | ------------------------------------------------------------------------------- | ------------ |
| `die line`        | Card outline 85.598 × 53.975mm, corner radius 3.17mm                            | Non-printing |
| `bleed guide`     | Artboard boundary 90.598 × 58.975mm                                             | Non-printing |
| `safe zone`       | 3.5mm inside die line = 78.598 × 46.975mm                                       | Non-printing |
| `background`      | Card substrate color / PVD finish reference                                     | As needed    |
| `raster artwork`  | Linked .PSD (AdobeRGB, ≥300dpi, with 2.5mm bleed)                               | Printing     |
| `vector elements` | All text, logos, outlines — CMYK or Pantone Spot only                           | Printing     |
| `tactile effect`  | Raised / laser-engraved elements only; **required label per manufacturer spec** | Printing     |

---

## Safe Zone Reference

| Zone                                     | Size                | Offset from die line                |
| ---------------------------------------- | ------------------- | ----------------------------------- |
| Die line (card boundary)                 | 85.598mm × 53.975mm | —                                   |
| Safe zone (keep critical content inside) | 78.598mm × 46.975mm | 3.5mm inside die line on all sides  |
| Bleed area (extend background to fill)   | 90.598mm × 58.975mm | 2.5mm outside die line on all sides |

---

## Color Notes

| Element                | Web value (3D render)           | Print target                           | Notes                                     |
| ---------------------- | ------------------------------- | -------------------------------------- | ----------------------------------------- |
| Card body              | `#0d0d0d` metal, roughness 0.18 | PVD finish — no print color            | Clarify substrate with the manufacturer   |
| Card face base         | `#141414` with sheen gradient   | TBD — may be raster layer              | Derive from Photoshop source              |
| All black text         | N/A                             | 0C 0M 0Y 100K                          | No Rich Black                             |
| White text / engraving | `#ffffff`                       | 0C 0M 0Y 0K or Pantone                 | Confirm with laser engraving spec         |
| Visa logo              | RGB in web render               | Pantone — obtain from the card issuer  | Do not recreate; use official Visa vector |
| Tactile elements       | Bump map in 3D render           | Pantone Spot on `tactile effect` layer | Assign via PANTONE Solid Color Library    |

---

## Photoshop Source Requirements

| Requirement        | Manufacturer spec                                      | Status                                          |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------- |
| Color space        | AdobeRGB (1998), RGB mode                              | ⏳ Assign in Elements                           |
| Minimum resolution | 300 dpi at physical card size                          | ✓ Source is 4096×2582px (~1215dpi at card size) |
| Bleed              | 2.5mm on all sides                                     | ⏳ Extend canvas                                |
| File format        | .PSD (linked from Illustrator, not embedded)           | ⏳ Save as PSD                                  |
| Vector images      | Must NOT be inside the PSD — vectors go in Illustrator | —                                               |

---

## Source Asset Chain

```
Original card render (PNG)
  → White background removed (RGBA)
  → 8× AI upscale via Upscayl Real-ESRGAN at 300dpi
  → Downsampled to 4096×2582px for web (WebP)
  → Web texture: /public/card/standard-card-engraved-web.webp

For print:
  → Take the pre-upscale or upscaled PNG (RGBA, no white bg)
  → Open in Photoshop Elements
  → Assign AdobeRGB profile
  → Extend canvas to 90.598mm × 58.975mm equivalent at 300dpi
  → Save as standard-card-print-source.psd
  → Link from Illustrator (do not embed)
```

---

## Related Files

| File                                                             | Purpose                                                                      |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `CardScene-tweaks.md`                                            | 3D web render tuning reference — geometry, camera, lighting, material values |
| `CardScene.tsx`                                                  | R3F card component — source of canvas pixel coordinates used in this spec    |
| `/public/card/standard-card-engraved-web.webp`                   | Current web texture (4096×2582px RGBA) — basis for Photoshop source          |
