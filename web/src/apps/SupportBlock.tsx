import { useQuery } from '@tanstack/react-query';
import { openLink } from '@/shared/telegram/sdk';
import { Card, Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';

/** The number people copy. Kept as digits so a paste lands in a payment app. */
const KASPI_PHONE = '+77075727319';
/** Shown next to the number: the person who receives the transfer. */
const KASPI_RECIPIENT = 'Ануар А.';

/** The subset of Docgen settings this block needs. */
interface DocgenSettings {
  paymentLink?: string;
  paymentRecipient?: string;
}

/**
 * Support the project.
 *
 * Two separate ways with two different recipients, so they are never merged
 * under one name. The Docgen link and its recipient come from the Docgen
 * settings as a pair; the phone transfer works even when Docgen is unreachable,
 * and the settings request never blocks the catalogue.
 */
export function SupportBlock() {
  const t = useT();
  const feedback = useFeedback();

  const settings = useQuery({
    queryKey: ['docgen', 'settings', 'support'],
    // Docgen lives on its own path, not under /api/v1, so this is a plain fetch.
    queryFn: async (): Promise<DocgenSettings> => {
      const response = await fetch('/docgen/api/settings', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('settings unavailable');
      return (await response.json()) as DocgenSettings;
    },
    // Support is not urgent: a slow Docgen must not hold the screen.
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });

  const copyPhone = async () => {
    try {
      await navigator.clipboard.writeText(KASPI_PHONE);
      // Confirm only after the write actually succeeded.
      feedback(t('supportCopied'));
    } catch {
      feedback(t('supportCopyFailed'), 'error');
    }
  };

  const link = settings.data?.paymentLink?.trim();
  const linkRecipient = settings.data?.paymentRecipient?.trim();

  return (
    <Card className="mt-3 gap-3 p-4">
      <div className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Icon name="volunteer_activism" size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body-strong text-ink">{t('supportTitle')}</p>
          <p className="text-caption text-ink-2">{t('supportHint')}</p>
        </div>
      </div>

      <div className="rounded-xl bg-neutral-soft/60 p-3">
        <p className="text-caption text-ink-2">{t('supportTransfer')}</p>
        <p className="select-all text-body-strong tabular-nums text-ink">{KASPI_PHONE}</p>
        <p className="text-caption text-ink-2">{t('supportRecipient')}: {KASPI_RECIPIENT}</p>
        <button
          type="button"
          onClick={() => void copyPhone()}
          className="mt-2 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent-soft px-3 text-caption font-semibold text-accent"
        >
          <Icon name="content_copy" size={16} />
          {t('supportCopy')}
        </button>
        <p className="pt-1 text-caption text-ink-2">{t('supportCopyHint')}</p>
      </div>

      {link ? (
        <div className="rounded-xl bg-neutral-soft/60 p-3">
          <p className="text-caption text-ink-2">{t('supportKaspi')}</p>
          {linkRecipient ? <p className="text-caption text-ink-2">{t('supportRecipient')}: {linkRecipient}</p> : null}
          <button
            type="button"
            onClick={() => openLink(link)}
            className="mt-2 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent-soft px-3 text-caption font-semibold text-accent"
          >
            <Icon name="open_in_new" size={16} />
            {t('supportPayKaspi')}
          </button>
          <p className="pt-1 text-caption text-ink-2">{t('supportPayHint')}</p>
        </div>
      ) : null}
    </Card>
  );
}