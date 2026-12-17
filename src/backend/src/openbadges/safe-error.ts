// FORK: messaggi d'errore per l'utente senza dettagli interni (SQL, binding,
// colonne, stack). Il dettaglio completo va nel log del server.

const INTERNAL = /\b(select|insert|update|delete)\b.+\b(from|into|set|where)\b|binding|undefined column|column\s+"|relation\s+"|violates|duplicate key|syntax error|knex|ECONN|ENOENT|EACCES|at\s+\S+\s+\(/i

export function safeMessage(error: unknown, fallback: string): string {
  const message = (error as Error)?.message
  // FORK (F-18): prima la lunghezza, poi la regex
  if (typeof message !== 'string' || !message || message.length > 300 || INTERNAL.test(message)) return fallback
  return message
}
