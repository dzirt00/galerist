CREATE TABLE public.game_snapshots (
  game_id uuid PRIMARY KEY REFERENCES public.games (id),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object')
);
ALTER TABLE public.game_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.game_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.game_snapshots TO service_role;

CREATE FUNCTION public.get_setup_snapshot(p_game_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT s.state
  FROM public.game_snapshots AS s
  JOIN public.games AS g ON g.id = s.game_id
  JOIN public.game_players AS gp ON gp.game_id = g.id
  WHERE g.id = p_game_id AND g.status = 'GAME_STARTED' AND gp.user_id = p_user_id;
$$;

CREATE FUNCTION public.prepare_game_start(p_game_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game public.games%ROWTYPE;
  v_players jsonb;
  v_all_ready boolean;
BEGIN
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lobby not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_user_id IS NULL OR v_game.creator_id <> p_user_id OR NOT EXISTS (
    SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Current owner required' USING ERRCODE = '42501';
  END IF;

  IF v_game.status = 'GAME_STARTED' THEN
    RETURN jsonb_build_object('snapshot', public.get_setup_snapshot(p_game_id, p_user_id));
  END IF;
  PERFORM public.assert_lobby_open(v_game);

  SELECT jsonb_agg(jsonb_build_object(
           'id', coalesce(gp.user_id, gp.seat_id),
           'name', CASE WHEN gp.is_bot THEN 'Бот' ELSE p.display_name END,
           'kind', CASE WHEN gp.is_bot THEN 'bot' ELSE 'human' END
         ) ORDER BY gp.seat_id),
         bool_and(gp.is_ready)
  INTO v_players, v_all_ready
  FROM public.game_players AS gp
  LEFT JOIN public.profiles AS p ON p.id = gp.user_id
  WHERE gp.game_id = p_game_id;

  IF v_players IS NULL OR jsonb_array_length(v_players) NOT BETWEEN 2 AND v_game.seat_count THEN
    RAISE EXCEPTION 'Invalid roster size' USING ERRCODE = 'P1013';
  END IF;
  IF v_all_ready IS NOT TRUE THEN
    RAISE EXCEPTION 'Roster not ready' USING ERRCODE = 'P1014';
  END IF;
  RETURN jsonb_build_object('players', v_players);
END;
$$;

CREATE FUNCTION public.start_game(p_game_id uuid, p_user_id uuid, p_players jsonb, p_snapshot jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_prepared jsonb;
BEGIN
  -- The Edge Function runs the engine outside the transaction. Recheck under
  -- the same room lock used by roster mutations and expiration before writing.
  v_prepared := public.prepare_game_start(p_game_id, p_user_id);
  IF v_prepared ? 'snapshot' THEN
    RETURN v_prepared->'snapshot';
  END IF;
  IF v_prepared->'players' IS DISTINCT FROM p_players THEN
    RAISE EXCEPTION 'Roster changed' USING ERRCODE = 'P1015';
  END IF;
  IF p_snapshot->>'id' IS DISTINCT FROM p_game_id::text OR
     p_snapshot->>'phase' IS DISTINCT FROM 'setup' OR
     jsonb_typeof(p_snapshot->'stateSchemaVersion') IS DISTINCT FROM 'number' OR
     p_snapshot#>'{config,playerCount}' IS DISTINCT FROM to_jsonb(jsonb_array_length(p_players)) THEN
    RAISE EXCEPTION 'Invalid setup snapshot' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.game_snapshots (game_id, state) VALUES (p_game_id, p_snapshot);
  UPDATE public.games SET status = 'GAME_STARTED' WHERE id = p_game_id;
  PERFORM realtime.send('{}'::jsonb, 'data is changed', 'lobby:' || p_game_id::text, true);
  RETURN p_snapshot;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_setup_snapshot(uuid, uuid),
  public.prepare_game_start(uuid, uuid), public.start_game(uuid, uuid, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_setup_snapshot(uuid, uuid),
  public.prepare_game_start(uuid, uuid), public.start_game(uuid, uuid, jsonb, jsonb)
  TO service_role;
