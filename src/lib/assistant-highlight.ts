/** A name to mark. Only names with an id get that employee's color; others are bold. */
export type HighlightName = { name: string; id?: string }
export type Segment = { kind: 'text' | 'name' | 'strong' | 'shift'; text: string; id?: string }

const key = (name: string) => name.trim().toLowerCase()

/** A name shared by two employees, or a cashier who matches nobody, has no id, so no one gets someone else's color. */
export function highlightNames(employees: readonly { id: string; name: string }[], others: readonly string[]): HighlightName[] {
  const byName = new Map<string, HighlightName>()
  for (const { id, name } of employees) byName.set(key(name), byName.has(key(name)) ? { name: name.trim() } : { name: name.trim(), id })
  for (const name of others) if (!byName.has(key(name)) && name !== '(no name)') byName.set(key(name), { name: name.trim() })
  byName.delete('')
  return [...byName.values()]
}

const DAY_NAMES = 'Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|domingo|lunes|martes|miércoles|jueves|viernes|sábado'
const MONTHS = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?'
const MONTHS_ES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre'
const STRONG = `${DAY_NAMES}|(?:${MONTHS}) \\d{1,2}|\\d{1,2} de (?:${MONTHS_ES})|\\d{4}-\\d{2}-\\d{2}|CR[23]`
const EDGE = '[\\p{L}\\p{N}]'

/** Splits display text into marked pieces. Joined together, the pieces are always the original text. */
export function highlight(text: string, names: readonly HighlightName[]): Segment[] {
  const known = new Map(names.map(name => [key(name.name), name]))
  const literal = [...names].sort((a, b) => b.name.length - a.name.length).map(({ name }) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const pattern = new RegExp(`(?<!${EDGE})(?:(?<name>${literal || '(?!)'})|(?<strong>${STRONG})|(?<shift>AM|PM))(?!${EDGE})|(?<money>[-+−]?\\$\\d[\\d,]*(?:\\.\\d{2})?)`, 'giu')
  const segments: Segment[] = []
  let end = 0
  for (const match of text.matchAll(pattern)) {
    const { name, shift } = match.groups!
    // Skip clock times such as "4 PM". In "Nov 4 PM", the number is already part of the date.
    if (shift && (shift !== shift.toUpperCase() || /\d\s?$/.test(text.slice(end, match.index)))) continue
    if (match.index > end) segments.push({ kind: 'text', text: text.slice(end, match.index) })
    end = match.index + match[0].length
    const id = name && known.get(key(name))?.id
    segments.push(id ? { kind: 'name', text: name, id } : { kind: shift ? 'shift' : 'strong', text: match[0] })
  }
  if (end < text.length) segments.push({ kind: 'text', text: text.slice(end) })
  return segments
}
