import type { Picture } from './model';

export interface ComparisonPair {
  final: Picture;
  process: Picture;
  stages: Picture[];
}

/** The cover is always the finished work; every following picture is a process stage. */
export function comparisonPair(pictures: Picture[], selectedId?: string): ComparisonPair | null {
  const final = pictures[0];
  const stages = pictures.slice(1);
  const process = stages.find(picture => picture.id === selectedId) ?? stages[0];
  return final && process ? { final, process, stages } : null;
}

export function comparisonPosition(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50;
}
