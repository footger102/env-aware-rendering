import { MathUtils } from 'three';
import { disposeModel, instantiateModel } from './models.js';
import { assetUrl, roomPreset } from './scene-config.js';

const paths = { '4k': roomPreset.background, '1k': roomPreset.backgroundLow };
const positions = [[0.85, 2.15, 145], [-0.35, 1.74, 76], [-1.19, 2.24, 20]];
const comparison = [
  { label: '기준', quality: '4k', ratio: 1, variant: 'original' },
  { label: '배경 해상도', quality: '1k', ratio: 1, variant: 'original' },
  { label: '픽셀 비율', quality: '4k', ratio: 0.75, variant: 'original' },
  { label: '모델 최적화', quality: '4k', ratio: 1, variant: 'optimized' },
];

function summarize(frames) {
  const mean = (key) => frames.reduce((total, frame) => total + frame[key], 0) / frames.length;
  const ordered = frames.map(({ intervalMs }) => intervalMs).sort((a, b) => a - b);
  const averageMs = mean('intervalMs');
  return {
    samples: frames.length,
    fps: 1000 / averageMs,
    frameMs: averageMs,
    p95Ms: ordered[Math.ceil(0.95 * ordered.length) - 1],
    cpuMs: mean('cpuMs'),
    calls: mean('calls'),
    triangles: mean('triangles'),
    width: frames[0].width,
    height: frames[0].height,
  };
}

