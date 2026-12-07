import assert from 'node:assert/strict'

export async function testGameActionsConcurrency({execute, concurrentSql}) {
  const owner = '17170000-0000-4000-8000-000000000001'
  const member = '17170000-0000-4000-8000-000000000002'
  const outsider = '17170000-0000-4000-8000-000000000003'
  const game = '17170000-0000-4000-8000-000000000004'
  const turn = '17170000-0000-4000-8000-000000000005'
  const otherTurn = '17170000-0000-4000-8000-000000000006'
  const regularTurn = '17170000-0000-4000-8000-000000000007'
  const repeatedTurn = '17170000-0000-4000-8000-000000000008'
  const revealId = '17170000-0000-4000-8000-000000000009'
  const finishId = '17170000-0000-4000-8000-000000000010'
  const actions = '[{"type":"chooseStartingLocation","locationId":"LOC-MEDIA_CENTER"}]'
  const events = `[{"type":"StartingLocationChosen","playerId":"${member}","locationId":"LOC-MEDIA_CENTER"}]`
  const initial = `{"id":"${game}","phase":"setup","selection":null}`
  const next = `{"id":"${game}","phase":"setup","selection":"LOC-MEDIA_CENTER"}`
  const submit = (id, actor = member, version = 0, intent = actions) =>
    `public.submit_game_action('${game}', '${actor}', '${id}', ${version}, '${intent}', '${next}', '${events}')`
  const call = (id, actor, version, intent) =>
    `BEGIN; SET LOCAL ROLE service_role; SELECT ${submit(id, actor, version, intent)};
    SELECT pg_sleep(0.2); COMMIT;`

  execute(`
    INSERT INTO auth.users(id) VALUES ('${owner}'), ('${member}'), ('${outsider}');
    INSERT INTO public.games(id, creator_id, seat_count, status) VALUES ('${game}', '${owner}', 2, 'GAME_STARTED');
    INSERT INTO public.game_players(game_id, user_id) VALUES ('${game}', '${owner}'), ('${game}', '${member}');
    INSERT INTO public.game_snapshots(game_id, state) VALUES ('${game}', '${initial}');
  `)

  const results = await Promise.all([concurrentSql(call(turn)), concurrentSql(call(turn)), concurrentSql(call(otherTurn))])
  const saved = results.filter(result => result.includes('"outcome": "saved"'))
  assert.ok(saved.length === 1 || saved.length === 2)
  assert.equal(results.filter(result => result.includes('"outcome": "version_conflict"')).length, 3 - saved.length)
  const winningTurn = saved.length === 2 ? turn : otherTurn
  assert.match(await concurrentSql(call(winningTurn, owner)), /"outcome": "request_conflict"/)
  assert.match(await concurrentSql(call(winningTurn, member, 1)), /"outcome": "request_conflict"/)
  assert.match(await concurrentSql(call(winningTurn, member, 0, '[{"type":"startGame"}]')), /"outcome": "request_conflict"/)
  assert.match(await concurrentSql(call(winningTurn, outsider)), /"outcome": "unavailable"/)

  execute(`
    DO $$ BEGIN
      IF (SELECT count(*) FROM public.game_actions WHERE game_id = '${game}') <> 1
        OR NOT EXISTS (SELECT 1 FROM public.game_actions WHERE game_id = '${game}'
          AND client_turn_id = '${winningTurn}' AND state_version = 1 AND events = '${events}'::jsonb)
        OR NOT EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = '${game}'
          AND state_version = 1 AND state = '${next}'::jsonb)
        OR (SELECT count(*) FROM realtime.messages WHERE topic = 'game:${game}'
          AND event = 'game version changed' AND private AND payload = '{"stateVersion":1}') <> 1 THEN
        RAISE EXCEPTION 'Action, snapshot and private version signal must be committed exactly once';
      END IF;
    END $$;
    BEGIN;
    SET LOCAL ROLE service_role;
    DO $$ BEGIN
      IF public.get_game_snapshot('${outsider}', '${game}') IS NOT NULL
        OR (public.get_game_snapshot('${member}', NULL)->>'stateVersion') IS DISTINCT FROM '1' THEN
        RAISE EXCEPTION 'Snapshot discovery must be restricted to a participant';
      END IF;
    END $$;
    UPDATE public.game_snapshots SET state = jsonb_set(state, '{phase}', '"finished"') WHERE game_id = '${game}';
    DO $$ BEGIN
      IF public.get_game_snapshot('${member}', NULL) IS NOT NULL
        OR (public.get_game_snapshot('${member}', '${game}')#>>'{snapshot,phase}') IS DISTINCT FROM 'finished' THEN
        RAISE EXCEPTION 'Finished game must be available only by explicit ID';
      END IF;
    END $$;
    RESET ROLE;
    SET LOCAL ROLE authenticated;
    SELECT set_config('test.realtime.topic', 'game:${game}', true);
    SELECT set_config('request.jwt.claim.sub', '${member}', true);
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM realtime.messages WHERE topic = 'game:${game}') THEN
        RAISE EXCEPTION 'Participant must receive the private signal';
      END IF;
      IF has_table_privilege('public.game_actions', 'SELECT')
        OR has_table_privilege('public.game_snapshots', 'SELECT')
        OR has_function_privilege('public.submit_game_action(uuid,uuid,uuid,integer,jsonb,jsonb,jsonb)', 'EXECUTE') THEN
        RAISE EXCEPTION 'Client must not have direct access to snapshots, journal or writes';
      END IF;
    END $$;
    SELECT set_config('request.jwt.claim.sub', '${outsider}', true);
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM realtime.messages WHERE topic = 'game:${game}') THEN
        RAISE EXCEPTION 'Outsider received a private signal';
      END IF;
    END $$;
    ROLLBACK;
  `)
  execute(`
    BEGIN;
    SET LOCAL ROLE service_role;
    UPDATE public.game_snapshots
      SET state = state || '{"phase":"regular_play","activePlayerId":"${member}"}'::jsonb
      WHERE game_id = '${game}';
    DO $$
    DECLARE
      v_action jsonb := '[{"type":"perform_turn"}]';
      v_events jsonb := '[{"type":"ArtistOpened"}]';
      v_state jsonb := '{"id":"${game}","phase":"regular_play","activePlayerId":"${member}","confirmed":true}';
      v_result jsonb;
      v_view jsonb;
    BEGIN
      BEGIN
        PERFORM public.submit_game_action('${game}', '${owner}', '${regularTurn}', 1, v_action, v_state, v_events);
        RAISE EXCEPTION 'A non-active participant saved a turn';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
      v_result := public.submit_game_action('${game}', '${member}', '${regularTurn}', 1, v_action, v_state, v_events);
      IF v_result->>'outcome' IS DISTINCT FROM 'saved' OR v_result->>'turnSubmitted' IS DISTINCT FROM 'true'
        OR public.submit_game_action('${game}', '${member}', '${regularTurn}', 1, v_action) IS DISTINCT FROM v_result THEN
        RAISE EXCEPTION 'A confirmed turn must report its version and replay exactly';
      END IF;
      v_view := public.get_game_snapshot('${owner}', '${game}');
      IF v_view->>'stateVersion' IS DISTINCT FROM '2' OR v_view->>'turnSubmitted' IS DISTINCT FROM 'true'
        OR v_view#>'{journal,1,events}' IS DISTINCT FROM v_events THEN
        RAISE EXCEPTION 'A participant must read the same confirmed version and turn events';
      END IF;
      BEGIN
        PERFORM public.submit_game_action('${game}', '${member}', '${repeatedTurn}', 2, v_action, v_state, v_events);
        RAISE EXCEPTION 'A second ordinary turn was saved before initiative advanced';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
    END $$;
    ROLLBACK;
  `)
  execute(`
    BEGIN;
    SET LOCAL ROLE service_role;
    UPDATE public.game_snapshots
      SET state = state || '{"phase":"regular_play","activePlayerId":"${member}"}'::jsonb
      WHERE game_id = '${game}';
    DO $$
    DECLARE
      v_reveal jsonb := '[{"type":"revealOrders","turn":{"type":"perform_turn"}}]';
      v_finish jsonb := '[{"type":"finishOrderReveal","orderAction":{"typeAction":"DECLINE"}}]';
      v_events jsonb := '[{"type":"OrderMarketRefreshed"}]';
      v_state jsonb := public.get_game_snapshot('${member}', '${game}')->'snapshot';
      v_result jsonb;
      v_view jsonb;
    BEGIN
      v_result := public.submit_game_action('${game}', '${member}', '${revealId}', 1, v_reveal, v_state, '[]');
      IF v_result->'orderReveal' IS DISTINCT FROM v_reveal->0 OR v_result->>'turnSubmitted' IS DISTINCT FROM 'false' THEN
        RAISE EXCEPTION 'A reveal must persist the pending decision without confirming the turn';
      END IF;
      v_view := public.get_game_snapshot('${member}', '${game}');
      IF v_view->'snapshot' IS DISTINCT FROM v_state OR v_view->'orderReveal' IS DISTINCT FROM v_reveal->0
        OR jsonb_array_length(v_view->'journal') <> 1 THEN
        RAISE EXCEPTION 'The reveal must survive a new read and preserve the confirmed snapshot and event journal';
      END IF;
      BEGIN
        PERFORM public.submit_game_action('${game}', '${member}', '${repeatedTurn}', 2, '[{"type":"perform_turn"}]', v_state, v_events);
        RAISE EXCEPTION 'An ordinary action bypassed the pending order reveal';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
      v_result := public.submit_game_action('${game}', '${member}', '${finishId}', 2, v_finish,
        v_state || '{"refreshed":true}'::jsonb, v_events);
      IF v_result->>'turnSubmitted' IS DISTINCT FROM 'true'
        OR public.get_game_snapshot('${member}', '${game}') ? 'orderReveal' THEN
        RAISE EXCEPTION 'The final decision must complete the revealed order action';
      END IF;
      IF public.submit_game_action('${game}', '${member}', '${revealId}', 1, v_reveal)->'orderReveal' IS DISTINCT FROM v_reveal->0 THEN
        RAISE EXCEPTION 'An old reveal retry did not replay its original outcome';
      END IF;
    END $$;
    ROLLBACK;
  `)
  execute(`
    BEGIN;
    SET LOCAL ROLE service_role;
    UPDATE public.games SET turn_duration_minutes = 5 WHERE id = '${game}';
    DO $$
    DECLARE
      playing jsonb := '{"id":"${game}","phase":"regular_play","activePlayerId":"${member}"}';
      ejection jsonb := '{"pendingEjectionOpportunity":{"playerId":"${owner}"}}';
      reputation jsonb := '{"playerBoards":[{"playerId":"${member}","reputationTokenArtworkIds":{"REP-001":"artwork"}}]}';
      result jsonb;
      original_clock jsonb;
      ejection_clock jsonb;
      shortened_deadline bigint;
      action jsonb;
      finish_request uuid := gen_random_uuid();
      reveal jsonb := '[{"type":"revealEjectionOrders","action":{"type":"applyEjectionLocationAction"}}]';
    BEGIN
      result := public.submit_game_action('${game}', '${owner}', gen_random_uuid(), 1, '[{"type":"startGame"}]', playing, '[]');
      original_clock := result->'turnClock';
      IF original_clock->>'playerId' IS DISTINCT FROM '${member}'
        OR NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${game}' AND turn_deadline_at - turn_started_at = interval '5 minutes') THEN
        RAISE EXCEPTION 'Start must assign the persisted clock with the lobby duration';
      END IF;
      result := public.submit_game_action('${game}', '${member}', gen_random_uuid(), 2, '[{"type":"perform_turn"}]', playing || ejection || reputation, '[]');
      IF result->'turnClock' IS DISTINCT FROM original_clock THEN
        RAISE EXCEPTION 'Starting reputation must retain the clock until it is resolved';
      END IF;
      BEGIN
        PERFORM public.submit_game_action('${game}', '${member}', gen_random_uuid(), 3, '[{"type":"advanceTurn"}]', playing, '[]');
        RAISE EXCEPTION 'Cannot advance while consequences are pending';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
      action := '[{"type":"resolveStartingReputation","request":{"boardCellId":"BOARD-REP-R2-L"}}]';
      result := public.submit_game_action('${game}', '${member}', gen_random_uuid(), 3, action, playing || ejection, '[]');
      ejection_clock := result->'turnClock';
      IF ejection_clock->>'playerId' IS DISTINCT FROM '${owner}' OR result->>'turnSubmitted' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'Clock must go to the ejected player without advancing ordinary initiative';
      END IF;
      result := public.submit_game_action('${game}', '${owner}', '${revealId}', 4, reveal, playing || ejection, '[]');
      IF result->'turnClock' IS DISTINCT FROM ejection_clock OR result->'orderReveal' IS DISTINCT FROM reveal->0
        OR public.get_game_snapshot('${member}', '${game}')->'orderReveal' IS DISTINCT FROM reveal->0 THEN
        RAISE EXCEPTION 'A reveal must persist the pending decision and retain the same deadline';
      END IF;
      BEGIN
        PERFORM public.submit_game_action('${game}', '${owner}', gen_random_uuid(), 5, '[{"type":"declineEjectionOpportunity"}]', playing, '[]');
        RAISE EXCEPTION 'Cannot bypass the revealed orders';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
      UPDATE public.games SET turn_started_at = turn_started_at - interval '1 minute',
        turn_deadline_at = turn_deadline_at - interval '1 minute' WHERE id = '${game}';
      shortened_deadline := (public.get_game_snapshot('${owner}', '${game}')#>>'{turnClock,deadlineAt}')::bigint;
      action := '[{"type":"finishEjectionOrderReveal"}]';
      result := public.submit_game_action('${game}', '${owner}', finish_request, 5, action,
        playing || '{"activePlayerId":"${owner}"}', '[{"type":"EjectionActionPerformed"},{"type":"TurnEnded"},{"type":"TurnStarted"}]');
      IF result->'turnClock'->>'playerId' IS DISTINCT FROM '${owner}'
        OR (result->'turnClock'->>'deadlineAt')::bigint <= shortened_deadline
        OR result ? 'orderReveal' OR result->>'turnSubmitted' IS DISTINCT FROM 'false'
        OR public.get_game_snapshot('${member}', '${game}')->>'turnSubmitted' IS DISTINCT FROM 'false'
        OR public.submit_game_action('${game}', '${owner}', finish_request, 5, action) IS DISTINCT FROM result
        THEN
        RAISE EXCEPTION 'Last consequence must advance in one version and renew the same actor clock once';
      END IF;
      result := public.submit_game_action('${game}', '${owner}', gen_random_uuid(), 6, '[{"type":"perform_turn"}]',
        playing || '{"phase":"final_scoring","activePlayerId":null}', '[{"type":"TurnEnded"}]');
      IF result->'turnClock' IS DISTINCT FROM 'null'::jsonb OR result->>'turnSubmitted' IS DISTINCT FROM 'false'
        OR public.get_game_snapshot('${owner}', '${game}')->'turnClock' IS DISTINCT FROM 'null'::jsonb
        OR public.submit_game_action('${game}', '${owner}', '${revealId}', 4, reveal)->'turnClock' IS DISTINCT FROM ejection_clock THEN
        RAISE EXCEPTION 'Final scoring must clear the persisted turn clock for all viewers';
      END IF;
    END $$;
    ROLLBACK;
  `)
  execute(`
    BEGIN;
    SET LOCAL ROLE service_role;
    DO $$
    DECLARE
      playing jsonb := '{"id":"${game}","phase":"regular_play","activePlayerId":"${member}"}';
      next_turn jsonb := playing || '{"activePlayerId":"${owner}"}';
      result jsonb;
    BEGIN
      PERFORM public.submit_game_action('${game}', '${owner}', gen_random_uuid(), 1, '[{"type":"startGame"}]', playing, '[]');
      PERFORM public.submit_game_action('${game}', '${member}', gen_random_uuid(), 2, '[{"type":"perform_turn"}]',
        playing || '{"pendingEjectionOpportunity":{"playerId":"${owner}"}}', '[]');
      UPDATE public.games SET turn_started_at = clock_timestamp() - interval '9 minutes',
        turn_deadline_at = clock_timestamp() - interval '2 minutes' WHERE id = '${game}';
      result := public.game_timeout_request('${member}', '${game}');
      IF NOT (result ? 'turnTimeout') THEN
        RAISE EXCEPTION 'A pending consequence must still respect its deadline';
      END IF;
      UPDATE public.game_snapshots SET state = playing WHERE game_id = '${game}';
      result := public.game_timeout_request('${owner}', '${game}');
      IF result ? 'turnTimeout' OR result->>'turnSubmitted' IS DISTINCT FROM 'true'
        OR result->>'automaticTurnAdvance' IS DISTINCT FROM 'true'
        OR EXISTS (SELECT 1 FROM public.games WHERE id = '${game}' AND turn_timeout_id IS NOT NULL) THEN
        RAISE EXCEPTION 'A fully resolved saved turn must clear an expired timeout and remain eligible for automatic handoff';
      END IF;
      result := public.submit_bot_action('${game}', '${member}', gen_random_uuid(), 3, '[{"type":"advanceTurn"}]',
        next_turn, '[{"type":"TurnEnded"},{"type":"TurnStarted"}]');
      IF result->>'outcome' IS DISTINCT FROM 'saved' OR result->>'turnSubmitted' IS DISTINCT FROM 'false'
        OR result#>>'{turnClock,playerId}' IS DISTINCT FROM '${owner}' THEN
        RAISE EXCEPTION 'Recovered handoff must start the next player clock';
      END IF;
    END $$;
    ROLLBACK;
  `)
  execute(`
    BEGIN;
    DO $$
    DECLARE
      final_snapshot jsonb := '{"id":"${game}","phase":"finished","winnerIds":["${member}"]}';
      final_action jsonb := '[{"type":"advanceFinalScoring"}]';
      final_result jsonb;
      finished_at_before_read timestamptz;
    BEGIN
      PERFORM public.purge_finished_game_actions();
      IF NOT EXISTS (SELECT 1 FROM public.game_actions WHERE game_id = '${game}') THEN
        RAISE EXCEPTION 'Cleanup removed the journal of an unfinished game';
      END IF;

      UPDATE public.game_snapshots SET state = jsonb_set(state, '{phase}', '"final_scoring"') WHERE game_id = '${game}';
      final_result := public.save_game_action('${game}', '${member}', '${finishId}', 1,
        final_action, final_snapshot, '[{"type":"GameFinished","gameId":"${game}"}]');
      SELECT finished_at INTO finished_at_before_read FROM public.game_snapshots WHERE game_id = '${game}';
      IF final_result->>'outcome' IS DISTINCT FROM 'saved' OR finished_at_before_read IS NULL THEN
        RAISE EXCEPTION 'Finishing the game must start the retention window';
      END IF;

      PERFORM public.purge_finished_game_actions();
      IF public.save_game_action('${game}', '${member}', '${finishId}', 1, final_action) IS DISTINCT FROM final_result THEN
        RAISE EXCEPTION 'Cleanup must keep the original reply during the retention window';
      END IF;
      PERFORM public.access_game_snapshot('${member}', '${game}');
      IF (SELECT finished_at FROM public.game_snapshots WHERE game_id = '${game}')
        IS DISTINCT FROM finished_at_before_read THEN
        RAISE EXCEPTION 'Viewing the results extended the retention window';
      END IF;
    END $$;
    UPDATE public.game_snapshots SET finished_at = statement_timestamp() - interval '24 hours' WHERE game_id = '${game}';
    SELECT public.purge_finished_game_actions();
    SELECT public.purge_finished_game_actions();
    DO $$
    DECLARE
      view jsonb := public.get_game_snapshot('${member}', '${game}');
    BEGIN
      IF EXISTS (SELECT 1 FROM public.game_actions WHERE game_id = '${game}')
        OR view#>>'{snapshot,phase}' IS DISTINCT FROM 'finished'
        OR view#>>'{snapshot,winnerIds,0}' IS DISTINCT FROM '${member}'
        OR view->>'stateVersion' IS DISTINCT FROM '2'
        OR view->'journal' IS DISTINCT FROM '[]'::jsonb THEN
        RAISE EXCEPTION 'Cleanup must remove only the journal and preserve the finished result';
      END IF;
      IF has_function_privilege('authenticated', 'public.purge_finished_game_actions()', 'EXECUTE')
        OR has_function_privilege('service_role', 'public.purge_finished_game_actions()', 'EXECUTE') THEN
        RAISE EXCEPTION 'Cleanup must not be callable through an application role';
      END IF;
    END $$;
    ROLLBACK;
  `)
  console.log('PASS: competing actions, exact replay, atomic journal/snapshot/signal, order reveals, discovery, RLS, consequence clocks, saved-turn recovery and finished-game journal retention')
}
