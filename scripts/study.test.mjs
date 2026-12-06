import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import ts from 'typescript'

// Load the browser-independent study modules on the same Node versions as the app.
const modules = {}
for (const name of ['storage', 'study', 'mergeStudyState', 'words']) {
  const source = await readFile(new URL(`../src/lib/${name}.ts`, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, (specifier) => modules[specifier])
  modules[`./${name}`] = exports
}

const { emptyState, normalizeLearningState } = modules['./storage']
const { dailyStudyIds, pendingStudyMistakes, shortApproachSize, todayQueue, updateStudyMistakes } = modules['./study']
const { mergePendingStudyState } = modules['./mergeStudyState']
const { matchesLessonWord } = modules['./words']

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
