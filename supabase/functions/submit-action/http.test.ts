import assert from 'node:assert/strict'
import {advanceTurn, createGame, receiveOrder, restoreGameState, setupComponentCatalog, triggerGameEnd} from '@galerist/game-engine'

type TestBoard = {playerId: string, thirdPartitionReputationTokenId: string | null, assistants: {
  office: number, assistantOfficeIds: string[]
}}

const gameId = '33333333-3333-4333-8333-333333333333'
const owner = '11111111-1111-4111-8111-111111111111'
const member = '22222222-2222-4222-8222-222222222222'
const outsider = '44444444-4444-4444-8444-444444444444'
const environment = {SUPABASE_URL: 'https://supabase.test', SUPABASE_ANON_KEY: 'test-anon',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service'}

Deno.test('submit-action confirms setup, turns, consequences, order reveals and final scoring', async () => {
  const {state: setup} = createGame({gameId, config: {seed: 123, playerCount: 2}, players: [
    {id: owner, kind: 'human', name: 'анна'}, {id: member, kind: 'human', name: 'борис'},
  ]})
  const savedEnv = Object.fromEntries(Object.keys(environment).map(key => [key, Deno.env.get(key)]))
  const originalServe = Deno.serve
  const originalFetch = globalThis.fetch
  let handler!: (request: Request) => Promise<Response>
  let stateVersion = 0
  let turnSubmitted = false
  let automaticTurnAdvance = true
  let orderReveal: unknown
  let snapshot: unknown = setup
  const journal = new Map<string, unknown>()
  Deno.serve = ((value: typeof handler) => { handler = value }) as unknown as typeof Deno.serve
  try {
    for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value)
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init)
      const path = new URL(request.url).pathname
      if (path === '/auth/v1/user') {
        return Response.json({id: request.headers.get('authorization')?.replace('Bearer ', ''),
          aud: 'authenticated', role: 'authenticated'})
      }
      assert.equal(path, '/rest/v1/rpc/submit_game_action')
      assert.equal(request.headers.get('apikey'), environment.SUPABASE_SERVICE_ROLE_KEY)
      const body = await request.json()
      assert.equal(body.p_game_id, gameId)
      assert.ok(!Object.hasOwn(body.p_actions[0], 'userId'))
      if (body.p_user_id === outsider) return Response.json({outcome: 'unavailable'})
      const prior = journal.get(body.p_client_turn_id)
      if (prior) return Response.json(prior)
      if (body.p_state_version !== stateVersion) {
        return Response.json({outcome: 'version_conflict', snapshot, stateVersion, creatorId: owner, turnSubmitted, orderReveal})
      }
      if (!body.p_snapshot) return Response.json({outcome: 'ready', snapshot, stateVersion, creatorId: owner, turnSubmitted, orderReveal,
        ...(automaticTurnAdvance && {automaticTurnAdvance})})
      snapshot = body.p_snapshot
      stateVersion++
      const actionType = body.p_actions[0].type
      turnSubmitted = ['perform_turn', 'finishOrderReveal', 'resolveStartingReputation', 'declineEjectionOpportunity',
        'applyEjectionLocationAction', 'applyEjectionOrderReward', 'applyEjectionVisitorMovement',
        'revealEjectionOrders', 'finishEjectionOrderReveal'].includes(actionType) &&
        !body.p_events.some((event: {type: string}) => event.type === 'TurnEnded')
      orderReveal = ['revealOrders', 'revealEjectionOrders'].includes(actionType) ? body.p_actions[0] : undefined
      const result = {outcome: 'saved', snapshot, stateVersion, creatorId: owner, events: body.p_events, turnSubmitted, orderReveal}
      journal.set(body.p_client_turn_id, result)
      return Response.json(result)
    }

    await import('./index.ts')
    const request = (viewer: string, version: number, action: unknown, clientTurnId = crypto.randomUUID()) =>
      new Request('https://edge.test/submit-action', {method: 'POST', headers: {authorization: 'Bearer ' + viewer},
        body: JSON.stringify({gameId, stateVersion: version, clientTurnId, actions: [action]})})
    const choice = (locationId: string) => ({type: 'chooseStartingLocation', locationId, userId: outsider})
    const firstChooser = setup.currentStartingLocationPlayerId!
    const nextChooser = firstChooser === owner ? member : owner
    const [firstLocation, secondLocation] = (setup.availableStartingLocationIds as string[]).filter(id => id !== 'LOC-ARTISTS_COLONY')
    const startGame = {type: 'startGame'}

    assert.equal((await handler(request(outsider, 0, choice(firstLocation)))).status, 404)
    assert.equal((await handler(request(nextChooser, 0, choice(firstLocation)))).status, 403)
    assert.equal((await handler(request(owner, 0, startGame))).status, 409)
    assert.equal((await handler(request(firstChooser, 0, choice('unknown')))).status, 400)
    const selection = request(firstChooser, 0, choice(firstLocation))
    const retry = selection.clone()
    const first = await handler(selection)
    assert.equal(first.status, 200)
    assert.equal(first.headers.get('cache-control'), 'no-store')
    const chosen = await first.json()
    assert.equal(chosen.stateVersion, 1)
    assert.equal(chosen.projection.currentStartingLocationPlayerId, nextChooser)
    assert.ok(!chosen.projection.availableStartingLocationIds.includes(firstLocation))
    assert.deepEqual(chosen.events, [{type: 'StartingLocationChosen', playerId: firstChooser, locationId: firstLocation}])
    assert.equal((await handler(request(nextChooser, 1, choice(firstLocation)))).status, 409)

    const stale = await handler(request(nextChooser, 0, choice(secondLocation)))
    assert.equal(stale.status, 409)
    const conflict = await stale.json()
    assert.equal(conflict.code, 'VERSION_CONFLICT')
    assert.equal(conflict.game.stateVersion, 1)
    assert.deepEqual(Object.keys(conflict.game.projection.privateGoals.goalsByPlayer), [nextChooser])
    assert.ok(!('snapshot' in conflict.game) && !('seed' in conflict.game.projection.config))

    const second = await (await handler(request(nextChooser, 1, choice(secondLocation)))).json()
    assert.equal(second.stateVersion, 2)
    assert.equal(second.projection.setupStage, 'complete')
    assert.equal((await handler(request(member, 2, startGame))).status, 403)
    const started = await (await handler(request(owner, 2, startGame))).json()
    assert.equal(started.stateVersion, 3)
    assert.equal(started.projection.phase, 'regular_play')
    assert.equal(started.projection.activePlayerId, started.projection.firstPlayerId)
    assert.deepEqual(started.events.map((event: {type: string}) => event.type), ['GameStarted', 'RoundStarted', 'TurnStarted'])
    assert.deepEqual(Object.keys(started.projection.privateGoals.goalsByPlayer), [owner])
    assert.deepEqual(await (await handler(retry)).json(), chosen)
    assert.equal(journal.size, 3)

    const state = restoreGameState(snapshot)
    const active = state.activePlayerId!
    const other = active === owner ? member : owner
    const artist = state.artistSetup.slots.find((item: {bonus?: {reward: string}}) =>
      item.bonus?.reward === 'COINS' || item.bonus?.reward === 'INFLUENCE')!
    const turn = (playerId: string, artistId: string) => ({
      type: 'perform_turn', playerId,
      movement: {category: 'movement', locationId: 'LOC-ARTISTS_COLONY'},
      locationAction: {category: 'location_action', openArtist: {playerId: other, artistId}},
    })
    assert.equal((await handler(request(active, 3, turn(other, artist.artistId)))).status, 403)
    assert.equal((await handler(request(other, 3, turn(other, artist.artistId)))).status, 403)
    const rejected = await handler(request(active, 3, turn(active, 'not-an-artist')))
    assert.equal(rejected.status, 409)
    assert.equal((await rejected.json()).game.stateVersion, 3)
    assert.equal(journal.size, 3)
    const turnRequest = request(active, 3, turn(active, artist.artistId))
    const turnRetry = turnRequest.clone()
    const accepted = await handler(turnRequest)
    assert.equal(accepted.status, 200)
    const confirmed = await accepted.json()
    assert.equal(confirmed.stateVersion, 4)
    assert.equal(confirmed.turnSubmitted, false)
    assert.equal(confirmed.projection.activePlayerId, other)
    assert.deepEqual(confirmed.events.slice(-2).map((event: {type: string}) => event.type), ['TurnEnded', 'TurnStarted'])
    assert.deepEqual(Object.keys(confirmed.projection.privateGoals.goalsByPlayer), [active])
    assert.equal(confirmed.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active).contract.artistId, artist.artistId)
    assert.equal(confirmed.events[0].type, 'GalleristMoved')
    assert.ok(confirmed.events.some((event: {type: string}) => event.type === 'ArtistOpened'))
    const openedArtistState = restoreGameState(snapshot)
    assert.deepEqual(await (await handler(turnRetry)).json(), confirmed)
    assert.equal((await handler(request(active, 4, turn(active, artist.artistId)))).status, 403)
    assert.equal(journal.size, 4)

    snapshot = state
    automaticTurnAdvance = false
    const savedWithoutHandoff = await (await handler(request(active, stateVersion, turn(active, artist.artistId)))).json()
    assert.equal(savedWithoutHandoff.turnSubmitted, true)
    assert.equal(savedWithoutHandoff.projection.activePlayerId, active)
    assert.ok(!savedWithoutHandoff.events.some((event: {type: string}) => event.type === 'TurnEnded'))
    const legacyAdvance = await (await handler(request(active, stateVersion, {type: 'advanceTurn'}))).json()
    assert.equal(legacyAdvance.turnSubmitted, false)
    assert.equal(legacyAdvance.projection.activePlayerId, other)
    automaticTurnAdvance = true

    // Independent scenarios begin with the same live ordinary-turn position.
    for (const accept of [true, false]) {
      snapshot = state
      turnSubmitted = false
      const version = stateVersion
      const assistantId = accept ? state.playerBoards.find((board: {playerId: string}) => board.playerId === active)!.assistants.assistantOfficeIds[0] : undefined
      const prepare = {type: 'revealOrders', turn: {
        type: 'perform_turn', playerId: active, movement: {category: 'movement', locationId: 'LOC-SALES_OFFICE', assistantId},
        locationAction: {category: 'location_action', receiveOrder: {orderActions: [{typeAction: 'REFRESH'}]}},
      }}
      assert.equal((await handler(request(other, version, prepare))).status, 403)
      const revealRequest = request(active, version, prepare)
      const revealRetry = revealRequest.clone()
      const opened = await handler(revealRequest)
      assert.equal(opened.status, 200)
      const openedView = await opened.json()
      assert.equal(openedView.stateVersion, version + 1)
      assert.equal(openedView.turnSubmitted, false)
      assert.equal(openedView.orderReveal.allowsManagement, true)
      assert.deepEqual(openedView.orderReveal.movement, assistantId ? {assistantId} : undefined)
      assert.deepEqual(openedView.orderReveal.slots, [1, 2, 3].map(slot => ({slot, occupied: false})))
      assert.deepEqual(openedView.events, [])
      assert.deepEqual(snapshot, state)
      assert.notDeepEqual(openedView.projection.orderMarket.visibleOrders, state.orderMarket.visibleOrders)
      assert.deepEqual(await (await handler(revealRetry)).json(), openedView)

      const blocked = await handler(request(active, version + 1, turn(active, artist.artistId)))
      assert.equal(blocked.status, 409)
      const blockedView = (await blocked.json()).game
      assert.deepEqual(blockedView.projection.orderMarket.visibleOrders, openedView.projection.orderMarket.visibleOrders)
      assert.deepEqual(blockedView.orderReveal, openedView.orderReveal)
      const newOrder = openedView.projection.orderMarket.visibleOrders[1]
      const finalize = {type: 'finishOrderReveal',
        orderAction: accept ? {typeAction: 'ACCEPT_ORDER', orderId: newOrder, orderSlot: 1} : {typeAction: 'DECLINE'}}
      const settled = await handler(request(active, version + 1, finalize))
      assert.equal(settled.status, 200)
      const finalView = await settled.json()
      assert.equal(finalView.stateVersion, version + 2)
      assert.equal(finalView.turnSubmitted, false)
      assert.equal(finalView.projection.activePlayerId, other)
      assert.ok(!finalView.orderReveal)
      assert.equal(finalView.events[0].type, assistantId ? 'AssistantLeftAtLocation' : 'GalleristMoved')
      assert.ok(finalView.events.some((event: {type: string}) => event.type === 'OrderMarketRefreshed'))
      if (accept) {
        const finalBoard = finalView.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active)
        assert.equal(finalBoard.boardOrders[1].orderId, newOrder)
        assert.ok(finalView.events.some((event: {type: string}) => event.type === 'OrderTaken'))
      } else {
        assert.deepEqual(finalView.projection.orderMarket.visibleOrders, openedView.projection.orderMarket.visibleOrders)
      }
    }

    async function perform(locationId: string, locationAction: Record<string, unknown>, management?: unknown) {
      turnSubmitted = false
      orderReveal = undefined
      const current = {...restoreGameState(snapshot), activePlayerId: active}
      snapshot = current
      const requestBody = {
        type: 'perform_turn', playerId: current.activePlayerId, movement: {category: 'movement', locationId},
        locationAction: {category: 'location_action', ...locationAction}, management,
      }
      const result = await handler(request(current.activePlayerId!, stateVersion, requestBody))
      const output = await result.json()
      assert.equal(result.status, 200, JSON.stringify(output))
      stateVersion = output.stateVersion
      return output
    }

    const open = state.artistMarket.slots.find((item: {isOpen: boolean}) => item.isOpen)!
    const artwork = state.artworkMarket.openArtworksByGenre[open.genre].artwork
    const ticketSelection = (reward: string) => reward === 'DIFF2' || reward === 'R+(B/W)' || reward === 'B+(R/W)' ? ['B', 'R']
      : reward === 'ANY' ? ['W'] : undefined
    snapshot = state
    const bought = await perform('LOC-ARTISTS_COLONY', {
      artworkPurchase: {playerId: active, artistId: open.artistId, purchaseType: 'regular', requestedTicketColors: ticketSelection(artwork.ticketReward)},
    })
    assert.ok(bought.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active)
      .gallery.artworkSlots.some((work: {artworkId: string} | null) => work?.artworkId === artwork.id))

    const boughtState = restoreGameState(snapshot)
    const oldPosition = state.playerBoards.find((board: {playerId: string}) => board.playerId === active)!.galleristPosition
    snapshot = {...openedArtistState, playerBoards: openedArtistState.playerBoards.map((board: {playerId: string}) =>
      board.playerId === active ? {...board, galleristPosition: oldPosition} : board)}
    const contractWork = state.artworkMarket.openArtworksByGenre[artist.genre].artwork
    const contracted = await perform('LOC-ARTISTS_COLONY', {
      artworkPurchase: {playerId: active, artistId: artist.artistId, purchaseType: 'contract', requestedTicketColors: ticketSelection(contractWork.ticketReward)},
    })
    const contractBoard = contracted.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active)
    assert.equal(contractBoard.contract, null)
    assert.equal(contractBoard.gallery.artworkSlots[0].artworkId, contractWork.id)
    const orderId = (Object.values(boughtState.orderMarket.visibleOrders) as string[]).find(id =>
      setupComponentCatalog.orders.some((item: {id: string, genre: string}) => item.id === id && item.genre === open.genre))!
    const saleState = Reflect.apply(receiveOrder, null, [boughtState, active, 'ACCEPT_ORDER', orderId, '1']).state
    snapshot = saleState
    const sold = await perform('LOC-SALES_OFFICE', {artworkSale: {
      playerId: active, orderId, artworkId: artwork.id, orderRewardSide: 'coins',
    }})
    assert.equal(sold.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active).boardOrders[1].orderStatus, 'completed')
    const soldState = restoreGameState(snapshot)

    snapshot = boughtState
    const promoted = await perform('LOC-MEDIA_CENTER', {advertisingArtist: {playerId: active, artistId: open.artistId}})
    assert.ok(promoted.events.some((event: {type: string}) => event.type === 'ArtistPromoted'))
    snapshot = boughtState
    const hired = await perform('LOC-MEDIA_CENTER', {hireAssistants: {playerId: active, countAssistants: 1}})
    assert.ok(hired.events.some((event: {type: string}) => event.type === 'AssistantsHired'))

    const playerBoard = boughtState.playerBoards.find((board: {playerId: string}) => board.playerId === active)!
    const assistantId = playerBoard.assistants.assistantOfficeIds[0]
    snapshot = boughtState
    const cell = setupComponentCatalog.marketBidCells.find((item: {column: number, bid: number}) => item.column === 1 && item.bid === 1)!
    const bid = await perform('LOC-INTERNATIONAL_MARKET', {placeAuctionBid: {
      playerId: active, cellId: cell.id, assistantId, assistantSource: 'office', choices: {requestedTicketColors: ['W']},
    }})
    assert.ok(bid.events.some((event: {type: string}) => event.type === 'AssistantPlacedOnMarket'))

    const rep = boughtState.internationalMarket.marketReputationCells.find((item: {column: number, genre: string}) =>
      item.column === 1 && item.genre === open.genre)!
    const slot = setupComponentCatalog.boardReputationCells.find((item: {reward: string}) => item.reward === 'COINS')!
    const occupiedSlot = setupComponentCatalog.boardReputationCells.find((item: {reward: string}) => item.reward === 'INFLUENCE')!
    const [existingToken, ...remainingReputationTokenIds] = boughtState.internationalMarket.remainingReputationTokenIds
    assert.ok(existingToken)
    snapshot = {...boughtState,
      internationalMarket: {...boughtState.internationalMarket, remainingReputationTokenIds},
      playerBoards: boughtState.playerBoards.map((board: {playerId: string}) => board.playerId === active
        ? {...board, boardReputationTokens: {[occupiedSlot.id]: existingToken}}
        : board),
    }
    const visitor = boughtState.vestibuleVisitors.find((item: {playerId: string}) => item.playerId === active)!.vestibuleVisitor
    const claimed = await perform('LOC-INTERNATIONAL_MARKET', {claimReputationToken: {
      playerId: active, cellId: rep.cellId, boardCellId: slot.id, visitorId: visitor.id, assistantId, assistantSource: 'office',
    }})
    assert.deepEqual(claimed.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active)
      .boardReputationTokens, {[occupiedSlot.id]: existingToken, [slot.id]: rep.tokenId})

    const management = {timing: 'before_location', command: {category: 'management_action',
      orderCardReward: {orderSlot: 1, assistantId, assistantSource: 'office'}}}
    snapshot = soldState
    const managed = await perform('LOC-MEDIA_CENTER', {hireAssistants: {playerId: active, countAssistants: 1}}, management)
    assert.ok(managed.events.findIndex((event: {type: string}) => event.type === 'ManagementActionStarted') <
      managed.events.findIndex((event: {type: string}) => event.type === 'AssistantsHired'))

    const staged = structuredClone(boughtState)
    const rewardId = 'ORDER-02'
    const oldOrder = staged.orderMarket.visibleOrders[1]
    staged.orderMarket.visibleOrders[1] = rewardId
    staged.orderMarket.remainingOrderIds = staged.orderMarket.remainingOrderIds.map((id: string) => id === rewardId ? oldOrder : id)
    const withReward = Reflect.apply(receiveOrder, null, [staged, active, 'ACCEPT_ORDER', rewardId, '1']).state
    snapshot = {...withReward, activePlayerId: active, players: withReward.players.map((player: {id: string}) =>
      player.id === active ? {...player, status: 'WAITING'} : player)}
    turnSubmitted = false
    const beforeNestedReveal = stateVersion
    const nested = await handler(request(active, beforeNestedReveal, {type: 'revealOrders', source: 'management', turn: {
      type: 'perform_turn', playerId: active, movement: {category: 'movement', locationId: 'LOC-MEDIA_CENTER'},
      locationAction: {category: 'location_action', hireAssistants: {playerId: active, countAssistants: 1}},
      management: {timing: 'after_location', command: {category: 'management_action',
        orderCardReward: {orderSlot: 1, assistantId, assistantSource: 'office', choices: {
          orderActions: [{typeAction: 'REFRESH'}, {typeAction: 'DECLINE'}],
        }}}},
    }}))
    assert.equal(nested.status, 200)
    const nestedView = await nested.json()
    assert.equal(nestedView.orderReveal.allowsManagement, false)
    assert.deepEqual(nestedView.orderReveal.slots, [{slot: 2, occupied: false}, {slot: 3, occupied: false}])
    const nestedChoice = nestedView.projection.orderMarket.visibleOrders[1]
    const acceptedNested = await handler(request(active, beforeNestedReveal + 1, {
      type: 'finishOrderReveal', orderAction: {typeAction: 'ACCEPT_ORDER', orderId: nestedChoice, orderSlot: 2},
    }))
    const nestedResult = await acceptedNested.json()
    assert.equal(acceptedNested.status, 200, JSON.stringify(nestedResult))
    assert.equal(nestedResult.projection.playerBoards.find((board: {playerId: string}) => board.playerId === active)
      .boardOrders[2].orderId, nestedChoice)
    const nestedEvents = nestedResult.events.map((event: {type: string}) => event.type)
    assert.ok(nestedEvents.indexOf('AssistantsHired') < nestedEvents.indexOf('ManagementActionStarted'))
    assert.ok(nestedEvents.indexOf('ManagementActionStarted') < nestedEvents.indexOf('OrderMarketRefreshed'))

    snapshot = {...state, playerBoards: state.playerBoards.map((board: TestBoard) => ({
      ...board, galleristPosition: board.playerId === other ? 'LOC-SALES_OFFICE' : 'HOME',
    }))}
    turnSubmitted = false
    orderReveal = undefined
    const advance = {type: 'advanceTurn'}
    assert.equal((await handler(request(active, stateVersion, advance))).status, 409)
    const ejects = await handler(request(active, stateVersion, {
      type: 'perform_turn', playerId: active, movement: {category: 'movement', locationId: 'LOC-SALES_OFFICE'},
      locationAction: {category: 'location_action', receiveOrder: {orderActions: [
        {typeAction: 'ACCEPT_ORDER', orderId: state.orderMarket.visibleOrders[1], orderSlot: 1},
      ]}},
    }))
    const ejected = await ejects.json()
    assert.equal(ejects.status, 200, ejected.error)
    assert.equal(ejected.projection.pendingEjectionOpportunity.playerId, other)
    assert.equal((await handler(request(active, stateVersion, advance))).status, 409)
    assert.equal((await handler(request(active, stateVersion, {type: 'declineEjectionOpportunity'}))).status, 403)

    const beforeReputation = restoreGameState(snapshot)
    snapshot = {...beforeReputation, playerBoards: beforeReputation.playerBoards.map((board: TestBoard) => board.playerId === active
      ? {...board, thirdPartitionReputationTokenId: null,
        reputationTokenArtworkIds: {[board.thirdPartitionReputationTokenId!]: 'fixture-artwork'}}
      : board)}
    assert.equal((await handler(request(other, stateVersion, {type: 'declineEjectionOpportunity'}))).status, 409)
    const visitorId = beforeReputation.vestibuleVisitors.find((visitor: {playerId: string}) => visitor.playerId === active)?.vestibuleVisitor.id
    const reputation = {type: 'resolveStartingReputation', request: {boardCellId: 'BOARD-REP-R2-L', visitorId}}
    assert.equal((await handler(request(other, stateVersion, reputation))).status, 409)
    const resolved = await handler(request(active, stateVersion, reputation))
    const resolvedView = await resolved.json()
    assert.equal(resolved.status, 200, resolvedView.error)
    assert.equal(resolvedView.projection.pendingStartingReputation, false)
    assert.equal(resolvedView.turnSubmitted, true)
    assert.equal(resolvedView.projection.pendingEjectionOpportunity.playerId, other)

    const revealEjected = await handler(request(other, stateVersion, {
      type: 'revealEjectionOrders', action: {type: 'applyEjectionLocationAction',
        command: {category: 'location_action', receiveOrder: {orderActions: [{typeAction: 'REFRESH'}, {typeAction: 'DECLINE'}]}}},
    }))
    const revealedEjection = await revealEjected.json()
    assert.equal(revealEjected.status, 200, revealedEjection.error)
    assert.equal(revealedEjection.orderReveal.ejection, true)
    assert.equal(revealedEjection.turnSubmitted, true)
    assert.deepEqual(revealedEjection.events, [])
    const newOrder = revealedEjection.projection.orderMarket.visibleOrders[1]
    const chooseEjected = {type: 'finishEjectionOrderReveal', orderAction: {typeAction: 'ACCEPT_ORDER', orderId: newOrder, orderSlot: 1}}
    assert.equal((await handler(request(active, stateVersion, chooseEjected))).status, 403)
    const finishEjected = request(other, stateVersion, chooseEjected)
    const finishEjectedRetry = finishEjected.clone()
    const acceptedEjection = await handler(finishEjected)
    const acceptedEjectionView = await acceptedEjection.json()
    assert.equal(acceptedEjection.status, 200, acceptedEjectionView.error)
    assert.equal(acceptedEjectionView.projection.pendingEjectionOpportunity, null)
    const ejectedBoard = acceptedEjectionView.projection.playerBoards.find((board: {playerId: string}) => board.playerId === other)
    assert.equal(ejectedBoard.galleristPosition, 'HOME')
    assert.equal(ejectedBoard.boardOrders[1].orderId, newOrder)
    assert.equal(acceptedEjectionView.projection.activePlayerId, other)
    assert.equal(acceptedEjectionView.turnSubmitted, false)
    assert.deepEqual(await (await handler(finishEjectedRetry)).json(), acceptedEjectionView)
    assert.equal((await handler(request(other, stateVersion, advance))).status, 409)

    let ending = triggerGameEnd({...state, ticketOfficeEmptyReached: true, visitorBagEmptyReached: true}).state
    while (ending.phase === 'ending_current_round') ending = advanceTurn(ending).state
    const firstPlayer = 'firstPlayerId' in ending ? ending.firstPlayerId : ''
    const firstIndex = ending.players.findIndex((player: {id: string}) => player.id === firstPlayer)
    const lastInRound = ending.players[(firstIndex + ending.players.length - 1) % ending.players.length]!
    const bidder = other
    const bidCell = setupComponentCatalog.marketBidCells.find((cell: {id: string}) => cell.id === 'MARKET-BID-C1-B1')!
    snapshot = {...ending, activePlayerId: lastInRound.id,
      internationalMarket: {...ending.internationalMarket, marketAssistants: [{playerId: bidder, cellId: bidCell.id, bid: bidCell.bid, assistantId: 'ASSISTANT-1'}]},
      playerBoards: ending.playerBoards.map((board: TestBoard) => board.playerId === bidder ? {...board, assistants: {
        ...board.assistants, office: board.assistants.office - 1,
        assistantOfficeIds: board.assistants.assistantOfficeIds.filter(id => id !== 'ASSISTANT-1'),
      }} : board)}
    turnSubmitted = true
    const afterFinalTurn = await (await handler(request(lastInRound.id, stateVersion, advance))).json()
    assert.equal(afterFinalTurn.projection.finalScoringStage, 'market_leadership')
    const score = {type: 'advanceFinalScoring'}
    const stage = async (viewer: string, action: unknown = score) => {
      const reply = await handler(request(viewer, stateVersion, action))
      const view = await reply.json()
      assert.equal(reply.status, 200, view.error)
      return view
    }
    for (const expected of ['reputation', 'exhibition', 'auction']) {
      assert.equal((await stage(owner)).projection.finalScoringStage, expected)
    }
    const auctionStatus = await handler(request(bidder, stateVersion, score))
    assert.equal(auctionStatus.status, 409)
    const auction = (await auctionStatus.json()).game.finalAuctionChoice
    assert.equal(auction.playerId, bidder)
    assert.ok(auction.artworks.every((artwork: {coins: number}) => Number.isSafeInteger(artwork.coins) && artwork.coins >= 0))
    const auctionAction = {type: 'advanceFinalScoring', choice: {playerId: bidder, artworkId: auction.artworks[0].id, goalType: 'curator'}}
    assert.equal((await handler(request(active, stateVersion, auctionAction))).status, 403)
    const awarded = await stage(bidder, auctionAction)
    assert.equal(awarded.projection.finalScoringStage, 'curator')
    assert.deepEqual(awarded.events.find((event: {type: string}) => event.type === 'CoinsReceived'),
      {type: 'CoinsReceived', playerId: bidder, coinsReceived: auction.artworks[0].coins})
    for (const expected of ['dealer', 'influence', 'complete']) {
      assert.equal((await stage(member)).projection.finalScoringStage, expected)
    }
    const finished = await stage(owner)
    assert.equal(finished.projection.phase, 'finished')
    assert.ok(finished.projection.winnerIds.length)
    assert.equal((await handler(request(owner, stateVersion, score))).status, 409)

    const bot = '77777777-7777-4777-8777-777777777777'
    const mixedPlayers = [
      {id: owner, kind: 'human', name: 'анна'}, {id: member, kind: 'human', name: 'борис'},
      {id: bot, kind: 'bot', name: 'Бот'},
    ]
    const botSetup = Array.from({length: 16}, (_, seed) =>
      createGame({gameId, config: {seed, playerCount: 3}, players: mixedPlayers}).state)
      .find(item => item.currentStartingLocationPlayerId === bot)!
    snapshot = botSetup
    orderReveal = undefined
    turnSubmitted = false
    const botVersion = stateVersion
    const botAction = {type: 'chooseBotStartingLocation'}
    assert.equal((await handler(request(member, botVersion, botAction))).status, 403)
    assert.equal((await handler(request(owner, botVersion, choice(botSetup.availableStartingLocationIds[0])))).status, 403)
    const botRequest = request(owner, botVersion, botAction)
    const botRetry = botRequest.clone()
    const botResult = await handler(botRequest)
    assert.equal(botResult.status, 200)
    const botView = await botResult.json()
    assert.equal(botView.stateVersion, botVersion + 1)
    assert.notEqual(botView.projection.currentStartingLocationPlayerId, bot)
    assert.deepEqual(botView.events, [{type: 'StartingLocationChosen', playerId: bot,
      locationId: botSetup.availableStartingLocationIds[0]}])
    assert.deepEqual(await (await handler(botRetry)).json(), botView)
    assert.equal((await handler(request(owner, stateVersion, botAction))).status, 409)
  } finally {
    Deno.serve = originalServe
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) Deno.env.delete(key)
      else Deno.env.set(key, value)
    }
  }
})
