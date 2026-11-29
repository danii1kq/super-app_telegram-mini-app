import { Banner, Card, Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import type { ZenCopy } from './copy';

/** Static help never calls the model, consent API or history API. */
export function CrisisHelp({ copy, onClose }: { copy: ZenCopy; onClose: () => void }) {
  return <div className="flex flex-col gap-3 py-3" data-no-pull-refresh>
    <Banner tone="danger" icon="emergency" title={copy.helpTitle}>{copy.immediate}</Banner>
    <Card className="gap-3 p-4">
      <p className="text-body-secondary text-ink">{copy.minorHelp}</p>
      <p className="text-body-secondary text-ink-2">{copy.notEmergency}</p>
      <a href="tel:112" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-danger px-4 text-button text-white focus-visible:ring-2 focus-visible:ring-danger">
        <Icon name="call" size={20} />{copy.call112}
      </a>
      <SecondaryButton full onClick={onClose}>{copy.closeHelp}</SecondaryButton>
    </Card>
  </div>;
}

export function HelpButton({ copy, onClick }: { copy: ZenCopy; onClick: () => void }) {
  return <PrimaryButton full onClick={onClick}><Icon name="support_agent" size={20} />{copy.helpNow}</PrimaryButton>;
}
