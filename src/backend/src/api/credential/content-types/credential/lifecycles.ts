/**
 * FORK: lifecycle della Credential. ob3Jwt e ob3Sha256 sono la credenziale
 * firmata: una volta scritti non cambiano più, né da API né dal CMS.
 */

import { errors } from '@strapi/utils'
import { createHash } from 'node:crypto'

const { ApplicationError } = errors
const UID = 'api::credential.credential'
const FIELDS = ['ob3Jwt', 'ob3Sha256'] as const

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')

function touched(data: Record<string, any> | undefined) {
  return !!data && FIELDS.some(f => Object.prototype.hasOwnProperty.call(data, f))
}

/** Alla creazione, se c'è un JWT l'impronta deve corrispondere. */
export function checkCreate(data: Record<string, any> | undefined) {
  if (!data?.ob3Jwt && !data?.ob3Sha256) return
  if (!data.ob3Jwt || !data.ob3Sha256 || sha256(String(data.ob3Jwt)) !== data.ob3Sha256) {
    throw new ApplicationError('ob3Jwt e ob3Sha256 devono essere presenti insieme e coerenti')
  }
}

/**
 * In modifica: i valori già scritti non possono cambiare (il CMS rimanda i
 * campi invariati, che sono ammessi). Su una credenziale senza JWT si può
 * aggiungere solo una coppia coerente.
 */
export async function checkUpdate(strapiInstance: any, where: any, data: Record<string, any> | undefined) {
  if (!touched(data)) return
  const rows = await strapiInstance.db.query(UID).findMany({ where, select: ['id', ...FIELDS] })
  for (const row of rows) {
    for (const field of FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(data, field)) continue
      if (row[field] != null && data![field] !== row[field]) {
        throw new ApplicationError(`${field} è immutabile: la credenziale firmata non si modifica`)
      }
    }
    if (row.ob3Jwt == null) {
      checkCreate({ ob3Jwt: data!.ob3Jwt ?? row.ob3Jwt, ob3Sha256: data!.ob3Sha256 ?? row.ob3Sha256 })
    }
  }
}

export default {
  beforeCreate(event) {
    checkCreate(event.params?.data)
  },
  beforeCreateMany(event) {
    const data = event.params?.data
    for (const item of Array.isArray(data) ? data : [data]) checkCreate(item)
  },
  async beforeUpdate(event) {
    await checkUpdate(strapi, event.params?.where, event.params?.data)
  },
  async beforeUpdateMany(event) {
    await checkUpdate(strapi, event.params?.where, event.params?.data)
  },
}
