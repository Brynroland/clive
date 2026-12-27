import { ReactNode, useState } from 'react';
import { RotateCcw, Upload, X } from 'lucide-react';
import { CameraColorGrade, CameraSource } from '../types/broadcast';
import { DEFAULT_CAMERA_COLOR_GRADE } from '../utils/colorGrade';

interface ColorGradeEditorProps {
  camera: CameraSource;
  onUpdate: (cameraId: string, patch: Partial<CameraColorGrade>) => void;
  onUploadLut: (cameraId: string, file: File) => Promise<void>;
  onClearLut: (cameraId: string) => void;
}

function GradeSlider({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const formattedValue = Number.isInteger(step) ? String(value) : value.toFixed(2);
  return (
    <label className="grid grid-cols-[96px_minmax(90px,1fr)_52px] items-center gap-2 text-[10px] text-slate-400">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="w-full accent-blue-400 disabled:opacity-40"
      />
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={formattedValue}
        disabled={disabled}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          if (Number.isFinite(next)) onChange(Math.max(min, Math.min(max, next)));
        }}
        className="w-[52px] rounded border border-white/10 bg-[#0B0E14] px-1 py-0.5 text-right text-[10px] text-slate-200 disabled:opacity-40"
      />
    </label>
  );
}

function GradeSection({
  title,
  children,
  open = false,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details open={open} className="rounded border border-white/[0.08] bg-[#0B0E14]/70">
      <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-slate-200">
        {title}
      </summary>
      <div className="grid gap-2 border-t border-white/[0.06] px-3 py-3 sm:grid-cols-2 xl:grid-cols-3">
        {children}
      </div>
    </details>
  );
}

