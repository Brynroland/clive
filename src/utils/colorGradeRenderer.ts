import { CameraColorGrade } from '../types/broadcast';
import { ColorLut } from './colorGrade';

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
uniform sampler3D uLut;
uniform bool uUseLut;
uniform vec3 uDomainMin;
uniform vec3 uDomainMax;
uniform float uLutIntensity;
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhites;
uniform float uBlacks;
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uVibrance;
uniform float uFade;
uniform float uSharpen;
uniform float uHue;
uniform vec3 uMasterCurve;
uniform vec3 uRedCurve;
uniform vec3 uGreenCurve;
uniform vec3 uBlueCurve;
uniform vec3 uShadowsWheel;
uniform vec3 uMidtonesWheel;
uniform vec3 uHighlightsWheel;
uniform float uShadowsWheelLuma;
uniform float uMidtonesWheelLuma;
uniform float uHighlightsWheelLuma;
uniform bool uHslEnabled;
uniform float uKeyHue;
uniform float uKeyHueRange;
uniform float uKeySoftness;
uniform float uKeyDenoise;
uniform float uKeyBlur;
uniform vec2 uKeySaturation;
uniform vec2 uKeyLuminance;
uniform float uHslHueShift;
uniform float uHslSaturation;
uniform float uHslTemperature;
uniform float uHslTint;
uniform float uVignetteAmount;
uniform float uVignetteMidpoint;
uniform float uVignetteRoundness;
uniform float uVignetteFeather;

vec3 rgbToHsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsvToRgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

vec3 hueRotate(vec3 color, float amount) {
  vec3 hsv = rgbToHsv(clamp(color, 0.0, 1.0));
  hsv.x = fract(hsv.x + amount);
  return hsvToRgb(hsv);
}

float secondaryKeyMask(vec3 color) {
  vec3 hsv = rgbToHsv(clamp(color, 0.0, 1.0));
  float hueDistance = abs(hsv.x - uKeyHue);
  hueDistance = min(hueDistance, 1.0 - hueDistance);
  float hueEdge = max(0.001, uKeySoftness);
  float hueMask = 1.0 - smoothstep(uKeyHueRange, uKeyHueRange + hueEdge, hueDistance);
  float satMask = smoothstep(
    uKeySaturation.x - hueEdge,
    uKeySaturation.x + hueEdge,
    hsv.y
  ) * (1.0 - smoothstep(
    uKeySaturation.y - hueEdge,
    uKeySaturation.y + hueEdge,
    hsv.y
  ));
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float lumMask = smoothstep(
    uKeyLuminance.x - hueEdge,
    uKeyLuminance.x + hueEdge,
    luminance
  ) * (1.0 - smoothstep(
    uKeyLuminance.y - hueEdge,
    uKeyLuminance.y + hueEdge,
    luminance
  ));
  return hueMask * satMask * lumMask;
}

float curveAdjust(float value, vec3 curve) {
  float shadows = 1.0 - smoothstep(0.05, 0.55, value);
  float highlights = smoothstep(0.45, 0.95, value);
  float midtones = exp(-pow((value - 0.5) * 3.0, 2.0));
  return value
    + curve.x * shadows * 0.18
    + curve.y * midtones * 0.12
    + curve.z * highlights * 0.18;
}

