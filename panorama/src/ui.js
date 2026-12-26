export function updateRange(input, suffix = '') {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = input.valueAsNumber;
  input.style.setProperty('--fill', `${100 * (value - min) / (max - min)}%`);
  const output = input.ownerDocument.getElementById(`${input.id}-output`);
  if (output) output.value = `${value}${suffix}`;
}
