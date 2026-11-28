export const EXPENSE_CATEGORIES = ['groceries', 'cafe', 'transport', 'home', 'fun', 'other'] as const;
export type ExpenseCategory = typeof EXPENSE_CATEGORIES[number];

export interface ExpenseTemplate {
  id: string;
  title: string;
  category: ExpenseCategory;
  memberIds: string[];
}

export interface ExpenseTemplateDraft {
  title: string;
  category: ExpenseCategory;
  memberIds: string[];
}

export interface TemplateStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const EXPENSE_TEMPLATE_LIMIT = 20;
export const EXPENSE_TEMPLATE_TITLE_LIMIT = 200;
export const EXPENSE_TEMPLATE_MEMBER_LIMIT = 100;
export const EXPENSE_TEMPLATE_STORAGE_LIMIT = 50_000;

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const userId = /^[1-9]\d{0,18}$/;

function validId(value: unknown): value is string {
  return typeof value === 'string' && userId.test(value)
    && (value.length < 19 || value <= '9223372036854775807');
}

function validTemplate(value: unknown): ExpenseTemplate | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !uuid.test(candidate.id)
    || typeof candidate.title !== 'string' || !Array.isArray(candidate.memberIds)
    || !EXPENSE_CATEGORIES.includes(candidate.category as ExpenseCategory)) return null;
  const title = candidate.title.trim();
  if (!title || [...title].length > EXPENSE_TEMPLATE_TITLE_LIMIT
    || candidate.memberIds.length < 1 || candidate.memberIds.length > EXPENSE_TEMPLATE_MEMBER_LIMIT
    || candidate.memberIds.some(id => !validId(id))) return null;
  const memberIds = candidate.memberIds as string[];
  if (new Set(memberIds).size !== memberIds.length) return null;
  return { id: candidate.id, title, category: candidate.category as ExpenseCategory, memberIds: [...memberIds] };
}

export function parseExpenseTemplates(raw: string | null): ExpenseTemplate[] {
  try {
    if (!raw || raw.length > EXPENSE_TEMPLATE_STORAGE_LIMIT) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > EXPENSE_TEMPLATE_LIMIT) return [];
    const templates: ExpenseTemplate[] = [];
    const ids = new Set<string>();
    for (const item of data) {
      const template = validTemplate(item);
      if (!template || ids.has(template.id)) continue;
      ids.add(template.id);
      templates.push(template);
    }
    return templates;
  } catch {
    return [];
  }
}

export function expenseTemplateStorageKey(accountId: string): string {
  if (!validId(accountId)) throw new Error('Invalid account id');
  return `srunal.split.expense-templates.v1.${accountId}`;
}

export function readExpenseTemplates(accountId: string, storage: TemplateStorage): ExpenseTemplate[] {
  return parseExpenseTemplates(storage.get(expenseTemplateStorageKey(accountId)));
}

function writeTemplates(accountId: string, templates: ExpenseTemplate[], storage: TemplateStorage): ExpenseTemplate[] {
  const key = expenseTemplateStorageKey(accountId);
  const value = JSON.stringify(templates);
  if (value.length > EXPENSE_TEMPLATE_STORAGE_LIMIT) throw new Error('Expense templates storage limit exceeded');
  storage.set(key, value);
  if (storage.get(key) !== value) throw new Error('Expense templates storage write failed');
  return templates;
}

export function saveExpenseTemplate(
  accountId: string,
  draft: ExpenseTemplateDraft,
  storage: TemplateStorage,
  id = crypto.randomUUID(),
): ExpenseTemplate[] {
  const template = validTemplate({ ...draft, id });
  if (!template) throw new Error('Invalid expense template');
  const current = readExpenseTemplates(accountId, storage);
  if (!current.some(item => item.id === id) && current.length >= EXPENSE_TEMPLATE_LIMIT) {
    throw new Error('Expense template limit reached');
  }
  return writeTemplates(accountId, [template, ...current.filter(item => item.id !== id)], storage);
}

export function deleteExpenseTemplate(accountId: string, id: string, storage: TemplateStorage): ExpenseTemplate[] {
  if (!uuid.test(id)) throw new Error('Invalid expense template id');
  return writeTemplates(accountId, readExpenseTemplates(accountId, storage).filter(item => item.id !== id), storage);
}

/** Filter only against ACTIVE members returned by this group's members endpoint. */
export function reconcileTemplateMembers(
  templateMemberIds: string[],
  activeMemberIds: string[],
  payerId?: string,
): { participants: string[]; missing: string[] } {
  const active = new Set(activeMemberIds);
  const participants = templateMemberIds.filter(id => active.has(id));
  const missing = templateMemberIds.filter(id => !active.has(id));
  if (payerId && active.has(payerId) && !participants.includes(payerId)) participants.unshift(payerId);
  return { participants, missing };
}
