import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { openLink } from '@/shared/telegram/sdk';
import { AppHeader, Card, Icon, Screen } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

/** The card number people copy. Digits only, so a paste lands in a payment app. */
const CARD_NUMBER = '4400430373574299';
/** Shown next to the card: the person who receives the transfer. */
const CARD_RECIPIENT = 'Ануар А.';

/**
 * A simple Kaspi-style mark drawn inline in white so it sits on the red button.
 * This is a hand-drawn approximation, not the official trademark: no network
 * request and no asset file. Drop a real logo at web/public/kaspi.svg to swap it.
 */
function KaspiPayMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M3 6.5h11.2c3.1 0 5.3 1.9 5.3 4.7 0 2.9-2.3 4.8-5.5 4.8H8.6l-2.4 2.5H3l3.1-3.2H3V6.5Zm4 2.4v4.7h6.6c1.7 0 2.7-.9 2.7-2.4 0-1.4-1-2.3-2.7-2.3H7Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** The subset of Docgen settings this screen needs. */
interface DocgenSettings {
  paymentLink?: string;
  paymentRecipient?: string;
}

/**
 * Support the project: the ways to pay, on their own screen.
 *
 * The catalogue keeps one button, because two payment blocks under the app grid
 * made a launcher look like a checkout. Two separate ways with two different
 * recipients stay separate here: the card is Anuar's, the Docgen link is Daniil's,
 * and they are never merged under one name.
 */
export function SupportPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();

  const settings = useQuery({
    queryKey: ['docgen', 'settings', 'support'],
    // Docgen lives on its own path, not under /api/v1, so this is a plain fetch.
    queryFn: async (): Promise<DocgenSettings> => {
      const response = await fetch('/docgen/api/settings', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('settings unavailable');
      return (await response.json()) as DocgenSettings;
    },
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });

  const copyCard = async () => {
    try {
      await navigator.clipboard.writeText(CARD_NUMBER);
      // Confirm only after the write actually succeeded.
      feedback(t('supportCopied'));
    } catch {
      feedback(t('supportCopyFailed'), 'error');
    }
  };

  const link = settings.data?.paymentLink?.trim();
  const linkRecipient = settings.data?.paymentRecipient?.trim();

  return (
    <Screen header={<AppHeader title={t('supportTitle')} onBack={() => navigate('/apps')} />} bottomSpace>
      <div className="px-1 pt-3">
        <p className="text-body-secondary text-ink-2">{t('supportHint')}</p>
      </div>

      <div className="pt-3">
        <Card className="gap-2 p-4">
          <p className="text-body-strong text-ink">{t('supportCardTitle')}</p>
          <p className="select-all text-headline-md tabular-nums tracking-wide text-ink">{CARD_NUMBER}</p>
          <p className="text-caption text-ink-2">{t('supportRecipient')}: {CARD_RECIPIENT}</p>
          <button
            type="button"
            onClick={() => void copyCard()}
            className="mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
          >
            <Icon name="content_copy" size={18} />
            {t('supportCopyCard')}
          </button>
          <p className="text-caption text-ink-2">{t('supportCopyHint')}</p>
        </Card>
      </div>

      {link ? (
        <div className="pt-3">
          <Card className="gap-2 p-4">
            <p className="text-body-strong text-ink">{t('supportKaspi')}</p>
            {linkRecipient ? <p className="text-caption text-ink-2">{t('supportRecipient')}: {linkRecipient}</p> : null}
            <button
              type="button"
              onClick={() => openLink(link)}
              className="mt-1 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-3 text-body-strong text-white shadow-[0_4px_12px_rgba(241,70,53,0.28)] transition active:scale-[0.98]"
              style={{ backgroundColor: '#F14635' }}
            >
              <KaspiPayMark />
              {t('supportPayKaspi')}
            </button>
            <p className="text-caption text-ink-2">{t('supportPayHint')}</p>
          </Card>
        </div>
      ) : null}
      <div className="pt-3">
        <Card className="p-4">
          <button type="button" onClick={() => openLink('https://www.donationalerts.com/r/newsikosh')}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent-soft px-3 text-body-strong text-accent">
            <Icon name="favorite" size={18} />
            {t('supportDonationAlerts')}
          </button>
        </Card>
      </div>
    </Screen>
  );
}
