import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDateTime } from '@/shared/i18n/date';
import { useI18n } from '@/shared/i18n';
import { showConfirm } from '@/shared/telegram/sdk';
import { Banner, Icon, PrimaryButton, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import type { PulseStatus } from '../api';
import { useSelectFinalSlot, useTimeVotes } from '../mutations';
import { timeVoteCopy } from '../timeVoteCopy';

export function PulseTimeVoting({ status, onRefresh, refreshing }: {
  status: PulseStatus; onRefresh: () => Promise<unknown>; refreshing: boolean;
}) {
  const { lang } = useI18n();
  const copy = timeVoteCopy[lang];
  const feedback = useFeedback();
  const navigate = useNavigate();
  const slots = status.time_slots ?? [];
  const [selected, setSelected] = useState(() => slots.filter(slot => slot.voted).map(slot => slot.id));
  const [dirty, setDirty] = useState(false);
  const [finalSlot, setFinalSlot] = useState(status.final_slot_id ?? '');
  const confirming = useRef(false);
  const vote = useTimeVotes(status.id);
  const finalize = useSelectFinalSlot(status.id);
  const closed = Boolean(status.closed_at) || Date.parse(status.expires_at) <= Date.now();
  const canVote = !status.mine && !closed && !status.final_slot_id;

  useEffect(() => {
    if (!dirty) setSelected(slots.filter(slot => slot.voted).map(slot => slot.id));
    setFinalSlot(status.final_slot_id ?? '');
  }, [status, dirty]);

  const refresh = async () => {
    setDirty(false);
    await onRefresh();
  };
  const toggle = (id: string) => {
    setDirty(true);
    setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  };
  const save = () => {
    vote.mutate(selected, {
      onSuccess: async () => {
        setDirty(false);
        feedback(copy.votesSaved);
        await onRefresh();
      },
      onError: () => feedback(copy.votesFailed, 'error'),
    });
  };
  const chooseFinal = async () => {
    if (!finalSlot || confirming.current || finalize.isPending) return;
    confirming.current = true;
    try {
      if (await showConfirm(copy.confirmFinal)) {
        finalize.mutate(finalSlot, {
          onSuccess: meeting => {
            feedback(copy.meetingCreated);
            navigate(`/apps/pulse/meetings/${meeting.id}`);
          },
          onError: () => feedback(copy.finalFailed, 'error'),
        });
      }
    } finally {
      confirming.current = false;
    }
  };

  return <section className="grid gap-3 border-t border-line pt-3" aria-label={copy.voting}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-body-secondary-strong text-ink">{copy.voting}</h3>
      <button type="button" onClick={() => void refresh()} disabled={refreshing || vote.isPending}
        aria-label={copy.refreshVotes} className="flex size-11 items-center justify-center text-accent disabled:opacity-50">
        <Icon name="refresh" size={20} />
      </button>
    </div>
    {!status.mine && !status.final_slot_id && <p className="text-caption text-ink-2">{copy.chooseConvenient}</p>}
    {status.mine && closed && !status.final_slot_id && <p className="text-caption text-ink-2">{copy.closedHint}</p>}
    <div className="grid gap-2">
      {slots.map(slot => {
        const picked = selected.includes(slot.id);
        const final = status.final_slot_id === slot.id;
        return <div key={slot.id} className={`rounded-xl p-3 ${final ? 'bg-accent-soft' : 'bg-neutral-soft/50'}`}>
          <div className="flex items-start gap-2">
            {canVote ? <button type="button" role="checkbox" aria-checked={picked} disabled={vote.isPending}
              onClick={() => toggle(slot.id)} className="flex min-h-11 min-w-0 flex-1 items-start gap-2 text-left disabled:opacity-50">
              <Icon name={picked ? 'check_box' : 'check_box_outline_blank'} size={22} className="mt-0.5 shrink-0 text-accent" />
              <SlotTime startsAt={slot.starts_at} endsAt={slot.ends_at} />
            </button> : <div className="min-w-0 flex-1"><SlotTime startsAt={slot.starts_at} endsAt={slot.ends_at} /></div>}
            <span className="shrink-0 pt-1 text-caption text-ink-2">{slot.votes} {copy.voteCount}</span>
          </div>
          {final && <p className="pt-1 text-body-secondary-strong text-accent">{copy.finalTime}</p>}
          {status.mine && !status.final_slot_id && <label className="mt-2 flex min-h-11 items-center gap-2 text-body-secondary text-ink">
            <input type="radio" name={`final-slot-${status.id}`} value={slot.id} checked={finalSlot === slot.id}
              disabled={finalize.isPending} onChange={() => setFinalSlot(slot.id)} className="size-5 accent-[var(--color-accent)]" />
            {copy.chooseFinal}
          </label>}
        </div>;
      })}
    </div>
    {canVote && <div className="flex flex-wrap gap-2">
      <PrimaryButton disabled={!dirty || vote.isPending} progress={vote.isPending} onClick={save}>{copy.saveVotes}</PrimaryButton>
      {status.responded && <SecondaryButton disabled={vote.isPending} onClick={() => {
        setSelected([]); setDirty(true);
        vote.mutate([], { onSuccess: async () => { setDirty(false); await onRefresh(); }, onError: () => feedback(copy.votesFailed, 'error') });
      }}>{copy.clearVotes}</SecondaryButton>}
    </div>}
    {status.mine && !status.final_slot_id && <>
      <p className="text-caption text-ink-2">{copy.finalHint}</p>
      <PrimaryButton disabled={!finalSlot || finalize.isPending} progress={finalize.isPending} onClick={() => void chooseFinal()}>
        {copy.chooseFinal}
      </PrimaryButton>
    </>}
    {status.final_slot_id && status.meeting_scheduled && <SecondaryButton onClick={() => navigate(`/apps/pulse/meetings/${status.id}`)}>
      {copy.openMeeting}
    </SecondaryButton>}
    {vote.isError && <Banner tone="danger" icon="error" title={copy.votesFailed} />}
  </section>;
}

function SlotTime({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  const { lang } = useI18n();
  return <span className="grid gap-0.5 text-body-secondary text-ink">
    <time dateTime={startsAt}>{formatDateTime(startsAt, lang)}</time>
    <time dateTime={endsAt} className="text-caption text-ink-2">{formatDateTime(endsAt, lang)}</time>
  </span>;
}
