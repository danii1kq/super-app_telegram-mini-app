import { useNavigate } from 'react-router-dom';
import { openLink } from '@/shared/telegram/sdk';
import { AppHeader, Card, Icon, Screen } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';
import kaspiLogo from '@/assets/kaspi.svg';
import donationAlertsLogo from '@/assets/donationalerts.svg';

/** The card number people copy. Digits only, so a paste lands in a payment app. */
const CARD_NUMBER = '4400430373574299';
const CARD_DISPLAY = CARD_NUMBER.replace(/(\d{4})(?=\d)/g, '$1 ');
/** Shown next to the card: the person who receives the transfer. */
const CARD_RECIPIENT = 'Ануар А.';

export function SupportPage() {
  const t = useT();
  const navigate = useNavigate();

  return (
    <Screen header={<AppHeader title={t('supportTitle')} onBack={() => navigate('/apps')} />} bottomSpace>
      <SupportMethods />
    </Screen>
  );
}

export function SupportMethods() {
  const t = useT();
  const feedback = useFeedback();

  const copyCard = async () => {
    try {
      await navigator.clipboard.writeText(CARD_NUMBER);
      // Confirm only after the write actually succeeded.
      feedback(t('supportCopied'));
    } catch {
      feedback(t('supportCopyFailed'), 'error');
    }
  };

  return (
    <>
      <div className="px-1 pt-3">
        <p className="text-body-secondary text-ink-2">{t('supportHint')}</p>
      </div>

      <div className="pt-3">
        <Card className="mx-auto gap-3 p-4">
          <h2 className="text-body-strong text-ink">{t('supportCardTitle')}</h2>
          <div className="flex min-h-40 flex-col justify-between gap-4 rounded-2xl border border-[#f7daa0] p-4 text-[#3e290d] shadow-sm"
            style={{ background: 'linear-gradient(135deg, #f9e7b5, #e9c16c 56%, #f4d891)' }}>
            <div className="flex items-center gap-2">
              <img src={kaspiLogo} alt="" className="size-7 shrink-0 rounded-full bg-white" />
              <span className="text-body-strong">Kaspi Gold</span>
            </div>
            <p className="select-all whitespace-nowrap font-mono text-[clamp(1rem,5vw,1.45rem)] font-semibold tabular-nums tracking-[.035em]">{CARD_DISPLAY}</p>
            <p className="text-caption font-semibold">{CARD_RECIPIENT}</p>
          </div>
          <button
            type="button"
            onClick={() => void copyCard()}
            className="motion-tap flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
          >
            <Icon name="content_copy" size={18} />
            {t('supportCopyCard')}
          </button>
          <p className="text-caption text-ink-2">{t('supportCopyHint')}</p>
        </Card>
      </div>

      <div className="pt-3">
        <Card className="p-4">
          <button type="button" onClick={() => openLink('https://www.donationalerts.com/r/newsikosh')}
            className="motion-tap flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f57d07] px-3 text-body-strong text-[#1f1f1f]">
            <img src={donationAlertsLogo} alt="" className="size-6 shrink-0" />
            {t('supportDonationAlerts')}
          </button>
        </Card>
      </div>
    </>
  );
}
