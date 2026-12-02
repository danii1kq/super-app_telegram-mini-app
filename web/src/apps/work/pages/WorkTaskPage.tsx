import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  downloadWorkFile, useAssign, useCancelTask, useComplete, useCreateOffer, useFiles,
  useOffers, useRework, useSubmit, useTask, useUploadFile, useWithdrawOffer, type Offer,
} from '../api';
import { CATEGORY_LABEL, docgenFits, docgenProduct, formatDeadline, formatTenge } from '../labels';
import { DocgenOffer } from '../DocgenPromo';
import { useSession } from '@/app/session';
import { useI18n, useT } from '@/shared/i18n';
import { openTelegramLink } from '@/shared/telegram/sdk';
import {
  AppHeader, Avatar, Banner, Card, EmptyState, FieldError, Icon, PrimaryButton, Screen, SecondaryButton, Skeleton,
} from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { ApiError } from '@/shared/api/client';
import { portfolioLabels } from '../PortfolioField';

/**
 * One task: the brief, the offers for the author, and the actions each side has.
 *
 * The screen never decides who may act: it shows the buttons the server will
 * accept, and the server refuses anything else.
 */
export function WorkTaskPage() {
  const { id = '' } = useParams();
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { state } = useLocation();
  const feedback = useFeedback();
  const { status } = useSession();
  const ready = status === 'ready' && Boolean(id);

  const task = useTask(id, ready);
  const files = useFiles(id, ready);
  const offers = useOffers(id, ready && task.data?.mine === true);

  const createOffer = useCreateOffer(id);
  const withdraw = useWithdrawOffer(id);
  const assign = useAssign(id);
  const submit = useSubmit(id);
  const complete = useComplete(id);
  const rework = useRework(id);
  const cancel = useCancelTask(id);
  const upload = useUploadFile(id);

  const [message, setMessage] = useState('');
  const [price, setPrice] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [showOffer, setShowOffer] = useState(false);
  const [error, setError] = useState('');

  const failed = (failure: unknown) => {
    setError(failure instanceof Error ? failure.message : t('saveFailed'));
  };

  const data = task.data;
  const budget = formatTenge(data?.budget_minor);
  const deadline = formatDeadline(data?.deadline);

  return (
    <Screen header={<AppHeader title={t('workTask')} onBack={() => navigate(state?.fromToday ? '/today' : '/apps/work')} leadingIcon="work" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}
      {task.isLoading ? <Skeleton className="mt-3 h-40 w-full" /> : null}
      {task.isError ? <div className="pt-3"><Banner tone="danger" icon="error" title={t('error')} action={<button type="button" onClick={() => void task.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /></div> : null}

      {data ? (
        <div className="flex flex-col gap-3 pt-2">
          <Card className="gap-2 p-4">
            <div className="flex items-start gap-2">
              <h2 className="min-w-0 flex-1 break-words text-headline-md text-ink [overflow-wrap:anywhere]">{data.title}</h2>
              <span className="shrink-0 rounded-full bg-neutral-soft px-2 py-0.5 text-chip text-ink-2">{t(CATEGORY_LABEL[data.category])}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-2">
              <span className="flex items-center gap-1"><Icon name="payments" size={15} />{budget || t('workNegotiable')}</span>
              {deadline ? <span className="flex items-center gap-1"><Icon name="event" size={15} />{deadline}</span> : null}
              <span className="flex items-center gap-1"><Icon name="forum" size={15} />{data.offers}</span>
            </div>
            {deadline && data.state !== 'cancelled' && <button type="button"
              className="flex min-h-11 items-center gap-2 self-start rounded-xl px-2 text-body-secondary-strong text-accent hover:bg-neutral-soft/60"
              onClick={() => navigate('/calendar', { state: { workDeadline: { id: data.id, title: data.title, deadline: data.deadline } } })}>
              <Icon name="calendar_month" size={18} />{t('workAddToCalendar')}
            </button>}
            <p className="whitespace-pre-wrap break-words text-body text-ink [overflow-wrap:anywhere]">{data.body}</p>
            {data.portfolio && <Link to={data.portfolio.kind === 'post'
              ? `/apps/art/post/${data.portfolio.post_id}` : `/apps/art/gallery/${data.author_id}`}
              className="flex min-h-11 items-center gap-2 self-start rounded-xl bg-accent-soft px-3 text-body-secondary-strong text-accent">
              <Icon name="palette" size={19} />
              {portfolioLabels[lang][data.portfolio.kind === 'post' ? 'viewPost' : 'viewGallery']}
              <Icon name="chevron_right" size={16} />
            </Link>}
            <div className="flex items-center gap-2 pt-1">
              <Avatar name={data.author_name} size={32} />
              <button type="button" onClick={() => navigate(`/people/${data.author_id}`)} className="min-h-11 text-body-strong text-ink">
                {data.author_name}
              </button>
            </div>
            <p className="text-caption text-ink-2">{t(`workState_${data.state}` as 'workState_open')}</p>
          </Card>

          {files.data && files.data.length > 0 ? (
            <Card className="gap-1 p-3">
              <p className="text-caption text-ink-2">{t('workFiles')}</p>
              {files.data.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => void downloadWorkFile(id, file).catch(() => feedback(t('error'), 'error'))}
                  className="flex min-h-11 items-center gap-2 text-left text-body text-ink"
                >
                  <Icon name="attach_file" size={18} className="text-accent" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-caption text-ink-2">{Math.round(file.size / 1024)} KB</span>
                </button>
              ))}
            </Card>
          ) : null}

          {((data.mine && data.state !== 'cancelled' && data.state !== 'completed') ||
            (data.assigned && (data.state === 'assigned' || data.state === 'submitted'))) && (
            <Card className="gap-2 p-3">
              <label htmlFor="task-attachment" className="text-body-strong text-ink">{t(data.mine ? 'workFilesPick' : 'workResult')}</label>
              <input
                id="task-attachment"
                type="file"
                disabled={upload.isPending}
                accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.zip,.dwg,.dxf"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload.mutate({ file, kind: data.mine ? 'brief' : 'result', clientId: crypto.randomUUID() });
                }}
                className="text-caption text-ink-2"
              />
              {upload.isError && upload.variables && <>
                <FieldError>{upload.error instanceof ApiError ? upload.error.message : t('retryConnection')}</FieldError>
                <SecondaryButton onClick={() => upload.mutate(upload.variables!)}>{t('workRetryFiles')}</SecondaryButton>
              </>}
              {data.assigned && (data.state === 'assigned' ? (
                <PrimaryButton full progress={submit.isPending} onClick={() => submit.mutate(undefined, { onError: failed })}>
                  {t('workMarkReady')}
                </PrimaryButton>
              ) : (
                <p className="text-caption text-ink-2">{t('workWaitingAuthor')}</p>
              ))}
            </Card>
          )}

          {/* The author: confirm or send back. */}
          {data.mine && data.state === 'submitted' ? (
            <Card className="gap-2 p-3">
              <PrimaryButton full progress={complete.isPending} onClick={() => complete.mutate(undefined, { onError: failed })}>
                {t('workConfirm')}
              </PrimaryButton>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                placeholder={t('workReworkPlaceholder')}
                className="w-full rounded-xl bg-neutral-soft/60 px-3 py-2 text-body text-ink outline-none placeholder:text-ink-2"
              />
              <SecondaryButton
                full
                disabled={reason.trim().length < 3 || rework.isPending}
                onClick={() => rework.mutate(reason.trim(), { onError: failed })}
              >
                {t('workRework')}
              </SecondaryButton>
            </Card>
          ) : null}

          {/* Write to the other side in Telegram. */}
          {data.telegram_url && (data.state === 'assigned' || data.state === 'submitted') ? (
            <button
              type="button"
              onClick={() => data.telegram_url && openTelegramLink(data.telegram_url)}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent-soft px-3 text-body-strong text-accent"
            >
              <Icon name="send" size={20} />
              {t('profileTelegram')}
            </button>
          ) : null}

          {/* Anyone else: offer, or withdraw the offer. */}
          {!data.mine && !data.assigned && data.state === 'open' ? (
            data.my_offer_id ? (
              <SecondaryButton full disabled={withdraw.isPending} onClick={() => withdraw.mutate(undefined, { onError: failed })}>
                {t('workWithdraw')}
              </SecondaryButton>
            ) : showOffer ? (
              <Card className="gap-2 p-3">
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={4}
                  placeholder={t('workOfferPlaceholder')}
                  className="w-full rounded-xl bg-neutral-soft/60 px-3 py-2 text-body text-ink outline-none placeholder:text-ink-2"
                />
                <div className="flex gap-2">
                  <input
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder={t('workPrice')}
                    className="min-h-11 min-w-0 flex-1 rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none placeholder:text-ink-2"
                  />
                  <input
                    value={days}
                    onChange={(event) => setDays(event.target.value)}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    placeholder={t('workDays')}
                    className="min-h-11 min-w-0 flex-1 rounded-xl bg-neutral-soft/60 px-3 text-body text-ink outline-none placeholder:text-ink-2"
                  />
                </div>
                <PrimaryButton
                  full
                  progress={createOffer.isPending}
                  disabled={message.trim().length < 5}
                  onClick={() => createOffer.mutate({
                    message: message.trim(),
                    price_minor: price ? String(Math.round(Number(price) * 100)) : undefined,
                    days: days ? Number(days) : undefined,
                  }, { onError: failed, onSuccess: () => { setShowOffer(false); setMessage(''); setPrice(''); setDays(''); } })}
                >
                  {t('workSendOffer')}
                </PrimaryButton>
                <SecondaryButton full onClick={() => setShowOffer(false)}>{t('cancel')}</SecondaryButton>
              </Card>
            ) : (
              <PrimaryButton full onClick={() => setShowOffer(true)}>{t('workOffer')}</PrimaryButton>
            )
          ) : null}

          {/* The author sees the offers and picks one. */}
          {data.mine && data.state === 'open' ? (
            <Card className="gap-2 p-3">
              <p className="text-body-strong text-ink">{t('workOffers')}</p>
              {offers.isLoading ? <Skeleton className="h-16 w-full" /> : null}
              {offers.data?.length === 0 ? <EmptyState icon="forum" title={t('workNoOffers')} /> : null}
              {offers.data?.map((offer) => (
                <OfferRow
                  key={offer.id}
                  offer={offer}
                  busy={assign.isPending}
                  onAssign={() => assign.mutate(offer.id, { onError: failed })}
                />
              ))}
            </Card>
          ) : null}

          {docgenFits(data.category, data.title, data.body ?? '') && !data.mine ? (
            <DocgenOffer product={docgenProduct(data.category, data.title, data.body ?? '')} topic={data.title} />
          ) : null}

          {error ? <FieldError>{error}</FieldError> : null}

          {(data.mine || data.assigned) && data.state !== 'completed' && data.state !== 'cancelled' ? (
            <SecondaryButton full disabled={cancel.isPending} onClick={() => cancel.mutate('', { onError: failed })}>
              {t('workCancelTask')}
            </SecondaryButton>
          ) : null}
        </div>
      ) : null}
    </Screen>
  );
}

function OfferRow({ offer, busy, onAssign }: { offer: Offer; busy: boolean; onAssign: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const price = formatTenge(offer.price_minor);

  return (
    <div className="flex flex-col gap-1 border-b border-line/60 pb-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <Avatar name={offer.author_name} size={32} />
        <button type="button" onClick={() => navigate(`/people/${offer.author_id}`)} className="min-h-11 min-w-0 flex-1 text-left text-body-strong text-ink">
          {offer.author_name}
        </button>
        <span className="shrink-0 text-caption text-ink-2">{price || t('workNegotiable')}{offer.days ? ` · ${offer.days} ${t('workDaysShort')}` : ''}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-body text-ink [overflow-wrap:anywhere]">{offer.message}</p>
      <div className="flex gap-2">
        {offer.telegram_url ? (
          <SecondaryButton full onClick={() => offer.telegram_url && openTelegramLink(offer.telegram_url)}>
            {t('profileTelegram')}
          </SecondaryButton>
        ) : null}
        <PrimaryButton full disabled={busy} onClick={onAssign}>{t('workChoose')}</PrimaryButton>
      </div>
    </div>
  );
}
