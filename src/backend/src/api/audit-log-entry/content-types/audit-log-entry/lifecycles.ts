/**
 * FORK: il registro delle azioni si scrive e basta: niente modifiche né
 * cancellazioni, né da API né dal CMS. Serve come traccia del processo di
 * certificazione (chi ha emesso, revocato, modificato, quando).
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { errors } from '@strapi/utils'

const { ApplicationError } = errors

export const IMMUTABLE_MESSAGE = 'Il registro delle azioni non si modifica né si cancella'

/**
 * Unica eccezione: l'oscuramento dei dati personali nei metadati (diritto alla
 * cancellazione), eseguito dentro redactAuditLog. Solo il campo metadata.
 */
const redaction = new AsyncLocalStorage<boolean>()

export function redactAuditLog<T>(fn: () => Promise<T>): Promise<T> {
  return redaction.run(true, fn)
}

function refuse() {
  throw new ApplicationError(IMMUTABLE_MESSAGE)
}

function refuseUnlessRedaction(event: any) {
  const keys = Object.keys(event?.params?.data || {}).filter(k => k !== 'updatedAt')
  if (redaction.getStore() === true && keys.length === 1 && keys[0] === 'metadata') return
  refuse()
}

export default {
  beforeUpdate: refuseUnlessRedaction,
  beforeUpdateMany: refuse,
  beforeDelete: refuse,
  beforeDeleteMany: refuse,
}
