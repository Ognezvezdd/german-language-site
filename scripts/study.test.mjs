import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import ts from 'typescript'

// Load the browser-independent study modules on the same Node versions as the app.
const modules = {}
for (const name of ['storage', 'study', 'plan', 'mergeStudyState', 'sync', 'review', 'words']) {
  const source = await readFile(new URL(`../src/lib/${name}.ts`, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, (specifier) => modules[specifier])
  modules[`./${name}`] = exports
}

const { emptyState, localDateKey, normalizeLearningState } = modules['./storage']
const { dailyStudyIds, orderLessonWords, pendingStudyMistakes, quickStudyPlan, shortApproachSize, todayQueue, updateStudyMistakes } = modules['./study']
const { mergePendingStudyState, restoreSavedReviews } = modules['./mergeStudyState']
const { newReviewProgress, reviewCard, reviewTimingLabel } = modules['./review']
const { matchesLessonWord, parseLessonWordImport, parseWordImport } = modules['./words']

const first = '2020-12-07T08:00:00.000Z'
const second = '2020-12-07T09:00:00.000Z'
const third = '2020-12-07T10:00:00.000Z'
const german = { id: 'w7', direction: 'de-ru' }
const russian = { id: 'w7', direction: 'ru-de' }
const other = { id: 'w8', direction: 'de-ru' }
const words = Array.from({ length: 20 }, (_, rank) => ({ id: `w${rank}`, rank }))

function answer(state, entry, quality, at) {
  return { ...state, studyMistakes: updateStudyMistakes(state, entry, quality, at) }
}

test('older accounts retain lesson priority and get a default length of five', () => {
  const state = normalizeLearningState({
    lessonSets: [{
      id: 'lesson', lessonDate: '2020-12-07', createdAt: first, priorityUntil: third,
      wordIds: ['w8', 'w7'], difficultWordIds: [], masteredWordIds: [], practiceCount: 0,
    }],
    lessonImportance: { w7: { value: 3, updatedAt: first } },
  })
  assert.equal(shortApproachSize(state), 5)
  assert.deepEqual(pendingStudyMistakes(state, words), [])
  assert.deepEqual(todayQueue(words, state, Date.parse(second)).ids.slice(0, 3), ['w7', 'w8', 'w0'])
})

test('the selected length applies to short approaches and review-only approaches', () => {
  const review = Object.fromEntries(words.map(({ id }) => [id, { lastReviewedAt: first, dueAt: first }]))
  for (const value of [5, 8, 12]) {
    const state = { ...emptyState(), review, approachSize: { value, updatedAt: second } }
    assert.equal(dailyStudyIds('quick', words, state).length, value)
    assert.equal(dailyStudyIds('review', words, state).length, value)
  }
})

test('sync preserves independent mistakes and does not restore resolved ones', () => {
  let cloud = answer(emptyState(), german, 0, first)
  cloud = answer(cloud, russian, 2, second)
  let local = answer(cloud, german, 4, third)
  local = answer(local, other, 2, third)
  cloud = { ...cloud, approachSize: { value: 12, updatedAt: third } }
  local = { ...local, approachSize: { value: 8, updatedAt: second } }

  for (const merged of [mergePendingStudyState(cloud, local), mergePendingStudyState(local, cloud)]) {
    assert.deepEqual(pendingStudyMistakes(merged, words), [russian, other])
    assert.deepEqual(pendingStudyMistakes(merged, words.slice(0, 8)), [russian])
    assert.equal(shortApproachSize(merged), 12)
    assert.deepEqual(merged.review, {})
  }
  assert.equal(updateStudyMistakes(emptyState(), german, 5, first), undefined)
})

test('lesson search supports Russian translations and German keyboard variants', () => {
  const word = { raw: 'die schöne Straße', lemma: 'schöne Straße', translation: 'большой подъём', forms: 'nimmt teil' }
  for (const query of ['STRASSE', 'schoene', 'schone strasse', 'SCHÖNE  STRAẞE', 'подъем', 'большой', 'nimmt teil']) {
    assert(matchesLessonWord(word, query), query)
  }
  for (const query of ['большои', 'билет', 'ankommen']) assert(!matchesLessonWord(word, query), query)
})

test('lesson import parses explicit importance and optional forms for every word', () => {
  const options = { category: 'Занятие: Тренировка', lessonSetId: 'lesson' }
  const plainWord = 'bezahlen | оплачивать | глаг. | A1 | Kann ich mit Karte bezahlen? | Можно оплатить картой?'
  const { entries } = parseLessonWordImport([
    `${plainWord} | 1 | bezahlen · bezahlte · hat bezahlt`,
    'der Termin, -e | встреча | сущ. | A2 | Ich habe morgen einen Termin. | Завтра у меня встреча. | 3',
    `${plainWord} | 2`,
  ].join('\r\n'), options)
  assert.deepEqual(entries.map(({ importance }) => importance), [1, 3, 2])
  assert.equal(entries[0].word.forms, 'bezahlen · bezahlte · hat bezahlt')
  assert.equal(entries[1].word.article, 'der')
  assert.equal(entries[1].word.plural, '-e')
  assert.equal(entries[1].word.forms, undefined)
  assert(entries.every(({ word }) => word.lessonSetId === 'lesson' && word.category === options.category))

  const ids = entries.map(({ word }) => word.id)
  const lessonImportance = Object.fromEntries(entries.map(({ word, importance }) =>
    [word.id, { value: importance, updatedAt: first }]))
  const state = mergePendingStudyState(emptyState(), { ...emptyState(), lessonImportance })
  assert.deepEqual(orderLessonWords(ids, state), [ids[1], ids[2], ids[0]])
})

test('invalid lesson importance rejects the whole batch and reports the source line', () => {
  const line = 'bezahlen | оплачивать | глаг. | A1 | Kann ich mit Karte bezahlen? | Можно оплатить картой?'
  for (const suffix of ['', ' | ', ' | 0', ' | 4', ' | 2.0', ' | высокая', ' | bezahlen · bezahlte · hat bezahlt']) {
    const result = parseLessonWordImport(`${line} | 3\n\n${line}${suffix}`, { lessonSetId: 'lesson' })
    assert.equal(result.entries, undefined)
    assert.match(result.error, /Строка 3.*важность 1, 2 или 3/)
  }
  assert.equal(parseWordImport(line).words.length, 1)
  assert.equal(parseWordImport(`${line} | bezahlen · bezahlte · hat bezahlt`).words[0].forms, 'bezahlen · bezahlte · hat bezahlt')
})

test('a same-day retry stays out of the daily plan and is available for targeted review', () => {
  const answeredAt = new Date(2026, 11, 8, 10)
  const dueAt = new Date(2026, 11, 8, 10, 10)
  const state = {
    ...emptyState(),
    lessonSets: [{
      id: 'lesson', lessonDate: '2026-12-08', createdAt: answeredAt.toISOString(), priorityUntil: third,
      wordIds: ['w7', 'w8'], difficultWordIds: [], masteredWordIds: [], practiceCount: 0,
    }],
    lessonImportance: { w7: { value: 3, updatedAt: answeredAt.toISOString() } },
    review: { w7: { ...newReviewProgress(), lastReviewedAt: answeredAt.toISOString(), dueAt: dueAt.toISOString() } },
  }
  assert.deepEqual(dailyStudyIds('quick', words, state, +dueAt), ['w8', 'w0', 'w1', 'w2', 'w3'])
  assert(!dailyStudyIds('today', words, state, +dueAt).includes('w7'))
  assert.deepEqual(dailyStudyIds('review', words, state, +dueAt - 1), [])
  assert.deepEqual(dailyStudyIds('review', words, state, +dueAt), ['w7'])
  assert.equal(dailyStudyIds('quick', words, state, +new Date(2026, 11, 9))[0], 'w7')
})

test('a short approach resumes only with unanswered cards and starts fresh after completion', () => {
  const now = new Date(2026, 11, 8, 10)
  const day = localDateKey(now)
  const session = { day, size: 5, remaining: [german, other], answered: 3, updatedAt: now.toISOString() }
  const state = { ...emptyState(), quickSession: session }
  const available = words.map(({ id }) => id)
  assert.deepEqual(quickStudyPlan(available, state, day), { ids: ['w7', 'w8'], answered: 3 })
  assert.deepEqual(quickStudyPlan(available.filter((id) => id !== 'w7'), state, day), { ids: ['w8'], answered: 3 })
  assert.deepEqual(quickStudyPlan(available, { ...state, quickSession: { ...session, remaining: [] } }, day),
    { ids: available.slice(0, 5), answered: 0 })
  assert.deepEqual(quickStudyPlan(available, state, localDateKey(new Date(2026, 11, 9))),
    { ids: available.slice(0, 5), answered: 0 })
  assert.equal(quickStudyPlan(available, { ...state, approachSize: { value: 8, updatedAt: third } }, day).ids.length, 8)
})

test('a stale cloud copy cannot reset a newer locally saved review or reopen a finished approach', () => {
  const oldReview = { ...newReviewProgress(), lastReviewedAt: first, dueAt: second }
  const newReview = { ...oldReview, lastReviewedAt: second, dueAt: third }
  const session = { day: '2020-12-07', size: 5, remaining: [german], answered: 4, updatedAt: first }
  const completed = { ...session, remaining: [], answered: 5, updatedAt: second }
  const cloud = { ...emptyState(), review: { w7: oldReview, w8: newReview }, quickSession: session }
  const local = { ...emptyState(), review: { w7: newReview, w8: oldReview }, quickSession: completed }
  for (const merge of [restoreSavedReviews, mergePendingStudyState]) {
    const restored = merge(cloud, local)
    assert.deepEqual(restored.review, { w7: newReview, w8: newReview })
    assert.deepEqual(restored.quickSession, completed)
  }
  assert.equal(restoreSavedReviews(cloud, emptyState()), cloud)
})

test('new lesson words of the same importance precede a due repeat in the next day’s quick approach', () => {
  const now = new Date(2026, 11, 8, 15)
  const state = {
    ...emptyState(),
    lessonSets: [{
      id: 'lesson', lessonDate: '2026-12-06', createdAt: first, priorityUntil: new Date(2026, 11, 9).toISOString(),
      wordIds: ['w7', 'w1', 'w8', 'w9', 'w10', 'w11', 'w12'], difficultWordIds: [], masteredWordIds: ['w7'], practiceCount: 0,
    }],
    lessonImportance: Object.fromEntries(['w7', 'w8', 'w9', 'w10', 'w11', 'w12'].map((id) => [id, { value: 3, updatedAt: first }])),
    review: {
      w7: {
        ...newReviewProgress(),
        repetitions: 1,
        interval: 1,
        lastReviewedAt: new Date(2026, 11, 7, 0, 3).toISOString(),
        dueAt: new Date(2026, 11, 8, 0, 3).toISOString(),
      },
    },
  }
  assert.deepEqual(dailyStudyIds('quick', words, state, +now), ['w8', 'w9', 'w10', 'w11', 'w12'])
  assert.deepEqual(dailyStudyIds('review', words, state, +now), ['w7'])
  assert.deepEqual(todayQueue(words, state, +now).ids.slice(0, 7), ['w8', 'w9', 'w10', 'w11', 'w12', 'w7', 'w1'])
})

test('new answers schedule the same intervals the buttons show', () => {
  const now = new Date(2026, 11, 8, 15)
  for (const [rating, days, label] of [[4, 3, 'через 3 дня'], [5, 7, 'через 7 дней'], [2, 1, 'завтра']]) {
    const result = reviewCard(undefined, rating, now)
    const due = new Date(2026, 11, 8 + days, 15)
    assert.equal(result.dueAt, due.toISOString())
    assert.equal(result.lastReviewedAt, now.toISOString())
    assert.equal(reviewTimingLabel(undefined, result), label)
  }
  const retry = reviewCard(undefined, 0, now)
  assert.equal(Date.parse(retry.dueAt) - +now, 600_000)
  assert.equal(reviewTimingLabel(undefined, retry), 'через 10 мин')
})

test('scheduled successes grow the interval and a successful early practice preserves it', () => {
  const start = new Date(2026, 11, 8, 15)
  let review = reviewCard(undefined, 4, start)
  for (const interval of [7, 14, 30, 60]) {
    review = reviewCard(review, 4, new Date(review.dueAt))
    assert.equal(review.interval, interval)
  }
  const early = new Date(Date.parse(review.dueAt) - 60_000)
  for (const rating of [4, 5]) {
    assert.deepEqual(reviewCard(review, rating, early), { ...review, lastReviewedAt: early.toISOString() })
  }
  const difficult = reviewCard(review, 2, early)
  assert(difficult.hard)
  assert.equal(difficult.interval, 1)
  assert.equal(reviewCard(difficult, 4, early).interval, 3)
})

test('old lesson warmups and one-day schedules enter the new intervals without resetting saved dates', () => {
  const now = new Date(2026, 11, 8, 15)
  const legacy = { ...newReviewProgress(), repetitions: 2, interval: 1, dueAt: new Date(2026, 11, 9, 15).toISOString() }
  assert.equal(reviewCard(legacy, 4, now).dueAt, legacy.dueAt)
  assert.equal(reviewCard(legacy, 4, new Date(legacy.dueAt)).interval, 3)
  assert.equal(reviewCard({ ...legacy, interval: 0 }, 5, now).interval, 7)
  const practice = { ...german, practiceOnly: true }
  assert.deepEqual(pendingStudyMistakes(answer(emptyState(), practice, 0, first), words), [practice])
})

const { buildPlan, currentPlan, defaultSize, recordPractice, stages } = modules['./plan']
const date = new Date('2026-12-15T12:00:00')
function planFixture() {
  const state = emptyState()
  const items = words.map(w => ({ ...w, lemma: w.id, translation: w.id }))
  state.lessonSets = [15, 13, 6, 2].map((n, i) => ({
    id: String(n), lessonDate: '2026-12-' + String(n).padStart(2, '0'), createdAt: first, priorityUntil: first,
    wordIds: items.slice(i * 5, i * 5 + 5).map(w => w.id), difficultWordIds: [], masteredWordIds: [],
  }))
  state.lessonImportance = { w0: { value: 1 }, w1: { value: 3 } }
  state.review.w6 = reviewCard(undefined, 0, new Date(first))
  state.review.w7 = reviewCard(undefined, 4, new Date(first))
  state.review.w2 = reviewCard(undefined, 5, date)
  return { state, items }
}

test('light days, quotas, spaced reviews and two directions', () => {
  const { state, items } = planFixture()
  const before = JSON.stringify(state)
  assert.equal(defaultSize(date), 5)
  assert.equal(defaultSize(new Date(2026,11,16)), 10)
  assert.equal(defaultSize(new Date(2026,11,17)), 5)
  const { entries } = currentPlan(items,state,date)
  const ids = entries.slice(0,5).map(e => e.id)
  assert.equal(ids[0], 'w1')
  assert.ok(ids.includes('w6') && ids.includes('w7') && ids.some(id => Number(id.slice(1)) >= 10))
  assert.ok(!ids.includes('w0') && !ids.includes('w2'))
  assert.ok(entries[0].practiceOnly)
  assert.deepEqual(entries.slice(5).map(e => e.id), ['w1', 'w6', 'w7'])
  assert.equal(JSON.stringify(state), before)
})

test('no duplicate prompts, one scheduling answer per word, even for large plans', () => {
  const { state, items } = planFixture()
  items[4] = { ...items[3], id: 'w4' }
  const { entries } = buildPlan(items,state,20,date)
  assert.equal(entries.filter(e => !e.practiceOnly).length,18)
  assert.equal(entries.filter(e => e.id === 'w0').length,1)
  assert.equal(entries.filter(e => e.block === 0 && e.direction === 'de-ru').length,5)
  assert.equal(entries.filter(e => e.id === 'w3' || e.id === 'w4').length,1)
})

test('resume after recognition, after sync and on a new day', () => {
  const { state, items } = planFixture()
  const plan = buildPlan(items,state,10,date)
  const local = { ...state, dayPlan: { ...plan, answered: 1 }, ...recordPractice(state,plan.entries[0],4,second) }
  for (const merge of [restoreSavedReviews, mergePendingStudyState]) {
    const saved = merge(state,local)
    assert.equal(stages(state.lessonSets[0],saved).familiar,2)
    assert.deepEqual(currentPlan(items,saved,date),local.dayPlan)
    assert.equal(currentPlan(items,saved,new Date(2026,11,17)).answered,0)
    const reverse = plan.entries.find(e => e.direction === 'ru-de')
    assert.equal(recordPractice(saved,reverse,4,third).spokenAt[reverse.id],third)
    assert.equal(recordPractice(saved,reverse,0,third).spokenAt,undefined)
  }
})

const { reconcile } = modules['./sync']
function device(count) {
  const state = emptyState()
  state.lastSyncedAt = first
  for (let i=0; i<count; i++) {
    state.customWords.push({ id: 'word'+i })
    state.lessonSets.push({
      id: 'set'+i, wordIds: ['word'+i], masteredWordIds: [], difficultWordIds: [],
      practiceCount: 0, priorityUntil: first,
    })
  }
  return state
}

function cloudStore(state) {
  return {
    state, writes: 0,
    read: async function () { return structuredClone(this.state) },
    write: async function (value) {
      this.writes++
      this.state = structuredClone({ ...value, lastSyncedAt: third })
      return third
    },
    cancelled: () => false,
  }
}

test('14 PC sets + 9 phone sets converge with the latest phone answer even with identical base versions', async () => {
  for (const pending of [false,true]) for (const pcFirst of [false,true]) {
    const pc = device(14), phone = device(9)
    pc.lessonImportance = { word13: { value: 3, updatedAt: second } }
    pc.review.word0 = { lastReviewedAt: first, repetitions: 0 }
    phone.review.word0 = { lastReviewedAt: second, repetitions: 3 }
    phone.lessonSets[0].masteredWordIds.push('word0')
    phone.lessonSessions = { 'set0:all': { remaining: [], answered: 2, updatedAt: second } }
    phone.grammar.completed.push('lesson')
    pc.reading.completed.push('text')
    const store = cloudStore(pcFirst ? pc : phone)
    const merged = await reconcile(pcFirst ? phone : pc, pending, store)
    assert.equal(merged.lessonSets.length,14)
    assert.equal(merged.customWords.length,14)
    assert.equal(merged.lessonImportance.word13.value,3)
    assert.deepEqual(merged.review.word0,phone.review.word0)
    assert.deepEqual(merged.lessonSets[0].masteredWordIds,['word0'])
    assert.deepEqual(merged.lessonSessions,phone.lessonSessions)
    assert.deepEqual(merged.grammar.completed,['lesson'])
    assert.deepEqual(merged.reading.completed,['text'])
    assert.deepEqual(await reconcile(pc,false,store),merged)
    assert.deepEqual(await reconcile(phone,false,store),merged)
    assert.equal(store.writes,1)
  }
})

test('a second writer between write and confirmation does not erase the first lesson',async () => {
  const store = cloudStore(device(9))
  const save = store.write
  store.write = async value => {
    const at = await save.call(store,value)
    if (store.writes === 1) store.state = { ...device(9), review: { word1: { lastReviewedAt: second } } }
    return at
  }
  const result = await reconcile(device(14),true,store)
  assert.equal(result.lessonSets.length,14)
  assert.equal(result.review.word1.lastReviewedAt,second)
  assert.equal(store.writes,2)
})

test('focus pulls new sets without writing, cancellation skips writes and network failures propagate', async () => {
  const store = cloudStore(device(14))
  assert.equal((await reconcile(device(9),false,store)).lessonSets.length,14)
  store.cancelled = () => true
  assert.equal(await reconcile(device(15),true,store),undefined)
  assert.equal(store.writes,0)
  store.cancelled = () => false
  store.write = async () => { throw new Error('offline') }
  await assert.rejects(reconcile(device(15),true,store),/offline/)
})

test('archive choices survive older devices and reading bookmarks can still be removed',async () => {
  const pc = device(1)
  pc.customWords.push({id:'reading-1'})
  pc.reading.savedWords.push('text:1')
  const phone = device(1)
  Object.assign(phone.lessonSets[0],{archived:true,archiveUpdatedAt:second})
  const store = cloudStore(pc)
  const saved = await reconcile(phone,true,store)
  assert.equal(saved.lessonSets[0].archived,true)
  assert.deepEqual(saved.reading.savedWords,[])
  assert.equal(saved.customWords.length,1)
  assert.deepEqual(await reconcile(pc,false,store),saved)
})

test('switching accounts preserves separate local snapshots for each owner', () => {
  const data = new Map()
  globalThis.localStorage = {
    setItem: (key,value) => data.set(key,value),
    getItem: key => data.get(key) ?? null,
    removeItem: key => data.delete(key),
  }
  try {
    const storage = modules['./storage']
    storage.savePersonalCopy('pc',device(14))
    storage.saveAccountCache('pc',true)
    storage.clearAccountCache()
    assert.equal(storage.loadAccountCache(),null)
    assert.equal(storage.loadPersonalCopy('other'),null)
    storage.savePersonalCopy('other',device(2))
    assert.equal(storage.loadPersonalCopy('pc').lessonSets.length,14)
    assert.equal(storage.loadPersonalCopy('other').lessonSets.length,2)
  } finally {
    delete globalThis.localStorage
  }
})
