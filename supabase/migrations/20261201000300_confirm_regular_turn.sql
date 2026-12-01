CREATE OR REPLACE FUNCTION public.get_game_snapshot(p_user_id uuid, p_game_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'snapshot', s.state, 'stateVersion', s.state_version, 'creatorId', g.creator_id,
    'turnSubmitted', COALESCE(last_action.actions#>>'{0,type}' IN ('perform_turn', 'finishOrderReveal'), false),
    'journal', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('stateVersion', history.state_version, 'events', history.events)
        ORDER BY history.state_version)
      FROM (
        SELECT state_version, events
        FROM public.game_actions
        WHERE game_id = s.game_id AND state_version <= s.state_version AND events <> '[]'::jsonb
        ORDER BY state_version DESC
        LIMIT 50
      ) AS history
    ), '[]'::jsonb)
  ) || CASE WHEN last_action.actions#>>'{0,type}' = 'revealOrders'
    THEN jsonb_build_object('orderReveal', last_action.actions->0) ELSE '{}'::jsonb END
  FROM public.game_snapshots AS s
  JOIN public.games AS g ON g.id = s.game_id
  JOIN public.game_players AS gp ON gp.game_id = g.id AND gp.user_id = p_user_id
  LEFT JOIN public.game_actions AS last_action
    ON last_action.game_id = s.game_id AND last_action.state_version = s.state_version
  WHERE g.status = 'GAME_STARTED'
    AND (g.id = p_game_id OR (p_game_id IS NULL AND s.state->>'phase' <> 'finished'))
  ORDER BY g.created_at DESC, g.id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.submit_game_action(
  p_game_id uuid, p_user_id uuid, p_client_turn_id uuid, p_state_version integer,
  p_actions jsonb, p_snapshot jsonb DEFAULT NULL, p_events jsonb DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_current jsonb;
  v_previous public.game_actions%ROWTYPE;
  v_next_version integer;
  v_type text := p_actions#>>'{0,type}';
  v_is_turn boolean := COALESCE(v_type IN ('perform_turn', 'finishOrderReveal'), false);
  v_is_reveal boolean := COALESCE(v_type = 'revealOrders', false);
  v_reveal jsonb := CASE WHEN v_is_reveal THEN jsonb_build_object('orderReveal', p_actions->0) ELSE '{}'::jsonb END;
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
      'events', v_previous.events, 'turnSubmitted', v_is_turn) || v_reveal;
  END IF;

  IF (v_current->>'stateVersion')::integer IS DISTINCT FROM p_state_version THEN
    RETURN v_current || jsonb_build_object('outcome', 'version_conflict');
  END IF;
  IF p_snapshot IS NULL THEN
    RETURN (v_current - 'journal') || jsonb_build_object('outcome', 'ready');
  END IF;
  IF ((v_is_turn OR v_is_reveal) AND (
       v_current#>>'{snapshot,phase}' NOT IN ('regular_play', 'ending_current_round', 'final_round')
       OR v_current#>>'{snapshot,activePlayerId}' IS DISTINCT FROM p_user_id::text
       OR (v_current->>'turnSubmitted')::boolean
       OR ((v_current ? 'orderReveal') IS DISTINCT FROM (v_type = 'finishOrderReveal'))
       OR (v_is_reveal AND (p_snapshot IS DISTINCT FROM v_current->'snapshot' OR p_events IS DISTINCT FROM '[]'::jsonb))
     ))
    OR (NOT (v_is_turn OR v_is_reveal) AND v_current#>>'{snapshot,phase}' <> 'setup')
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
    'creatorId', v_current->'creatorId', 'events', p_events, 'turnSubmitted', v_is_turn) || v_reveal;
END;
$$;
