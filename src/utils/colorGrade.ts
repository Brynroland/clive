import { CameraColorGrade } from '../types/broadcast';

export interface ColorLut {
  size: number;
  data: Float32Array;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
}

export const DEFAULT_CAMERA_COLOR_GRADE: CameraColorGrade = {
  enabled: false,
  lutIntensity: 100,
  temperature: 0,
  tint: 0,
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  saturation: 100,
  vibrance: 0,
  creativeFade: 0,
  creativeSharpen: 0,
  creativeHue: 0,
  masterCurveShadows: 0,
  masterCurveMidtones: 0,
  masterCurveHighlights: 0,
  redCurveShadows: 0,
  redCurveMidtones: 0,
  redCurveHighlights: 0,
  greenCurveShadows: 0,
  greenCurveMidtones: 0,
  greenCurveHighlights: 0,
  blueCurveShadows: 0,
  blueCurveMidtones: 0,
  blueCurveHighlights: 0,
  shadowsWheelColor: '#808080',
  shadowsWheelLuma: 0,
  midtonesWheelColor: '#808080',
  midtonesWheelLuma: 0,
  highlightsWheelColor: '#808080',
  highlightsWheelLuma: 0,
  hslEnabled: false,
  hslKeyColor: '#ff0000',
  hslHueRange: 24,
  hslSoftness: 12,
  hslDenoise: 0,
  hslBlur: 0,
  hslSaturationMin: 0,
  hslSaturationMax: 100,
  hslLuminanceMin: 0,
  hslLuminanceMax: 100,
  hslHueShift: 0,
  hslSaturation: 0,
  hslTemperature: 0,
  hslTint: 0,
  vignetteAmount: 0,
  vignetteMidpoint: 50,
  vignetteRoundness: 0,
  vignetteFeather: 50,
};

const MAX_LUT_SIZE = 65;

function parseVector(line: string, directive: string): [number, number, number] {
  const values = line
    .slice(directive.length)
    .trim()
    .split(/\s+/)
    .map(Number);
  if (values.length !== 3 || values.some((value) => !Number.isFinite(value))) {
    throw new Error(`${directive} must contain three finite numbers.`);
  }
  return [values[0], values[1], values[2]];
}

function sampleOneDimensionalLut(
  values: [number, number, number][],
  position: number,
  channel: number
): number {
  const scaled = position * (values.length - 1);
  const lower = Math.floor(scaled);
  const upper = Math.min(values.length - 1, lower + 1);
  const fraction = scaled - lower;
  return values[lower][channel] * (1 - fraction) + values[upper][channel] * fraction;
}

export function parseCubeLut(text: string): ColorLut {
  let oneDimensionalSize = 0;
  let threeDimensionalSize = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: [number, number, number][] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line || line.startsWith('TITLE ')) continue;
    if (line.startsWith('LUT_1D_SIZE ')) {
      oneDimensionalSize = Number(line.slice('LUT_1D_SIZE '.length).trim());
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE ')) {
      threeDimensionalSize = Number(line.slice('LUT_3D_SIZE '.length).trim());
      continue;
    }
    if (line.startsWith('DOMAIN_MIN ')) {
      domainMin = parseVector(line, 'DOMAIN_MIN');
      continue;
    }
    if (line.startsWith('DOMAIN_MAX ')) {
      domainMax = parseVector(line, 'DOMAIN_MAX');
      continue;
    }
    if (/^[A-Z_][A-Z0-9_]*\s/.test(line)) {
      throw new Error(`Unsupported .cube directive: ${line.split(/\s/, 1)[0]}.`);
    }
    const triplet = line.split(/\s+/).map(Number);
    if (triplet.length !== 3 || triplet.some((value) => !Number.isFinite(value))) {
      throw new Error(`Invalid .cube color entry: ${line}.`);
    }
    values.push([triplet[0], triplet[1], triplet[2]]);
  }

  const hasThreeDimensional = threeDimensionalSize >= 2;
  const hasOneDimensional = oneDimensionalSize >= 2;
  if (!hasThreeDimensional && !hasOneDimensional) {
    throw new Error('The .cube file must define LUT_3D_SIZE or LUT_1D_SIZE.');
  }
  if (
    (hasThreeDimensional && threeDimensionalSize > MAX_LUT_SIZE) ||
    (hasOneDimensional && oneDimensionalSize > MAX_LUT_SIZE)
  ) {
    throw new Error(`LUT dimensions cannot exceed ${MAX_LUT_SIZE} entries per axis.`);
  }
  if (domainMin.some((value, index) => domainMax[index] <= value)) {
    throw new Error('Each DOMAIN_MAX value must be greater than DOMAIN_MIN.');
  }

  const oneDimensionalCount = hasOneDimensional ? oneDimensionalSize : 0;
  const threeDimensionalCount = hasThreeDimensional
    ? threeDimensionalSize ** 3
    : 0;
  if (values.length !== oneDimensionalCount + threeDimensionalCount) {
    throw new Error(
      `The .cube file contains ${values.length} color entries; expected ${oneDimensionalCount + threeDimensionalCount}.`
    );
  }

  const size = hasThreeDimensional ? threeDimensionalSize : oneDimensionalSize;
  const output = new Float32Array(size ** 3 * 3);
  if (hasThreeDimensional) {
    for (let index = 0; index < threeDimensionalCount; index += 1) {
      output.set(values[oneDimensionalCount + index], index * 3);
    }
  } else {
    const oneDimensionalValues = values.slice(0, oneDimensionalCount);
    for (let blue = 0; blue < size; blue += 1) {
      for (let green = 0; green < size; green += 1) {
        for (let red = 0; red < size; red += 1) {
          const index = ((blue * size + green) * size + red) * 3;
          output[index] = sampleOneDimensionalLut(oneDimensionalValues, red / (size - 1), 0);
          output[index + 1] = sampleOneDimensionalLut(oneDimensionalValues, green / (size - 1), 1);
          output[index + 2] = sampleOneDimensionalLut(oneDimensionalValues, blue / (size - 1), 2);
        }
      }
    }
  }

  return { size, data: output, domainMin, domainMax };
}
