export type CadTheme = 'light' | 'dark';
export type CadMode = 'view' | 'edit';

export interface WorldBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CadLayoutInfo {
  id: string;
  name: string;
  blockTableRecordId: string;
  tabOrder: number;
  isModel: boolean;
  entityCount: number;
}

export interface ExerciseSheet {
  id: string;
  index: number;
  code: string;
  title: string;
  subtitle?: string;
  bounds: WorldBox2D;
  entityCount: number;
  geometryCount?: number;
  isEmptyTemplate?: boolean;
}

export interface CadLayerSnapshot {
  name: string;
  isOn: boolean;
  isFrozen: boolean;
  isLocked: boolean;
  colorCss: string;
  isCurrent: boolean;
}

export interface CadEngineStats {
  fileName: string;
  fileSizeBytes: number;
  modelEntityCount: number;
  layerCount: number;
  layoutCount: number;
  exerciseCount: number;
  fromCache: boolean;
  loadTimeMs: number;
}

export type PdfPaperSize = 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'extents';
export type PdfOrientation = 'auto' | 'landscape' | 'portrait';
export type PdfScope = 'full' | 'region' | 'exercises' | 'layouts';
export type PdfColorMode = 'color' | 'monochrome';
export type PdfScalePreset = 'fit' | '1:1' | '1:2' | '1:5' | '1:10' | '1:20' | '1:50' | '1:100' | '1:200';

export interface PdfExportConfig {
  scope: PdfScope;
  paperSize: PdfPaperSize;
  orientation: PdfOrientation;
  marginMm: number;
  scalePreset: PdfScalePreset;
  colorMode: PdfColorMode;
  selectedExerciseIds: string[];
  selectedLayoutIds: string[];
  regionBox?: WorldBox2D | null;
  includeTitleBlockMeta?: boolean;
  includeMeasurements?: boolean;
}

export interface ActiveCommandPrompt {
  commandName: string;
  message: string;
}
