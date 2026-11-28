import { useI18n } from '@/shared/i18n';

const labels = {
  ru: {
    expenseTemplates: 'Шаблоны расходов',
    saveTemplate: 'Сохранить как шаблон',
    applyTemplate: 'Применить шаблон',
    deleteTemplate: 'Удалить шаблон',
    deleteTemplateConfirm: 'Удалить этот шаблон расхода?',
    templateSaved: 'Шаблон сохранён',
    templateDeleted: 'Шаблон удалён',
    templateSaveFailed: 'Не удалось сохранить шаблон',
    templateDeleteFailed: 'Не удалось удалить шаблон',
    templateApplyFailed: 'Не удалось проверить участников группы',
    templateMembers: 'участников',
    templateMembersLeft: 'Некоторые участники шаблона больше не в группе. Они убраны из списка. Проверьте участников перед сохранением — расход не будет автоматически оставлен только на вас.',
    confirmParticipants: 'Я проверил(а) и подтверждаю список участников',
    participantsNeedReview: 'Подтвердите список участников перед сохранением',
  },
  kk: {
    expenseTemplates: 'Шығын үлгілері',
    saveTemplate: 'Үлгі ретінде сақтау',
    applyTemplate: 'Үлгіні қолдану',
    deleteTemplate: 'Үлгіні өшіру',
    deleteTemplateConfirm: 'Бұл шығын үлгісін өшіру керек пе?',
    templateSaved: 'Үлгі сақталды',
    templateDeleted: 'Үлгі өшірілді',
    templateSaveFailed: 'Үлгіні сақтау мүмкін болмады',
    templateDeleteFailed: 'Үлгіні өшіру мүмкін болмады',
    templateApplyFailed: 'Топ мүшелерін тексеру мүмкін болмады',
    templateMembers: 'қатысушы',
    templateMembersLeft: 'Үлгідегі кейбір қатысушылар енді топта жоқ. Олар тізімнен алынды. Сақтаудың алдында қатысушыларды тексеріңіз — шығын автоматты түрде тек сізге қалдырылмайды.',
    confirmParticipants: 'Қатысушылар тізімін тексердім және растаймын',
    participantsNeedReview: 'Сақтаудың алдында қатысушылар тізімін растаңыз',
  },
  en: {
    expenseTemplates: 'Expense templates',
    saveTemplate: 'Save as template',
    applyTemplate: 'Apply template',
    deleteTemplate: 'Delete template',
    deleteTemplateConfirm: 'Delete this expense template?',
    templateSaved: 'Template saved',
    templateDeleted: 'Template deleted',
    templateSaveFailed: 'Could not save template',
    templateDeleteFailed: 'Could not delete template',
    templateApplyFailed: 'Could not check group members',
    templateMembers: 'members',
    templateMembersLeft: 'Some template participants have left the group. They were removed from the list. Review the participants before saving — the expense will never silently become self-only.',
    confirmParticipants: 'I have reviewed and confirm the participant list',
    participantsNeedReview: 'Confirm the participant list before saving',
  },
} as const;

export type SplitLabel = keyof typeof labels.ru;

export function useSplitLabels() {
  const { lang } = useI18n();
  return (key: SplitLabel): string => labels[lang][key];
}
