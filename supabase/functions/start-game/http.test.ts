import assert from 'node:assert/strict'
import {chooseStartingLocation, createGame, restoreGameState, startGame} from '@galerist/game-engine'

const gameId = '33333333-3333-4333-8333-333333333333'
const owner = '11111111-1111-4111-8111-111111111111'
const member = '22222222-2222-4222-8222-222222222222'
const outsider = '44444444-4444-4444-8444-444444444444'
const players = [
  {id: owner, kind: 'human', name: 'анна'},
  {id: member, kind: 'human', name: 'борис'},
]
const environment = {SUPABASE_URL: 'https://supabase.test', SUPABASE_ANON_KEY: 'test-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service'}

Deno.test('start-game uses the engine on the server and projects the saved setup separately per member', async () => {
  const savedEnv = Object.fromEntries(Object.keys(environment).map(key => [key, Deno.env.get(key)]))
  const originalServe = Deno.serve
  const originalFetch = globalThis.fetch
  let handler!: (request: Request) => Promise<Response>
  let snapshot: unknown
  let writes = 0
  let expired = false
  let stateVersion = 0
  let turnSubmitted = false
  let completedTurnJournal: unknown
  let inactive = false
  const automaticActions: string[] = []

  Deno.serve = ((value: typeof handler) => { handler = value }) as unknown as typeof Deno.serve
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value)
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      const path = new URL(request.url).pathname
      if (path === '/auth/v1/user') {
        const id = request.headers.get('authorization')?.replace('Bearer ', '')
        return Response.json({id, aud: 'authenticated', role: 'authenticated'})
      }
      assert.equal(request.headers.get('apikey'), environment.SUPABASE_SERVICE_ROLE_KEY)
      const body = await request.json()
      assert.ok(body.p_game_id === gameId || body.p_game_id === null)
      if (path.endsWith('/get_game_players')) {
        return Response.json({code: expired ? 'P1011' : 'P1012', message: 'private lifecycle diagnostic'}, {status: 400})
      }
      if (path.endsWith('/game_timeout_request')) {
        if (inactive && body.p_user_id === owner) {
          return Response.json({outcome: 'cancelled', code: 'GAME_INACTIVE', gameId})
        }
        return Response.json(snapshot && players.some(player => player.id === body.p_user_id)
          ? {snapshot, stateVersion, creatorId: owner, turnSubmitted, automaticTurnAdvance: true, journal: completedTurnJournal} : null)
      }
      if (path.endsWith('/submit_bot_action')) {
        assert.equal(body.p_user_id, restoreGameState(snapshot).activePlayerId)
        assert.equal(body.p_state_version, stateVersion)
        const type = body.p_actions[0].type
        automaticActions.push(type)
        snapshot = restoreGameState(body.p_snapshot)
        stateVersion++
        turnSubmitted = type !== 'advanceTurn'
        return Response.json({outcome: 'saved', snapshot, stateVersion, creatorId: owner, turnSubmitted})
      }
      if (body.p_user_id !== owner) {
        return Response.json({code: '42501', message: 'private SQL diagnostic'}, {status: 403})
      }
      if (expired) return Response.json({code: 'P1011', message: 'private expiry diagnostic'}, {status: 400})
      if (path.endsWith('/prepare_game_start')) {
        return Response.json(snapshot ? {snapshot} : {players})
      }
      assert.ok(path.endsWith('/start_game'))
      assert.deepEqual(body.p_players, players)
      snapshot = body.p_snapshot
      writes++
      return Response.json(snapshot)
    }
    await import('./index.ts')
    const post = (viewer: string) => handler(new Request('https://edge.test/start-game', {
      method: 'POST', headers: {authorization: 'Bearer ' + viewer},
      body: JSON.stringify({gameId, userId: owner}),
    }))
    const get = (viewer: string) => handler(new Request('https://edge.test/start-game?gameId=' + gameId, {
      headers: {authorization: 'Bearer ' + viewer},
    }))
    const forbidden = await post(member)
    assert.equal(forbidden.status, 403)
    assert.doesNotMatch(await forbidden.text(), /private SQL diagnostic/)
    expired = true
    const tooLate = await post(owner)
    assert.equal(tooLate.status, 409)
    assert.equal((await tooLate.json()).code, 'LOBBY_EXPIRED')
    assert.equal(writes, 0)
    expired = false

    const response = await post(owner)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const first = await response.json()
    const state = restoreGameState(snapshot)
    assert.equal(state.phase, 'setup')
    assert.equal(state.config.playerCount, 2)
    assert.equal(first.gameId, gameId)
    assert.equal(first.stateVersion, 0)
    assert.equal(first.creatorId, owner)
    assert.equal(first.projection.phase, 'setup')
    assert.deepEqual(first.projection.config, {playerCount: 2})
    assert.deepEqual(first.projection.privateGoals.goalsByPlayer, {[owner]: state.privateGoals.goalsByPlayer[owner]})
    assert.deepEqual(first.projection.visitorBag, {
      visitorCount: state.visitorBag.visitors.length,
      visitorCountsByType: {
        W: state.visitorBag.visitors.filter((visitor: {type: string}) => visitor.type === 'W').length,
        B: state.visitorBag.visitors.filter((visitor: {type: string}) => visitor.type === 'B').length,
        R: state.visitorBag.visitors.filter((visitor: {type: string}) => visitor.type === 'R').length,
      },
    })
    assert.deepEqual(first.projection.internationalMarket.locationReputationTokens, state.internationalMarket.locationReputationTokens)
    assert.equal('snapshot' in first, false)
    const second = await (await get(member)).json()
    assert.deepEqual(second.projection.privateGoals.goalsByPlayer, {[member]: state.privateGoals.goalsByPlayer[member]})
    assert.equal((await get(outsider)).status, 404)
    const restored = await handler(new Request('https://edge.test/start-game', {headers: {authorization: 'Bearer ' + member}}))
    assert.deepEqual(await restored.json(), second)
    assert.deepEqual(await (await post(owner)).json(), first)
    assert.equal(writes, 1)

    let prepared = state
    while (prepared.currentStartingLocationPlayerId !== null) {
      prepared = chooseStartingLocation(prepared, prepared.currentStartingLocationPlayerId, prepared.availableStartingLocationIds[0]).state
    }
    const playing = startGame(prepared).state
    snapshot = playing
    turnSubmitted = true
    const resumed = await (await get(member)).json()
    assert.equal(resumed.stateVersion, 1)
    assert.deepEqual(automaticActions, ['advanceTurn'])
    assert.equal(resumed.turnSubmitted, false)
    assert.notEqual(resumed.projection.activePlayerId, playing.activePlayerId)
    turnSubmitted = true
    completedTurnJournal = [{stateVersion, events: [{type: 'TurnEnded', playerId: playing.activePlayerId}]}]
    const staleFlag = await (await get(member)).json()
    assert.equal(staleFlag.turnSubmitted, false)
    assert.equal(staleFlag.projection.activePlayerId, resumed.projection.activePlayerId)
    assert.deepEqual(automaticActions, ['advanceTurn'])
    turnSubmitted = false
    completedTurnJournal = undefined

    for (let seed = 0; seed < 10; seed++) {
      let {state} = createGame({gameId, config: {seed, playerCount: 2},
        players: [{id: owner, name: 'анна', kind: 'human'}, {id: member, name: 'Бот', kind: 'bot'}]})
      while (state.currentStartingLocationPlayerId !== null) {
        state = chooseStartingLocation(state, state.currentStartingLocationPlayerId, state.availableStartingLocationIds[0]).state
      }
      const playing = startGame(state).state
      if (playing.activePlayerId === member) {
        snapshot = playing
        break
      }
    }
    assert.equal(restoreGameState(snapshot).activePlayerId, member)
    const afterBot = await (await get(owner)).json()
    assert.equal(afterBot.stateVersion, automaticActions.length)
    assert.equal(automaticActions[1], 'perform_turn')
    assert.equal('snapshot' in afterBot, false)
    assert.deepEqual(Object.keys(afterBot.projection.privateGoals.goalsByPlayer), [owner])
    inactive = true
    const cancelled = await get(owner)
    assert.equal(cancelled.status, 410)
    assert.equal((await cancelled.json()).code, 'GAME_INACTIVE')

    await import('../get-game-players/index.ts')
    const readRoster = () => handler(new Request('https://edge.test/get-game-players', {
      method: 'POST', headers: {authorization: 'Bearer ' + member},
      body: JSON.stringify({gameId}),
    }))
    const started = await readRoster()
    assert.equal(started.status, 409)
    assert.deepEqual(await started.json(), {gameId, code: 'GAME_STARTED', error: 'Партия запущена.'})
    expired = true
    const closed = await readRoster()
    assert.equal(closed.status, 409)
    assert.equal((await closed.json()).code, 'LOBBY_EXPIRED')
  } finally {
    Deno.serve = originalServe
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
})
