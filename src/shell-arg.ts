// Ids come from folder names, so a suggested command quotes whatever a shell could interpret.
export function shellArg(text: string): string {
  return /^[\w./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}
