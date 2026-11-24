import assert from 'node:assert/strict'

type Handler = (request: Request) => Response | Promise<Response>
const userId = '11111111-1111-4111-8111-111111111111'
const room = {
  id: '22222222-2222-4222-8222-222222222222', seat_count: 3, occupiedSeatCount: 2,
  turnDurationMinutes: 7, hasPassword: true, display_name: 'Борис',
}
const environment = {
  SUPABASE_URL: 'http://fixture.invalid',
  SUPABASE_ANON_KEY: 'fixture-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-key',
}

Deno.test('get-games uses the authenticated identity and returns the safe nullable DTO', async () => {
  const originalServe = Deno.serve
  const originalFetch = globalThis.fetch
  const saved = Object.fromEntries(Object.keys(environment).map(key => [key, Deno.env.get(key)]))
  let handle: Handler | undefined
  const rpcCalls: unknown[] = []
  let rpcResult: unknown = {...room, password_hash: 'private', creator_id: userId}
  let rpcStatus = 200

  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value)
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.pathname === '/auth/v1/user') {
        assert.equal(request.headers.get('Authorization'), 'Bearer session-token')
        return Response.json({id: userId, aud: 'authenticated'})
      }
      assert.equal(url.pathname, '/rest/v1/rpc/get_games')
      assert.equal(request.headers.get('Authorization'), 'Bearer fixture-service-key')
      rpcCalls.push(await request.json())
      return Response.json(rpcResult, {status: rpcStatus})
    }
    Deno.serve = ((handler: Handler) => { handle = handler }) as unknown as typeof Deno.serve
    await import('./index.ts')
    assert.ok(handle)
    const request = (query = '', authorized = true) => handle!(new Request(
      `http://edge.invalid/get-games${query}`,
      {headers: authorized ? {Authorization: 'Bearer session-token'} : {}},
    ))

    const unauthorized = await request('', false)
    assert.equal(unauthorized.status, 401)
    const invalid = await request('?gameId=invalid')
    assert.equal(invalid.status, 400)
    assert.deepEqual(rpcCalls, [])

    const found = await request(`?gameId=${room.id}&userId=${room.id}`)
    assert.equal(found.status, 200)
    assert.equal(found.headers.get('Access-Control-Allow-Origin'), '*')
    assert.deepEqual(await found.json(), room)
    assert.deepEqual(rpcCalls, [{p_user_id: userId, p_game_id: room.id}])

    rpcResult = null
    const missing = await request()
    assert.equal(missing.status, 200)
    assert.equal(await missing.json(), null)
    assert.deepEqual(rpcCalls.at(-1), {p_user_id: userId, p_game_id: null})

    rpcResult = {...room, occupiedSeatCount: 0}
    const invalidDto = await request()
    assert.equal(invalidDto.status, 500)
    assert.deepEqual(await invalidDto.json(), {error: 'Некорректный ответ сервера'})

    rpcResult = {message: 'internal diagnostic', code: '42501'}
    rpcStatus = 403
    const dbError = await request()
    assert.equal(dbError.status, 500)
    assert.deepEqual(await dbError.json(), {error: 'Не удалось восстановить лобби. Попробуйте ещё раз.'})
  } finally {
    Deno.serve = originalServe
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
})
