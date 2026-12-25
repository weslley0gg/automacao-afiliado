import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextSlot, isWithinActiveWindow } from '../src/scheduler.js';

const settings = {
  interval_min: 30,
  active_start: '08:00',
  active_end: '22:00',
};

test('computeNextSlot respeita intervalo após último post dentro da janela', () => {
  const now = new Date(2026, 11, 25, 10, 0, 0);
  const last = new Date(2026, 11, 25, 10, 15, 0).toISOString();

  const next = computeNextSlot(last, now, settings);
  assert.equal(next.getHours(), 10);
  assert.equal(next.getMinutes(), 45);
});

test('computeNextSlot empurra para active_start do mesmo dia quando antes da janela', () => {
  const now = new Date(2026, 11, 25, 6, 30, 0);
  const next = computeNextSlot(null, now, settings);
  assert.equal(next.getDate(), 25);
  assert.equal(next.getHours(), 8);
  assert.equal(next.getMinutes(), 0);
});

test('computeNextSlot empurra para active_start do dia seguinte quando passa de active_end', () => {
  const now = new Date(2026, 11, 25, 21, 45, 0);
  const last = new Date(2026, 11, 25, 21, 45, 0).toISOString();

  const next = computeNextSlot(last, now, settings);
  assert.equal(next.getDate(), 26);
  assert.equal(next.getHours(), 8);
  assert.equal(next.getMinutes(), 0);
});

test('isWithinActiveWindow identifica corretamente horários dentro e fora da janela', () => {
  assert.equal(isWithinActiveWindow(new Date(2026, 11, 25, 8, 0, 0), settings), true);
  assert.equal(isWithinActiveWindow(new Date(2026, 11, 25, 21, 59, 0), settings), true);
  assert.equal(isWithinActiveWindow(new Date(2026, 11, 25, 22, 0, 0), settings), false);
  assert.equal(isWithinActiveWindow(new Date(2026, 11, 25, 7, 59, 0), settings), false);
});