void main() {
  vec3 source = texture(uSource, vUv).rgb;
  if (uSharpen > 0.001) {
    vec2 texel = 1.0 / vec2(textureSize(uSource, 0));
    vec3 blur = (
      texture(uSource, vUv + vec2(texel.x, 0.0)).rgb
      + texture(uSource, vUv - vec2(texel.x, 0.0)).rgb
      + texture(uSource, vUv + vec2(0.0, texel.y)).rgb
      + texture(uSource, vUv - vec2(0.0, texel.y)).rgb
    ) * 0.25;
    source += (source - blur) * uSharpen;
  }

  vec3 color = source;
  if (uUseLut) {
    vec3 lutCoord = clamp((color - uDomainMin) / (uDomainMax - uDomainMin), 0.0, 1.0);
    color = mix(color, texture(uLut, lutCoord).rgb, uLutIntensity);
  }

  color *= exp2(uExposure);
  color = (color - 0.18) * uContrast + 0.18;
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color += vec3(
    uShadows * (1.0 - smoothstep(0.05, 0.7, luminance))
    + uHighlights * smoothstep(0.3, 0.95, luminance)
    + uBlacks * (1.0 - smoothstep(0.0, 0.28, luminance))
    + uWhites * smoothstep(0.72, 1.0, luminance)
  );
  color += vec3(uTemperature, uTint * 0.35, -uTemperature);

  color = vec3(
    curveAdjust(color.r, uMasterCurve),
    curveAdjust(color.g, uMasterCurve),
    curveAdjust(color.b, uMasterCurve)
  );
  color = vec3(
    curveAdjust(color.r, uRedCurve),
    curveAdjust(color.g, uGreenCurve),
    curveAdjust(color.b, uBlueCurve)
  );

  luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float shadowWeight = 1.0 - smoothstep(0.08, 0.55, luminance);
  float highlightWeight = smoothstep(0.45, 0.95, luminance);
  float midtoneWeight = max(0.0, 1.0 - shadowWeight - highlightWeight);
  color += (uShadowsWheel - vec3(0.5)) * shadowWeight * 0.35;
  color += (uMidtonesWheel - vec3(0.5)) * midtoneWeight * 0.35;
  color += (uHighlightsWheel - vec3(0.5)) * highlightWeight * 0.35;
  color += vec3(
    uShadowsWheelLuma * shadowWeight
    + uMidtonesWheelLuma * midtoneWeight
    + uHighlightsWheelLuma * highlightWeight
  );

  color = hueRotate(color, uHue);
  luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float saturation = length(color - vec3(luminance));
  float vibranceScale = 1.0 + uVibrance * (1.0 - clamp(saturation, 0.0, 1.0));
  color = mix(vec3(luminance), color, max(0.0, uSaturation * vibranceScale));

  if (uHslEnabled) {
    float key = secondaryKeyMask(color);
    if (uKeyDenoise > 0.001 || uKeyBlur > 0.001) {
      vec2 texel = 1.0 / vec2(textureSize(uSource, 0));
      float neighborMask = (
        secondaryKeyMask(texture(uSource, vUv + vec2(texel.x, 0.0)).rgb)
        + secondaryKeyMask(texture(uSource, vUv - vec2(texel.x, 0.0)).rgb)
        + secondaryKeyMask(texture(uSource, vUv + vec2(0.0, texel.y)).rgb)
        + secondaryKeyMask(texture(uSource, vUv - vec2(0.0, texel.y)).rgb)
      ) * 0.25;
      float coherence = 1.0 - smoothstep(0.08, 0.35, abs(key - neighborMask));
      float refine = max(uKeyBlur, uKeyDenoise * coherence);
      key = mix(key, (key + neighborMask) * 0.5, clamp(refine, 0.0, 1.0));
    }
    vec3 corrected = hueRotate(color, uHslHueShift);
    float correctedLuma = dot(corrected, vec3(0.2126, 0.7152, 0.0722));
    corrected = mix(vec3(correctedLuma), corrected, max(0.0, 1.0 + uHslSaturation));
    corrected += vec3(uHslTemperature, uHslTint * 0.35, -uHslTemperature);
    color = mix(color, corrected, key);
  }

  color = mix(vec3(0.5), color, 1.0 - uFade * 0.35);
  color = mix(color, vec3(0.5), uFade * 0.16);

  vec2 centered = (vUv - 0.5) * vec2(1.0, 1.0 + uVignetteRoundness);
  float distanceFromCenter = length(centered);
  float edge = smoothstep(uVignetteMidpoint, uVignetteMidpoint + uVignetteFeather, distanceFromCenter);
  color *= 1.0 - uVignetteAmount * edge;

  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not allocate a color-grade shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) ?? 'Unknown shader compilation error.';
    gl.deleteShader(shader);
    throw new Error(`Color-grade shader failed to compile: ${message}`);
  }
  return shader;
}

function colorToRgb(color: string): [number, number, number] {
  const normalized = /^#[\da-f]{6}$/i.test(color) ? color.slice(1) : '808080';
  return [
    parseInt(normalized.slice(0, 2), 16) / 255,
    parseInt(normalized.slice(2, 4), 16) / 255,
    parseInt(normalized.slice(4, 6), 16) / 255,
  ];
}

