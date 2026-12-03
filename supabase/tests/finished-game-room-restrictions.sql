DO $$ DECLARE
  owner_id uuid := '11111111-1111-4111-8111-111111111111';
  member_id uuid := '22222222-2222-4222-8222-222222222222';
  other_id uuid := '33333333-3333-4333-8333-333333333333';
  request_id uuid := gen_random_uuid();
  finished_game_id uuid;
  join_room_id uuid;
  conflict jsonb;
  result jsonb;
BEGIN
  SET LOCAL ROLE service_role;
  result := public.create_game(owner_id, request_id, 3, NULL, 3);
  finished_game_id := (result->>'gameId')::uuid;
  PERFORM public.join_game(finished_game_id, member_id);
  result := public.create_game(other_id, gen_random_uuid(), 3, NULL, 3);
  join_room_id := (result->>'gameId')::uuid;
  UPDATE public.games SET status = 'GAME_STARTED' WHERE id = finished_game_id;
  INSERT INTO public.game_snapshots (game_id, state)
    VALUES (finished_game_id, '{"phase":"final_scoring"}');

  conflict := jsonb_build_object('code', 'GAME_IN_PROGRESS', 'gameId', finished_game_id);
  IF public.create_game(owner_id, gen_random_uuid(), 3, NULL, 3) IS DISTINCT FROM conflict
    OR public.join_game(join_room_id, member_id) IS DISTINCT FROM conflict THEN
    RAISE EXCEPTION 'Final scoring must still block creating and joining lobbies';
  END IF;

  UPDATE public.game_snapshots SET state = '{"phase":"finished"}' WHERE game_id = finished_game_id;
  result := public.create_game(owner_id, gen_random_uuid(), 3, NULL, 3);
  IF result->>'code' IS DISTINCT FROM 'SUCCESS' OR result->>'gameId' = finished_game_id::text THEN
    RAISE EXCEPTION 'Finished game must allow creating a new room';
  END IF;
  IF public.join_game(join_room_id, member_id)->>'id' IS DISTINCT FROM join_room_id::text THEN
    RAISE EXCEPTION 'Finished game must allow joining another room';
  END IF;
  IF public.get_game_snapshot(owner_id, finished_game_id)#>>'{snapshot,phase}' IS DISTINCT FROM 'finished'
    OR public.get_game_snapshot(member_id, finished_game_id)#>>'{snapshot,phase}' IS DISTINCT FROM 'finished'
    OR public.get_game_snapshot(owner_id, NULL) IS NOT NULL
    OR public.create_game(owner_id, request_id, 3, NULL, 3)->>'gameId' IS DISTINCT FROM finished_game_id::text THEN
    RAISE EXCEPTION 'Finished snapshot, participant access and create request replay must be preserved';
  END IF;
END; $$;