export function ColorGradeEditor({
  camera,
  onUpdate,
  onUploadLut,
  onClearLut,
}: ColorGradeEditorProps) {
  const storedGrade = camera.colorGrade;
  const grade = { ...DEFAULT_CAMERA_COLOR_GRADE, ...storedGrade };
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = Boolean(camera.locked);
  const update = (patch: Partial<CameraColorGrade>) => onUpdate(camera.id, patch);

  const handleLutFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      await onUploadLut(camera.id, file);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : 'Could not load this .cube LUT.'
      );
    } finally {
      setUploading(false);
    }
  };

  const slider = (
    label: string,
    key: keyof CameraColorGrade,
    min: number,
    max: number,
    step = 1
  ) => (
    <GradeSlider
      key={key}
      label={label}
      value={grade[key] as number}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(value) => update({ [key]: value })}
    />
  );

  const wheel = (
    title: string,
    colorKey: 'shadowsWheelColor' | 'midtonesWheelColor' | 'highlightsWheelColor',
    lumaKey: 'shadowsWheelLuma' | 'midtonesWheelLuma' | 'highlightsWheelLuma'
  ) => (
    <div className="rounded border border-white/[0.08] bg-[#111622] p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-semibold text-slate-200">{title}</span>
        <input
          type="color"
          aria-label={`${title} color wheel`}
          value={grade[colorKey]}
          disabled={disabled}
          onChange={(event) => update({ [colorKey]: event.currentTarget.value })}
          className="h-7 w-7 cursor-pointer rounded-full border-0 bg-transparent p-0 disabled:opacity-40"
        />
      </div>
      {slider('Luminance', lumaKey, -100, 100)}
    </div>
  );

  return (
    <section
      aria-label={`Color grading for ${camera.label}`}
      className="w-full rounded-md border border-blue-400/20 bg-[#111622] p-3"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-100">
            <input
              type="checkbox"
              checked={grade.enabled}
              disabled={disabled}
              onChange={(event) => update({ enabled: event.currentTarget.checked })}
              className="accent-blue-400"
            />
            Enable Color Grade
          </label>
          <span className="text-[10px] text-slate-500">{camera.label}</span>
          {camera.locked && <span className="text-[9px] text-amber-300">Unlock input to edit</span>}
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            update({
              ...DEFAULT_CAMERA_COLOR_GRADE,
              lutStorageId: grade.lutStorageId,
              lutName: grade.lutName,
              lutIntensity: grade.lutIntensity,
            })
          }
          className="inline-flex h-7 items-center gap-1 rounded bg-white/[0.05] px-2 text-[10px] text-slate-300 hover:bg-white/[0.1] disabled:opacity-40"
        >
          <RotateCcw className="h-3 w-3" />
          Reset grade
        </button>
      </div>

      <div className="grid gap-2">
        <GradeSection title="Basic Correction" open>
          {slider('Temperature', 'temperature', -100, 100)}
          {slider('Tint', 'tint', -100, 100)}
          {slider('Exposure', 'exposure', -5, 5, 0.05)}
          {slider('Contrast', 'contrast', -100, 100)}
          {slider('Highlights', 'highlights', -100, 100)}
          {slider('Shadows', 'shadows', -100, 100)}
          {slider('Whites', 'whites', -100, 100)}
          {slider('Blacks', 'blacks', -100, 100)}
          {slider('Saturation', 'saturation', 0, 200)}
        </GradeSection>

        <GradeSection title="Creative">
          <div className="flex min-w-0 items-center gap-2 sm:col-span-2 xl:col-span-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded border border-white/10 bg-[#0B0E14] px-2 py-1.5 text-[10px] text-slate-300">
              <Upload className="h-3 w-3 shrink-0 text-blue-300" />
              <span className="truncate">{grade.lutName ?? 'Import .cube LUT'}</span>
              <input
                type="file"
                accept=".cube"
                disabled={disabled || uploading}
                onChange={(event) => {
                  void handleLutFile(event.currentTarget.files?.[0]);
                  event.currentTarget.value = '';
                }}
                className="sr-only"
              />
            </label>
            {grade.lutStorageId && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onClearLut(camera.id)}
                aria-label="Remove imported LUT"
                title="Remove imported LUT"
                className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {uploading && <span className="text-[9px] text-blue-300">Loading…</span>}
          </div>
          {error && <p role="alert" className="text-[10px] text-red-300 sm:col-span-2 xl:col-span-3">{error}</p>}
          {slider('LUT Intensity', 'lutIntensity', 0, 100)}
          {slider('Faded Film', 'creativeFade', 0, 100)}
          {slider('Sharpen', 'creativeSharpen', 0, 100)}
          {slider('Vibrance', 'vibrance', -100, 100)}
          {slider('Creative Hue', 'creativeHue', -180, 180)}
        </GradeSection>

        <GradeSection title="Curves">
          {slider('Master Shadows', 'masterCurveShadows', -100, 100)}
          {slider('Master Midtones', 'masterCurveMidtones', -100, 100)}
          {slider('Master Highlights', 'masterCurveHighlights', -100, 100)}
          {slider('Red Shadows', 'redCurveShadows', -100, 100)}
          {slider('Red Midtones', 'redCurveMidtones', -100, 100)}
          {slider('Red Highlights', 'redCurveHighlights', -100, 100)}
          {slider('Green Shadows', 'greenCurveShadows', -100, 100)}
          {slider('Green Midtones', 'greenCurveMidtones', -100, 100)}
          {slider('Green Highlights', 'greenCurveHighlights', -100, 100)}
          {slider('Blue Shadows', 'blueCurveShadows', -100, 100)}
          {slider('Blue Midtones', 'blueCurveMidtones', -100, 100)}
          {slider('Blue Highlights', 'blueCurveHighlights', -100, 100)}
        </GradeSection>

        <GradeSection title="Color Wheels & Match">
          {wheel('Shadows', 'shadowsWheelColor', 'shadowsWheelLuma')}
          {wheel('Midtones', 'midtonesWheelColor', 'midtonesWheelLuma')}
          {wheel('Highlights', 'highlightsWheelColor', 'highlightsWheelLuma')}
        </GradeSection>

        <GradeSection title="HSL Secondary">
          <label className="inline-flex items-center gap-2 text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={grade.hslEnabled}
              disabled={disabled}
              onChange={(event) => update({ hslEnabled: event.currentTarget.checked })}
              className="accent-blue-400"
            />
            Enable secondary key
          </label>
          <label className="flex items-center gap-2 text-[10px] text-slate-400">
            Key color
            <input
              type="color"
              value={grade.hslKeyColor}
              disabled={disabled}
              onChange={(event) => update({ hslKeyColor: event.currentTarget.value })}
              className="h-7 w-8 rounded border-0 bg-transparent p-0 disabled:opacity-40"
            />
          </label>
          {slider('Hue Range', 'hslHueRange', 1, 180)}
          {slider('Softness', 'hslSoftness', 1, 90)}
          {slider('Denoise', 'hslDenoise', 0, 100)}
          {slider('Blur', 'hslBlur', 0, 100)}
          {slider('Saturation Min', 'hslSaturationMin', 0, 100)}
          {slider('Saturation Max', 'hslSaturationMax', 0, 100)}
          {slider('Luminance Min', 'hslLuminanceMin', 0, 100)}
          {slider('Luminance Max', 'hslLuminanceMax', 0, 100)}
          {slider('Hue Shift', 'hslHueShift', -180, 180)}
          {slider('Saturation', 'hslSaturation', -100, 100)}
          {slider('Temperature', 'hslTemperature', -100, 100)}
          {slider('Tint', 'hslTint', -100, 100)}
        </GradeSection>

        <GradeSection title="Vignette">
          {slider('Amount', 'vignetteAmount', -100, 100)}
          {slider('Midpoint', 'vignetteMidpoint', 0, 100)}
          {slider('Roundness', 'vignetteRoundness', -100, 100)}
          {slider('Feather', 'vignetteFeather', 0, 100)}
        </GradeSection>
      </div>
    </section>
  );
}
