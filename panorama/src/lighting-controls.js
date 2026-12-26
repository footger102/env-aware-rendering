import { basisNames } from './spherical-harmonics.js';
import { updateRange } from './ui.js';

export function bindLightingControls({ renderer, lighting, samples, preview, defaults, sourceUrl, invalidate, onLoaded }) {
  const mode = document.querySelector('#lighting-mode');
  const message = document.querySelector('#lighting-status');
  const exposure = document.querySelector('#exposure');
  const intensity = document.querySelector('#environment-intensity');
  const conventional = document.querySelector('#conventional-controls');
  const ambient = document.querySelector('#ambient');
  const direct = document.querySelector('#direct');
  const azimuth = document.querySelector('#azimuth');
  const elevation = document.querySelector('#elevation');
  const colors = document.querySelectorAll('input[name="key-color"]');
  const samplesInput = document.querySelector('#show-materials');
  const legend = document.querySelector('#material-legend');
  const shControls = document.querySelector('#sh-controls');
  const shMethod = document.querySelector('#sh-method');
  const shPreview = document.querySelector('#show-probe');
  const comparison = document.querySelector('#sh-comparison');
  const coefficients = document.querySelector('#sh-coefficients');
  let probeResult = null;
  let hdrReady = false;
  let hdrFailed = false;

  function updateMode() {
    const useHdr = mode.value === 'hdr';
    const useSh = mode.value === 'sh';
    lighting.setMode(mode.value);
    intensity.closest('.control').hidden = !useHdr && !useSh;
    conventional.hidden = useHdr || useSh;
    shControls.hidden = !useSh;
    preview.setVisible(useSh && shPreview.checked && !!probeResult);
    if (!hdrFailed) {
      message.textContent = useHdr
        ? (hdrReady ? '같은 HDR 사진의 빛으로 가구를 비춥니다.' : 'HDR 환경광을 준비하는 중…')
        : useSh ? '아홉 개의 RGB 계수로 확산광만 복원합니다. 환경 반사는 없습니다.'
          : 'HDR 조명 없이 주변광과 방향광만 사용합니다.';
    }
    invalidate();
  }

  function updateExposure() {
    renderer.toneMappingExposure = exposure.valueAsNumber;
    updateRange(exposure, '×');
    invalidate();
  }
  function updateIntensity() {
    lighting.setIntensity(intensity.valueAsNumber);
    preview.setVisible(mode.value === 'sh' && shPreview.checked && !!probeResult);
    updateRange(intensity, '×');
    invalidate();
  }
  function updateProjection() {
    lighting.setProjectionMethod(shMethod.value);
    if (probeResult) {
      const selected = probeResult[shMethod.value];
      coefficients.replaceChildren(...selected.coefficients.map(({ x, y, z }, i) => {
        const row = document.createElement('tr');
        for (const value of [basisNames[i], x.toPrecision(5), y.toPrecision(5), z.toPrecision(5)]) {
          const cell = row.insertCell();
          cell.textContent = value;
        }
        return row;
      }));
    }
    invalidate();
  }
  function updateConventional() {
    lighting.setConventional({
      ambientIntensity: ambient.valueAsNumber,
      keyIntensity: direct.valueAsNumber,
      azimuth: azimuth.valueAsNumber,
      elevation: elevation.valueAsNumber,
      color: [...colors].find((input) => input.checked).value,
    });
    updateRange(ambient, '×');
    updateRange(direct, '×');
    updateRange(azimuth, '°');
    updateRange(elevation, '°');
    invalidate();
  }
  function showSamples() {
    samples.setVisible(samplesInput.checked);
    legend.hidden = !samplesInput.checked;
    invalidate();
  }
  function reset() {
    mode.value = hdrFailed ? 'conventional' : 'hdr';
    exposure.value = String(defaults.exposure);
    intensity.value = String(defaults.environmentIntensity);
    ambient.value = String(defaults.conventional.ambient);
    direct.value = String(defaults.conventional.direct);
    azimuth.value = String(defaults.conventional.azimuth);
    elevation.value = String(defaults.conventional.elevation);
    shMethod.value = 'sh';
    for (const input of colors) input.checked = input.value === defaults.conventional.color;
    updateConventional();
    updateExposure();
    updateIntensity();
    updateProjection();
    updateMode();
  }

  mode.addEventListener('change', updateMode);
  exposure.addEventListener('input', updateExposure);
  intensity.addEventListener('input', updateIntensity);
  for (const input of [ambient, direct, azimuth, elevation, ...colors]) input.addEventListener('input', updateConventional);
  samplesInput.addEventListener('change', showSamples);
  shMethod.addEventListener('change', updateProjection);
  shPreview.addEventListener('change', updateMode);
  document.querySelector('#reset-light').addEventListener('click', reset);
  showSamples();
  reset();

  const started = performance.now();
  lighting.load(sourceUrl).then(({ projection, probeError }) => {
    onLoaded?.(performance.now() - started);
    hdrReady = true;
    probeResult = projection;
    if (probeResult) {
      mode.querySelector('option[value="sh"]').disabled = false;
      comparison.textContent = `${probeResult.size}² × 6면 · Three.js 대비 계수 상대 L2 차이 ${(probeResult.relativeRms * 100).toPrecision(3)}%`;
      updateProjection();
    } else {
      mode.querySelector('option[value="sh"]').textContent = 'SH 확산광 · HDR 읽기 불가';
      console.warn(probeError);
    }
    updateMode();
  }).catch((error) => {
    onLoaded?.(null);
    hdrFailed = true;
    mode.querySelector('option[value="hdr"]').disabled = true;
    mode.value = 'conventional';
    message.textContent = 'HDR 조명을 불러오지 못해 일반 조명을 사용합니다.';
    message.setAttribute('role', 'alert');
    console.warn(error);
    updateMode();
  });
}
