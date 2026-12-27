import { SplitLayoutId, TransitionType } from '../types/broadcast';

export interface TransitionOption {
  id: TransitionType;
  label: string;
  group: 'Basic' | 'Slide & Push' | 'Wipes' | 'Special';
}

export const TRANSITION_OPTIONS: TransitionOption[] = [
  { id: 'cut', label: 'Cut', group: 'Basic' },
  { id: 'dissolve', label: 'Cross Dissolve', group: 'Basic' },
  { id: 'dip', label: 'Dip to Black', group: 'Basic' },
  { id: 'dip-white', label: 'Dip to White', group: 'Basic' },
  { id: 'slide-left', label: 'Slide In Left', group: 'Slide & Push' },
  { id: 'slide-right', label: 'Slide In Right', group: 'Slide & Push' },
  { id: 'push-left', label: 'Push Left', group: 'Slide & Push' },
  { id: 'push-right', label: 'Push Right', group: 'Slide & Push' },
  { id: 'push-up', label: 'Push Up', group: 'Slide & Push' },
  { id: 'wipe-left', label: 'Wipe Left', group: 'Wipes' },
  { id: 'wipe-right', label: 'Wipe Right', group: 'Wipes' },
  { id: 'wipe-up', label: 'Wipe Up', group: 'Wipes' },
  { id: 'barn-door', label: 'Barn Door', group: 'Wipes' },
  { id: 'wipe-radial', label: 'Iris Circle', group: 'Special' },
  { id: 'zoom-in', label: 'Zoom In', group: 'Special' },
];

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
  inset?: boolean; // PiP floating box rendered with crisp outer border on top
}

export interface SplitLayoutDef {
  id: SplitLayoutId;
  label: string;
  shortLabel: string;
  feedCount: 2 | 3 | 4;
  rects: NormalizedRect[];
}

export const SPLIT_LAYOUTS: SplitLayoutDef[] = [
  // 2-Feed News Layouts
  {
    id: 'split-2h',
    label: 'Side by Side',
    shortLabel: '2 Split H',
    feedCount: 2,
    rects: [
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 },
    ],
  },
  {
    id: 'split-2v',
    label: 'Top & Bottom',
    shortLabel: '2 Split V',
    feedCount: 2,
    rects: [
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 1, h: 0.5 },
    ],
  },
  {
    id: 'split-2-main-side',
    label: 'Anchor + Side',
    shortLabel: '70/30',
    feedCount: 2,
    rects: [
      { x: 0, y: 0, w: 0.68, h: 1 },
      { x: 0.68, y: 0, w: 0.32, h: 1 },
    ],
  },
  {
    id: 'split-2-pip',
    label: 'Picture in Picture',
    shortLabel: 'PiP',
    feedCount: 2,
    rects: [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 0.66, y: 0.06, w: 0.3, h: 0.34, inset: true },
    ],
  },

  // 3-Feed News Layouts
  {
    id: 'split-3-main-right',
    label: 'Main + 2 Right',
    shortLabel: '1 + 2 R',
    feedCount: 3,
    rects: [
      { x: 0, y: 0, w: 0.62, h: 1 },
      { x: 0.62, y: 0, w: 0.38, h: 0.5 },
      { x: 0.62, y: 0.5, w: 0.38, h: 0.5 },
    ],
  },
  {
    id: 'split-3-main-bottom',
    label: 'Top + 2 Bottom',
    shortLabel: '1 + 2 B',
    feedCount: 3,
    rects: [
      { x: 0, y: 0, w: 1, h: 0.58 },
      { x: 0, y: 0.58, w: 0.5, h: 0.42 },
      { x: 0.5, y: 0.58, w: 0.5, h: 0.42 },
    ],
  },
  {
    id: 'split-3-cols',
    label: '3 Vertical Columns',
    shortLabel: '3 Cols',
    feedCount: 3,
    rects: [
      { x: 0, y: 0, w: 1 / 3, h: 1 },
      { x: 1 / 3, y: 0, w: 1 / 3, h: 1 },
      { x: 2 / 3, y: 0, w: 1 / 3, h: 1 },
    ],
  },

  // 4-Feed News Layouts
  {
    id: 'split-4-grid',
    label: '2×2 Quad Grid',
    shortLabel: '2×2 Quad',
    feedCount: 4,
    rects: [
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'split-4-main-strip',
    label: 'Main + 3 Right',
    shortLabel: '1 + 3 R',
    feedCount: 4,
    rects: [
      { x: 0, y: 0, w: 0.68, h: 1 },
      { x: 0.68, y: 0, w: 0.32, h: 1 / 3 },
      { x: 0.68, y: 1 / 3, w: 0.32, h: 1 / 3 },
      { x: 0.68, y: 2 / 3, w: 0.32, h: 1 / 3 },
    ],
  },
  {
    id: 'split-4-top-bottom',
    label: 'Main + 3 Bottom',
    shortLabel: '1 + 3 B',
    feedCount: 4,
    rects: [
      { x: 0, y: 0, w: 1, h: 0.62 },
      { x: 0, y: 0.62, w: 1 / 3, h: 0.38 },
      { x: 1 / 3, y: 0.62, w: 1 / 3, h: 0.38 },
      { x: 2 / 3, y: 0.62, w: 1 / 3, h: 0.38 },
    ],
  },
  {
    id: 'split-4-cols',
    label: '4 Vertical Strips',
    shortLabel: '4 Cols',
    feedCount: 4,
    rects: [
      { x: 0, y: 0, w: 0.25, h: 1 },
      { x: 0.25, y: 0, w: 0.25, h: 1 },
      { x: 0.5, y: 0, w: 0.25, h: 1 },
      { x: 0.75, y: 0, w: 0.25, h: 1 },
    ],
  },
];

export function getSplitLayoutDef(id: SplitLayoutId): SplitLayoutDef {
  return SPLIT_LAYOUTS.find((l) => l.id === id) ?? SPLIT_LAYOUTS[0];
}

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
  inset: boolean;
}

export function computeSplitRects(
  layoutId: SplitLayoutId,
  width: number,
  height: number,
  gap: number
): PixelRect[] {
  const def = getSplitLayoutDef(layoutId);
  const g = Math.max(0, Math.min(20, gap));

  return def.rects.map((r) => {
    if (r.inset) {
      return {
        x: Math.round(r.x * width),
        y: Math.round(r.y * height),
        w: Math.round(r.w * width),
        h: Math.round(r.h * height),
        inset: true,
      };
    }

    const leftPad = r.x <= 0.001 ? g : g / 2;
    const rightPad = r.x + r.w >= 0.999 ? g : g / 2;
    const topPad = r.y <= 0.001 ? g : g / 2;
    const bottomPad = r.y + r.h >= 0.999 ? g : g / 2;

    const x = Math.round(r.x * width + leftPad);
    const y = Math.round(r.y * height + topPad);
    const w = Math.max(10, Math.round(r.w * width - leftPad - rightPad));
    const h = Math.max(10, Math.round(r.h * height - topPad - bottomPad));

    return { x, y, w, h, inset: false };
  });
}
