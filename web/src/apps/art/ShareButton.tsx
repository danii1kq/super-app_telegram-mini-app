import { useMutation } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { isMiniApp, openTelegramLink } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { ErrorMessage } from './components';

export function ShareButton({ kind, id }: { kind: 'gallery' | 'post'; id: string }) {
  const t = useT();
  const share = useMutation({
    mutationFn: () => api<{ url: string; text: string }>(`/art/share/${kind}/${id}`, { method: 'POST' }),
    onSuccess: ({ url, text }) => {
      const params = new URLSearchParams({ url: new URL(url, window.location.origin).href, text });
      const destination = 'https://t.me/share/url?' + params;
      if (isMiniApp()) openTelegramLink(destination);
      else window.location.assign(destination);
    },
  });
  return <div>
    <button type="button" className="art-button art-secondary" disabled={share.isPending} onClick={() => share.mutate()}>
      <Icon name="share" size={18} />{t(share.isPending ? 'artLoading' : 'share')}
    </button>
    <ErrorMessage error={share.error} />
  </div>;
}
