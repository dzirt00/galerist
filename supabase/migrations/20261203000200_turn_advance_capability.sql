-- Edge Functions can combine the handoff with confirmation after PostgreSQL supports it.
CREATE OR REPLACE FUNCTION public.get_game_snapshot(p_user_id uuid, p_game_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'snapshot', s.state, 'stateVersion', s.state_version, 'creatorId', g.creator_id,
    'automaticTurnAdvance', true,
    'turnSubmitted', COALESCE(last_action.actions#>>'{0,type}' IN (
      'perform_turn', 'finishOrderReveal', 'resolveStartingReputation', 'declineEjectionOpportunity',
      'applyEjectionLocationAction', 'applyEjectionOrderReward', 'applyEjectionVisitorMovement',
      'revealEjectionOrders', 'finishEjectionOrderReveal'
    ), false) AND NOT COALESCE(last_action.events @> '[{"type":"TurnEnded"}]'::jsonb, false),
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
  JOIN public.game_players AS gp ON gp.game_id = g.id AND (gp.user_id = p_user_id OR (gp.is_bot AND COALESCE(gp.replaced_user_id, gp.seat_id) = p_user_id AND p_game_id IS NOT NULL))
  LEFT JOIN LATERAL (
    SELECT actions, events FROM public.game_actions WHERE game_id = s.game_id
      AND state_version <= s.state_version AND actions#>>'{0,type}' <> 'replacePlayerWithBot'
    ORDER BY state_version DESC LIMIT 1
  ) AS last_action ON true
  WHERE g.status = 'GAME_STARTED'
    AND (g.id = p_game_id OR (p_game_id IS NULL AND s.state->>'phase' <> 'finished'))
  ORDER BY g.created_at DESC, g.id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.game_timeout_request(
  p_user_id uuid, p_game_id uuid, p_timeout_id uuid DEFAULT NULL, p_decision text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game jsonb;
  v_id uuid;
  v_timeout jsonb;
BEGIN
  v_game := public.access_game_snapshot(p_user_id, p_game_id);
  IF v_game IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND replaced_user_id = p_user_id) THEN
      RETURN jsonb_build_object('outcome', 'cancelled', 'code', 'GAME_PLAYER_REPLACED', 'gameId', p_game_id);
    END IF;
    RETURN NULL;
  END IF;
  IF v_game ? 'outcome' THEN RETURN v_game; END IF;
  v_id := (v_game#>>'{snapshot,id}')::uuid;
  -- Initialize unobserved seats once, then extend only the requester's lease.
  UPDATE public.game_players SET game_presence_at = COALESCE(game_presence_at, clock_timestamp())
    WHERE game_id = v_id AND user_id IS NOT NULL AND game_presence_at IS NULL;
  UPDATE public.game_players SET game_presence_at = clock_timestamp() WHERE game_id = v_id AND user_id = p_user_id;
  -- A confirmed turn with no pending decision is waiting on the service, not on the player.
  IF (v_game->>'turnSubmitted')::boolean
    AND NOT (v_game ? 'orderReveal')
    AND v_game#>>'{snapshot,pendingEjectionOpportunity,playerId}' IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_game#>'{snapshot,playerBoards}') AS board
      WHERE jsonb_typeof(board->'reputationTokenArtworkIds') = 'object'
        AND board->'reputationTokenArtworkIds' <> '{}'::jsonb
    ) THEN
    UPDATE public.games SET turn_timeout_id = NULL, turn_timeout_votes = '{}'::jsonb, turn_timeout_replace = false
      WHERE id = v_id AND turn_timeout_id IS NOT NULL;
    RETURN v_game;
  END IF;
  v_timeout := public.game_turn_timeout(v_id, p_user_id, clock_timestamp(), p_timeout_id, p_decision);
  IF v_timeout IS NULL THEN
    IF p_decision = 'resume' OR EXISTS (
      SELECT 1 FROM public.games WHERE id = v_id AND game_cancellation_reason IS NOT NULL
    ) THEN RETURN public.access_game_snapshot(p_user_id, v_id); END IF;
    RETURN v_game;
  END IF;
  RETURN v_game || jsonb_build_object('turnTimeout', v_timeout);
END;
$$;
