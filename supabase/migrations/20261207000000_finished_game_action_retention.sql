ALTER TABLE public.game_snapshots ADD COLUMN finished_at timestamptz;

-- Older snapshots have no recorded completion time. Give them a full retention window.
UPDATE public.game_snapshots SET finished_at = statement_timestamp()
WHERE state->>'phase' = 'finished';

CREATE FUNCTION public.set_game_finished_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.state->>'phase' = 'finished' THEN
    IF TG_OP = 'INSERT' OR OLD.finished_at IS NULL THEN
      NEW.finished_at := clock_timestamp();
    ELSE
      NEW.finished_at := OLD.finished_at;
    END IF;
  ELSE
    NEW.finished_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER set_game_finished_at
BEFORE INSERT OR UPDATE OF state ON public.game_snapshots
FOR EACH ROW EXECUTE FUNCTION public.set_game_finished_at();

CREATE FUNCTION public.purge_finished_game_actions()
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  -- Share the game lock with command writers and idempotent retries.
  WITH eligible_games AS (
    SELECT g.id
    FROM public.game_snapshots AS s
    JOIN public.games AS g ON g.id = s.game_id
    WHERE s.state->>'phase' = 'finished'
      AND s.finished_at <= statement_timestamp() - interval '24 hours'
      AND EXISTS (SELECT 1 FROM public.game_actions AS a WHERE a.game_id = g.id)
    ORDER BY g.id
    FOR UPDATE OF g SKIP LOCKED
  )
  DELETE FROM public.game_actions AS a
  USING eligible_games AS eligible
  WHERE a.game_id = eligible.id;
$$;

REVOKE ALL ON FUNCTION public.purge_finished_game_actions() FROM PUBLIC, anon, authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule('galerist-purge-finished-game-actions', '0 0 * * *',
      'SELECT public.purge_finished_game_actions()');
  END IF;
END;
$$;
