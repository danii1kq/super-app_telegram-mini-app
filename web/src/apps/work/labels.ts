import type { Category } from './api';
import type { DictKey } from '@/shared/i18n';

/** Category labels are copy, so they live in the dictionary. */
export const CATEGORY_LABEL: Record<Category, DictKey> = {
  drawing: 'workCatDrawing',
  scheme: 'workCatScheme',
  modeling: 'workCatModeling',
  calc: 'workCatCalc',
  docs: 'workCatDocs',
  slides: 'workCatSlides',
  other: 'workCatOther',
};

/** Money is stored in tiyn; the screen shows tenge. */
export function formatTenge(minor?: string): string {
  if (!minor) return '';
  const value = Number(minor);
  if (!Number.isFinite(value)) return '';
  return `${Math.round(value / 100).toLocaleString('ru-RU')} ₸`;
}

/** A short date for a card: 16.11.2026. */
export function formatDeadline(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Whether a task is one Docgen can actually produce.
 *
 * Docgen writes essays, labs, presentations and coursework. It does not draw a
 * CAD part, so a drawing or a model must never be advertised as instant work.
 */
export function docgenFits(category: Category, title: string, body: string): boolean {
  if (category === 'docs' || category === 'slides' || category === 'other') return true;
  if (category === 'drawing' || category === 'modeling' || category === 'scheme') return false;
  // A calculation may be a written assignment; the words decide.
  const text = `${title} ${body}`.toLowerCase();
  return /(реферат|эссе|доклад|курсов|срс|срп|лаборатор|презентац|отчёт|отчет|оформить)/.test(text);
}

/** The Docgen product a task maps to. */
export function docgenProduct(category: Category, title: string, body: string): 'essay' | 'lab' | 'presentation' | 'other' {
  const text = `${title} ${body}`.toLowerCase();
  if (/презентац|слайд/.test(text) || category === 'slides') return 'presentation';
  if (/лаборатор/.test(text)) return 'lab';
  if (/реферат|эссе|доклад/.test(text)) return 'essay';
  return 'other';
}
