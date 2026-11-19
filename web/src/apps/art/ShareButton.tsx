import { useMutation } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { copyText, isMiniApp, openTelegramLink } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { ErrorMessage } from './components';

export function ShareButton({ kind, id }: { kind: 'gallery' | 'post'; id: string }) {
  const t = useT();
  const feedback = useFeedback();
  const share = useMutation({
    mutationFn: async () => {
      const { url, text } = await api<{ url: string; text: string }>(`/art/share/${kind}/${id}`, { method: 'POST' });
      const link = new URL(url, window.location.origin);
      if (link.protocol !== 'https:' && link.origin !== window.location.origin) throw new Error(t('saveFailed'));
      return { link: link.href, destination: 'https://t.me/share/url?' + new URLSearchParams({ url: link.href, text }) };
    },
  });
  return <div>
    {share.data ? <div className="flex flex-wrap gap-2">
      <a className="art-button art-secondary" href={share.data.destination} target="_blank" rel="noopener noreferrer" onClick={event => {
        if (!isMiniApp()) return;
        try {
          openTelegramLink(event.currentTarget.href);
          event.preventDefault();
        } catch { /* The link remains available on clients without this method. */ }
      }}>{t('artSendTelegram')}</a>
      <button className="art-button art-secondary" type="button" onClick={() => {
        void copyText(share.data.link).then(() => feedback(t('splitLinkCopied')), () => feedback(t('saveFailed'), 'error'));
      }}>{t('artCopyShare')}</button>
    </div> : <button type="button" className="art-button art-secondary" disabled={share.isPending} onClick={() => share.mutate()}>
      <Icon name="share" size={18} />{t(share.isPending ? 'artLoading' : 'share')}
    </button>}
    <ErrorMessage error={share.error} />
  </div>;
}