export function createPerformanceLab({ viewer, panorama, models, furniture, shadows, floor }) {
  const panel = document.querySelector('#performance-panel');
  const quality = document.querySelector('#panorama-quality');
  const pixelRatio = document.querySelector('#render-pixel-ratio');
  const modelVariant = document.querySelector('#model-variant');
  const currentButton = document.querySelector('#measure-current');
  const suiteButton = document.querySelector('#measure-suite');
  const stopButton = document.querySelector('#measure-stop');
  const exportButton = document.querySelector('#measure-export');
  const progress = document.querySelector('#measure-status');
  const table = document.querySelector('#performance-results');
  const live = (name) => document.querySelector(`#stat-${name}`);
  const deviceRatio = viewer.renderer.getPixelRatio();
  let backgroundMs = panorama.initialMs;
  let environmentMs;
  let environmentSettled = false;
  let lastModel = null;
  let lastFrame = null;
  let configChange = 0;
  let pendingBackground = 0;
  let controller = null;
  let report = null;

  function showLive() {
    if (lastFrame) {
      live('size').textContent = `${lastFrame.width} × ${lastFrame.height}`;
      live('draws').textContent = lastFrame.calls.toLocaleString();
      live('triangles').textContent = lastFrame.triangles.toLocaleString();
      live('cpu').textContent = `${lastFrame.cpuMs.toFixed(1)} ms`;
    }
    live('background').textContent = `${backgroundMs.toFixed(0)} ms`;
    if (environmentSettled) live('environment').textContent = environmentMs === null
      ? 'HDR 불러오기 실패' : `${environmentMs.toFixed(0)} ms`;
    if (lastModel) live('model').textContent = `${lastModel.totalMs.toFixed(0)} ms · ${lastModel.definition.name}`;
  }

  viewer.observeFrames((stats) => {
    lastFrame = stats;
    if (panel.open && !controller) showLive();
  });
  panel.addEventListener('toggle', showLive);

  function currentConfig() {
    return {
      label: '현재 설정',
      quality: quality.value,
      ratio: ['device', 'adaptive'].includes(pixelRatio.value) ? deviceRatio : Number(pixelRatio.value),
      variant: modelVariant.value,
    };
  }

  async function changeBackground() {
    const ticket = ++configChange;
    const requested = quality.value;
    const old = quality.dataset.active || '4k';
    pendingBackground++;
    currentButton.disabled = suiteButton.disabled = true;
    try {
      const duration = await panorama.setSource(assetUrl(paths[requested]));
      if (ticket !== configChange || duration === null) return;
      quality.dataset.active = requested;
      backgroundMs = duration;
      viewer.invalidate();
      showLive();
    } catch {
      if (ticket !== configChange) return;
      quality.value = old;
      progress.textContent = '배경 해상도를 바꾸지 못했습니다.';
    } finally {
      pendingBackground--;
      if (!pendingBackground && !controller && environmentSettled) currentButton.disabled = suiteButton.disabled = false;
    }
  }
  quality.addEventListener('change', changeBackground);
  function applyLivePixelRatio() {
    if (pixelRatio.value === 'adaptive') viewer.setAdaptive(deviceRatio);
    else viewer.setPixelRatio(currentConfig().ratio);
  }
  pixelRatio.addEventListener('change', applyLivePixelRatio);

  function appendResult(config, result) {
    const row = table.insertRow();
    const text = [
      `${config.label} · ${config.quality.toUpperCase()} / ${config.ratio}× / ${config.variant === 'optimized' ? '압축' : '원본'}`,
      result.fps.toFixed(1), result.frameMs.toFixed(1), result.p95Ms.toFixed(1), result.cpuMs.toFixed(1),
      Math.round(result.calls).toLocaleString(), Math.round(result.triangles).toLocaleString(),
      `${result.width}×${result.height}`, result.backgroundMs.toFixed(0), result.modelMs.toFixed(0),
      (result.modelBytes / 1e6).toFixed(2),
    ];
    for (const value of text) row.insertCell().textContent = value;
    live('fps').textContent = `${result.fps.toFixed(1)} FPS`;
    live('frame').textContent = `${result.frameMs.toFixed(1)} ms`;
  }

  async function run(configurations) {
    if (controller || pendingBackground || !environmentSettled) return;
    controller = new AbortController();
    const { signal } = controller;
    const saved = currentConfig();
    const loaded = new Map();
    const fixture = [];
    const locked = [...document.querySelectorAll('.panel > :not(#performance-panel), .viewer')];
    for (const element of locked) element.inert = true;
    for (const input of [quality, pixelRatio, modelVariant, currentButton, suiteButton, exportButton]) input.disabled = true;
    stopButton.disabled = false;
    table.replaceChildren();
    live('fps').textContent = live('frame').textContent = '측정 중';
    const restoreStage = furniture.suspendStage();
    report = {
      timestamp: new Date().toISOString(),
      browser: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio,
      view: { ...roomPreset.view, yawAmplitude: 18 },
      scene: {
        floorHeight: floor.height,
        cameraY: viewer.camera.position.y,
        lighting: document.querySelector('#lighting-mode').value,
        shadows: document.querySelector('#shadow-mode').value,
        exposure: viewer.renderer.toneMappingExposure,
      },
      measurement: { warmupMs: 500, sampleMs: 2000, modelRequestCache: 'no-store' },
      results: [],
    };
    function clearFixture() {
      for (const mesh of fixture) {
        shadows.removeCaster(mesh);
        viewer.scene.remove(mesh);
      }
      fixture.length = 0;
    }
    function cancelOnHidden() {
      if (document.hidden) controller?.abort(new Error('탭이 숨겨져 측정을 중단했습니다.'));
    }
    document.addEventListener('visibilitychange', cancelOnHidden);
    try {
      for (const [i, config] of configurations.entries()) {
        signal.throwIfAborted();
        progress.textContent = `${i + 1}/${configurations.length} · ${config.label} 측정 중…`;
        const bgMs = await panorama.setSource(assetUrl(paths[config.quality]), { fresh: true });
        signal.throwIfAborted();
        if (!loaded.has(config.variant)) loaded.set(config.variant, await models.loadFixture(config.variant, signal));
        const batch = loaded.get(config.variant);
        clearFixture();
        for (const [index, model] of batch.models.entries()) {
          const [x, z, yaw] = positions[index];
          const object = instantiateModel(model);
          object.position.set(x, floor.height, z);
          object.rotation.y = MathUtils.degToRad(yaw);
          viewer.scene.add(object);
          shadows.addCaster(object);
          fixture.push(object);
        }
        viewer.setPixelRatio(config.ratio);
        const frames = await viewer.measure({ view: roomPreset.view, signal });
        const results = { ...summarize(frames), backgroundMs: bgMs, modelMs: batch.loadMs, modelBytes: batch.bytes };
        report.results.push({ config, ...results });
        appendResult(config, results);
      }
      progress.textContent = '측정 완료 · 표는 고정 실험 장면의 결과입니다.';
    } catch (error) {
      progress.textContent = `측정 중단 · ${error.message}`;
    } finally {
      document.removeEventListener('visibilitychange', cancelOnHidden);
      clearFixture();
      for (const batch of loaded.values()) batch.models.forEach(disposeModel);
      restoreStage();
      try {
        backgroundMs = await panorama.setSource(assetUrl(paths[saved.quality]));
      } catch {
        progress.textContent += ' 이전 배경을 다시 불러오지 못했습니다.';
      }
      applyLivePixelRatio();
      for (const element of locked) element.inert = false;
      for (const input of [quality, pixelRatio, modelVariant, currentButton, suiteButton]) input.disabled = false;
      stopButton.disabled = true;
      exportButton.disabled = !report.results.length;
      if (!report.results.length) live('fps').textContent = live('frame').textContent = '—';
      controller = null;
      viewer.invalidate();
      showLive();
    }
  }

  currentButton.addEventListener('click', () => run([currentConfig()]));
  suiteButton.addEventListener('click', () => run(comparison));
  stopButton.addEventListener('click', () => controller?.abort(new Error('사용자가 종료했습니다.')));
  exportButton.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'envaware-performance.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  showLive();
  return {
    setEnvironmentTiming(ms) {
      environmentMs = ms;
      environmentSettled = true;
      if (!pendingBackground && !controller) currentButton.disabled = suiteButton.disabled = false;
      showLive();
    },
    setModelTiming(model) { lastModel = model; showLive(); },
  };
}
