import { Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { updateRange } from './ui.js';

export function createBrdfPreview(scene, invalidate) {
  const material = new ShaderMaterial({
    uniforms: {
      roughness: { value: 0.35 },
      metalness: { value: 0.65 },
      component: { value: 0 },
      baseColor: { value: new Color('#cf8564') },
      lightDirection: { value: new Vector3(0.8, 0.85, -0.35).normalize() },
    },
    vertexShader: `
      varying vec3 worldPosition;
      varying vec3 worldNormal;
      void main() {
        worldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        worldNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPosition, 1.0);
      }
    `,
    fragmentShader: `
      #include <common>
      uniform float roughness;
      uniform float metalness;
      uniform int component;
      uniform vec3 baseColor;
      uniform vec3 lightDirection;
      varying vec3 worldPosition;
      varying vec3 worldNormal;
      void main() {
        vec3 n = normalize(worldNormal);
        vec3 v = normalize(cameraPosition - worldPosition);
        vec3 l = lightDirection;
        vec3 h = normalize(v + l + vec3(0.000001));
        float nl = max(dot(n, l), 0.0);
        float nv = max(dot(n, v), 0.0001);
        float nh = clamp(dot(n, h), 0.0, 1.0);
        float vh = clamp(dot(v, h), 0.0, 1.0);

        // Cook–Torrance: GGX distribution, height-correlated Smith visibility
        // (includes 1/(4*NdotL*NdotV)), and Schlick Fresnel.
        float a = roughness * roughness;
        float a2 = a * a;
        float d = nh * nh * (a2 - 1.0) + 1.0;
        float distribution = a2 / max(PI * d * d, 0.000001);
        float gv = nl * sqrt(a2 + (1.0 - a2) * nv * nv);
        float gl = nv * sqrt(a2 + (1.0 - a2) * nl * nl);
        float visibility = 0.5 / max(gv + gl, 0.0001);
        vec3 f0 = mix(vec3(0.04), baseColor, metalness);
        vec3 fresnel = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
        vec3 diffuse = (1.0 - fresnel) * (1.0 - metalness) * baseColor / PI;
        vec3 specular = distribution * visibility * fresnel;

        vec3 brdf = component == 1 ? diffuse : (component == 2 ? specular : diffuse + specular);
        gl_FragColor = vec4(3.4 * nl * brdf, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sample = new Mesh(new SphereGeometry(0.22, 40, 24), material);
  sample.name = 'Cook–Torrance · isolated direct-light specimen';
  sample.position.set(-0.63, 1.57, 2.07);
  sample.visible = false;
  scene.add(sample);

  const toggle = document.querySelector('#show-brdf');
  const roughness = document.querySelector('#brdf-roughness');
  const metalness = document.querySelector('#brdf-metalness');
  const component = document.querySelector('#brdf-component');
  function update() {
    sample.visible = toggle.checked;
    material.uniforms.roughness.value = roughness.valueAsNumber;
    material.uniforms.metalness.value = metalness.valueAsNumber;
    material.uniforms.component.value = Number(component.value);
    updateRange(roughness);
    updateRange(metalness);
    invalidate();
  }
  toggle.addEventListener('change', update);
  roughness.addEventListener('input', update);
  metalness.addEventListener('input', update);
  component.addEventListener('change', update);
  update();
  return { setFloorHeight(height) { sample.position.y = height + 1.57; } };
}
