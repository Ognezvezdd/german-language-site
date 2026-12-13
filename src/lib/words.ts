import type { LessonImportance, Level, Word } from '../types'

type WordOptions = {
  category?: string
  lessonSetId?: string
}

function normalizeSearch(value: string) {
  return value.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim()
}

function foldSearch(value: string) {
  return value.replace(/ß/g, 'ss').replace(/ё/g, 'е').replace(/[äöü]/g, (letter) => letter.normalize('NFD')[0])
}

function transliterateGerman(value: string) {
  return value.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
}

export function matchesLessonWord(word: Word, query: string) {
  const search = normalizeSearch(query)
  return [word.raw, word.lemma, word.translation, word.forms].some((value) => {
    if (!value) return false
    const text = normalizeSearch(value)
    return foldSearch(text).includes(foldSearch(search))
      || foldSearch(transliterateGerman(text)).includes(foldSearch(transliterateGerman(search)))
  })
}

function parseRawWord(raw: string) {
  const clean = raw.trim()
  const match = clean.match(/^(der|die|das)\s+/i)
  const article = match?.[1]?.toLowerCase() as Word['article']
  const rest = match ? clean.slice(match[0].length) : clean
  const [lemma, ...plural] = rest.split(',')
  return { article, lemma: lemma.trim(), plural: plural.join(',').trim() || undefined }
}

export function createCustomWord(fields: string[], options: WordOptions = {}): Word | null {
  const [raw, translation, partOfSpeech = 'прочее', level = 'A1', example = '', exampleTranslation = '', forms = ''] = fields.map((item) => item.trim())
  if (!raw || !translation || !example || !exampleTranslation) return null
  const parsed = parseRawWord(raw)
  const id = `custom-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`}`
  return {
    id,
    rank: 10_000 + Math.floor(Math.random() * 100_000),
    raw,
    lemma: parsed.lemma,
    ...(parsed.article ? { article: parsed.article } : {}),
    ...(parsed.plural ? { plural: parsed.plural } : {}),
    partOfSpeech,
    translation,
    level: (['A1', 'A2', 'B1'].includes(level.toUpperCase()) ? level.toUpperCase() : 'A1') as Level,
    category: options.category ?? 'Мои слова',
    example,
    exampleTranslation,
    ...(forms ? { forms } : {}),
    ...(options.lessonSetId ? { lessonSetId: options.lessonSetId } : {}),
    custom: true,
  }
}

export function parseWordImport(text: string, options: WordOptions = {}) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const words = lines.map((line) => createCustomWord(line.split('|'), options)).filter((word): word is Word => Boolean(word))
  return { words, skipped: lines.length - words.length, total: lines.length }
}

export function parseLessonWordImport(text: string, options: WordOptions) {
  const entries: { word: Word; importance: LessonImportance }[] = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const fields = line.split('|')
    const importance = fields[6]?.trim()
    if (importance !== '1' && importance !== '2' && importance !== '3') {
      return { error: `Строка ${index + 1}. Укажите важность 1, 2 или 3 в седьмом поле, после перевода примера.` }
    }
    if (fields.length > 8) {
      return { error: `Строка ${index + 1}. После важности допускается только одно поле с формами слова.` }
    }
    const word = createCustomWord([...fields.slice(0, 6), fields[7] ?? ''], options)
    if (!word) {
      return { error: `Строка ${index + 1}. Заполните слово, перевод, пример и перевод примера.` }
    }
    entries.push({ word, importance: Number(importance) as LessonImportance })
  }
  return entries.length ? { entries } : { error: 'Добавьте хотя бы одно слово с важностью.' }
}
