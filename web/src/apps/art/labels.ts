import { useI18n } from '@/shared/i18n';

const labels = {
  ru: {
    compareWithSketch: 'Сравнить с эскизом',
    comparisonTitle: 'Сравнение с эскизом',
    processStage: 'Этап процесса',
    comparisonPosition: 'Граница сравнения',
    finalImage: 'Готовая работа',
    processImage: 'Эскиз и процесс',
  },
  kk: {
    compareWithSketch: 'Эскизбен салыстыру',
    comparisonTitle: 'Эскизбен салыстыру',
    processStage: 'Процесс кезеңі',
    comparisonPosition: 'Салыстыру шекарасы',
    finalImage: 'Дайын жұмыс',
    processImage: 'Эскиз бен процесс',
  },
  en: {
    compareWithSketch: 'Compare with sketch',
    comparisonTitle: 'Compare with sketch',
    processStage: 'Process stage',
    comparisonPosition: 'Comparison divider',
    finalImage: 'Finished artwork',
    processImage: 'Sketch and process',
  },
} as const;

export type ArtLabel = keyof typeof labels.ru;

export function useArtLabels() {
  const { lang } = useI18n();
  return (key: ArtLabel): string => labels[lang][key];
}
