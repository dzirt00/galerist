DO $$
DECLARE
  owner_id constant uuid := '11111111-1111-4111-8111-111111111111';
  member_id constant uuid := '22222222-2222-4222-8222-222222222222';
  outsider_id constant uuid := '33333333-3333-4333-8333-333333333333';
  expired_room uuid;
  started_room uuid;
  roster jsonb;
  snapshot jsonb;
BEGIN
  INSERT INTO auth.users (id) VALUES (owner_id), (member_id) ON CONFLICT DO NOTHING;
  INSERT INTO public.games (creator_id, seat_count, created_at)
  VALUES (owner_id, 3, statement_timestamp() - interval '1 hour') RETURNING id INTO expired_room;
  INSERT INTO public.game_players (game_id, user_id, is_ready)
  VALUES (expired_room, owner_id, true), (expired_room, member_id, true);
  DELETE FROM realtime.messages WHERE topic = 'lobby:' || expired_room::text;

  IF public.get_games(owner_id, expired_room) IS NOT NULL OR
     EXISTS (SELECT 1 FROM public.get_game_list() WHERE id = expired_room) THEN
    RAISE EXCEPTION 'Expired lobby visible before the job';
  END IF;
  BEGIN
    PERFORM public.get_game_players(expired_room, owner_id);
    RAISE EXCEPTION 'Expired roster loaded';
  EXCEPTION WHEN SQLSTATE 'P1011' THEN NULL;
  END;
  BEGIN
    PERFORM public.join_game(expired_room, outsider_id);
    RAISE EXCEPTION 'Expired lobby admitted a user';
  EXCEPTION WHEN SQLSTATE 'P1011' THEN NULL;
  END;
  BEGIN
    PERFORM public.prepare_game_start(expired_room, owner_id);
    RAISE EXCEPTION 'Expired lobby started';
  EXCEPTION WHEN SQLSTATE 'P1011' THEN NULL;
  END;
  BEGIN
    PERFORM public.change_settings_game(expired_room, owner_id, 4, 8);
    RAISE EXCEPTION 'Expired lobby settings changed';
  EXCEPTION WHEN SQLSTATE 'P1011' THEN NULL;
  END;
  IF public.expire_lobbies() <> 1 THEN RAISE EXCEPTION 'Expected one expired lobby'; END IF;
  IF public.expire_lobbies() <> 0 OR NOT EXISTS (
    SELECT 1 FROM public.games WHERE id = expired_room AND status = 'CLOSED' AND closed_reason = 'LOBBY_EXPIRED'
  ) THEN RAISE EXCEPTION 'Expiration retry or status incorrect'; END IF;
  IF (SELECT count(*) FROM realtime.messages WHERE topic = 'lobby:' || expired_room::text
    AND event = 'data is changed' AND payload = '{}'::jsonb AND private) <> 1 THEN
    RAISE EXCEPTION 'Expiration broadcast missing';
  END IF;

  INSERT INTO public.games (creator_id, seat_count) VALUES (owner_id, 4) RETURNING id INTO started_room;
  INSERT INTO public.game_players (game_id, user_id, is_ready)
    VALUES (started_room, owner_id, true), (started_room, member_id, false);
  BEGIN
    PERFORM public.prepare_game_start(started_room, owner_id);
    RAISE EXCEPTION 'Unready lobby started';
  EXCEPTION WHEN SQLSTATE 'P1014' THEN NULL;
  END;
  PERFORM public.ready_to_game(started_room, member_id, true);
  roster := public.prepare_game_start(started_room, owner_id)->'players';

  -- The owner leaves between preparation and commit. The previous owner must
  -- be rejected, and the new owner can start with one human and one bot.
  PERFORM public.leave_game(started_room, owner_id, gen_random_uuid());
  BEGIN
    PERFORM public.start_game(started_room, owner_id, roster, '{}'::jsonb);
    RAISE EXCEPTION 'Former owner started after role transfer';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM public.add_bot(started_room, member_id, gen_random_uuid());
  BEGIN
    PERFORM public.start_game(started_room, member_id, roster, '{}'::jsonb);
    RAISE EXCEPTION 'Stale roster accepted';
  EXCEPTION WHEN SQLSTATE 'P1015' THEN NULL;
  END;
  roster := public.prepare_game_start(started_room, member_id)->'players';
  DELETE FROM realtime.messages WHERE topic = 'lobby:' || started_room::text;
  -- Storage-only fixture. The HTTP tests below run the actual engine.
  snapshot := jsonb_build_object('id', started_room, 'phase', 'setup',
    'stateSchemaVersion', 19, 'config', jsonb_build_object('playerCount', 2));
  IF public.start_game(started_room, member_id, roster, snapshot) IS DISTINCT FROM snapshot THEN
    RAISE EXCEPTION 'Start returned a different snapshot';
  END IF;
  IF public.start_game(started_room, member_id, roster, '{}'::jsonb) IS DISTINCT FROM snapshot THEN
    RAISE EXCEPTION 'Start retry did not return the saved snapshot';
  END IF;
  IF (SELECT count(*) FROM realtime.messages WHERE topic = 'lobby:' || started_room::text
      AND event = 'data is changed' AND payload = '{}'::jsonb AND private) <> 1 THEN
    RAISE EXCEPTION 'First start should publish one private signal';
  END IF;
  IF (SELECT count(*) FROM public.game_snapshots WHERE game_id = started_room) <> 1 OR
     public.get_setup_snapshot(started_room, member_id) IS DISTINCT FROM snapshot OR
     public.get_setup_snapshot(started_room, owner_id) IS NOT NULL OR
     EXISTS (SELECT 1 FROM public.get_game_list() WHERE id = started_room) OR
     (public.join_game(started_room, outsider_id)->>'code') IS DISTINCT FROM 'LOBBY_NOT_OPEN' THEN
    RAISE EXCEPTION 'Start visibility or join protection incorrect';
  END IF;
  BEGIN
    PERFORM public.get_game_players(started_room, member_id);
    RAISE EXCEPTION 'Started game returned lobby roster';
  EXCEPTION WHEN SQLSTATE 'P1012' THEN NULL;
  END;
  UPDATE public.games SET created_at = clock_timestamp() - interval '2 hours' WHERE id = started_room;
  IF public.expire_lobbies() <> 0 OR NOT EXISTS
    (SELECT 1 FROM public.games WHERE id = started_room AND status = 'GAME_STARTED') THEN
    RAISE EXCEPTION 'Expiration closed a started game';
  END IF;
  IF has_table_privilege('authenticated', 'public.game_snapshots', 'SELECT') OR
     has_function_privilege('authenticated', 'public.get_setup_snapshot(uuid,uuid)', 'EXECUTE') OR
     has_function_privilege('authenticated', 'public.start_game(uuid,uuid,jsonb,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Client can read full state or start without Edge Function';
  END IF;
END;
$$;
