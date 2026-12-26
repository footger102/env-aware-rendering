# Image-Based Lighting for Virtual Object Insertion

## Project motivation

EnvAware Lab places metric glTF furniture in a real, photographed room and compares how the same objects look under conventional lights and image-based lighting (IBL). This version uses a single 360° HDR photograph instead of a 3D Gaussian Splatting scene. The tradeoff is deliberate: the camera cannot walk through the room, but the viewer no longer has to render or sort splats, and the photograph can directly supply directional radiance for shading and reflections.

The standalone [panorama app](./panorama/) includes fixed-viewpoint staging, conventional/HDR/SH lighting comparisons, four shadow modes, and a repeatable performance benchmark. It also includes procedural furniture, an analytic Cook–Torrance specimen, and optional compressed assets and adaptive resolution. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for the implementation decisions. The original root 3DGS app remains runnable; see [its preserved instructions](./LEGACY_3DGS.md).

## Installation and execution

Use Node.js 20.19+ within the Node 20 line or Node.js 22.12+, npm, and a desktop browser with WebGL 2. The panorama app pins **Three.js 0.180.0** and **Vite 7.3.8** and has its own lockfile. Run from the repository root:

```sh
npm --prefix panorama ci
npm --prefix panorama run dev
```

Open the URL printed by Vite. The HDRIs and GLBs are bundled locally; running the viewer does not call an asset CDN.

- **Browse:** drag the photograph or use the arrow keys when the viewer has focus. Scroll or use the FOV slider to zoom without translating. Reset View returns to the same framing.
- **Stage:** choose a model, then click the floor. In edit mode, click or select an item from the list, drag it on the floor, and adjust rotation and scale. Press Esc to cancel placement or Delete to remove the selection.
- **Calibrate:** use the scene calibration disclosure to show the 0.5 m proxy grid and adjust camera height, floor elevation, and panorama heading.
- **Compare:** toggle the material spheres, reset the view, and switch between conventional, HDR, and SH lighting without moving the camera or objects. In SH mode, compare the two projectors, inspect the source-space coefficients, and show the irradiance globe.
- **Shadows:** place at least one item, then switch between no shadow, the gradient baseline, projected shadow mapping, and the soft projection with contact shadows. Adjust opacity and the manually calibrated window direction independently of the lighting mode.
- **Measure:** open the performance disclosure, run the current settings or the four-case suite, and export the JSON. The temporary three-model fixture does not change the objects you staged.
- **Build a piece:** open the procedural form in the catalog, enter metric dimensions and a finish, and place the generated table or shelf with the normal floor interaction.

