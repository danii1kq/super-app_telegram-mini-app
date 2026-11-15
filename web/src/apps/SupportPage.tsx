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
    <Screen header={<AppHeader title={t('supportTitle')} onBack={() => navigate('/apps')} leadingIcon="volunteer_activism" />} bottomSpace>
      <div className="flex items-center gap-2 px-1 pt-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Icon name="favorite" size={20} filled />
        </span>
        <p className="min-w-0 flex-1 text-body-secondary text-ink-2">{t('supportHint')}</p>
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
              className="mt-1 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
            >
              <Icon name="open_in_new" size={18} />
              {t('supportPayKaspi')}
            </button>
            <p className="text-caption text-ink-2">{t('supportPayHint')}</p>
          </Card>
        </div>
      ) : null}
    </Screen>
  );
}