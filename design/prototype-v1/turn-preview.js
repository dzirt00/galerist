// WEB-019 is an interaction mockup. These choices describe one example position.
if (location.hash === '#turn-design') showTurnPreview()

function showTurnPreview() {
  const locations = [
    { selector: '.artist-hit', label: 'Сообщество художников', actions: [
      {label: 'Открыть художника', field: 'Закрытый художник', choices: ['Э. Валь · цифровое искусство', 'А. Норд · фотография'],
        effect: 'Художник откроется. Вы получите бонус открытия и поместите подпись на свой контракт.'},
      {label: 'Купить работу', field: 'Работа и подпись', choices: ['Верхняя работа в стопке живописи · подпись Л. Орлова'],
        effect: 'Движок определит цену, билеты, посетителей на площадь и прирост известности. Покупка по контракту станет доступна, когда на нём будет подпись выбранного художника.'},
    ]},
    { selector: '.media-hit', label: 'Медиацентр', actions: [
      {label: 'Рекламировать художника', field: 'Открытый художник', choices: ['Л. Орлов · следующий уровень 2'],
        effect: 'Вы потратите 2 влияния. Затем применятся награда нового уровня и прирост известности.'},
      {label: 'Нанять помощников', field: 'Количество из очереди найма', choices: ['1 помощник', '2 помощника'],
        effect: 'Помощники займут свободные места офиса. Оплата и награды будут применены в порядке найма.'},
    ]},
    { selector: '.sales-hit', label: 'Отдел продаж', actions: [
      {label: 'Получить заказ', field: 'Открытый заказ и клетка планшета', choices: ['Цифровое искусство · свободная клетка 1', 'Скульптура · свободная клетка 2'],
        effect: 'Выбранный заказ попадёт на планшет. Получение заказа возможно без обновления. Раскрытие новых карт требует отдельного подтверждения, после которого можно отказаться от заказа.'},
      {label: 'Продать работу', field: 'Работа и подходящий заказ', choices: ['Красная линия · заказ на живопись'],
        effect: 'Работа перейдёт в проданные, подпись вернётся художнику, а заказ перевернётся. Выберите посетителя для возврата на площадь.',
        extra: {label: 'Посетитель и верхняя награда заказа', choices: ['Коллекционер · монеты', 'Коллекционер · влияние']}},
    ]},
    { selector: '.market-hit', label: 'Международный рынок', actions: [
      {label: 'Получить жетон репутации', field: 'Клетка рынка', choices: ['Живопись · колонка 1'],
        extra: {label: 'Клетка планшета и посетитель', choices: ['Клетка 1 · инвестор на площадь']}},
      {label: 'Сделать ставку', field: 'Клетка аукциона', choices: ['Колонка 1 · 3 монеты']},
    ]},
  ]
  const management = [
    'Знаменитость: площадь → ваш вестибюль за розовый билет',
    'Получить награду заказа на живопись с помощью помощника из офиса',
  ]
  const byId = id => document.getElementById(id)
  const app = document.querySelector('.app')
  const sidebar = app.querySelector('.sidebar')
  const detail = byId('detail')
  const controls = sidebar.querySelector('.side-controls')
  const heading = sidebar.querySelector('.eyebrow')
  const title = app.querySelector('.status h1')
  document.body.classList.add('turn-preview')
  app.querySelector('.topnav a').hidden = true
  app.querySelector('.resources > span:last-child').hidden = true
  app.querySelector('.market-cell.chosen')?.classList.remove('chosen')

  const demo = document.createElement('label')
  demo.innerHTML = 'Сценарий <select id="turn-scenario"><option value="active">Ваш ход</option><option value="waiting">Ход другого игрока</option><option value="rejected">Сервер отклоняет ход</option><option value="offline">Ответ потерян</option><option value="market">Ход с международным рынком</option></select>'
  app.querySelector('.topnav').prepend(demo)

  const content = document.createElement('div')
  content.id = 'turn-content'
  detail.after(content)
  const status = document.createElement('p')
  status.className = 'turn-notice'
  status.setAttribute('role', 'status')
  const error = document.createElement('p')
  error.className = 'turn-notice'
  error.id = 'turn-error'
  error.setAttribute('role', 'alert')
  controls.before(status, error)
  controls.classList.add('turn-controls')
  controls.innerHTML = '<button type="button" class="primary" id="turn-confirm">Подтвердить ход</button><button type="button" id="turn-undo">Отменить шаг</button><button type="button" id="turn-clear">Сбросить черновик</button>'

  const dialog = document.createElement('dialog')
  dialog.className = 'turn-dialog'
  dialog.setAttribute('aria-labelledby', 'turn-dialog-title')
  dialog.innerHTML = '<h2 id="turn-dialog-title">Подтвердить ход?</h2><ol></ol><p>После подтверждения и проверки ход появится в общем журнале.</p><form method="dialog"><menu><button type="submit" value="back" autofocus>Вернуться к черновику</button><button type="submit" value="send">Отправить ход</button></menu></form>'
  app.append(dialog)

  const scenario = byId('turn-scenario')
  const confirm = byId('turn-confirm')
  const undo = byId('turn-undo')
  const clear = byId('turn-clear')
  const actionButtons = locations.map(item => app.querySelector(item.selector))
  const initialDraft = {destination: null, action: null, choice: '', extra: '', timing: '', management: ''}
  let draft = initialDraft
  let history = []
  let view = 'draft'
  let active = true
  let sending = false
  let awaitingRetry = false
  let version = 7
  let journal = []
  let timeout

  const canEdit = () => active && !sending && !awaitingRetry
  const canConfirm = () => canEdit() && Boolean(draft.choice && (!draft.action.extra || draft.extra) && (!draft.timing || draft.management))
  const occupiedLocation = () => locations[scenario.value === 'market' ? 1 : 3]
  const unavailableReason = item => item === occupiedLocation() ? 'Ваш галерист уже в этой локации.' : ''

  function button(label, handler, {selected = false, reason = ''} = {}) {
    const control = document.createElement('button')
    control.type = 'button'
    control.className = 'turn-option'
    control.textContent = label
    control.setAttribute('aria-pressed', String(selected))
    control.disabled = !canEdit() || Boolean(reason)
    control.addEventListener('click', handler)
    if (!reason) return control

    const option = document.createElement('div')
    const explanation = document.createElement('small')
    explanation.className = 'turn-reason'
    explanation.textContent = reason
    explanation.id = 'turn-location-reason'
    control.setAttribute('aria-describedby', explanation.id)
    option.append(control, explanation)
    return option
  }

  function element(tag, value) {
    const node = document.createElement(tag)
    node.textContent = value
    return node
  }

  function select(id, title, placeholder, options, value, handler) {
    const group = document.createElement('div')
    const label = element('label', title)
    label.className = 'turn-label'
    label.htmlFor = id
    const field = document.createElement('select')
    field.id = id
    field.add(new Option(placeholder, ''))
    for (const option of options) field.add(new Option(option))
    field.value = value
    field.disabled = !canEdit()
    field.addEventListener('change', () => handler(field.value))
    group.append(label, field)
    return group
  }

  function steps() {
    const main = draft.action ? [draft.action.label, draft.choice, draft.extra].filter(Boolean).join(' · ') : ''
    return [
      draft.timing === 'До действия локации' && draft.management,
      draft.destination && 'Перемещение → ' + draft.destination.label,
      main,
      draft.timing === 'После действия локации' && draft.management,
    ].filter(Boolean)
  }

  function update(patch, focus) {
    if (!canEdit()) return
    history.push(draft)
    draft = {...draft, ...patch}
    error.textContent = ''
    changeView('draft')
    if (focus) byId(focus)?.focus()
  }

  function chooseLocation(destination) {
    if (!unavailableReason(destination) && draft.destination !== destination) {
      update({destination, action: null, choice: '', extra: ''}, 'turn-action-0')
    } else {
      changeView('draft')
    }
  }

  function render() {
    const inspecting = view === 'detail'
    heading.textContent = inspecting ? 'ИГРОВОЕ ПОЛЕ' : 'ОБЫЧНЫЙ ХОД · ВЕРСИЯ ' + version
    title.textContent = active ? 'Ваш ход, Артём' : 'Ход Марии'
    detail.hidden = !inspecting
    content.hidden = inspecting
    confirm.textContent = awaitingRetry ? 'Повторить отправку' : 'Подтвердить ход'
    confirm.disabled = sending || (!awaitingRetry && !canConfirm())
    undo.disabled = clear.disabled = !canEdit() || history.length === 0
    controls.hidden = !active
    actionButtons.forEach((hotspot, index) => {
      hotspot.setAttribute('aria-disabled', String(!canEdit() || Boolean(unavailableReason(locations[index]))))
      hotspot.setAttribute('aria-pressed', String(active && draft.destination === locations[index]))
    })
    if (inspecting) return

    content.replaceChildren()
    if (view === 'journal') {
      content.append(element('h2', 'Подтверждённый журнал'))
      if (journal.length === 0) content.append(element('p', 'После открытия макета подтверждённых ходов ещё нет.'))
      for (const entry of journal) {
        content.append(element('h3', 'Артём · версия ' + entry.version))
        const list = document.createElement('ol')
        list.append(...entry.steps.map(step => element('li', step)))
        content.append(list)
      }
      return
    }
    if (!active) {
      content.append(element('h2', 'Ожидание хода'), element('p', 'Мария выбирает действие. Здесь появится её подтверждённый ход.'))
      return
    }

    content.append(element('h2', 'Черновик хода'))
    content.append(element('h3', 'Перемещение галериста'))
    const destinations = document.createElement('div')
    destinations.className = 'turn-options'
    for (const [index, item] of locations.entries()) {
      const option = button(item.label, () => chooseLocation(item), {selected: draft.destination === item, reason: unavailableReason(item)})
      if (option instanceof HTMLButtonElement) option.id = 'turn-location-' + index
      destinations.append(option)
    }
    content.append(destinations)

    if (draft.destination) {
      content.append(element('h3', 'Действие локации'))
      const actions = document.createElement('div')
      actions.className = 'turn-options'
      draft.destination.actions.forEach((action, index) => {
        const option = button(action.label, () => update({action, choice: '', extra: ''}, 'turn-choice'), {selected: draft.action === action})
        option.id = 'turn-action-' + index
        actions.append(option)
      })
      content.append(actions)
    }
    if (draft.action) {
      const action = draft.action
      content.append(select('turn-choice', action.field, 'Выберите вариант', action.choices, draft.choice,
        choice => update({choice, extra: ''}, 'turn-choice')))
      if (action.extra && draft.choice) {
        content.append(select('turn-extra', action.extra.label, 'Выберите вариант', action.extra.choices, draft.extra,
          extra => update({extra}, 'turn-extra')))
      }
      if (action.effect) content.append(element('p', action.effect))
    }

    content.append(select('turn-timing', 'Управление', 'Без управления', ['До действия локации', 'После действия локации'],
      draft.timing, timing => update({timing, management: ''}, 'turn-timing')))
    if (draft.timing) {
      content.append(select('turn-management', 'Действие управления', 'Выберите действие', management, draft.management,
        choice => update({management: choice}, 'turn-management')))
    }
  }

  function changeView(next) {
    if (next !== view) content.scrollTop = 0
    view = next
    render()
  }

  function resetDraft() {
    draft = initialDraft
    history = []
    changeView('draft')
  }

  function send() {
    sending = true
    error.textContent = ''
    status.textContent = 'Отправляем ход…'
    render()
    timeout = window.setTimeout(() => {
      sending = false
      status.textContent = ''
      if (scenario.value === 'offline' && !awaitingRetry) {
        awaitingRetry = true
        error.textContent = 'Ответ не получен. Повторите отправку этого хода.'
        render()
        return
      }
      awaitingRetry = false
      version += 1
      if (scenario.value === 'rejected') {
        error.textContent = 'Партия обновилась во время вашего выбора. Проверьте актуальную версию и соберите ход заново.'
        resetDraft()
        return
      }
      journal.push({version, steps: steps()})
      active = false
      resetDraft()
      status.textContent = 'Ход подтверждён. Теперь ход Марии.'
    }, 850)
  }

  document.addEventListener('click', event => {
    const target = event.target.closest('button')
    if (!target || !app.contains(target)) return
    const locationIndex = actionButtons.indexOf(target)
    if (locationIndex !== -1) {
      event.stopImmediatePropagation()
      if (canEdit()) chooseLocation(locations[locationIndex])
      return
    }
    if (target.id === 'journal') {
      event.stopImmediatePropagation()
      changeView(view === 'journal' ? 'draft' : 'journal')
      return
    }
    if (target.matches('[data-detail], [data-bank]')) changeView('detail')
  }, true)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !dialog.open && view !== 'draft' && byId('player-overlay').hidden) changeView('draft')
  })
  const navigation = document.createElement('button')
  navigation.type = 'button'
  navigation.textContent = 'К ходу'
  navigation.addEventListener('click', () => changeView('draft'))
  app.querySelector('.topnav').append(navigation)

  undo.addEventListener('click', () => {
    if (!canEdit() || history.length === 0) return
    draft = history.pop()
    changeView('draft')
  })
  clear.addEventListener('click', resetDraft)
  confirm.addEventListener('click', () => {
    if (awaitingRetry) {
      send()
    } else if (canConfirm()) {
      dialog.querySelector('ol').replaceChildren(...steps().map(step => element('li', step)))
      dialog.returnValue = 'back'
      dialog.showModal()
    }
  })
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'send' && canConfirm()) send()
  })
  scenario.addEventListener('change', () => {
    window.clearTimeout(timeout)
    active = scenario.value !== 'waiting'
    sending = awaitingRetry = false
    version = 7
    journal = []
    status.textContent = error.textContent = ''
    resetDraft()
  })

  render()
}
