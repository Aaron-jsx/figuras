import type { AcDbDatabase } from '@mlightcad/data-model';
import { type CalcoSceneData, extractCalcoScene } from './calcoModel';
import type { ExerciseSheet } from './types';

export interface CalcoExerciseGroup {
  id: string;
  index: number;
  title: string;
  sheets: ExerciseSheet[];
  totalEntities: number;
  isEmptyTemplate: boolean;
}

export function extractLaminaNumber(code: string): number {
  const m = code.match(/(\d+)/);
  return m ? Number.parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

export function normalizeExerciseTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\b(l[aá]mina|hoja|parte|p[aá]g\.?)\s*\d+(\s*\/\s*\d+)?/gi, '')
    .replace(/\(\s*\d+\s*(de|\/)\s*\d+\s*\)/gi, '')
    .replace(/\b\d+\s*\/\s*\d+\b/g, '')
    .replace(/[-–—]\s*\d+\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Organizes raw detected láminas (`ExerciseSheet[]`) into a true
 * Proyecto -> Ejercicio -> Láminas hierarchy, sorting láminas numerically.
 */
export function buildExerciseHierarchy(sheets: ExerciseSheet[]): CalcoExerciseGroup[] {
  if (sheets.length === 0) return [];

  // Sort populated exercises first, then numerically by lámina number
  const ordered = [...sheets].sort((a, b) => {
    const ea = a.isEmptyTemplate ? 1 : 0;
    const eb = b.isEmptyTemplate ? 1 : 0;
    if (ea !== eb) return ea - eb;
    const na = extractLaminaNumber(a.code);
    const nb = extractLaminaNumber(b.code);
    if (na !== nb) return na - nb;
    return a.index - b.index;
  });

  const groupMap = new Map<string, CalcoExerciseGroup>();
  const groups: CalcoExerciseGroup[] = [];

  for (const sheet of ordered) {
    const cleanTitle = normalizeExerciseTitle(sheet.title) || sheet.code;
    const isEmpty = Boolean(sheet.isEmptyTemplate);
    const key = `${isEmpty ? 'tpl' : 'ex'}:${cleanTitle
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')}`;

    let group = groupMap.get(key);
    if (!group) {
      group = {
        id: `ex-group-${groups.length + 1}`,
        index: groups.length + 1,
        title: cleanTitle,
        sheets: [],
        totalEntities: 0,
        isEmptyTemplate: isEmpty,
      };
      groupMap.set(key, group);
      groups.push(group);
    }
    group.sheets.push(sheet);
    group.totalEntities += sheet.geometryCount ?? sheet.entityCount;
  }

  return groups;
}

/**
 * Extracts (or returns cached) lightweight vector scene for a single lámina.
 */
export function getCalcoSheetScene(
  db: AcDbDatabase,
  sheet: ExerciseSheet
): CalcoSceneData {
  return extractCalcoScene(
    db,
    `${sheet.code} · ${sheet.title}`,
    sheet.bounds,
    sheet.id
  );
}

/**
 * Smart background prefetch of previous and next exercises so Up/Down navigation
 * feels instantaneous without blocking the main UI thread.
 */
export function prefetchAdjacentExercises(
  db: AcDbDatabase | null,
  groups: CalcoExerciseGroup[],
  currentIdx: number
): () => void {
  if (!db || groups.length === 0) return () => {};
  let cancelled = false;

  const targets: ExerciseSheet[] = [];
  if (currentIdx + 1 < groups.length) targets.push(...groups[currentIdx + 1].sheets);
  if (currentIdx - 1 >= 0) targets.push(...groups[currentIdx - 1].sheets);

  let i = 0;
  const runNext = () => {
    if (cancelled || i >= targets.length) return;
    getCalcoSheetScene(db, targets[i]);
    i++;
    if (i < targets.length) {
      timer = window.setTimeout(runNext, 45);
    }
  };

  let timer = window.setTimeout(runNext, 120);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
