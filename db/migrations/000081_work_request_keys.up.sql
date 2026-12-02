ALTER TABLE work_tasks ADD COLUMN request_key uuid;
CREATE UNIQUE INDEX work_tasks_author_request_key ON work_tasks (author_id, request_key)
    WHERE request_key IS NOT NULL;

ALTER TABLE work_files ADD COLUMN request_key uuid;
CREATE UNIQUE INDEX work_files_upload_request_key ON work_files (task_id, uploader_id, kind, request_key)
    WHERE request_key IS NOT NULL;
