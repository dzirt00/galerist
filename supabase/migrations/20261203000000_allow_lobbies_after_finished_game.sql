-- Keep finished game snapshots and memberships available for explicit reads.
-- Only a confirmed finished snapshot releases the started-game membership restriction.

CREATE OR REPLACE FUNCTION public.create_game(
  p_creator_id uuid,
  p_request_id uuid,
  p_seat_count integer,
  p_password_hash text,
  p_turn_duration_minutes integer
)
  returns jsonb
  language plpgsql
  security invoker set search_path = ''
as
$$
DECLARE
  v_game_id          uuid;
  v_existing_game_id uuid;
  v_conflict_code text;
begin

  IF p_creator_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'Creator ID and request ID are required'; END IF;
  IF NOT (p_turn_duration_minutes BETWEEN 1 AND 10) THEN
    RAISE EXCEPTION 'invalid turn_duration_minutes';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    (p_creator_id::text)::text, 0));
  SELECT game_id
  INTO v_game_id
  FROM public.game_creation_requests
  WHERE user_id = p_creator_id
    AND request_id = p_request_id;
  IF v_game_id IS NOT NULL THEN RETURN jsonb_build_object('code', 'SUCCESS', 'gameId', v_game_id); END IF;
  SELECT g.id, CASE WHEN g.status = 'GAME_STARTED' THEN 'GAME_IN_PROGRESS'
                    WHEN g.creator_id = p_creator_id THEN 'OWN_LOBBY_EXISTS'
                    ELSE 'LOBBY_MEMBERSHIP_EXISTS' END
  INTO v_existing_game_id, v_conflict_code
  FROM public.game_players AS gp
  JOIN public.games AS g ON g.id = gp.game_id
  LEFT JOIN public.game_snapshots AS s ON s.game_id = g.id
  WHERE gp.user_id = p_creator_id
    AND (g.status = 'OPEN_LOBBY'
      OR (g.status = 'GAME_STARTED' AND s.state->>'phase' IS DISTINCT FROM 'finished'))
  ORDER BY (g.status = 'GAME_STARTED') DESC, (g.creator_id = p_creator_id) DESC, g.id
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('code', v_conflict_code, 'gameId', v_existing_game_id);
  END IF;

  INSERT INTO public.games (creator_id, seat_count, turn_duration_minutes)
  VALUES (p_creator_id, p_seat_count, p_turn_duration_minutes)
  RETURNING id INTO v_game_id;
  INSERT INTO public.game_players (game_id, user_id)
  VALUES (v_game_id, p_creator_id);
  IF p_password_hash IS NOT NULL THEN
    INSERT INTO public.game_passwords(game_id, password_hash) VALUES (v_game_id, p_password_hash);
  END IF;
  INSERT INTO public.game_creation_requests(user_id, request_id, game_id)
  VALUES (p_creator_id, p_request_id, v_game_id);
  RETURN jsonb_build_object('code', 'SUCCESS', 'gameId', v_game_id);
end;
$$;

CREATE OR REPLACE FUNCTION public.join_game(p_game_id uuid, p_user_id uuid, p_verified_password_hash text DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game                public.games%ROWTYPE;
  v_password_hash       text;
  v_occupied_seat_count bigint;
  v_existing_game_id    uuid;
  v_conflict_code text;
  v_display_name        text;
BEGIN
  IF p_game_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты и пользователя обязательны' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    (p_user_id::text)::text, 0));
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.assert_lobby_not_expired(v_game);
  IF v_game.status != 'OPEN_LOBBY' THEN
    RETURN jsonb_build_object('code', 'LOBBY_NOT_OPEN', 'gameId', v_game.id);
  END IF;
  SELECT g.id, CASE WHEN g.status = 'GAME_STARTED' THEN 'GAME_IN_PROGRESS'
                    WHEN g.creator_id = p_user_id THEN 'OWN_LOBBY_EXISTS'
                    ELSE 'LOBBY_MEMBERSHIP_EXISTS' END
  INTO v_existing_game_id, v_conflict_code
  FROM public.game_players AS gp
  JOIN public.games AS g ON g.id = gp.game_id
  LEFT JOIN public.game_snapshots AS s ON s.game_id = g.id
  WHERE gp.user_id = p_user_id AND g.id <> p_game_id
    AND (g.status = 'OPEN_LOBBY'
      OR (g.status = 'GAME_STARTED' AND s.state->>'phase' IS DISTINCT FROM 'finished'))
  ORDER BY (g.status = 'GAME_STARTED') DESC, (g.creator_id = p_user_id) DESC, g.id
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('code', v_conflict_code, 'gameId', v_existing_game_id);
  END IF;

  SELECT password_hash INTO v_password_hash FROM public.game_passwords WHERE game_id = p_game_id;
  -- Lock before membership/capacity checks; membership makes retries idempotent.
  IF NOT EXISTS (SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND user_id = p_user_id) THEN
    IF v_password_hash IS NOT NULL AND p_verified_password_hash IS DISTINCT FROM v_password_hash THEN
      RAISE EXCEPTION 'Неверный пароль' USING ERRCODE = 'P1001';
    END IF;
    SELECT count(*) INTO v_occupied_seat_count FROM public.game_players WHERE game_id = p_game_id;
    IF v_occupied_seat_count >= v_game.seat_count THEN
      RAISE EXCEPTION 'Свободных мест нет' USING ERRCODE = 'P1002';
    END IF;
    INSERT INTO public.game_players(game_id, user_id) VALUES (p_game_id, p_user_id);
  END IF;
  SELECT count(*) INTO v_occupied_seat_count FROM public.game_players WHERE game_id = p_game_id;
  SELECT profiles.display_name
  INTO v_display_name
  FROM public.profiles
  WHERE v_game.creator_id = id;

  RETURN jsonb_build_object('id', v_game.id, 'seat_count', v_game.seat_count,
                            'occupiedSeatCount', v_occupied_seat_count, 'hasPassword', v_password_hash IS NOT NULL,
                            'turnDurationMinutes', v_game.turn_duration_minutes, 'display_name', v_display_name);
END;
$$;
