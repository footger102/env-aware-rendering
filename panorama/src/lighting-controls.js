import { updateRange } from './ui.js';

export function bindLightingControls({ renderer, lighting, samples, defaults, sourceUrl, invalidate }) {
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
  let hdrReady = false;
  let hdrFailed = false;

  function updateMode() {
    const useHdr = mode.value === 'hdr';
    lighting.setMode(mode.value);
    intensity.closest('.control').hidden = !useHdr;
    conventional.hidden = useHdr;
    if (!hdrFailed) {
      message.textContent = useHdr
        ? (hdrReady ? '같은 HDR 사진의 빛으로 가구를 비춥니다.' : 'HDR 환경광을 준비하는 중…')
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
    updateRange(intensity, '×');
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
    for (const input of colors) input.checked = input.value === defaults.conventional.color;
    updateConventional();
    updateExposure();
    updateIntensity();
    updateMode();
  }

  mode.addEventListener('change', updateMode);
  exposure.addEventListener('input', updateExposure);
  intensity.addEventListener('input', updateIntensity);
  for (const input of [ambient, direct, azimuth, elevation, ...colors]) input.addEventListener('input', updateConventional);
  samplesInput.addEventListener('change', showSamples);
  document.querySelector('#reset-light').addEventListener('click', reset);
  showSamples();
  reset();

  lighting.load(sourceUrl).then(() => {
    hdrReady = true;
    updateMode();
  }).catch((error) => {
    hdrFailed = true;
    mode.querySelector('option[value="hdr"]').disabled = true;
    mode.value = 'conventional';
    message.textContent = 'HDR 조명을 불러오지 못해 일반 조명을 사용합니다.';
    message.setAttribute('role', 'alert');
    console.warn(error);
    updateMode();
  });
}
