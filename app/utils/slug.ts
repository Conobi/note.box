export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove diacritics
    .replace(/[^a-z0-9]+/g, '-') // non-alphanumeric to hyphens
    .replace(/^-+|-+$/g, '') // trim leading/trailing hyphens
    .slice(0, 80) // limit length
    || 'untitled'
}

/** Slug for a note title that is not in `taken`. Untitled notes are named after today. */
export function uniqueSlug(title: string, taken: Set<string>): string {
  const base = title
    ? slugify(title)
    : `untitled-${new Date().toISOString().slice(0, 10)}`
  if (!taken.has(base)) return base

  let counter = 2
  while (taken.has(`${base}-${counter}`)) counter++
  return `${base}-${counter}`
}
