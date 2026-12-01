ALTER TABLE public.games
  ADD COLUMN turn_clock_player_id uuid,
  ADD COLUMN turn_started_at timestamptz,
  ADD COLUMN turn_deadline_at timestamptz;

ALTER TABLE public.game_actions ADD COLUMN turn_clock jsonb;

CREATE FUNCTION public.game_turn_actor(p_snapshot jsonb)
RETURNS uuid LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT CASE WHEN p_snapshot->>'phase' IN ('regular_play', 'ending_current_round', 'final_round')
  THEN COALESCE(
    (SELECT board->>'playerId'
     FROM jsonb_array_elements(p_snapshot->'playerBoards') WITH ORDINALITY AS boards(board, position)
     WHERE jsonb_typeof(board->'reputationTokenArtworkIds') = 'object'
       AND board->'reputationTokenArtworkIds' <> '{}'::jsonb
     ORDER BY position LIMIT 1),
    p_snapshot#>>'{pendingEjectionOpportunity,playerId}',
    p_snapshot->>'activePlayerId'
  )::uuid END;
$$;

CREATE FUNCTION public.game_turn_clock(p_player_id uuid, p_deadline_at timestamptz)
RETURNS jsonb LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object('playerId', p_player_id, 'deadlineAt', floor(extract(epoch FROM p_deadline_at) * 1000)::bigint);
$$;

