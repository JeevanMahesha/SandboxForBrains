/**
 * The stored search key for a name (`nameLower`): the name lower-cased, nothing else. The security
 * rules check `nameLower == name.lower()`, so this must stay a plain lower-casing (no trimming or
 * accent folding), or writes start failing.
 */
export function toNameSearchKey(name: string): string {
  return name.toLowerCase();
}
