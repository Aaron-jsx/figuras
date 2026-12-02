import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExerciseHierarchy,
  extractLaminaNumber,
  normalizeExerciseTitle,
} from './calcoHierarchy';
import type { ExerciseSheet } from './types';

function makeSheet(index: number, code: string, title: string): ExerciseSheet {
  return {
    id: `sheet-${index}`,
    index,
    code,
    title,
    bounds: { minX: index * 300, minY: 0, maxX: index * 300 + 250, maxY: 200 },
    entityCount: 100,
  };
}

test('extractLaminaNumber sorts numerically (2 before 10)', () => {
  assert.equal(extractLaminaNumber('LÁMINA 2'), 2);
  assert.equal(extractLaminaNumber('LAMINA 10'), 10);
  assert.ok(extractLaminaNumber('LÁMINA 2') < extractLaminaNumber('LÁMINA 10'));
});

test('normalizeExerciseTitle strips sheet suffixes cleanly', () => {
  assert.equal(normalizeExerciseTitle('EL CUBO 1/2'), 'EL CUBO');
  assert.equal(normalizeExerciseTitle('VISTAS AUXILIARES (2 de 3)'), 'VISTAS AUXILIARES');
  assert.equal(normalizeExerciseTitle('INTERSECCIONES - 1'), 'INTERSECCIONES');
});

test('buildExerciseHierarchy groups sheets under exercises and orders numerically', () => {
  const sheets: ExerciseSheet[] = [
    makeSheet(1, 'LÁMINA 10', 'INTERSECCIONES'),
    makeSheet(2, 'LÁMINA 2', 'EL CUBO (2/2)'),
    makeSheet(3, 'LÁMINA 1', 'EL CUBO (1/2)'),
  ];

  const groups = buildExerciseHierarchy(sheets);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].title, 'EL CUBO');
  assert.equal(groups[0].sheets.length, 2);
  assert.equal(groups[0].sheets[0].code, 'LÁMINA 1');
  assert.equal(groups[0].sheets[1].code, 'LÁMINA 2');
  assert.equal(groups[1].title, 'INTERSECCIONES');
  assert.equal(groups[1].sheets.length, 1);
});
