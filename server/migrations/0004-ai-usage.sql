-- Limits for AI requests. Only the database owner changes them. The switch is off by default.
CREATE TABLE public.ai_limits (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    enabled boolean NOT NULL DEFAULT false,
    user_daily_requests integer NOT NULL CHECK (user_daily_requests >= 0),
    user_minute_requests integer NOT NULL CHECK (user_minute_requests >= 0),
    user_concurrent_requests integer NOT NULL CHECK (user_concurrent_requests >= 0),
    global_concurrent_requests integer NOT NULL CHECK (global_concurrent_requests >= 0),
    -- Money is in millionths of a US dollar.
    request_cost_micros bigint NOT NULL CHECK (request_cost_micros >= 0),
    monthly_cost_micros bigint NOT NULL CHECK (monthly_cost_micros >= 0)
);
INSERT INTO public.ai_limits VALUES (true, false, 60, 12, 6, 12, 200000, 20000000);

-- One row for each request to a provider. It holds no prompts and no music.
CREATE TABLE public.ai_usage (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The cost stays in the monthly sum when an account is deleted.
    google_subject text REFERENCES public.auth_users (google_subject) ON DELETE SET NULL,
    operation text NOT NULL CHECK (operation IN ('edit', 'song')),
    claimed_at timestamptz NOT NULL,
    -- A request that never reports back stops counting as running at this time.
    expires_at timestamptz NOT NULL,
    reserved_micros bigint NOT NULL CHECK (reserved_micros >= 0),
    settled_at timestamptz,
    cost_micros bigint CHECK (cost_micros >= 0),
    CHECK ((settled_at IS NULL) = (cost_micros IS NULL))
);
CREATE INDEX ai_usage_claimed_idx ON public.ai_usage (claimed_at);
CREATE INDEX ai_usage_subject_idx ON public.ai_usage (google_subject, claimed_at);
CREATE INDEX ai_usage_running_idx ON public.ai_usage (expires_at) WHERE settled_at IS NULL;

-- Check every limit and reserve the highest possible cost of one request. Claims run one at a time,
-- so requests at the same moment cannot share the last of a quota or budget. Days and months are UTC.
CREATE FUNCTION public.claim_ai_usage(subject text, kind text, max_cost_micros bigint, max_seconds integer)
RETURNS TABLE (outcome text, claim_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    limits public.ai_limits;
    moment timestamptz;
    today timestamptz;
    month timestamptz;
    user_today bigint;
    user_minute bigint;
    user_running bigint;
    all_running bigint;
    spent numeric;
BEGIN
    IF max_cost_micros IS NULL OR max_cost_micros < 0
        OR max_seconds IS NULL OR max_seconds NOT BETWEEN 1 AND 600 THEN
        RAISE EXCEPTION 'Invalid AI usage claim';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('aeontune-ai-usage'));
    moment := clock_timestamp();
    today := date_trunc('day', moment, 'UTC');
    month := date_trunc('month', moment, 'UTC');

    SELECT * INTO limits FROM public.ai_limits;
    IF NOT FOUND OR NOT limits.enabled THEN
        RETURN QUERY SELECT 'disabled', NULL::uuid;
        RETURN;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.auth_users AS users
        JOIN public.auth_user_access AS access USING (google_subject)
        WHERE users.google_subject = subject AND access.ai_beta AND NOT users.login_blocked
    ) THEN
        RETURN QUERY SELECT 'forbidden', NULL::uuid;
        RETURN;
    END IF;
    IF max_cost_micros > limits.request_cost_micros THEN
        RETURN QUERY SELECT 'too-expensive', NULL::uuid;
        RETURN;
    END IF;

    SELECT count(*) FILTER (WHERE claimed_at >= today),
        count(*) FILTER (WHERE claimed_at > moment - interval '1 minute')
        INTO user_today, user_minute
        FROM public.ai_usage
        WHERE google_subject = subject AND claimed_at >= least(today, moment - interval '1 minute');
    SELECT count(*), count(*) FILTER (WHERE google_subject = subject)
        INTO all_running, user_running
        FROM public.ai_usage WHERE settled_at IS NULL AND expires_at > moment;
    IF user_today >= limits.user_daily_requests THEN
        RETURN QUERY SELECT 'daily-limit', NULL::uuid;
        RETURN;
    END IF;
    IF user_minute >= limits.user_minute_requests THEN
        RETURN QUERY SELECT 'rate-limit', NULL::uuid;
        RETURN;
    END IF;
    IF user_running >= limits.user_concurrent_requests
        OR all_running >= limits.global_concurrent_requests THEN
        RETURN QUERY SELECT 'busy', NULL::uuid;
        RETURN;
    END IF;

    -- A request without a known cost counts as the highest possible cost.
    SELECT COALESCE(sum(COALESCE(cost_micros, reserved_micros)), 0) INTO spent
        FROM public.ai_usage WHERE claimed_at >= month;
    IF spent + max_cost_micros > limits.monthly_cost_micros THEN
        RETURN QUERY SELECT 'budget', NULL::uuid;
        RETURN;
    END IF;

    RETURN QUERY WITH claimed AS (
        INSERT INTO public.ai_usage AS usage
            (google_subject, operation, claimed_at, expires_at, reserved_micros)
        VALUES (subject, kind, moment, moment + make_interval(secs => max_seconds), max_cost_micros)
        RETURNING usage.id
    ) SELECT 'claimed', claimed.id FROM claimed;
END;
$$;

-- Report the cost of a finished request, once. Without a known cost the whole reservation is spent.
CREATE FUNCTION public.settle_ai_usage(claim uuid, actual_cost_micros bigint)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    UPDATE public.ai_usage
        SET settled_at = clock_timestamp(),
            cost_micros = COALESCE(actual_cost_micros, reserved_micros)
        WHERE id = claim AND settled_at IS NULL;
    RETURN FOUND;
END;
$$;

-- Emergency stop for administrators. Only the database owner can turn AI on again.
CREATE FUNCTION public.stop_ai(actor text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.auth_user_access AS access
        JOIN public.auth_users AS users USING (google_subject)
        WHERE users.google_subject = actor AND access.administrator AND NOT users.login_blocked
    ) THEN
        RETURN 'forbidden';
    END IF;
    UPDATE public.ai_limits SET enabled = false;
    RETURN 'stopped';
END;
$$;

REVOKE ALL ON TABLE public.ai_limits, public.ai_usage FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_ai_usage(text, text, bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.settle_ai_usage(uuid, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.stop_ai(text) FROM PUBLIC;
DO $$
DECLARE
    runtime text := CASE current_database()
        WHEN 'aeontune_testing' THEN 'aeontune_testing_render_runtime'
        WHEN 'aeontune_production' THEN 'aeontune_production_render_runtime'
    END;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime) THEN
        EXECUTE format(
            'GRANT EXECUTE ON FUNCTION public.claim_ai_usage(text, text, bigint, integer), '
            'public.settle_ai_usage(uuid, bigint), public.stop_ai(text) TO %I', runtime);
    END IF;
END;
$$;
