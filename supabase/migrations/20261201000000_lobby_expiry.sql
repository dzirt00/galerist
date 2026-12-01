-- Older lobbies have no recorded creation time. Start their one-hour window at migration.
ALTER TABLE public.games ADD COLUMN created_at timestamptz NOT NULL DEFAULT statement_timestamp();
ALTER TABLE public.games ALTER COLUMN created_at SET DEFAULT clock_timestamp();

ALTER TABLE public.games ADD COLUMN closed_reason text
  CHECK (closed_reason IS NULL OR (closed_reason = 'LOBBY_EXPIRED' AND status = 'CLOSED'));

CREATE INDEX open_lobbies_created_at ON public.games (created_at) WHERE status = 'OPEN_LOBBY';

CREATE FUNCTION public.assert_lobby_not_expired(p_game public.games)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF p_game.closed_reason = 'LOBBY_EXPIRED' OR
     (p_game.status = 'OPEN_LOBBY' AND p_game.created_at <= clock_timestamp() - interval '1 hour') THEN
    RAISE EXCEPTION 'Lobby expired' USING ERRCODE = 'P1011';
  END IF;
END;
$$;

CREATE FUNCTION public.assert_lobby_open(p_game public.games)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  PERFORM public.assert_lobby_not_expired(p_game);
  IF p_game.status <> 'OPEN_LOBBY' THEN
    RAISE EXCEPTION 'Lobby not open' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE FUNCTION public.expire_lobbies()
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_game_id uuid;
  v_closed integer := 0;
BEGIN
  FOR v_game_id IN
    WITH expired AS (
      SELECT id FROM public.games
      WHERE status = 'OPEN_LOBBY' AND created_at <= statement_timestamp() - interval '1 hour'
      ORDER BY created_at, id
      FOR UPDATE SKIP LOCKED
    )
    UPDATE public.games AS g SET status = 'CLOSED', closed_reason = 'LOBBY_EXPIRED'
    FROM expired WHERE g.id = expired.id AND g.status = 'OPEN_LOBBY'
    RETURNING g.id
  LOOP
    PERFORM realtime.send('{}'::jsonb, 'data is changed', 'lobby:' || v_game_id::text, true);
    v_closed := v_closed + 1;
  END LOOP;
  RETURN v_closed;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.assert_lobby_not_expired(public.games),
  public.assert_lobby_open(public.games), public.expire_lobbies() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_lobby_not_expired(public.games),
  public.assert_lobby_open(public.games), public.expire_lobbies() TO service_role;

-- Supabase uses pg_cron. The plain PostgreSQL fixture invokes the same job directly.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule('galerist-expire-lobbies', '* * * * *', 'SELECT public.expire_lobbies()');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_game_list()
  RETURNS TABLE
          (
            id                    uuid,
            seat_count            integer,
            "occupiedSeatCount"   bigint,
            "hasPassword"         boolean,
            "turnDurationMinutes" integer,
            display_name          text
          )
  LANGUAGE sql
  STABLE SECURITY INVOKER SET search_path = ''
AS
$$
SELECT g.id,
       g.seat_count,
       (SELECT count(*) FROM public.game_players gp WHERE gp.game_id = g.id),
       EXISTS (SELECT 1 FROM public.game_passwords pw WHERE pw.game_id = g.id),
       g.turn_duration_minutes,
       (SELECT display_name FROM public.profiles WHERE g.creator_id = public.profiles.id)
FROM public.games g
WHERE g.status = 'OPEN_LOBBY'
  AND g.created_at > statement_timestamp() - interval '1 hour'
ORDER BY g.id;
$$;

