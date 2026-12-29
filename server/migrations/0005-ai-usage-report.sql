-- Usage and limits of AI requests for administrators. The runtime role still cannot read the tables.
-- Returns NULL for anyone who is not an active administrator. Days and months are UTC.
CREATE FUNCTION public.ai_usage_report(actor text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    moment timestamptz := now();
    today timestamptz := date_trunc('day', moment, 'UTC');
    month timestamptz := date_trunc('month', moment, 'UTC');
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.auth_user_access AS access
        JOIN public.auth_users AS users USING (google_subject)
        WHERE users.google_subject = actor AND access.administrator AND NOT users.login_blocked
    ) THEN
        RETURN NULL;
    END IF;
    RETURN (
        WITH requests AS (
            SELECT google_subject, claimed_at,
                -- As in claim_ai_usage, a request without a known cost counts as the highest cost.
                COALESCE(cost_micros, reserved_micros) AS micros,
                settled_at IS NULL AND expires_at > moment AS running
            FROM public.ai_usage WHERE claimed_at >= month
        ), accounts AS (
            SELECT users.email, count(*) AS month_requests, sum(requests.micros) AS month_micros,
                count(*) FILTER (WHERE requests.claimed_at >= today) AS today_requests
            FROM requests JOIN public.auth_users AS users USING (google_subject)
            GROUP BY users.google_subject, users.email
            ORDER BY month_micros DESC, month_requests DESC, users.email
            LIMIT 50
        )
        SELECT jsonb_build_object(
            'enabled', COALESCE((SELECT enabled FROM public.ai_limits), false),
            'limits', (
                SELECT jsonb_build_object(
                    'userDailyRequests', user_daily_requests,
                    'userMinuteRequests', user_minute_requests,
                    'monthlyCostMicros', monthly_cost_micros
                ) FROM public.ai_limits
            ),
            'monthRequests', (SELECT count(*) FROM requests),
            'monthCostMicros', (SELECT COALESCE(sum(micros), 0) FROM requests),
            'todayRequests', (SELECT count(*) FROM requests WHERE claimed_at >= today),
            'running', (SELECT count(*) FROM requests WHERE running),
            'accounts', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'email', email,
                    'todayRequests', today_requests,
                    'monthRequests', month_requests,
                    'monthCostMicros', month_micros
                ) ORDER BY month_micros DESC, month_requests DESC, email), '[]') FROM accounts
            )
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.ai_usage_report(text) FROM PUBLIC;
DO $$
DECLARE
    runtime text := CASE current_database()
        WHEN 'aeontune_testing' THEN 'aeontune_testing_render_runtime'
        WHEN 'aeontune_production' THEN 'aeontune_production_render_runtime'
    END;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime) THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.ai_usage_report(text) TO %I', runtime);
    END IF;
END;
$$;
