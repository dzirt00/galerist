ALTER TABLE public.game_snapshots
  ADD COLUMN state_version integer NOT NULL DEFAULT 0 CHECK (state_version >= 0);

CREATE TABLE public.game_actions (
  game_id uuid NOT NULL REFERENCES public.game_snapshots (game_id),
  client_turn_id uuid NOT NULL,
  user_id uuid NOT NULL,
  state_version integer NOT NULL CHECK (state_version > 0),
  actions jsonb NOT NULL CHECK (jsonb_typeof(actions) = 'array'),
  events jsonb NOT NULL CHECK (jsonb_typeof(events) = 'array'),
  result_state jsonb NOT NULL CHECK (jsonb_typeof(result_state) = 'object'),
  PRIMARY KEY (game_id, client_turn_id),
  UNIQUE (game_id, state_version)
);

ALTER TABLE public.game_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.game_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.game_actions TO service_role;
GRANT UPDATE ON TABLE public.game_snapshots TO service_role;

CREATE FUNCTION public.get_game_snapshot(p_user_id uuid, p_game_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object('snapshot', s.state, 'stateVersion', s.state_version, 'creatorId', g.creator_id)
  FROM public.game_snapshots AS s
  JOIN public.games AS g ON g.id = s.game_id
  JOIN public.game_players AS gp ON gp.game_id = g.id AND gp.user_id = p_user_id
  WHERE g.status = 'GAME_STARTED'
    AND (g.id = p_game_id OR (p_game_id IS NULL AND s.state->>'phase' <> 'finished'))
  ORDER BY g.created_at DESC, g.id
  LIMIT 1;
$$;

CREATE FUNCTION public.submit_game_action(
  p_game_id uuid, p_user_id uuid, p_client_turn_id uuid, p_state_version integer,
  p_actions jsonb, p_snapshot jsonb DEFAULT NULL, p_events jsonb DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_current jsonb;
  v_previous public.game_actions%ROWTYPE;
  v_next_version integer;
BEGIN
  -- The engine runs between the read and write calls. Lock and recheck before saving.
  PERFORM 1 FROM public.games WHERE id = p_game_id FOR UPDATE;
  v_current := public.get_game_snapshot(p_user_id, p_game_id);
  IF p_game_id IS NULL OR v_current IS NULL THEN
    RETURN jsonb_build_object('outcome', 'unavailable');
  END IF;

  SELECT * INTO v_previous FROM public.game_actions
  WHERE game_id = p_game_id AND client_turn_id = p_client_turn_id;
  IF FOUND THEN
    IF v_previous.user_id IS DISTINCT FROM p_user_id
      OR v_previous.actions IS DISTINCT FROM p_actions
      OR v_previous.state_version - 1 IS DISTINCT FROM p_state_version THEN
      RETURN jsonb_build_object('outcome', 'request_conflict');
    END IF;
    RETURN jsonb_build_object('outcome', 'saved', 'snapshot', v_previous.result_state,
      'stateVersion', v_previous.state_version, 'creatorId', v_current->'creatorId',
      'events', v_previous.events);
  END IF;

  IF (v_current->>'stateVersion')::integer IS DISTINCT FROM p_state_version THEN
    RETURN v_current || jsonb_build_object('outcome', 'version_conflict');
  END IF;
  IF p_snapshot IS NULL THEN
    RETURN v_current || jsonb_build_object('outcome', 'ready');
  END IF;
  IF v_current#>>'{snapshot,phase}' <> 'setup'
    OR p_snapshot->>'id' IS DISTINCT FROM p_game_id::text
    OR jsonb_typeof(p_events) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid action result' USING ERRCODE = '22023';
  END IF;

  v_next_version := p_state_version + 1;
  INSERT INTO public.game_actions (game_id, client_turn_id, user_id, state_version, actions, events, result_state)
  VALUES (p_game_id, p_client_turn_id, p_user_id, v_next_version, p_actions, p_events, p_snapshot);
  UPDATE public.game_snapshots SET state = p_snapshot, state_version = v_next_version WHERE game_id = p_game_id;
  PERFORM realtime.send(jsonb_build_object('stateVersion', v_next_version),
    'game version changed', 'game:' || p_game_id::text, true);
  RETURN jsonb_build_object('outcome', 'saved', 'snapshot', p_snapshot, 'stateVersion', v_next_version,
    'creatorId', v_current->'creatorId', 'events', p_events);
END;
$$;

CREATE FUNCTION public.can_receive_game_updates(p_topic text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.game_players AS gp
    JOIN public.game_snapshots AS s ON s.game_id = gp.game_id
    WHERE gp.user_id = auth.uid() AND ('game:' || gp.game_id::text) = p_topic
  );
$$;

CREATE POLICY receive_game_updates ON realtime.messages FOR SELECT TO authenticated
  USING (extension = 'broadcast' AND public.can_receive_game_updates(realtime.topic()));

REVOKE EXECUTE ON FUNCTION public.get_game_snapshot(uuid, uuid),
  public.submit_game_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_game_snapshot(uuid, uuid),
  public.submit_game_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.can_receive_game_updates(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_receive_game_updates(text) TO authenticated;
