CREATE TABLE IF NOT EXISTS reviews (
  id BIGSERIAL PRIMARY KEY,
  reviewer_name VARCHAR(100) NOT NULL,
  email VARCHAR(254),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  message VARCHAR(400) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Received' CHECK (status IN ('Received', 'Approved', 'Hidden')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'Received';
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reviews_status_check'
      AND conrelid = 'reviews'::regclass
  ) THEN
    ALTER TABLE reviews ADD CONSTRAINT reviews_status_check
      CHECK (status IN ('Received', 'Approved', 'Hidden'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS form_submissions (
  id BIGSERIAL PRIMARY KEY,
  form_type VARCHAR(80) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(254),
  phone VARCHAR(30),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Reviewed', 'Completed')),
  staff_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_type VARCHAR(20) NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80),
  entity_id BIGINT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  admin_email VARCHAR(254) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  attempt_key CHAR(64) PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS public_rate_limits (
  request_key CHAR(64) PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 1,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reviews_created_at_idx ON reviews (created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_created_at_idx ON form_submissions (created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_type_created_idx ON form_submissions (form_type, created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_status_idx ON form_submissions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_created_at_idx ON activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON admin_sessions (expires_at);
CREATE INDEX IF NOT EXISTS public_rate_limits_window_idx ON public_rate_limits (window_started_at);
