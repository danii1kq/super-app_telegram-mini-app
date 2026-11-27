ALTER TABLE work_tasks
    ADD COLUMN portfolio_kind text,
    ADD COLUMN portfolio_post_id bigint,
    ADD CONSTRAINT work_tasks_portfolio_check CHECK (
        (portfolio_kind IS NULL AND portfolio_post_id IS NULL)
        OR (kind = 'offer' AND portfolio_kind IS NOT NULL AND (
            (portfolio_kind = 'gallery' AND portfolio_post_id IS NULL)
            OR (portfolio_kind = 'post' AND portfolio_post_id IS NOT NULL AND portfolio_post_id > 0)
        ))
    );
