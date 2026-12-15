import assert from 'node:assert/strict'
import {applyTurn, chooseBotStartingLocation, chooseBotTurn, createGame, startGame} from '@galerist/game-engine'
import {processAutomaticActions} from '../_shared/process-bots.ts'

Deno.test('automatic response saves the displaced bot and the resulting action together', async () => {
  const players = Array.from({length: 4}, (_, i) => ({id: String(i), name: 'Игрок ' + (i + 1), kind: 'bot'}))
  let {state} = createGame({gameId: 'simulation', config: {seed: 0, playerCount: 4}, players})
  while (state.currentStartingLocationPlayerId) state = chooseBotStartingLocation(state).state
  const start = startGame(state).state
  const pending = applyTurn(start, chooseBotTurn(start)).state
  const writes: Record<string, unknown>[] = []
  const admin = {
    rpc(name: string, args: Record<string, unknown>) {
      assert.equal(name, 'submit_bot_action')
      writes.push(args)
      // Stop after the first write, before advancing to the next bot.
      return {data: {outcome: 'unavailable'}, error: null}
    },
  } as unknown as Parameters<typeof processAutomaticActions>[0]
  await processAutomaticActions(admin, {
    snapshot: pending, turnSubmitted: true, stateVersion: 7, creatorId: '11111111-1111-4111-8111-111111111111',
  })
  assert.equal(writes.length, 1)
  const [write] = writes
  assert.equal(write.p_user_id, pending.pendingEjectionOpportunity.playerId)
  assert.equal(write.p_state_version, 7)
  const [action] = write.p_actions as {type: string}[]
  assert.equal(action.type, 'applyEjectionLocationAction')
  assert.equal((write.p_snapshot as typeof pending).pendingEjectionOpportunity, null)
  assert.ok((write.p_events as {type: string}[]).some(event => event.type === 'EjectionActionPerformed'))
})