REVOKE EXECUTE ON FUNCTION public.game_turn_actor(jsonb), public.game_turn_clock(uuid, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.game_turn_actor(jsonb), public.game_turn_clock(uuid, timestamptz) TO service_role;

-- A playing snapshot created before this migration has no prior deadline to reuse.
UPDATE public.games AS g
SET turn_clock_player_id = actor.id, turn_started_at = statement_timestamp(),
    turn_deadline_at = statement_timestamp() + make_interval(mins => g.turn_duration_minutes)
FROM public.game_snapshots AS s
CROSS JOIN LATERAL (SELECT public.game_turn_actor(s.state) AS id) AS actor
WHERE g.id = s.game_id AND g.status = 'GAME_STARTED' AND actor.id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_game_snapshot(p_user_id uuid, p_game_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'snapshot', s.state, 'stateVersion', s.state_version, 'creatorId', g.creator_id,
    'turnSubmitted', COALESCE(last_action.actions#>>'{0,type}' IN (
      'perform_turn', 'finishOrderReveal', 'resolveStartingReputation', 'declineEjectionOpportunity',
      'applyEjectionLocationAction', 'applyEjectionOrderReward', 'applyEjectionVisitorMovement',
      'revealEjectionOrders', 'finishEjectionOrderReveal'
    ), false),
    'turnClock', public.game_turn_clock(g.turn_clock_player_id, g.turn_deadline_at),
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
  ) || CASE WHEN last_action.actions#>>'{0,type}' IN ('revealOrders', 'revealEjectionOrders')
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
  v_actor uuid;
  v_started_at timestamptz;
  v_deadline_at timestamptz;
  v_turn_clock jsonb;
  v_type text := p_actions#>>'{0,type}';
  v_is_turn boolean := COALESCE(v_type IN ('perform_turn', 'finishOrderReveal'), false);
  v_is_ejection boolean := COALESCE(v_type IN ('declineEjectionOpportunity', 'applyEjectionVisitorMovement',
    'applyEjectionOrderReward', 'applyEjectionLocationAction', 'revealEjectionOrders', 'finishEjectionOrderReveal'), false);
  v_is_consequence boolean := v_is_ejection OR COALESCE(v_type = 'resolveStartingReputation', false);
  v_is_setup boolean := COALESCE(v_type IN ('startGame', 'chooseStartingLocation', 'chooseBotStartingLocation'), false);
  v_is_reveal boolean := COALESCE(v_type = 'revealOrders', false);
  v_reveal jsonb := CASE WHEN v_is_reveal OR v_type = 'revealEjectionOrders'
    THEN jsonb_build_object('orderReveal', p_actions->0) ELSE '{}'::jsonb END;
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
      'events', v_previous.events, 'turnSubmitted', v_is_turn OR v_is_consequence, 'turnClock', v_previous.turn_clock) || v_reveal;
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
    OR (v_is_setup AND v_current#>>'{snapshot,phase}' <> 'setup')
    OR (v_is_consequence AND (
      NOT (v_current->>'turnSubmitted')::boolean
      OR ((v_current ? 'orderReveal') IS DISTINCT FROM (v_type = 'finishEjectionOrderReveal'))
      OR (v_type = 'finishEjectionOrderReveal'
        AND v_current#>>'{orderReveal,type}' IS DISTINCT FROM 'revealEjectionOrders')
      OR (v_type = 'revealEjectionOrders'
        AND (p_snapshot IS DISTINCT FROM v_current->'snapshot' OR p_events IS DISTINCT FROM '[]'::jsonb))
      OR v_current#>>'{snapshot,phase}' NOT IN ('regular_play', 'ending_current_round', 'final_round')
    ))
    OR (v_is_ejection AND v_current#>>'{snapshot,pendingEjectionOpportunity,playerId}' IS DISTINCT FROM p_user_id::text)
    OR (v_type = 'resolveStartingReputation' AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_current#>'{snapshot,playerBoards}') AS board
      WHERE board->>'playerId' = p_user_id::text
        AND jsonb_typeof(board->'reputationTokenArtworkIds') = 'object'
        AND board->'reputationTokenArtworkIds' <> '{}'::jsonb
    ))
    OR (v_type = 'advanceTurn' AND (
      NOT (v_current->>'turnSubmitted')::boolean OR v_current ? 'orderReveal'
      OR v_current#>>'{snapshot,activePlayerId}' IS DISTINCT FROM p_user_id::text
      OR public.game_turn_actor(v_current->'snapshot') IS DISTINCT FROM p_user_id
      OR v_current#>>'{snapshot,pendingEjectionOpportunity,playerId}' IS NOT NULL
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_current#>'{snapshot,playerBoards}') AS board
        WHERE jsonb_typeof(board->'reputationTokenArtworkIds') = 'object'
          AND board->'reputationTokenArtworkIds' <> '{}'::jsonb
      )
    ))
    OR (v_type = 'advanceFinalScoring' AND (
      v_current#>>'{snapshot,phase}' IS DISTINCT FROM 'final_scoring'
      OR (p_actions#>'{0,choice}' IS NOT NULL AND p_actions#>>'{0,choice,playerId}' IS DISTINCT FROM p_user_id::text)
    ))
    OR NOT (v_is_turn OR v_is_reveal OR v_is_setup OR v_is_consequence OR COALESCE(v_type IN ('advanceTurn', 'advanceFinalScoring'), false))
    OR p_snapshot->>'id' IS DISTINCT FROM p_game_id::text
    OR jsonb_typeof(p_events) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid action result' USING ERRCODE = '22023';
  END IF;

  v_actor := public.game_turn_actor(p_snapshot);
  -- Reassign only at an initiative change. Reveals, reads and retries preserve the deadline.
  IF v_actor IS NOT NULL AND (v_type = 'advanceTurn'
      OR v_actor::text IS DISTINCT FROM v_current#>>'{turnClock,playerId}') THEN
    v_started_at := clock_timestamp();
    UPDATE public.games SET turn_clock_player_id = v_actor, turn_started_at = v_started_at,
      turn_deadline_at = v_started_at + make_interval(mins => turn_duration_minutes)
    WHERE id = p_game_id RETURNING turn_deadline_at INTO v_deadline_at;
    v_turn_clock := public.game_turn_clock(v_actor, v_deadline_at);
  ELSIF v_actor IS NULL AND v_current#>>'{turnClock,playerId}' IS NOT NULL THEN
    UPDATE public.games SET turn_clock_player_id = NULL, turn_started_at = NULL, turn_deadline_at = NULL
    WHERE id = p_game_id;
  ELSE
    v_turn_clock := NULLIF(v_current->'turnClock', 'null'::jsonb);
  END IF;

  v_next_version := p_state_version + 1;
  INSERT INTO public.game_actions (game_id, client_turn_id, user_id, state_version, actions, events, result_state, turn_clock)
  VALUES (p_game_id, p_client_turn_id, p_user_id, v_next_version, p_actions, p_events, p_snapshot, v_turn_clock);
  UPDATE public.game_snapshots SET state = p_snapshot, state_version = v_next_version WHERE game_id = p_game_id;
  PERFORM realtime.send(jsonb_build_object('stateVersion', v_next_version),
    'game version changed', 'game:' || p_game_id::text, true);
  RETURN jsonb_build_object('outcome', 'saved', 'snapshot', p_snapshot, 'stateVersion', v_next_version,
    'creatorId', v_current->'creatorId', 'events', p_events, 'turnSubmitted', v_is_turn OR v_is_consequence, 'turnClock', v_turn_clock) || v_reveal;
END;
$$;