CREATE OR REPLACE FUNCTION public.get_games(p_user_id uuid, p_game_id uuid DEFAULT NULL)
  RETURNS jsonb
  LANGUAGE sql
  STABLE
  SECURITY INVOKER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', g.id,
    'seat_count', g.seat_count,
    'occupiedSeatCount', (SELECT count(*) FROM public.game_players WHERE game_id = g.id),
    'hasPassword', EXISTS (SELECT 1 FROM public.game_passwords WHERE game_id = g.id),
    'turnDurationMinutes', g.turn_duration_minutes,
    'display_name', owner.display_name
  )
  FROM public.game_players AS gp
  JOIN public.games AS g ON g.id = gp.game_id
  JOIN public.profiles AS owner ON owner.id = g.creator_id
  WHERE gp.user_id = p_user_id
    AND g.status = 'OPEN_LOBBY'
    AND g.created_at > statement_timestamp() - interval '1 hour'
  ORDER BY (g.id = p_game_id) DESC NULLS LAST, (g.creator_id = p_user_id) DESC, g.id
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_own_lobby(p_game_id uuid, p_user_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game         public.games%ROWTYPE;
  v_display_name text;
BEGIN
  IF p_game_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'Room and user IDs are required' USING ERRCODE = '22023';
  END IF;
  -- Same lock order as create/join: user, then room.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND OR v_game.creator_id <> p_user_id OR v_game.status <> 'OPEN_LOBBY' THEN
    RAISE EXCEPTION 'Open owned lobby not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.game_players WHERE game_id = p_game_id AND user_id = p_user_id) THEN
    RAISE EXCEPTION 'Owner membership not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.assert_lobby_open(v_game);
  SELECT profiles.display_name
  INTO v_display_name
  FROM public.profiles
  WHERE p_user_id = id;
  RETURN jsonb_build_object(
    'id', v_game.id,
    'seat_count', v_game.seat_count,
    'occupiedSeatCount', (SELECT count(*) FROM public.game_players WHERE game_id = p_game_id),
    'hasPassword', EXISTS (SELECT 1 FROM public.game_passwords WHERE game_id = p_game_id),
    'turnDurationMinutes', v_game.turn_duration_minutes, 'display_name', v_display_name
         );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_game_players(p_game_id uuid, p_user_id uuid)
  RETURNS TABLE
          (
            user_id               uuid,
            is_ready              boolean,
            seat_count            integer,
            turn_duration_minutes integer,
            display_name          text,
            is_bot                boolean,
            seat_id               uuid,
            creator_id            uuid
          )
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game     public.games%ROWTYPE;
  v_is_ready public.game_players%ROWTYPE;
BEGIN
  IF p_game_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты и пользователя обязательны' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_is_ready FROM public.game_players AS gp WHERE gp.game_id = p_game_id AND gp.user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  IF v_game.status = 'GAME_STARTED' THEN
    RAISE EXCEPTION 'Game started' USING ERRCODE = 'P1012';
  END IF;
  PERFORM public.assert_lobby_open(v_game);
  RETURN QUERY
    SELECT gp.user_id,
           gp.is_ready,
           v_game.seat_count,
           v_game.turn_duration_minutes,
           p.display_name,
           gp.is_bot,
           gp.seat_id,
           v_game.creator_id
    FROM public.game_players AS gp
           LEFT JOIN public.profiles AS p
                     ON gp.user_id = p.id
    WHERE (gp.game_id = p_game_id)
    ORDER BY gp.user_id, gp.seat_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ready_to_game(p_game_id uuid, p_user_id uuid, p_is_ready boolean)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game public.games%ROWTYPE;
  v_is_ready public.game_players%ROWTYPE;
BEGIN
  IF p_game_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты и пользователя обязательны' USING ERRCODE = '22023';
  END IF;
  IF p_is_ready IS NULL THEN
    RAISE EXCEPTION 'флаг готовности не может быть null' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_is_ready FROM public.game_players WHERE game_id = p_game_id AND p_user_id = user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.assert_lobby_open(v_game);
  IF v_is_ready.is_ready = p_is_ready THEN
    RETURN jsonb_build_object('isReady', p_is_ready);
  END IF;
  UPDATE public.game_players
  SET is_ready = p_is_ready
  WHERE game_id = p_game_id
    AND p_user_id = user_id;

  RETURN jsonb_build_object('isReady', p_is_ready);
END;
$$;

CREATE OR REPLACE FUNCTION public.change_settings_game(p_game_id uuid, p_user_id uuid, p_seat_count integer,
                                            p_turn_duration_minutes integer)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game                public.games%ROWTYPE;
  v_occupied_seat_count bigint;
BEGIN
  IF p_turn_duration_minutes IS NULL OR p_turn_duration_minutes NOT BETWEEN 1 AND 10 OR p_game_id IS NULL OR
     p_user_id IS NULL OR p_seat_count IS NULL OR (p_seat_count != 3 AND p_seat_count != 2 AND p_seat_count != 4) THEN
    RAISE EXCEPTION 'данные некорректны' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  IF v_game.creator_id != p_user_id THEN
    RAISE EXCEPTION 'данные некорректны' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.assert_lobby_open(v_game);
  IF p_seat_count = v_game.seat_count AND p_turn_duration_minutes = v_game.turn_duration_minutes THEN
    RETURN jsonb_build_object('seat_count', p_seat_count, 'turn_duration_minutes', p_turn_duration_minutes);
  END IF;
  SELECT count(*) INTO v_occupied_seat_count FROM public.game_players WHERE game_id = p_game_id;
  IF p_seat_count < v_occupied_seat_count THEN
    RAISE EXCEPTION 'данные некорректны' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.games
  SET seat_count            = p_seat_count,
      turn_duration_minutes = p_turn_duration_minutes
  WHERE id = p_game_id;
  RETURN jsonb_build_object('seat_count', p_seat_count, 'turn_duration_minutes', p_turn_duration_minutes);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_bot(p_game_id uuid, p_user_id uuid, p_request_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game                public.games%ROWTYPE;
  v_occupied_seat_count bigint;
  v_seat_id             uuid;
  v_result              jsonb;
BEGIN
  IF p_user_id IS NULL OR p_game_id IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты, пользователя и запроса обязательны' USING ERRCODE = '22023';
  END IF;
  -- join_game and change_settings_game acquire this same room lock.
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  -- Re-check current rights even when replaying an old request.
  IF v_game.creator_id != p_user_id OR NOT EXISTS (SELECT 1
                                                   FROM public.game_players
                                                   WHERE game_id = p_game_id
                                                     AND user_id = p_user_id
                                                     AND NOT is_bot) THEN
    RAISE EXCEPTION 'Добавлять ботов может только создатель — участник комнаты' USING ERRCODE = '42501';
  END IF;

  SELECT result
  INTO v_result
  FROM public.bot_addition_requests
  WHERE user_id = p_user_id
    AND game_id = p_game_id
    AND request_id = p_request_id;
  IF FOUND THEN
    RETURN v_result;
  END IF;

  PERFORM public.assert_lobby_not_expired(v_game);
  IF v_game.status != 'OPEN_LOBBY' THEN
    RETURN jsonb_build_object('code', 'LOBBY_NOT_OPEN', 'gameId', v_game.id);
  END IF;
  SELECT count(*) INTO v_occupied_seat_count FROM public.game_players WHERE game_id = p_game_id;
  IF v_occupied_seat_count >= v_game.seat_count THEN
    RAISE EXCEPTION 'Свободных мест нет' USING ERRCODE = 'P1002';
  END IF;
  INSERT INTO public.game_players(game_id, is_bot, is_ready)
  VALUES (p_game_id, true, true)
  RETURNING seat_id INTO v_seat_id;
  v_result := jsonb_build_object('gameId', p_game_id, 'seat_id', v_seat_id);
  INSERT INTO public.bot_addition_requests(user_id, game_id, request_id, result)
  VALUES (p_user_id, p_game_id, p_request_id, v_result);
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_player(p_user_id uuid, p_game_id uuid, p_request_id uuid, p_seat_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game                    public.games%ROWTYPE;
  v_player                  public.game_players%ROWTYPE;
  v_player_removal_requests public.player_removal_requests%ROWTYPE;
  v_result                  jsonb;
BEGIN
  IF p_user_id IS NULL OR p_game_id IS NULL OR p_request_id IS NULL OR p_seat_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты, пользователя и запроса обязательны' USING ERRCODE = '22023';
  END IF;
  -- join_game and change_settings_game acquire this same room lock.
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  IF v_game.creator_id != p_user_id THEN
    RAISE EXCEPTION 'Только создатель может удалить бота' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_player_removal_requests
  FROM public.player_removal_requests
  WHERE user_id = p_user_id
    AND game_id = p_game_id
    AND request_id = p_request_id;
  IF FOUND THEN
    IF v_player_removal_requests.seat_id = p_seat_id THEN
      return v_player_removal_requests.result;
    ELSE
      RAISE EXCEPTION 'нет такого игрока в комнате' USING ERRCODE = 'P1002';
    end if;
  END IF;
  PERFORM public.assert_lobby_not_expired(v_game);
  IF v_game.status != 'OPEN_LOBBY' THEN
    RETURN jsonb_build_object('code', 'LOBBY_NOT_OPEN', 'gameId', v_game.id);
  end if;
  SELECT *
  INTO v_player
  FROM public.game_players
  WHERE p_game_id = game_id
    AND p_seat_id = seat_id
    AND ((is_bot = true AND user_id IS NULL) OR
         (is_bot = false AND user_id IS NOT NULL AND game_players.user_id != v_game.creator_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'нет такого игрока в комнате' USING ERRCODE = 'P1002';
  END IF;

  DELETE
  FROM public.game_players
  WHERE p_game_id = game_id
    AND p_seat_id = seat_id
    AND ((is_bot = true AND user_id IS NULL) OR
         (is_bot = false AND user_id IS NOT NULL AND game_players.user_id != v_game.creator_id));
  v_result := jsonb_build_object('gameId', p_game_id);
  INSERT INTO public.player_removal_requests(user_id, game_id, request_id, seat_id, result)
  VALUES (p_user_id, p_game_id, p_request_id, p_seat_id, v_result);
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_game(p_game_id uuid, p_user_id uuid, p_request_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER SET search_path = ''
AS
$$
DECLARE
  v_game        public.games%ROWTYPE;
  v_player      public.game_players%ROWTYPE;
  v_result      jsonb;
  v_new_creator public.game_players%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_game_id IS NULL OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'ID комнаты, пользователя и запроса обязательны' USING ERRCODE = '22023';
  END IF;
  -- join_game and change_settings_game acquire this same room lock.
  SELECT * INTO v_game FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Комната не найдена' USING ERRCODE = 'P0002';
  END IF;
  SELECT result
  INTO v_result
  FROM public.leave_game_requests
  WHERE user_id = p_user_id
    AND game_id = p_game_id
    AND request_id = p_request_id;
  IF FOUND THEN
    RETURN v_result;
  END IF;
  PERFORM public.assert_lobby_not_expired(v_game);
  IF v_game.status != 'OPEN_LOBBY' THEN
    RETURN jsonb_build_object('code', 'LOBBY_NOT_OPEN', 'gameId', v_game.id);
  end if;
  SELECT *
  INTO v_player
  FROM public.game_players
  WHERE p_game_id = game_id
    AND p_user_id = user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Юзера нет в комнате' USING ERRCODE = 'P1002';
  END IF;
  IF v_game.creator_id = p_user_id THEN
    SELECT *
    INTO v_new_creator
    FROM public.game_players
    WHERE is_bot = false
      AND p_user_id != user_id
      AND user_id IS NOT NULL
      AND p_game_id = game_id
    ORDER BY user_id
    LIMIT 1;
    IF NOT FOUND THEN
      UPDATE public.games
      SET status = 'CLOSED'
      WHERE id = p_game_id;
    ELSE
      update public.games
      set creator_id = v_new_creator.user_id
      where p_game_id = id;
    END IF;
    DELETE FROM public.game_players WHERE p_game_id = game_id AND p_user_id = user_id;
    v_result := jsonb_build_object('gameId', p_game_id);
    INSERT INTO public.leave_game_requests(user_id, game_id, request_id, result)
    VALUES (p_user_id, p_game_id, p_request_id, v_result);
    RETURN v_result;
  END IF;

  DELETE FROM public.game_players WHERE p_game_id = game_id AND p_user_id = user_id;
  v_result := jsonb_build_object('gameId', p_game_id);
  INSERT INTO public.leave_game_requests(user_id, game_id, request_id, result)
  VALUES (p_user_id, p_game_id, p_request_id, v_result);
  RETURN v_result;
END;
$$;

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
  WHERE gp.user_id = p_creator_id AND g.status IN ('OPEN_LOBBY', 'GAME_STARTED')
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
  WHERE gp.user_id = p_user_id AND g.status IN ('OPEN_LOBBY', 'GAME_STARTED') AND g.id <> p_game_id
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
