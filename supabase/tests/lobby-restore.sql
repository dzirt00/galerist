SET LOCAL ROLE service_role;

DO $$
DECLARE
  owner_id uuid := '11111111-1111-4111-8111-111111111111';
  member_id uuid := '22222222-2222-4222-8222-222222222222';
  other_owner_id uuid := '33333333-3333-4333-8333-333333333333';
  outsider_id uuid := '44444444-4444-4444-8444-444444444444';
  room_id uuid;
  other_room_id uuid;
  room jsonb;
BEGIN
  room_id := (public.create_game(owner_id, gen_random_uuid(), 3, 'fixture-hash', 7)->>'gameId')::uuid;
  other_room_id := (public.create_game(other_owner_id, gen_random_uuid(), 3, NULL, 5)->>'gameId')::uuid;
  PERFORM public.join_game(room_id, member_id, 'fixture-hash');
  room := public.get_games(owner_id);
  IF room IS DISTINCT FROM jsonb_build_object(
    'id', room_id, 'seat_count', 3, 'occupiedSeatCount', 2,
    'hasPassword', true, 'turnDurationMinutes', 7,
    'display_name', (SELECT display_name FROM public.profiles WHERE id = owner_id)
  ) OR public.get_games(member_id) IS DISTINCT FROM room THEN
    RAISE EXCEPTION 'Owner and member must restore the same safe lobby DTO';
  END IF;
  IF public.get_games(outsider_id, room_id) IS NOT NULL
    OR public.get_games(member_id, other_room_id) IS DISTINCT FROM room THEN
    RAISE EXCEPTION 'Hint must not authorize access without membership';
  END IF;

  -- Simulate memberships created before the single-lobby rule.
  INSERT INTO public.game_players(game_id, user_id) VALUES (other_room_id, member_id);
  IF public.get_games(member_id, room_id)->>'id' IS DISTINCT FROM room_id::text
    OR public.get_games(member_id, other_room_id)->>'id' IS DISTINCT FROM other_room_id::text THEN
    RAISE EXCEPTION 'A valid hint must select the lobby open in that tab';
  END IF;
  IF (SELECT count(*) FROM public.game_players WHERE user_id = member_id) <> 2 THEN
    RAISE EXCEPTION 'Restoration must not change seats';
  END IF;

  UPDATE public.games SET status = 'GAME_STARTED' WHERE id = other_room_id;
  IF public.get_games(member_id, other_room_id) IS DISTINCT FROM room THEN
    RAISE EXCEPTION 'Started game must be skipped even when hinted';
  END IF;

  PERFORM public.leave_game(room_id, owner_id, gen_random_uuid());
  IF public.get_games(owner_id) IS NOT NULL
    OR public.get_games(member_id)->>'display_name'
      IS DISTINCT FROM (SELECT display_name FROM public.profiles WHERE id = member_id) THEN
    RAISE EXCEPTION 'Restoration must reflect departure and ownership transfer';
  END IF;
  PERFORM public.leave_game(room_id, member_id, gen_random_uuid());
  IF public.get_games(member_id, room_id) IS NOT NULL THEN
    RAISE EXCEPTION 'A closed lobby must not restore';
  END IF;
END $$;

RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_games(uuid,uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.get_games(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Lobby restoration RPC must be server-only';
  END IF;
END $$;
