# Image-Based Lighting for Virtual Object Insertion

## Project motivation

EnvAware Lab places metric glTF furniture in a real, photographed room and compares how the same objects look under conventional lights and image-based lighting (IBL). This version uses a single 360° HDR photograph instead of a 3D Gaussian Splatting scene. The tradeoff is deliberate: the camera cannot walk through the room, but the viewer no longer has to render or sort splats, and the photograph can directly supply directional radiance for shading and reflections.

**Current milestone: Phases 1–3 plus shadow compositing.** The standalone [panorama app](./panorama/) includes a fixed-viewpoint viewer, furniture staging, a calibrated floor proxy, HDR/PBR, and lighting and shadow comparisons. The SH-only mode and performance benchmarks are subsequent milestones; see [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md). The original root 3DGS app remains runnable; see [its preserved instructions](./LEGACY_3DGS.md).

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
- **Compare:** toggle the material spheres in the lighting panel, reset the view, and switch between HDR and conventional lighting without moving the camera, the staged furniture, or the samples.
- **Shadows:** place at least one item, then switch between no shadow, the gradient baseline, projected shadow mapping, and the soft projection with contact shadows. Adjust opacity and the manually calibrated window direction independently of the lighting mode.

Build with `npm --prefix panorama run build` and preview with `npm --prefix panorama run preview`. The static output is `panorama/dist/`. For GitHub Pages, upload that directory as the Pages artifact. [Vite's relative base](https://vite.dev/config/shared-options.html#base) and base-aware public asset URLs allow publication under a repository subpath. No hosting or publication is configured automatically.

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
  A[4K HDR photograph] --> B[Fullscreen direction lookup]
  C[1K HDR from the same capture] --> D[Three.js PMREM]
  E[Pointer ray] --> F[Floor proxy intersection]
  F --> G[Placed glTF mesh]
  G --> J[Directional depth map and floor contact mask]
  D --> H[PBR shading]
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

## Panorama representation and camera model

[Lebombo](https://polyhaven.com/a/lebombo) is a 2:1 equirectangular capture. Each texel represents a **direction**, not a 3D surface point. The [background shader](./panorama/src/panorama.js) unprojects a clip-space point through the inverse perspective projection, rotates the ray from camera to world space, then applies the inverse panorama heading. The texture lookup uses longitude and latitude: `u = 0.5 + atan2(z, x) / (2π)`, `v = 0.5 + asin(y) / π`, for a normalized source-space direction.

The [camera controls](./panorama/src/camera-controls.js) change orientation and FOV only. In world coordinates the camera starts at Y = 1.55 m and the proxy floor at Y = 0. Calibration adjusts their vertical separation for **mesh projection**, but does not translate the photograph or recover parallax. The [floor proxy](./panorama/src/proxy-floor.js) intersects a pointer ray `O + tD` with `y = floorHeight` using `t = (floorHeight - O.y) / D.y` and checks the footprint. The bounds and height are visual estimates from the photograph, not surveyed dimensions. Each GLB instance uses a floor-level pivot and a catalog target height.

## Image-based lighting and PBR materials

The 4096 × 2048 Radiance HDR provides the displayed background. The separate 1024 × 512 export from the same capture feeds [the IBL pipeline](./panorama/src/environment-lighting.js). Three.js r180's `HDRLoader` decodes RGBE into linear-sRGB radiance. `PMREMGenerator.fromEquirectangular()` prefilters it once into a CubeUV texture with roughness-dependent blur; `Scene.environment` supplies both indirect diffuse and specular terms to the mesh shaders. The photograph and environment rotate together. The same ACES filmic tone map, exposure, and sRGB output conversion apply to the photograph and the furniture; the IBL intensity control affects only the synthetic objects.

glTF furniture retains its metalness, roughness, and other material inputs. The left reference sphere is diffuse-dominant (`MeshStandardMaterial`, metalness 0, roughness 0.95). The two `MeshPhysicalMaterial` metal spheres use the same base color and metalness 1, with roughness 0.64 and 0.08. Compare the roughness pair before changing exposure. The conventional mode uses only ambient and directional lights; the HDR mode disables both. This avoids mixing modes or counting indirect diffuse twice.

## Spherical harmonics — planned

SH diffuse and `LightProbe` are **not rendered by this milestone**. The planned implementation converts the lighting HDR to a linear cubemap and projects its samples into the nine real order-2 basis functions (`l = 0, 1, 2`). Each RGB coefficient approximates the integral of incoming radiance times a basis function, weighted by the texel's solid angle. Diffuse irradiance is reconstructed by multiplying the three SH bands by `π`, `2π/3`, and `π/4` respectively for the clamped-cosine kernel, then evaluating the weighted basis along the normal. Irradiance is not a mirror reflection or a visibility solution.

The installed [r180 LightProbeGenerator](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/lights/LightProbeGenerator.js) reads cubemap faces, reconstructs each texel's direction, weights it proportionally to `1 / |p|³` for the unnormalized face vector `p`, and normalizes the sum to a sphere of area `4π`. Three.js separates radiance projection from the cosine convolution in [`SphericalHarmonics3.getIrradianceAt()`](https://github.com/mrdoob/three.js/blob/r180/src/math/SphericalHarmonics3.js). The comparison will use the pinned version as a reference and switch off PMREM and direct lights in SH-only mode.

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
- Lighting uses the smaller HDR. Once PMREM is built, the source texture and generator intermediates are disposed; the scene retains the filtered render target.
- Directional and contact maps are cached until relevant furniture, floor, or shadow settings change. Camera rotation does not rebuild either map. Only soft mode uses the additional contact buffer and blur passes.
- Render pixel ratio is capped at 1.0. Repeated GLB placements reuse cached geometry, textures, and materials. Temporary placement-preview materials are disposed when canceled or replaced.
- The current download sizes are 24,355,962 bytes for the 4K HDR and 1,476,953 bytes for the 1K HDR. These are file sizes, not GPU-memory measurements. Asset compression and adaptive resolution are intentionally deferred until profiling identifies a bottleneck.

## Experimental results

Use the initial camera and exposure, toggle the sample spheres, and switch the lighting mode while leaving everything else fixed. Compare the diffuse distribution and highlight sharpness first, then repeat with the furniture in place. The SH comparison is not yet available.

| HDR IBL | Conventional lighting |
| --- | --- |
| ![Three spheres lit by the Lebombo HDRI](./docs/experiments/lebombo-hdr.png) | ![The same three spheres lit by ambient and directional lights](./docs/experiments/lebombo-conventional.png) |

These are actual Chrome captures at the same camera pose and exposure. The smooth metal (right) shows the window and room structure under HDR IBL; the rough metal (center) blurs those features. The diffuse-dominant sphere (left) shows a broader change in illumination. The checked background region was pixel-identical between lighting modes. A sample pixel inside the diffuse sphere was black with IBL intensity set to zero, confirming no conventional contribution at that pixel in HDR mode.

| Stage | Browser verification on the Vite build |
| --- | --- |
| 1. Panorama | HDR loaded; drag, zoom, reset, and fixed position under WASD confirmed. |
| 2. Staging | Rejected an out-of-floor click; placed multiple models; selected, dragged, rotated, scaled, canceled, and deleted. A repeated placement reused the cached GLB. Toggled the floor grid and changed calibration. |
| 3. Lighting | Both HDR sizes and all three GLBs loaded at a nested static path. Confirmed mode switching, material comparison, heading and exposure changes, and responsive resizing. No runtime or console errors in the successful run. |
| 4. Shadow compositing | Compared all four modes with the same chair, pose, view, and HDR exposure. Confirmed that zero opacity restored the no-shadow frame, changing azimuth moved the shadow, and deleting the caster removed the shadow. The sampled chair-surface and photographed-wall regions were unchanged when enabling the directional shadow. No runtime or console errors in the successful run. |

### Shadow comparison

These are actual Chrome captures of the same 1.0 m armchair rotated 142° on the initial Lebombo floor, with HDR intensity and exposure held at 1.0. The soft mode used the same window direction and opacity as the directional map, but a wider PCF kernel and the height-weighted contact mask. Lowering the soft-mode kernel to the directional map's radius still produced a distinct composite, showing that the contact pass contributed independently of the wider PCF filter.

| No synthetic shadow | Gradient baseline |
| --- | --- |
| ![Chair without a synthetic floor shadow](./docs/experiments/lebombo-shadow-none.png) | ![Chair over a radial gradient](./docs/experiments/lebombo-shadow-gradient.png) |
| **Directional shadow map** | **Soft projection + contact** |
| ![Chair with a projected geometric shadow](./docs/experiments/lebombo-shadow-map.png) | ![Chair with a softened projection and grounding near the legs](./docs/experiments/lebombo-shadow-soft.png) |

FPS, frame time, GPU time, memory usage, and optimized-versus-original GLB load times have **not** been benchmarked. The same pose will be used for the future benchmark runs. A functional browser check running with a software WebGL adapter is not a hardware-performance benchmark.

## Cornell Box connection

| Topic | Cornell Box reference technique | Panorama prototype |
| --- | --- | --- |
| Phong / Blinn–Phong vs. PBR | An empirical diffuse/specular model uses a shininess exponent and a reflection or half vector. | Metal/rough PBR uses a microfacet model with Fresnel and roughness; glTF material inputs drive direct and image-based lighting. |
| Direct vs. environment lighting | Direct lights evaluate one or more modeled source directions and may support shadows. | HDR IBL approximates incoming radiance across the sphere, including broad indirect illumination and reflected features. |
| CPU ray tracing vs. real-time rasterization | CPU rays intersect explicit surfaces; extra rays can evaluate visibility or secondary transport. | WebGL rasterizes the meshes and shades them against a captured distant environment. Picking rays are for interaction, not image synthesis. |
| Ray-traced shadow vs. shadow mapping | A shadow ray explicitly tests visibility between a point and emitter. | Shadow mapping compares the floor receiver's light-space depth to a rasterized depth map and filters the result. |
| Full light transport vs. SH irradiance | Full transport includes visibility and multiple bounces; a simple ray tracer need not implement it. | The planned nine-coefficient SH representation approximates smooth distant diffuse irradiance, not scene interreflection, sharp specular, or visibility. |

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
