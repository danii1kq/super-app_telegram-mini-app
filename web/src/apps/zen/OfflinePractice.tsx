import { useState } from 'react';
import { Banner, Card, Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import type { ZenCopy } from './copy';

/** A guided, local-only exercise. It has no input, storage or network side effects. */
export function OfflinePractice({ copy, onClose }: { copy: ZenCopy; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const steps = [
    { title: copy.practiceOneTitle, text: copy.practiceOneText },
    { title: copy.practiceTwoTitle, text: copy.practiceTwoText },
    { title: copy.practiceThreeTitle, text: copy.practiceThreeText },
  ];
  const current = steps[step]!;
  return <div className="flex flex-col gap-3 py-3" data-no-pull-refresh>
    <Banner tone="info" icon="self_improvement" title={copy.practiceLocal}>{copy.practiceNoSend}</Banner>
    <Card className="gap-4 p-4">
      <p className="text-caption text-hint">{copy.practiceStep} {step + 1} / {steps.length}</p>
      <h2 className="text-headline-md text-ink">{current.title}</h2>
      <p className="text-body-lg text-ink-2">{current.text}</p>
      <div className="flex flex-wrap justify-end gap-2">
        {step > 0 ? <SecondaryButton onClick={() => setStep(value => value - 1)}>{copy.practiceBack}</SecondaryButton> : null}
        {step < steps.length - 1
          ? <PrimaryButton onClick={() => setStep(value => value + 1)}><Icon name="arrow_forward" size={18} />{copy.practiceNext}</PrimaryButton>
          : <PrimaryButton onClick={onClose}><Icon name="check" size={18} />{copy.practiceDone}</PrimaryButton>}
      </div>
    </Card>
    <SecondaryButton full onClick={onClose}>{copy.closeHelp}</SecondaryButton>
  </div>;
}

export function PracticeButton({ copy, onClick }: { copy: ZenCopy; onClick: () => void }) {
  return <SecondaryButton full onClick={onClick}><Icon name="self_improvement" size={20} />{copy.practice}</SecondaryButton>;
}
