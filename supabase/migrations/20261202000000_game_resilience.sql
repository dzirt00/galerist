ALTER TABLE public.games ADD COLUMN last_game_request_at timestamptz;
ALTER TABLE public.games ADD COLUMN game_cancellation_reason text CHECK (
  game_cancellation_reason IS NULL OR (status = 'CLOSED' AND game_cancellation_reason IN ('GAME_INACTIVE', 'GAME_CANCELLED'))
);

-- Earlier snapshots have no request history. Start their inactivity interval at migration time.
UPDATE public.games SET last_game_request_at = statement_timestamp() WHERE status = 'GAME_STARTED';

CREATE FUNCTION public.cancel_game(p_game_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  UPDATE public.games SET status = 'CLOSED', game_cancellation_reason = p_reason,
    turn_started_at = NULL, turn_deadline_at = NULL, turn_clock_player_id = NULL
  WHERE id = p_game_id AND status = 'GAME_STARTED';
  IF FOUND THEN
    PERFORM realtime.send('{}'::jsonb, 'game version changed', 'game:' || p_game_id::text, true);
  END IF;
END;
$$;

-- Every caller holds the same games row lock as the snapshot writer.
CREATE FUNCTION public.check_game_inactivity(p_game_id uuid, p_now timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game public.games%ROWTYPE;
BEGIN
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF v_game.status = 'GAME_STARTED'
    AND v_game.last_game_request_at <= p_now - interval '24 hours'
    AND EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = p_game_id AND state->>'phase' <> 'finished') THEN
    PERFORM public.cancel_game(p_game_id, 'GAME_INACTIVE');
    RETURN 'GAME_INACTIVE';
  END IF;
  RETURN v_game.game_cancellation_reason;
END;
$$;

CREATE FUNCTION public.expire_inactive_games()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN SELECT g.id FROM public.games AS g
    JOIN public.game_snapshots AS s ON s.game_id = g.id
    WHERE g.status = 'GAME_STARTED' AND s.state->>'phase' <> 'finished'
      AND g.last_game_request_at <= clock_timestamp() - interval '24 hours'
    ORDER BY g.id FOR UPDATE OF g SKIP LOCKED
  LOOP
    PERFORM public.check_game_inactivity(v_id, clock_timestamp());
  END LOOP;
END;
$$;

CREATE FUNCTION public.set_initial_game_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'GAME_STARTED' AND OLD.status <> 'GAME_STARTED' THEN
    NEW.last_game_request_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER set_initial_game_activity BEFORE UPDATE OF status ON public.games
FOR EACH ROW EXECUTE FUNCTION public.set_initial_game_activity();
CREATE FUNCTION public.access_game_snapshot(p_user_id uuid, p_game_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_reason text;
BEGIN
  SELECT g.id INTO v_id FROM public.games AS g
    JOIN public.game_players AS gp ON gp.game_id = g.id AND gp.user_id = p_user_id
    JOIN public.game_snapshots AS s ON s.game_id = g.id
  WHERE g.id = p_game_id OR (p_game_id IS NULL AND g.status = 'GAME_STARTED' AND s.state->>'phase' <> 'finished')
  ORDER BY g.created_at DESC, g.id LIMIT 1 FOR UPDATE OF g;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_reason := public.check_game_inactivity(v_id, clock_timestamp());
  IF v_reason IN ('GAME_INACTIVE', 'GAME_CANCELLED') THEN
    RETURN jsonb_build_object('outcome', 'cancelled', 'code', v_reason, 'gameId', v_id);
  END IF;
  UPDATE public.games SET last_game_request_at = clock_timestamp() WHERE id = v_id AND status = 'GAME_STARTED';
  RETURN public.get_game_snapshot(p_user_id, v_id);
END;
$$;

ALTER FUNCTION public.submit_game_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb) RENAME TO save_game_action;

REVOKE EXECUTE ON FUNCTION public.cancel_game(uuid, text), public.check_game_inactivity(uuid, timestamptz),
  public.expire_inactive_games(), public.set_initial_game_activity(), public.access_game_snapshot(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_game(uuid, text), public.check_game_inactivity(uuid, timestamptz),
  public.expire_inactive_games(), public.set_initial_game_activity(), public.access_game_snapshot(uuid, uuid) TO service_role;

DO $$
BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.schedule('expire-inactive-games', '* * * * *', 'SELECT public.expire_inactive_games()');
  END IF;
END;
$$;


ALTER TABLE public.game_players ADD COLUMN game_presence_at timestamptz;
ALTER TABLE public.game_players ADD COLUMN replaced_user_id uuid CHECK (replaced_user_id IS NULL OR is_bot);
ALTER TABLE public.games ADD COLUMN turn_timeout_id uuid;
ALTER TABLE public.games ADD COLUMN turn_timeout_votes jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.games ADD COLUMN turn_timeout_replace boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.game_turn_timeout(
  p_game_id uuid, p_user_id uuid, p_now timestamptz,
  p_timeout_id uuid DEFAULT NULL, p_decision text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game public.games%ROWTYPE;
  v_humans integer;
  v_eligible uuid[];
  v_cancel integer;
  v_replace integer;
  v_can_vote boolean;
  v_vote text;
BEGIN
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF v_game.status IS DISTINCT FROM 'GAME_STARTED' OR v_game.turn_deadline_at IS NULL
    OR v_game.turn_deadline_at > p_now OR NOT EXISTS (
      SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND user_id = v_game.turn_clock_player_id
    ) THEN RETURN NULL; END IF;
  IF v_game.turn_timeout_id IS NULL THEN
    UPDATE public.games SET turn_timeout_id = gen_random_uuid() WHERE id = p_game_id RETURNING * INTO v_game;
    PERFORM realtime.send('{}'::jsonb, 'game version changed', 'game:' || p_game_id::text, true);
  END IF;

  SELECT count(*)::integer, array_agg(user_id) FILTER (
    WHERE user_id <> v_game.turn_clock_player_id AND
      COALESCE(game_presence_at, v_game.last_game_request_at) > p_now - interval '75 seconds'
  ) INTO v_humans, v_eligible FROM public.game_players
    WHERE game_id = p_game_id AND user_id IS NOT NULL;

  IF v_humans = 1 THEN
    IF p_timeout_id = v_game.turn_timeout_id AND p_decision = 'resume' AND p_user_id = v_game.turn_clock_player_id THEN
      UPDATE public.games SET turn_timeout_id = NULL, turn_started_at = p_now,
        turn_deadline_at = p_now + make_interval(mins => turn_duration_minutes)
      WHERE id = p_game_id;
      PERFORM realtime.send('{}'::jsonb, 'game version changed', 'game:' || p_game_id::text, true);
      RETURN NULL;
    END IF;
    RETURN jsonb_build_object('id', v_game.turn_timeout_id, 'playerId', v_game.turn_clock_player_id, 'mode', 'resume',
      'canVote', false, 'eligibleCount', 0, 'cancelVotes', 0, 'replaceVotes', 0, 'vote', NULL);
  END IF;

  v_can_vote := COALESCE(p_user_id = ANY(v_eligible), false);
  IF NOT v_game.turn_timeout_replace AND v_can_vote AND p_timeout_id = v_game.turn_timeout_id
    AND p_decision IN ('cancel', 'replace') AND NOT v_game.turn_timeout_votes ? p_user_id::text THEN
    UPDATE public.games SET turn_timeout_votes = turn_timeout_votes || jsonb_build_object(p_user_id, p_decision)
      WHERE id = p_game_id RETURNING * INTO v_game;
    PERFORM realtime.send('{}'::jsonb, 'game version changed', 'game:' || p_game_id::text, true);
  END IF;

  SELECT count(*) FILTER (WHERE v_game.turn_timeout_votes->>id::text = 'cancel'),
    count(*) FILTER (WHERE v_game.turn_timeout_votes->>id::text = 'replace')
    INTO v_cancel, v_replace FROM unnest(v_eligible) AS id;
  IF NOT v_game.turn_timeout_replace AND v_cancel * 2 > COALESCE(cardinality(v_eligible), 0) THEN
    PERFORM public.cancel_game(p_game_id, 'GAME_CANCELLED');
    RETURN NULL;
  END IF;
  IF NOT v_game.turn_timeout_replace AND v_replace * 2 > COALESCE(cardinality(v_eligible), 0) THEN
    UPDATE public.games SET turn_timeout_replace = true WHERE id = p_game_id RETURNING * INTO v_game;
  END IF;
  v_vote := v_game.turn_timeout_votes->>p_user_id::text;
  RETURN jsonb_build_object('id', v_game.turn_timeout_id, 'playerId', v_game.turn_clock_player_id, 'mode',
    CASE WHEN v_game.turn_timeout_replace THEN 'replacing' ELSE 'vote' END,
    'canVote', v_can_vote AND v_vote IS NULL AND NOT v_game.turn_timeout_replace,
    'eligibleCount', COALESCE(cardinality(v_eligible), 0), 'cancelVotes', v_cancel, 'replaceVotes', v_replace, 'vote', v_vote);
END;
$$;

-- The timeout keeps the player ID used by the engine even when the Auth user is removed from the seat.
CREATE FUNCTION public.replace_timed_out_player(p_game_id uuid, p_timeout_id uuid, p_state_version integer, p_snapshot jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game public.games%ROWTYPE;
  v_creator uuid;
  v_version integer := p_state_version + 1;
BEGIN
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF v_game.status IS DISTINCT FROM 'GAME_STARTED' OR NOT v_game.turn_timeout_replace
    OR v_game.turn_timeout_id IS DISTINCT FROM p_timeout_id
    OR public.check_game_inactivity(p_game_id, clock_timestamp()) IS NOT NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = p_game_id AND state_version = p_state_version)
    OR p_snapshot->>'id' IS DISTINCT FROM p_game_id::text THEN RETURN false; END IF;
  UPDATE public.game_players SET replaced_user_id = user_id, user_id = NULL, is_bot = true
    WHERE game_id = p_game_id AND user_id = v_game.turn_clock_player_id;
  IF NOT FOUND THEN RETURN false; END IF;
  v_creator := v_game.creator_id;
  IF v_creator = v_game.turn_clock_player_id THEN
    SELECT user_id INTO STRICT v_creator FROM public.game_players
      WHERE game_id = p_game_id AND user_id IS NOT NULL ORDER BY seat_id LIMIT 1;
  END IF;
  UPDATE public.games SET creator_id = v_creator, turn_timeout_id = NULL,
    turn_timeout_votes = '{}'::jsonb, turn_timeout_replace = false WHERE id = p_game_id;
  INSERT INTO public.game_actions (game_id, client_turn_id, user_id, state_version, actions, events, result_state, turn_clock)
  VALUES (p_game_id, p_timeout_id, v_game.turn_clock_player_id, v_version, '[{"type":"replacePlayerWithBot"}]', '[]', p_snapshot,
    public.game_turn_clock(v_game.turn_clock_player_id, v_game.turn_deadline_at));
  UPDATE public.game_snapshots SET state = p_snapshot, state_version = v_version WHERE game_id = p_game_id;
  PERFORM realtime.send(jsonb_build_object('stateVersion', v_version),
    'game version changed', 'game:' || p_game_id::text, true);
  RETURN true;
END;
$$;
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
  JOIN public.game_players AS gp ON gp.game_id = g.id AND (gp.user_id = p_user_id OR (gp.is_bot AND COALESCE(gp.replaced_user_id, gp.seat_id) = p_user_id AND p_game_id IS NOT NULL))
  LEFT JOIN LATERAL (
    SELECT actions FROM public.game_actions WHERE game_id = s.game_id
      AND state_version <= s.state_version AND actions#>>'{0,type}' <> 'replacePlayerWithBot'
    ORDER BY state_version DESC LIMIT 1
  ) AS last_action ON true
  WHERE g.status = 'GAME_STARTED'
    AND (g.id = p_game_id OR (p_game_id IS NULL AND s.state->>'phase' <> 'finished'))
  ORDER BY g.created_at DESC, g.id
  LIMIT 1;
$$;

CREATE FUNCTION public.game_timeout_request(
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

CREATE FUNCTION public.submit_game_action(
  p_game_id uuid, p_user_id uuid, p_client_turn_id uuid, p_state_version integer,
  p_actions jsonb, p_snapshot jsonb DEFAULT NULL, p_events jsonb DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_current jsonb;
  v_result jsonb;
BEGIN
  PERFORM 1 FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND user_id = p_user_id) THEN
    v_current := public.game_timeout_request(p_user_id, p_game_id);
    IF v_current->>'outcome' = 'cancelled' THEN RETURN v_current; END IF;
    IF v_current ? 'turnTimeout' THEN
      -- A lost response can still be replayed. A new transition cannot pass the deadline.
      IF EXISTS (SELECT 1 FROM public.game_actions WHERE game_id = p_game_id AND client_turn_id = p_client_turn_id) THEN
        RETURN public.save_game_action(p_game_id, p_user_id, p_client_turn_id, p_state_version, p_actions, p_snapshot, p_events);
      END IF;
      RETURN v_current || jsonb_build_object('outcome', 'turn_timeout');
    END IF;
  ELSE
    RETURN COALESCE(public.game_timeout_request(p_user_id, p_game_id), jsonb_build_object('outcome', 'unavailable'));
  END IF;
  RETURN public.save_game_action(p_game_id, p_user_id, p_client_turn_id, p_state_version, p_actions, p_snapshot, p_events);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.game_turn_timeout(uuid, uuid, timestamptz, uuid, text),
  public.game_timeout_request(uuid, uuid, uuid, text), public.replace_timed_out_player(uuid, uuid, integer, jsonb),
  public.submit_game_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.game_turn_timeout(uuid, uuid, timestamptz, uuid, text),
  public.game_timeout_request(uuid, uuid, uuid, text), public.replace_timed_out_player(uuid, uuid, integer, jsonb),
  public.submit_game_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb)
  TO service_role;


CREATE FUNCTION public.submit_bot_action(
  p_game_id uuid, p_user_id uuid, p_client_turn_id uuid, p_state_version integer,
  p_actions jsonb, p_snapshot jsonb, p_events jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.games AS g WHERE g.id = p_game_id
    AND g.status = 'GAME_STARTED' AND g.turn_timeout_id IS NULL)
    OR public.check_game_inactivity(p_game_id, clock_timestamp()) IS NOT NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND (
        (is_bot AND COALESCE(replaced_user_id, seat_id) = p_user_id)
        OR (user_id = p_user_id AND p_actions = '[{"type":"advanceFinalScoring"}]'::jsonb)
      )
    ) THEN RETURN jsonb_build_object('outcome', 'unavailable'); END IF;
  RETURN public.save_game_action(p_game_id, p_user_id, p_client_turn_id, p_state_version, p_actions, p_snapshot, p_events);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.submit_bot_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_bot_action(uuid, uuid, uuid, integer, jsonb, jsonb, jsonb) TO service_role;
