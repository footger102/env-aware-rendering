# Implementation Plan: Image-Based Lighting for Virtual Object Insertion

## Baseline and preservation

The repository currently runs a Vite / Three.js / Spark demo. The latest committed baseline is `b2c012c`; the working tree also contains the first-person 3DGS controls and related edits. Implement the new application under `panorama/` so that neither the committed baseline nor those working-tree changes need to be stashed, reset, or committed. The root Vite entry, source, lockfile, and SPZ sample will still run the original demo. Preserve its usage notes separately before updating the root README.

| Existing code | Panorama decision |
| --- | --- |
| `index.html`, `src/style.css` | Keep the viewer/sidebar layout, catalog, inspector, status and slider styling. Replace the scene-specific labels and controls. |
| `src/main.js`: renderer, resize observer, render invalidation | Reuse the WebGL setup, pixel ratio cap and one-render-per-animation-frame scheduling. Drop all Spark imports, SPZ loading, LOD configuration and worker callbacks. |
| `src/walk-controls.js` | Leave it in the original demo. A single equirectangular image has no translational parallax, so the new camera rotates in place and zooms via its vertical FOV. |
| `src/main.js`: GLTFLoader, catalog, placement, raycasting, transforms | Keep the interaction flow and shared geometry/materials from cached GLBs. Split the furniture code into its own module; replace scan-derived floor bounds with an explicit metric proxy. |
| `src/scene-config.js`, `public/assets/` | Reuse the three credited GLBs and their target heights. Use a separate CC0 HDR panorama and its own calibrated floor, camera and orientation defaults. The new build must not ship the SPZ file. |
| `src/main.js`: hemisphere/directional lights and gradient shadow | Retain adjustable conventional lighting for comparison. Keep the old shadow implementation in the original app; do not present it as a geometry-based shadow in the MVP. |

## MVP sequence and acceptance

Status: the three MVP stages below passed the production build and a Headless Chrome functional check. Actual comparison captures and coverage are recorded in the [README](./README.md#experimental-results).

1. **Panorama viewer.** Use Greg Zaal's CC0 [Lebombo](https://polyhaven.com/a/lebombo) indoor capture. Load a sharp equirectangular HDR for the background, with a separate smaller HDR from the same capture reserved for lighting. Use a fixed-center perspective camera, mouse drag, wheel/FOV control, reset, responsive canvas and visible load/error state. Build and open the real pano in a WebGL browser. Confirm reset, drag, FOV and absence of WASD translation.
2. **Furniture placement.** Port the catalog, preview, floor intersection, list and mesh selection, drag, rotate/scale and deletion. Set the floor to a metric plane and use calibrated camera height and floor footprint; expose camera height, level and panorama heading adjustments plus a proxy overlay. Keep camera height fixed during navigation; changing it in calibration changes synthetic-object projection, not the source photo. Build and check the whole placement/editing loop and invalid placement in the browser.
3. **PBR and environment lighting.** Load the smaller linear HDR, build one PMREM, and share it across PBR materials. Use consistent linear-to-display conversion and exposure for the HDR background and furniture. Expose mutually exclusive HDR IBL and conventional lights, plus aligned panorama/environment rotation, IBL intensity, exposure and diffuse/rough-metal/smooth-metal reference spheres. Build and compare the modes and materials without moving the camera or objects. Verify panorama and GLBs also load from a nested static URL.

## After the MVP

4. **Shadow compositing (original Phase 5, complete).** A zero-intensity directional light supplies a cached PCF shadow map for a `ShadowMaterial` floor receiver. The soft mode adds a cached, height-weighted contact pass. Four modes, manual window direction, opacity, softness, and bias are available without changing the lighting model or furniture pose. Build and Chrome regression checks passed; see the [controlled comparison](./README.md#shadow-comparison).
5. **SH light probe (original Phase 4, complete).** A 32² linear cubemap, exact-solid-angle projector, analytic coefficient yaw, and r180 reference projector power a mutually exclusive SH diffuse mode. The UI shows coefficients and a GLSL irradiance preview independent of the reference samples.
6. **Performance and experiments (complete).** A temporary fixture and fixed yaw sweep measure actual animation intervals, CPU submission, draws, triangles, resolution and load times, with JSON export. The suite changes background resolution, pixel ratio, and the original/optimized model set one at a time. No idle FPS, estimated GPU time or estimated GPU memory is reported.
7. **Documentation (complete).** The English README describes the pipeline, calibration, theory, reproducible suite, actual browser results, Cornell Box comparison and limitations. The asset credits include the optimized derivations and transcoder license.
8. **Optional work (implemented within scope).** Add tables and bookshelves with metric parameters, an isolated Cook–Torrance shader and SH preview, Meshopt/KTX2 assets, and interaction-adaptive resolution. Draco remains an alternative codec, not an additional runtime dependency; full-scene relighting, geometry reconstruction, and WebGPU remain out of scope.

## Risks and design decisions

- **Single viewpoint, no occlusion data:** a pano stores directions, not distances. A floor footprint can keep objects off obvious walls, but cannot restore room geometry or hide objects behind photographed furniture.
- **Calibration:** the real tripod height and floor dimensions are not supplied with the HDRI. Defaults are visual estimates in a Y-up, metre-scale coordinate system. Camera height and floor elevation affect projection through their difference.
- **Alignment and color:** use two resolutions of the same unclipped HDR capture. Run both through a linear-sRGB workflow and the same tone mapper; rotate background and lighting together. Do not mix a tone-mapped JPEG with the linear radiance source or stack PMREM, conventional IBL substitutes, and SH diffuse.
- **Version-specific behavior:** pin Three.js to installed r180 and Vite to the installed version. Use r180's `HDRLoader`, not its deprecated `RGBELoader` alias. Check any future LightProbe behavior against r180 source, not the unversioned latest documentation.
- **Resource ownership:** keep a single camera/background and one cached environment prefilter per capture. Dispose the replaced background texture and release the SH cubemap, PMREM generator, and IBL input after conversion. Keep the filtered target while the scene uses it. Dispose temporary variant fixtures and preview materials, but never dispose model resources still shared by the catalog cache.
- **Deployment:** configure Vite with a relative base and use base-aware public paths. The panorama app is a standalone static build; deploying it does not require publishing or changing the legacy application.

Research basis: Debevec's [*Rendering Synthetic Objects into Real Scenes*](https://www.pauldebevec.com/Research/IBL/) separates the distant photographed scene, a local geometric proxy, and synthetic objects. This project adopts that separation for real-time rasterization, not the full differential-rendering algorithm.
