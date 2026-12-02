import assert from 'node:assert/strict'

export async function testGameResilience({execute, concurrentSql}) {
  const id = (suffix) => '18000000-0000-4000-8000-' + String(suffix).padStart(12, '0')
  const [owner, anna, boris, olga, game, solo, idle, finished, bot, command] = Array.from({length: 10}, (_, i) => id(i + 1))
  const cancelled = id(11)
  const view = (user, room) => `public.game_timeout_request('${user}', '${room}')`
  const vote = (user, room, decision) => `public.game_timeout_request('${user}', '${room}',
    (SELECT turn_timeout_id FROM public.games WHERE id = '${room}'), '${decision}')`
  const snapshot = (room, phase) => JSON.stringify({id: room, phase, activePlayerId: owner})
  execute(`
    INSERT INTO auth.users(id) VALUES ('${owner}'), ('${anna}'), ('${boris}'), ('${olga}');
    INSERT INTO public.games(id, creator_id, seat_count, status, turn_duration_minutes, turn_clock_player_id, turn_deadline_at, last_game_request_at)
      VALUES ('${game}', '${owner}', 4, 'GAME_STARTED', 5, '${owner}', clock_timestamp() - interval '1 second', clock_timestamp()),
             ('${solo}', '${owner}', 2, 'GAME_STARTED', 5, '${owner}', clock_timestamp() - interval '1 second', clock_timestamp()),
             ('${idle}', '${owner}', 2, 'GAME_STARTED', 5, NULL, NULL, clock_timestamp() - interval '24 hours'),
             ('${finished}', '${owner}', 2, 'GAME_STARTED', 5, NULL, NULL, clock_timestamp() - interval '25 hours'),
             ('${cancelled}', '${owner}', 2, 'GAME_STARTED', 5, '${owner}', clock_timestamp() - interval '1 second', clock_timestamp() - interval '23 hours');
    INSERT INTO public.game_players(game_id, user_id, game_presence_at)
      VALUES ('${game}', '${owner}', clock_timestamp()), ('${game}', '${anna}', clock_timestamp()),
             ('${game}', '${boris}', clock_timestamp()), ('${game}', '${olga}', clock_timestamp()),
             ('${solo}', '${owner}', clock_timestamp()), ('${idle}', '${owner}', clock_timestamp()),
             ('${finished}', '${owner}', clock_timestamp()),
             ('${cancelled}', '${owner}', clock_timestamp()), ('${cancelled}', '${anna}', clock_timestamp() - interval '80 seconds');
    INSERT INTO public.game_players(game_id, seat_id, is_bot) VALUES ('${solo}', '${bot}', true);
    INSERT INTO public.game_snapshots(game_id, state)
      VALUES ('${game}', '${snapshot(game, 'regular_play')}'), ('${solo}', '${snapshot(solo, 'regular_play')}'),
             ('${idle}', '${snapshot(idle, 'setup')}'), ('${finished}', '${snapshot(finished, 'finished')}'),
             ('${cancelled}', '${snapshot(cancelled, 'regular_play')}');
    DO $$ BEGIN
      IF has_function_privilege('authenticated', 'public.game_timeout_request(uuid,uuid,uuid,text)', 'EXECUTE')
        OR has_function_privilege('authenticated', 'public.submit_bot_action(uuid,uuid,uuid,integer,jsonb,jsonb,jsonb)', 'EXECUTE') THEN
        RAISE EXCEPTION 'Game resilience writes must be service-only';
      END IF;
    END $$;
  `)
  assert.match(execute(`SET ROLE service_role; SELECT ${view(owner, game)};`), /"eligibleCount": 3/)
  assert.match(execute(`SET ROLE service_role; SELECT ${vote(owner, game, 'replace')};`), /"replaceVotes": 0/)
  execute(`
    SET ROLE service_role;
    SELECT ${view(boris, cancelled)};
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${cancelled}'
          AND last_game_request_at < clock_timestamp() - interval '22 hours') THEN
        RAISE EXCEPTION 'A nonmember must not extend activity';
      END IF;
    END $$;
  `)
  assert.match(execute(`SET ROLE service_role; SELECT ${view(owner, cancelled)};`), /"eligibleCount": 0/)
  assert.match(execute(`SET ROLE service_role; SELECT ${vote(anna, cancelled, 'cancel')};`), /GAME_CANCELLED/)
  assert.match(execute(`SET ROLE service_role; SELECT ${view(owner, solo)};`), /"mode": "resume"/)
  assert.match(execute(`SET ROLE service_role;
    SELECT public.submit_game_action('${solo}', '${owner}', '${command}', 0, '[{"type":"perform_turn"}]');`), /"outcome": "turn_timeout"/)
  execute(`
    SET ROLE service_role;
    SELECT ${vote(owner, solo, 'resume')};
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${solo}' AND turn_timeout_id IS NULL
          AND turn_deadline_at - turn_started_at = interval '5 minutes') THEN
        RAISE EXCEPTION 'Solo resume should restart the configured five minutes';
      END IF;
    END $$;
  `)
  const voting = await Promise.all([concurrentSql(`SET ROLE service_role; SELECT ${vote(anna, game, 'replace')};`),
    concurrentSql(`SET ROLE service_role; SELECT ${vote(boris, game, 'cancel')};`)])
  assert.ok(voting.every(value => value.includes('"mode": "vote"')))
  assert.match(execute(`SET ROLE service_role; SELECT ${vote(anna, game, 'cancel')};`), /"vote": "replace"/)
  assert.match(execute(`UPDATE public.game_players SET game_presence_at = clock_timestamp() - interval '80 seconds'
    WHERE game_id = '${game}' AND user_id IN ('${boris}', '${olga}'); SET ROLE service_role;
    SELECT ${view(anna, game)};`), /"mode": "replacing"/)
  const replace = `public.replace_timed_out_player('${game}',
    (SELECT turn_timeout_id FROM public.games WHERE id = '${game}'), 0, '${snapshot(game, 'regular_play')}')`
  const replacements = await Promise.all([concurrentSql(`SET ROLE service_role; SELECT ${replace};`),
    concurrentSql(`SET ROLE service_role; SELECT ${replace};`)])
  assert.equal(replacements.filter(value => /\n t\s*\n/.test(value)).length, 1)
  assert.match(execute(`SET ROLE service_role; SELECT ${view(owner, game)};`), /GAME_PLAYER_REPLACED/)
  assert.match(execute(`SET ROLE service_role;
    SELECT public.submit_game_action('${game}', '${owner}', '${command}', 1, '[{"type":"perform_turn"}]');`), /GAME_PLAYER_REPLACED/)
  assert.match(execute(`SET ROLE service_role;
    SELECT public.submit_bot_action('${game}', '${owner}', '${command}', 1, '[{"type":"perform_turn"}]',
      '${snapshot(game, 'regular_play')}', '[]');`), /"outcome": "saved"/)
  const idleResults = await Promise.all([
    concurrentSql(`SET ROLE service_role; SELECT ${view(owner, idle)};`),
    concurrentSql('SET ROLE service_role; SELECT public.expire_inactive_games();'),
  ])
  assert.match(idleResults[0], /GAME_INACTIVE/)
  assert.match(execute(`SET ROLE service_role; SELECT ${view(owner, finished)};`), /"phase": "finished"/)
  execute(`
    DO $$ BEGIN
      IF (SELECT count(*) FROM realtime.messages WHERE topic = 'game:${idle}') <> 1
        OR NOT EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = '${idle}' AND state_version = 0)
        OR NOT EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = '${cancelled}' AND state_version = 0)
        OR NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${cancelled}' AND status = 'CLOSED'
          AND game_cancellation_reason = 'GAME_CANCELLED' AND last_game_request_at > clock_timestamp() - interval '1 minute')
        OR NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${game}' AND creator_id <> '${owner}')
        OR NOT EXISTS (SELECT 1 FROM public.game_players WHERE game_id = '${game}' AND replaced_user_id = '${owner}'
          AND user_id IS NULL AND is_bot) THEN RAISE EXCEPTION 'Replacement or cancellation was not atomic'; END IF;
    END $$;
  `)
  console.log('PASS: participant clock, strict majority, disconnects, one replacement, solo resume and inactivity races')
}
