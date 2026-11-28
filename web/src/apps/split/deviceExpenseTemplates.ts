import { deviceStorage } from '@/shared/telegram/sdk';
import {
  deleteExpenseTemplate,
  readExpenseTemplates,
  saveExpenseTemplate,
  type ExpenseTemplateDraft,
} from './templates';

export function readDeviceExpenseTemplates(accountId: string) {
  return readExpenseTemplates(accountId, deviceStorage);
}

export function saveDeviceExpenseTemplate(accountId: string, draft: ExpenseTemplateDraft) {
  return saveExpenseTemplate(accountId, draft, deviceStorage);
}

export function deleteDeviceExpenseTemplate(accountId: string, id: string) {
  return deleteExpenseTemplate(accountId, id, deviceStorage);
}
