import { updateRange } from './ui.js';

const descriptions = {
  none: '같은 배치에서 합성 전 모습을 비교합니다.',
  gradient: '가구의 바닥 폭을 따라 타원형 그림자를 그립니다.',
  map: '창 방향에서 가구의 실루엣을 바닥에 투영합니다.',
  soft: '투영 그림자를 부드럽게 하고, 바닥에 가까운 부분에 접촉 그림자를 더합니다.',
};

export function bindShadowControls(shadows, defaults, invalidate) {
  const mode = document.querySelector('#shadow-mode');
  const description = document.querySelector('#shadow-description');
  const directional = document.querySelector('#shadow-direction-controls');
  const opacityControl = document.querySelector('#shadow-opacity-control');
  const softnessControl = document.querySelector('#shadow-softness-control');
  const ranges = [
    ['opacity', '#shadow-opacity', ''],
    ['azimuth', '#shadow-azimuth', '°'],
    ['elevation', '#shadow-elevation', '°'],
    ['softness', '#shadow-softness', ''],
    ['bias', '#shadow-bias', ''],
    ['normalBias', '#shadow-normal-bias', ' m'],
  ].map(([key, selector, unit]) => ({ key, input: document.querySelector(selector), unit }));

  function apply() {
    const value = mode.value;
    description.textContent = descriptions[value];
    directional.hidden = value !== 'map' && value !== 'soft';
    opacityControl.hidden = value === 'none';
    softnessControl.hidden = value !== 'soft';
    const settings = { mode: value };
    for (const { key, input, unit } of ranges) {
      settings[key] = input.valueAsNumber;
      updateRange(input, unit);
    }
    shadows.setSettings(settings);
    invalidate();
  }

  function reset() {
    mode.value = defaults.mode;
    for (const { key, input } of ranges) input.value = String(defaults[key]);
    apply();
  }

  mode.addEventListener('change', apply);
  for (const { input } of ranges) input.addEventListener('input', apply);
  document.querySelector('#reset-shadows').addEventListener('click', reset);
  reset();
}
