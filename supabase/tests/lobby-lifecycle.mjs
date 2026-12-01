import assert from 'node:assert/strict'

export async function testLobbyLifecycleConcurrency({execute, concurrentSql}) {
  const owner = '16160000-0000-4000-8000-000000000001'
  const member = '16160000-0000-4000-8000-000000000002'
  const readyRoom = '16160000-0000-4000-8000-000000000003'
  const expiringRoom = '16160000-0000-4000-8000-000000000004'
  execute(`
    INSERT INTO auth.users (id) VALUES ('${owner}'), ('${member}');
    INSERT INTO public.games (id, creator_id, seat_count)
    VALUES ('${readyRoom}', '${owner}', 4), ('${expiringRoom}', '${owner}', 4);
    INSERT INTO public.game_players (game_id, user_id, is_ready)
    VALUES ('${readyRoom}', '${owner}', true), ('${readyRoom}', '${member}', true),
           ('${expiringRoom}', '${owner}', true), ('${expiringRoom}', '${member}', true);
  `)
  const start = (room, seed) => `SELECT public.start_game('${room}', '${owner}',
    (public.prepare_game_start('${room}', '${owner}')->'players'),
    '{"id":"${room}","phase":"setup","stateSchemaVersion":19,"config":{"playerCount":2,"seed":${seed}}}'::jsonb);`

  // Competing requests may propose different seeds. Both replies must contain
  // the one stored snapshot, and the cleanup job must leave the started room.
  const calls = await Promise.allSettled([
    concurrentSql(`BEGIN; SET LOCAL ROLE service_role; ${start(readyRoom, 100)} SELECT pg_sleep(0.3); COMMIT;`),
    concurrentSql(`BEGIN; SET LOCAL ROLE service_role; ${start(readyRoom, 200)} SELECT pg_sleep(0.3); COMMIT;`),
    concurrentSql('SET ROLE service_role; SELECT public.expire_lobbies();'),
  ])
  for (const result of calls) if (result.status === 'rejected') throw result.reason
  const proposedSeeds = calls.slice(0, 2).map(result => result.value.match(/"seed": (100|200)/)?.[1])
  assert.ok(proposedSeeds[0])
  assert.equal(proposedSeeds[0], proposedSeeds[1])
  execute(`DO $$ BEGIN
    IF (SELECT count(*) FROM public.game_snapshots WHERE game_id = '${readyRoom}') <> 1 THEN
      RAISE EXCEPTION 'Concurrent starts must persist exactly one snapshot';
    END IF;
  END $$;`)

  // Move the deadline across the boundary while holding the room lock.
  // The pending start sees the updated, expired version after it acquires the lock.
  const clockChange = concurrentSql(`
    BEGIN;
    UPDATE public.games SET created_at = clock_timestamp() - interval '1 hour' WHERE id = '${expiringRoom}';
    SELECT pg_advisory_xact_lock(16005);
    SELECT pg_sleep(1);
    COMMIT;
  `)
  let locked = false
  for (let attempt = 0; attempt < 40 && !locked; attempt++) {
    locked = execute("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = 16005 AND granted);").includes('\n t')
    if (!locked) await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.ok(locked, 'Clock fixture must hold the room lock before the competing start')
  const expiration = await Promise.allSettled([
    clockChange,
    concurrentSql(`SET ROLE service_role; ${start(expiringRoom, 300)}`),
  ])
  assert.equal(expiration[0].status, 'fulfilled')
  assert.equal(expiration[1].status, 'rejected')
  assert.match(String(expiration[1].reason), /Lobby expired/)
  execute(`
    SELECT public.expire_lobbies();
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM public.game_snapshots WHERE game_id = '${expiringRoom}') OR
         NOT EXISTS (SELECT 1 FROM public.games WHERE id = '${expiringRoom}' AND closed_reason = 'LOBBY_EXPIRED') THEN
        RAISE EXCEPTION 'Start waiting across the deadline must leave no snapshot';
      END IF;
    END $$;
  `)
  console.log('PASS: concurrent starts share one snapshot; a waiting start rechecks the deadline under lock')
}
