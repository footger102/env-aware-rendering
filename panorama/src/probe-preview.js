import { Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { irradianceGLSL } from './spherical-harmonics.js';

export function createProbePreview(scene, probe) {
  const material = new ShaderMaterial({
    uniforms: {
      coefficients: { value: probe.sh.coefficients },
      intensity: { value: probe.intensity },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      void main() {
        // The debug sphere uses no non-uniform transform.
        vWorldNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      #include <common>
      uniform vec3 coefficients[9];
      uniform float intensity;
      varying vec3 vWorldNormal;
      ${irradianceGLSL}
      void main() {
        // Unit Lambertian reflectance: radiance = irradiance / pi.
        vec3 response = max(evaluateIrradiance(normalize(vWorldNormal), coefficients), 0.0);
        gl_FragColor = vec4(response * (intensity / PI), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sphere = new Mesh(new SphereGeometry(0.22, 40, 24), material);
  sphere.name = 'SH · unit Lambertian irradiance visualization';
  sphere.position.set(0, 1.57, 2.07);
  sphere.visible = false;
  scene.add(sphere);
  return {
    setVisible(visible) {
      sphere.visible = visible;
      material.uniforms.intensity.value = probe.intensity;
    },
    setFloorHeight(height) { sphere.position.y = height + 1.57; },
  };
}