Build with `npm --prefix panorama run build` and preview with `npm --prefix panorama run preview`. Run `npm --prefix panorama run check:math` to verify SH solid angle, analytic yaw, and procedural dimensions. The static output is `panorama/dist/`. For GitHub Pages, upload that directory as the Pages artifact. [Vite's relative base](https://vite.dev/config/shared-options.html#base) and base-aware public asset URLs allow publication under a repository subpath. No hosting or publication is configured automatically.

## Research background

The project adapts three roles from Paul Debevec's [*Rendering Synthetic Objects into Real Scenes*](https://www.pauldebevec.com/Research/IBL/) (SIGGRAPH 1998):

| Role | In this prototype |
| --- | --- |
| **Distant scene** | The HDR photograph supplies the visible background and incoming light as a function of direction. |
| **Local scene** | A metric floor proxy provides placement, a debug overlay, and a receiver for projected and contact shadows. |
| **Synthetic objects** | glTF furniture and reference spheres use Three.js PBR materials. |

This is a real-time approximation of that separation, not a reproduction of Debevec's full differential rendering or global-illumination method.

## Rendering pipeline

```mermaid
flowchart LR
  A[4K or 1K HDR photograph] --> B[Fullscreen direction lookup]
  C[1K HDR from the same capture] --> D[Three.js PMREM]
  C --> M[Linear cubemap and SH projection]
  M --> N[SH LightProbe]
  P[Ambient and directional lights] --> H[PBR shading]
  E[Pointer ray] --> F[Floor proxy intersection]
  F --> G[Placed glTF mesh]
  G --> J[Directional depth map and floor contact mask]
  D --> H[PBR shading]
  N --> H
  G --> H
  J --> K[Composite shadow on floor]
  B --> I[Shared ACES filmic tone map and sRGB output]
  H --> I
  I --> K
```

| Implemented in the app | Provided by Three.js |
| --- | --- |
| Fixed-viewpoint camera controls and FOV; fullscreen equirectangular lookup and heading alignment | Perspective camera, WebGL rasterizer, HDR and glTF decoders |
| Metric proxy calibration, ray-to-floor placement, object selection and transforms, caching, comparison UI | Ray/plane and ray/mesh intersection primitives, scene graph |
| Separate background and IBL resolutions, exclusive lighting modes, fixed material specimens, render invalidation | CubeUV PMREM generation, metal/rough PBR shading, ACES filmic tone mapping, output color conversion |
| Shadow-only light, floor matte, height-weighted contact pass and separable blur, comparison controls | Directional shadow map rasterization, PCF sampling and the transparent shadow receiver material |
| Exact-solid-angle SH projection, analytical coefficient yaw and a custom GLSL irradiance globe | Cubemap conversion/readback, the r180 reference projector, and diffuse-only `LightProbe` evaluation |
| Fixed-fixture benchmark, adaptive pixel scale, procedural meshes, and the analytic Cook–Torrance comparison sphere | WebGL draw statistics, glTF Meshopt/KTX2 integration, reusable geometry primitives |

## Panorama representation and camera model

[Lebombo](https://polyhaven.com/a/lebombo) is a 2:1 equirectangular capture. Each texel represents a **direction**, not a 3D surface point. The [background shader](./panorama/src/panorama.js) unprojects a clip-space point through the inverse perspective projection, rotates the ray from camera to world space, then applies the inverse panorama heading. The texture lookup uses longitude and latitude: `u = 0.5 + atan2(z, x) / (2π)`, `v = 0.5 + asin(y) / π`, for a normalized source-space direction.

The [camera controls](./panorama/src/camera-controls.js) change orientation and FOV only. In world coordinates the camera starts at Y = 1.55 m and the proxy floor at Y = 0. Calibration adjusts their vertical separation for **mesh projection**, but does not translate the photograph or recover parallax. The [floor proxy](./panorama/src/proxy-floor.js) intersects a pointer ray `O + tD` with `y = floorHeight` using `t = (floorHeight - O.y) / D.y` and checks the footprint. The bounds and height are visual estimates from the photograph, not surveyed dimensions. Each GLB instance uses a floor-level pivot and a catalog target height.

## Image-based lighting and PBR materials

The 4096 × 2048 Radiance HDR provides the displayed background. The separate 1024 × 512 export from the same capture feeds [the IBL pipeline](./panorama/src/environment-lighting.js). Three.js r180's `HDRLoader` decodes RGBE into linear-sRGB radiance. `PMREMGenerator.fromEquirectangular()` prefilters it once into a CubeUV texture with roughness-dependent blur; `Scene.environment` supplies both indirect diffuse and specular terms to the mesh shaders. The photograph and environment rotate together. The same ACES filmic tone map, exposure, and sRGB output conversion apply to the photograph and the furniture; the IBL intensity control affects only the synthetic objects.

glTF furniture retains its metalness, roughness, and other material inputs. The left reference sphere is diffuse-dominant (`MeshStandardMaterial`, metalness 0, roughness 0.95). The two `MeshPhysicalMaterial` metal spheres use the same base color and metalness 1, with roughness 0.64 and 0.08. Compare the roughness pair before changing exposure. The conventional mode uses only ambient and directional lights; the HDR mode disables both. This avoids mixing modes or counting indirect diffuse twice.

## Spherical harmonics

The [SH projector](./panorama/src/spherical-harmonics.js) converts the lighting HDR to six 32 × 32 linear cubemap faces and accumulates the nine real order-2 basis functions (`l = 0, 1, 2`). For each RGB coefficient it sums sampled radiance multiplied by a basis value and the exact spherical solid angle of the texel. That angle is a signed sum over the four corners of the face rectangle using `atan2(u v, sqrt(1 + u² + v²))`. The weights sum to `4π`. Yaw rotates band 1 as a vector and band 2 as a traceless quadratic tensor, without re-reading the HDR each time.

The installed [r180 LightProbeGenerator](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/lights/LightProbeGenerator.js) weights the face center samples proportionally to `1 / |p|³` for the unnormalized face vector `p`, and normalizes to `4π`. The comparison uses the same linear samples and adapts the two reversed r180 face axes before passing the cached pixels to the reference generator. The reported relative L2 difference is `norm(ours − reference) / norm(reference)` over 27 RGB scalars. It is a projector comparison, not an error against measured irradiance.

SH mode uses Three.js r180's [`LightProbe`](https://github.com/mrdoob/three.js/blob/r180/src/lights/LightProbe.js) and disables PMREM, ambient, and directional shading lights. Diffuse irradiance is reconstructed along the normal by multiplying bands 0, 1, and 2 by `π`, `2π/3`, and `π/4` respectively. The [debug globe](./panorama/src/probe-preview.js) performs that convolution explicitly in GLSL, divides by π for unit Lambertian reflectance, and uses the same tone mapper. SH does not reconstruct mirror reflections or visibility; perfect metal has no diffuse contribution.

## Shadow compositing

The [shadow compositor](./panorama/src/shadows.js) fits a directional shadow camera to a conservative volume around the staging floor. The initial light direction (70° azimuth and 32° elevation) is a **manual visual calibration** toward the window, not a light position recovered by PMREM or a light probe. Heading calibration rotates that direction with the panorama; the direction can also be adjusted independently.

- **None:** renders furniture without a synthetic floor shadow.
- **Gradient:** draws the legacy radial-darkening approximation, sized to each model's horizontal bounding box and clipped to the proxy. It does not depend on the light direction or the shape of the legs.
- **Shadow mapping:** rasterizes actual furniture geometry from the light into a 1024² depth map. The floor receiver compares light-space depth with percentage-closer filtering (PCF). Depth bias adjusts the comparison threshold; normal bias offsets the receiver sample in world space to mitigate artifacts. A transparent `ShadowMaterial` applies `opacity × (1 - visibility)` as the darkening alpha.
- **Soft + contact:** broadens the directional PCF kernel and adds a [contact pass](./panorama/src/contact-shadow.js). A 512² orthographic view from just below the floor records the nearest geometry in each column. The mask fades with height over 0.32 m and is blurred horizontally and vertically with a normalized binomial kernel. This is a local grounding approximation, not distance-dependent area-light penumbrae or ambient occlusion for the entire room.

The shadow light has zero shading intensity and only the floor receives its mask. It does not provide a second direct-light term to the furniture or change the HDR/conventional comparison. The proxy darkens the photographed floor rather than estimating a physically calibrated difference in incident radiance. It does not remove baked shadows, receive shadows on photographed walls, or recover real-object occlusion. The optional tinted grid is a separate debug overlay.

## Performance optimization

- Rendering is on demand: camera, object, layout, and lighting changes coalesce to one requestAnimationFrame; idle scenes do not run a permanent render loop.
- The background uses one fullscreen triangle and samples the original HDR in place. It avoids allocating the second high-resolution cubemap that r180's default equirectangular `Scene.background` path would cache.
- Lighting uses the smaller HDR. The projection cubemap, source texture, and PMREM generator intermediates are disposed after conversion; the scene retains the filtered render target and SH coefficients.
- Directional and contact maps are cached until relevant furniture, floor, or shadow settings change. Camera rotation does not rebuild either map. Only soft mode uses the additional contact buffer and blur passes.
- The default render pixel ratio is capped at 1.0. Manual overrides support controlled experiments. The optional adaptive setting reduces the ratio after sustained slow frames during interaction and restores the cap after 400 ms of inactivity. Benchmarks always use fixed ratios.
- Repeated GLB placements share cached geometry, textures, and materials. Temporary preview materials and used benchmark assets are disposed. The optimized variants use mesh simplification and [Meshopt](https://meshoptimizer.org/gltf/) for geometry plus [KTX2/Basis](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_texture_basisu) for textures. Decoders load only when needed. Draco was not added as a second geometry codec.
- The background switches between 24,355,962-byte 4K and 1,476,953-byte 1K HDRs; changing it does not rebuild IBL. These are file sizes, not GPU-memory measurements.

The [benchmark](./panorama/src/performance-lab.js) temporarily stages three models, fixes FOV and zoom, sweeps camera yaw ±18° without moving its center, and restores the user's stage afterward. Idle frames do not count toward FPS. After a 500 ms warm-up, a 2 s window records requestAnimationFrame intervals (mean, P95 and FPS), CPU-side render submission, draw calls, triangle counts, and the actual drawing-buffer dimensions. Load readings are timed download plus decoding, not time-to-first-pixel. The baseline, 1K background, 0.75× ratio, and compressed models each change one factor at a time. The original model batch is loaded once with `no-store` and reused across the corresponding rows; its repeated timings are not independent downloads. The compressed batch timing can include decoder/worker initialization. GPU time and GPU memory are intentionally not reported.

## Procedural furniture and analytic BRDF

The [procedural builder](./panorama/src/procedural-furniture.js) assembles a table or bookshelf in metres from a shared unit cube and a PBR finish. Parameters control width, height, depth, leg/board thickness, internal shelf count, and finish. Dimensions are set before placement; staged pieces still support the usual transforms and shadow casting.

The [Cook–Torrance study](./panorama/src/brdf-preview.js) is an isolated GLSL sphere under a known directional source. It combines a GGX distribution, correlated Smith visibility, Schlick Fresnel, and a Lambertian diffuse term. Roughness, metalness, and the displayed lobe are adjustable. It does not replace Three.js's production glTF shader or add light to the photographs or furniture.

## Experimental results

Use the initial camera and exposure, toggle the sample spheres, and switch the lighting mode while leaving everything else fixed. Compare the diffuse distribution and highlight sharpness first, then repeat with the furniture in place.

| HDR IBL | Conventional lighting | SH diffuse only |
| --- | --- | --- |
| ![Three spheres lit by the Lebombo HDRI](./docs/experiments/lebombo-hdr.png) | ![The same three spheres lit by ambient and directional lights](./docs/experiments/lebombo-conventional.png) | ![The diffuse sphere illuminated by the projected SH probe, with black metal spheres](./docs/experiments/lebombo-sh.png) |

These are actual Chrome captures at the same camera pose and exposure. The smooth metal (right) shows the window and room structure under HDR IBL; the rough metal (center) blurs those features. The diffuse-dominant sphere (left) shows a broader change in illumination. The checked background region was pixel-identical between lighting modes. A sample pixel inside the diffuse sphere was black with IBL intensity set to zero, confirming no conventional contribution at that pixel in HDR mode.

With SH alone, both pure-metal spheres were black while the dielectric retained directional diffuse illumination. The direct and Three.js projectors differed by **0.00820% relative L2** on the 27 coefficients of this capture. See the [irradiance globe](./docs/experiments/lebombo-sh-probe.png), [procedural models](./docs/experiments/lebombo-procedural.png), and [analytic BRDF specimen](./docs/experiments/lebombo-brdf.png) for other real browser captures.

| Stage | Browser verification on the Vite build |
| --- | --- |
| 1. Panorama | HDR loaded; drag, zoom, reset, and fixed position under WASD confirmed. |
| 2. Staging | Rejected an out-of-floor click; placed multiple models; selected, dragged, rotated, scaled, canceled, and deleted. A repeated placement reused the cached GLB. Toggled the floor grid and changed calibration. |
| 3. Lighting | Both HDR sizes and all three GLBs loaded at a nested static path. Confirmed mode switching, material comparison, heading and exposure changes, and responsive resizing. No runtime or console errors in the successful run. |
| 4. Shadow compositing | Compared all four modes with the same chair, pose, view, and HDR exposure. Confirmed that zero opacity restored the no-shadow frame, changing azimuth moved the shadow, and deleting the caster removed the shadow. The sampled chair-surface and photographed-wall regions were unchanged when enabling the directional shadow. No runtime or console errors in the successful run. |
| 5. SH | Rendered all three lighting modes, switched SH projectors, verified nine RGB rows and the irradiance globe. The photograph was unchanged when entering SH mode. |
| 6. Performance | Ran the four-case benchmark, loaded Meshopt/KTX2 assets, exported the measured JSON and confirmed that the camera, render resolution and existing furniture were restored. |
| 7. Optional studies | Placed a table and a bookshelf from different parameters, verified GLSL lobe changes independent of the background, and checked that adaptive mode returned to idle resolution. The production build was served from a nested static path in the regression run. |

### Shadow comparison

These are actual Chrome captures of the same 1.0 m armchair rotated 142° on the initial Lebombo floor, with HDR intensity and exposure held at 1.0. The soft mode used the same window direction and opacity as the directional map, but a wider PCF kernel and the height-weighted contact mask. Lowering the soft-mode kernel to the directional map's radius still produced a distinct composite, showing that the contact pass contributed independently of the wider PCF filter.

| No synthetic shadow | Gradient baseline |
| --- | --- |
| ![Chair without a synthetic floor shadow](./docs/experiments/lebombo-shadow-none.png) | ![Chair over a radial gradient](./docs/experiments/lebombo-shadow-gradient.png) |
| **Directional shadow map** | **Soft projection + contact** |
| ![Chair with a projected geometric shadow](./docs/experiments/lebombo-shadow-map.png) | ![Chair with a softened projection and grounding near the legs](./docs/experiments/lebombo-shadow-soft.png) |

### Performance comparison

One [recorded suite](./docs/experiments/lebombo-performance.json) ran in Headless Chrome 159 on Windows using **SwiftShader software WebGL**, at HDR exposure 1 with soft shadows. These are actual frame intervals, not a prediction for a hardware GPU. The short run produced only 4–8 intervals per case, so the P95 indicates the high end of that sample, not a stable estimate of a tail distribution.

| Case | Drawing buffer | Intervals | FPS | Mean / P95 frame (ms) | Draws / triangles | HDR load (ms) | GLB batch load (ms) | GLB MB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline · 4K, 1×, original | 961 × 703 | 5 | 2.76 | 362.8 / 386.7 | 7 / 16,181 | 924 | 136 | 4.53 |
| 1K, 1×, original | 961 × 703 | 5 | 2.66 | 376.2 / 413.6 | 7 / 16,181 | 644 | 136 | 4.53 |
| 4K, 0.75×, original | 720 × 527 | 8 | 3.87 | 258.4 / 280.1 | 7 / 16,181 | 2,471 | 136 | 4.53 |
| 4K, 1×, optimized | 961 × 703 | 4 | 2.94 | 340.2 / 360.2 | 7 / 10,516 | 2,396 | 453 | 3.57 |

These results separate two effects: lowering the drawing-buffer size reduced the observed frame interval in this run, while optimized GLBs reduced triangles and transfer bytes but **took longer** to load and decode in the cold batch. The HDR load times varied between rows, including rows with the same texture, and are not a bandwidth benchmark. Decoder transfer is not included in the GLB MB column. Run the suite on your own device before selecting an optimization for that device.

## Cornell Box connection

| Topic | Cornell Box reference technique | Panorama prototype |
| --- | --- | --- |
| Phong / Blinn–Phong vs. PBR | An empirical diffuse/specular model uses a shininess exponent and a reflection or half vector. | Metal/rough PBR uses a microfacet model with Fresnel and roughness; glTF material inputs drive direct and image-based lighting. |
| Direct vs. environment lighting | Direct lights evaluate one or more modeled source directions and may support shadows. | HDR IBL approximates incoming radiance across the sphere, including broad indirect illumination and reflected features. |
| CPU ray tracing vs. real-time rasterization | CPU rays intersect explicit surfaces; extra rays can evaluate visibility or secondary transport. | WebGL rasterizes the meshes and shades them against a captured distant environment. Picking rays are for interaction, not image synthesis. |
| Ray-traced shadow vs. shadow mapping | A shadow ray explicitly tests visibility between a point and emitter. | Shadow mapping compares the floor receiver's light-space depth to a rasterized depth map and filters the result. |
| Full light transport vs. SH irradiance | Full transport includes visibility and multiple bounces; a simple ray tracer need not implement it. | The nine-coefficient SH representation approximates smooth distant diffuse irradiance, not scene interreflection, sharp specular, or visibility. |

## Technical limitations

- The panorama is a single capture with no measured depth, wall geometry, or existing-object visibility. The application cannot walk to a different viewpoint, place behind photographed objects correctly, or reconstruct exact scale from the image alone.
- IBL is spatially uniform; a diffuse or specular surface does not know whether it sits in a photographed patch of direct sunlight. The shared exposure provides a consistent display transform, not a calibrated guarantee of material or camera matching.
- Default floor bounds are conservative and only constrain an instance's pivot. They do not provide mesh collisions. Staging is in memory only.
- The sharp background has a substantial first-load cost. A device must have WebGL 2 for the viewer and a float color-buffer extension for HDR IBL; conventional lighting remains available if the latter cannot initialize.

## References

- Paul Debevec, [*Rendering Synthetic Objects into Real Scenes*](https://www.pauldebevec.com/Research/IBL/), SIGGRAPH 1998.
- Ravi Ramamoorthi and Pat Hanrahan, [*An Efficient Representation for Irradiance Environment Maps*](https://graphics.stanford.edu/papers/envmap/), SIGGRAPH 2001.
- Three.js: [equirectangular panorama](https://threejs.org/examples/webgl_panorama_equirectangular.html), [r180 PMREM source](https://github.com/mrdoob/three.js/blob/r180/src/extras/PMREMGenerator.js), [r180 LightProbe source](https://github.com/mrdoob/three.js/blob/r180/src/lights/LightProbe.js), [r180 shadow map](https://github.com/mrdoob/three.js/blob/r180/src/renderers/webgl/WebGLShadowMap.js), and the [r180 contact-shadow example](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_shadow_contact.html).
- LearnOpenGL: [PBR Theory](https://learnopengl.com/PBR/Theory), [Diffuse Irradiance](https://learnopengl.com/PBR/IBL/Diffuse-irradiance), and [Specular IBL](https://learnopengl.com/PBR/IBL/Specular-IBL).

## Asset credits

[Lebombo](https://polyhaven.com/a/lebombo) is by Greg Zaal. It and the three reused furniture GLBs are from [Poly Haven](https://polyhaven.com/) under [CC0 1.0](https://polyhaven.com/license). See [panorama asset credits](./panorama/public/assets/ATTRIBUTION.md) for the individual filenames and sources, or [legacy credits](./public/assets/ATTRIBUTION.md) for the original 3DGS dataset.

The compressed variants are reproducible with `node panorama/tools/optimize-models.mjs <path-to-native-gltfpack-1.3>`. The [Basis Universal license](./panorama/public/assets/decoders/basis/LICENSE.txt) accompanies the r180 transcoder files used to load the KTX2 textures.
