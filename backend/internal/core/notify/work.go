package notify

import (
	"context"
	"strconv"
	"strings"

	"github.com/danii1kq/srunal/internal/platform/telegram"
)

func (w *Worker) workNotice(ctx context.Context, item job, lang string) (payload, error) {
	parts := strings.SplitN(item.dedupeKey, ":", 4)
	kind := strings.TrimPrefix(item.kind, "work.")
	if len(parts) < 3 || parts[0] != "work_"+kind {
		return payload{}, nil
	}
	taskID, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || taskID <= 0 {
		return payload{}, nil
	}
	other, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || other <= 0 {
		return payload{}, nil
	}
	version := 0
	if len(parts) == 4 {
		version, _ = strconv.Atoi(strings.TrimPrefix(parts[3], "v"))
	}
	var current bool
	err = w.pool.QueryRow(ctx, `SELECT EXISTS(
	 SELECT 1 FROM work_tasks t
	 JOIN users owner ON owner.id=t.author_id AND owner.status='active'
	 JOIN LATERAL (
	   SELECT e.actor_id FROM work_events e WHERE e.task_id=t.id
	   AND e.kind=CASE WHEN $3='offer' THEN 'offered' ELSE $3 END
	   AND ($3<>'offer' OR e.actor_id=$4) ORDER BY e.id DESC LIMIT 1
	 ) event ON true
	 JOIN users actor ON actor.id=event.actor_id AND actor.status='active'
	 WHERE t.id=$2 AND t.deleted_at IS NULL AND event.actor_id<>$1
	   AND ($5::integer<=0 OR t.version=$5)
	   AND NOT EXISTS(SELECT 1 FROM social_blocks b
	     WHERE (b.blocker_id=$1 AND b.blocked_id IN (event.actor_id,t.author_id))
	        OR (b.blocked_id=$1 AND b.blocker_id IN (event.actor_id,t.author_id)))
	   AND CASE $3
	     WHEN 'offer' THEN t.author_id=$1 AND t.state='open' AND EXISTS(
	       SELECT 1 FROM work_offers o WHERE o.task_id=t.id AND o.author_id=$4 AND o.state='active')
	     WHEN 'submitted' THEN t.author_id=$1 AND t.state='submitted'
	     WHEN 'assigned' THEN t.assignee_id=$1 AND t.state='assigned'
	     WHEN 'rework' THEN t.assignee_id=$1 AND t.state='assigned'
	     WHEN 'completed' THEN t.assignee_id=$1 AND t.state='completed'
	     WHEN 'cancelled' THEN t.state='cancelled' AND (t.assignee_id=$1 OR EXISTS(
	       SELECT 1 FROM work_offers o WHERE o.task_id=t.id AND o.author_id=$1 AND o.state='active'))
	     ELSE false END)`, item.userID, taskID, kind, other, version).Scan(&current)
	if err != nil || !current {
		return payload{}, err
	}
	copy := map[string][3]string{
		"offer":     {"На ваше задание откликнулись.", "Тапсырмаңызға жауап келді.", "Someone made an offer on your task."},
		"submitted": {"Работа готова к проверке.", "Жұмыс тексеруге дайын.", "The work is ready for review."},
		"assigned":  {"Вас выбрали исполнителем задания.", "Сізді тапсырма орындаушысы ретінде таңдады.", "You were assigned to the task."},
		"rework":    {"Работу вернули на доработку.", "Жұмыс пысықтауға қайтарылды.", "The work needs some changes."},
		"completed": {"Работа принята.", "Жұмыс қабылданды.", "The work was accepted."},
		"cancelled": {"Задание отменено.", "Тапсырма тоқтатылды.", "The task was cancelled."},
	}[kind]
	return payload{
		Text:       "SruWork: " + localized(lang, copy[0], copy[1], copy[2]),
		ButtonText: localized(lang, "Открыть задание", "Тапсырманы ашу", "Open task"),
		ButtonURL:  telegram.DeepLink(w.miniAppURL, "work_task_"+parts[1]),
	}, nil
}
