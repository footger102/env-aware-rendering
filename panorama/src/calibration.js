import { updateRange } from './ui.js';

export function bindCalibration({ camera, floor, preset, setHeading, onFloorHeightChange, invalidate }) {
  const heightInput = document.querySelector('#camera-height');
  const floorInput = document.querySelector('#floor-height');
  const headingInput = document.querySelector('#panorama-heading');
  const grid = document.querySelector('#show-floor');

  function setCameraHeight() {
    camera.position.y = heightInput.valueAsNumber;
    updateRange(heightInput, ' m');
    invalidate();
  }
  function setFloorHeight() {
    floor.setHeight(floorInput.valueAsNumber);
    onFloorHeightChange();
    updateRange(floorInput, ' m');
    invalidate();
  }
  function setPanoramaHeading() {
    setHeading(headingInput.valueAsNumber);
    updateRange(headingInput, '°');
    invalidate();
  }
  function reset() {
    heightInput.value = String(preset.cameraHeight);
    floorInput.value = String(preset.floorHeight);
    headingInput.value = String(preset.heading);
    setCameraHeight();
    setFloorHeight();
    setPanoramaHeading();
  }

  heightInput.addEventListener('input', setCameraHeight);
  floorInput.addEventListener('input', setFloorHeight);
  headingInput.addEventListener('input', setPanoramaHeading);
  grid.addEventListener('change', () => {
    floor.setDebug(grid.checked);
    invalidate();
  });
  document.querySelector('#reset-calibration').addEventListener('click', reset);
  floor.setDebug(grid.checked);
  reset();
}
