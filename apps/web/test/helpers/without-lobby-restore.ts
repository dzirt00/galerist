export function withoutLobbyRestore(invoke: (name: string, ...args: unknown[]) => unknown) {
  return (name: string, ...args: unknown[]) => {
    if (name.split('?', 1)[0] === 'get-games' || (name === 'start-game' && (args[0] as {method?: string})?.method === 'GET')) {
      return Promise.resolve({data: null, error: null})
    }
    return invoke(name, ...args)
  }
}