export class ColorGradeRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly sourceTexture: WebGLTexture;
  private lutTexture: WebGLTexture | null = null;
  private lutKey: string | null = null;
  private readonly inputCanvas = document.createElement('canvas');
  private readonly outputCanvas = document.createElement('canvas');
  private readonly inputContext: CanvasRenderingContext2D;
  private readonly uniformLocations = new Map<string, WebGLUniformLocation | null>();

  constructor() {
    const inputContext = this.inputCanvas.getContext('2d');
    const gl = this.outputCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!inputContext || !gl) {
      throw new Error('WebGL 2 is required for real-time color grading.');
    }

    this.inputContext = inputContext;
    this.gl = gl;
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!program) throw new Error('Could not allocate the color-grade program.');
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) ?? 'Unknown shader link error.';
      gl.deleteProgram(program);
      throw new Error(`Color-grade shader failed to link: ${message}`);
    }
    this.program = program;

    const sourceTexture = gl.createTexture();
    if (!sourceTexture) throw new Error('Could not allocate the color-grade source texture.');
    this.sourceTexture = sourceTexture;
    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const vertexBuffer = gl.createBuffer();
    if (!vertexBuffer) throw new Error('Could not allocate the color-grade vertex buffer.');
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.useProgram(program);
    const position = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    for (const name of [
      'uSource', 'uLut', 'uUseLut', 'uDomainMin', 'uDomainMax', 'uLutIntensity',
      'uExposure', 'uContrast', 'uHighlights', 'uShadows', 'uWhites', 'uBlacks',
      'uTemperature', 'uTint', 'uSaturation', 'uVibrance', 'uFade', 'uSharpen',
      'uHue', 'uMasterCurve', 'uRedCurve', 'uGreenCurve', 'uBlueCurve',
      'uShadowsWheel', 'uMidtonesWheel', 'uHighlightsWheel', 'uShadowsWheelLuma',
      'uMidtonesWheelLuma', 'uHighlightsWheelLuma', 'uHslEnabled', 'uKeyHue',
      'uKeyHueRange', 'uKeySoftness', 'uKeyDenoise', 'uKeyBlur', 'uKeySaturation', 'uKeyLuminance',
      'uHslHueShift', 'uHslSaturation', 'uHslTemperature', 'uHslTint',
      'uVignetteAmount', 'uVignetteMidpoint', 'uVignetteRoundness', 'uVignetteFeather',
    ]) {
      this.uniformLocations.set(name, gl.getUniformLocation(program, name));
    }
    gl.uniform1i(this.location('uSource'), 0);
    gl.uniform1i(this.location('uLut'), 1);
  }

  getInputContext(width: number, height: number): CanvasRenderingContext2D {
    if (this.inputCanvas.width !== width || this.inputCanvas.height !== height) {
      this.inputCanvas.width = width;
      this.inputCanvas.height = height;
    } else {
      this.inputContext.clearRect(0, 0, width, height);
    }
    return this.inputContext;
  }

  render(grade: CameraColorGrade, lut: ColorLut | undefined, lutKey?: string): HTMLCanvasElement {
    const gl = this.gl;
    const width = this.inputCanvas.width;
    const height = this.inputCanvas.height;
    if (this.outputCanvas.width !== width || this.outputCanvas.height !== height) {
      this.outputCanvas.width = width;
      this.outputCanvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.inputCanvas
    );

    const useLut = Boolean(lut && lutKey && grade.lutStorageId === lutKey);
    if (useLut && lut && lutKey && lutKey !== this.lutKey) {
      if (this.lutTexture) gl.deleteTexture(this.lutTexture);
      const texture = gl.createTexture();
      if (!texture) throw new Error('Could not allocate the 3D LUT texture.');
      this.lutTexture = texture;
      this.lutKey = lutKey;
      const rgba = new Uint8Array(lut.size ** 3 * 4);
      for (let index = 0; index < lut.size ** 3; index += 1) {
        rgba[index * 4] = Math.round(Math.max(0, Math.min(1, lut.data[index * 3])) * 255);
        rgba[index * 4 + 1] = Math.round(Math.max(0, Math.min(1, lut.data[index * 3 + 1])) * 255);
        rgba[index * 4 + 2] = Math.round(Math.max(0, Math.min(1, lut.data[index * 3 + 2])) * 255);
        rgba[index * 4 + 3] = 255;
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGBA8,
        lut.size,
        lut.size,
        lut.size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        rgba
      );
    }

    if (this.lutTexture) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTexture);
    }
    gl.activeTexture(gl.TEXTURE0);

    this.set1i('uUseLut', useLut ? 1 : 0);
    this.set3f('uDomainMin', ...(lut?.domainMin ?? [0, 0, 0]));
    this.set3f('uDomainMax', ...(lut?.domainMax ?? [1, 1, 1]));
    this.set1f('uLutIntensity', grade.lutIntensity / 100);
    this.set1f('uExposure', grade.exposure);
    this.set1f('uContrast', 1 + grade.contrast / 100);
    this.set1f('uHighlights', grade.highlights / 100);
    this.set1f('uShadows', grade.shadows / 100);
    this.set1f('uWhites', grade.whites / 100);
    this.set1f('uBlacks', grade.blacks / 100);
    this.set1f('uTemperature', grade.temperature / 100);
    this.set1f('uTint', grade.tint / 100);
    this.set1f('uSaturation', grade.saturation / 100);
    this.set1f('uVibrance', grade.vibrance / 100);
    this.set1f('uFade', grade.creativeFade / 100);
    this.set1f('uSharpen', grade.creativeSharpen / 100);
    this.set1f('uHue', grade.creativeHue / 360);
    this.set3f(
      'uMasterCurve',
      grade.masterCurveShadows / 100,
      grade.masterCurveMidtones / 100,
      grade.masterCurveHighlights / 100
    );
    this.set3f(
      'uRedCurve',
      grade.redCurveShadows / 100,
      grade.redCurveMidtones / 100,
      grade.redCurveHighlights / 100
    );
    this.set3f(
      'uGreenCurve',
      grade.greenCurveShadows / 100,
      grade.greenCurveMidtones / 100,
      grade.greenCurveHighlights / 100
    );
    this.set3f(
      'uBlueCurve',
      grade.blueCurveShadows / 100,
      grade.blueCurveMidtones / 100,
      grade.blueCurveHighlights / 100
    );
    this.set3f('uShadowsWheel', ...colorToRgb(grade.shadowsWheelColor));
    this.set3f('uMidtonesWheel', ...colorToRgb(grade.midtonesWheelColor));
    this.set3f('uHighlightsWheel', ...colorToRgb(grade.highlightsWheelColor));
    this.set1f('uShadowsWheelLuma', grade.shadowsWheelLuma / 100);
    this.set1f('uMidtonesWheelLuma', grade.midtonesWheelLuma / 100);
    this.set1f('uHighlightsWheelLuma', grade.highlightsWheelLuma / 100);
    this.set1i('uHslEnabled', grade.hslEnabled ? 1 : 0);
    this.set1f('uKeyHue', colorToHue(grade.hslKeyColor));
    this.set1f('uKeyHueRange', grade.hslHueRange / 360);
    this.set1f('uKeySoftness', grade.hslSoftness / 360);
    this.set1f('uKeyDenoise', grade.hslDenoise / 100);
    this.set1f('uKeyBlur', grade.hslBlur / 100);
    this.set2f(
      'uKeySaturation',
      Math.min(grade.hslSaturationMin, grade.hslSaturationMax) / 100,
      Math.max(grade.hslSaturationMin, grade.hslSaturationMax) / 100
    );
    this.set2f(
      'uKeyLuminance',
      Math.min(grade.hslLuminanceMin, grade.hslLuminanceMax) / 100,
      Math.max(grade.hslLuminanceMin, grade.hslLuminanceMax) / 100
    );
    this.set1f('uHslHueShift', grade.hslHueShift / 360);
    this.set1f('uHslSaturation', grade.hslSaturation / 100);
    this.set1f('uHslTemperature', grade.hslTemperature / 100);
    this.set1f('uHslTint', grade.hslTint / 100);
    this.set1f('uVignetteAmount', grade.vignetteAmount / 100);
    this.set1f('uVignetteMidpoint', 0.12 + (grade.vignetteMidpoint / 100) * 0.45);
    this.set1f('uVignetteRoundness', grade.vignetteRoundness / 100);
    this.set1f('uVignetteFeather', 0.04 + (grade.vignetteFeather / 100) * 0.65);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.outputCanvas;
  }

  private location(name: string): WebGLUniformLocation | null {
    return this.uniformLocations.get(name) ?? null;
  }

  private set1f(name: string, value: number): void {
    this.gl.uniform1f(this.location(name), value);
  }

  private set1i(name: string, value: number): void {
    this.gl.uniform1i(this.location(name), value);
  }

  private set2f(name: string, x: number, y: number): void {
    this.gl.uniform2f(this.location(name), x, y);
  }

  private set3f(name: string, x: number, y: number, z: number): void {
    this.gl.uniform3f(this.location(name), x, y, z);
  }
}

function colorToHue(color: string): number {
  const [red, green, blue] = colorToRgb(color);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  if (delta === 0) return 0;
  let hue: number;
  if (max === red) hue = (green - blue) / delta;
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return ((hue / 6) % 1 + 1) % 1;
}
