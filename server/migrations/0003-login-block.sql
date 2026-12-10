ALTER TABLE public.auth_users ADD COLUMN login_blocked boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.set_account_administrator(actor text, target text, enabled boolean)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    blocked boolean;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('aeontune-account-administration'));
    IF NOT EXISTS (
        SELECT 1 FROM public.auth_user_access AS access
        JOIN public.auth_users USING (google_subject)
        WHERE google_subject = actor AND access.administrator AND NOT login_blocked
    ) THEN
        RETURN 'forbidden';
    END IF;
    IF actor = target THEN RETURN 'protected'; END IF;
    SELECT login_blocked INTO blocked FROM public.auth_users WHERE google_subject = target;
    IF NOT FOUND THEN RETURN 'missing'; END IF;
    IF enabled AND blocked THEN RETURN 'protected'; END IF;

    INSERT INTO public.auth_user_access (google_subject, administrator)
        VALUES (target, enabled)
        ON CONFLICT (google_subject) DO UPDATE SET administrator = EXCLUDED.administrator;
    RETURN 'updated';
END;
$$;

REVOKE ALL ON FUNCTION public.set_account_administrator(text, text, boolean) FROM PUBLIC;
DO $$
BEGIN
    IF current_database() = 'aeontune_testing'
        AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aeontune_testing_render_runtime') THEN
        GRANT EXECUTE ON FUNCTION public.set_account_administrator(text, text, boolean)
            TO aeontune_testing_render_runtime;
    END IF;
END;
$$;
