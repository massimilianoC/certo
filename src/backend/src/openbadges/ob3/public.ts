// FORK: risposta pubblica della verifica. Espone il JWT firmato (che il
// destinatario già possiede) e del record CERTo solo i campi mostrati dalla
// pagina di verifica: niente email di profili, owner, chiavi o liste interne.

const pickImage = (image: any) =>
  image?.url
    ? {
        url: image.url,
        formats: image.formats
          ? Object.fromEntries(Object.entries(image.formats).map(([k, v]: [string, any]) => [k, { url: v?.url }]))
          : undefined,
      }
    : undefined

export function publicRawCredential(raw: any) {
  if (!raw) return raw
  return {
    credentialId: raw.credentialId,
    name: raw.name,
    description: raw.description,
    issuanceDate: raw.issuanceDate,
    expirationDate: raw.expirationDate,
    revoked: raw.revoked,
    revocationReason: raw.revoked ? raw.revocationReason : undefined,
    // FORK: nome indicato nell'emissione di questa credenziale, se presente. Per le
    // revocate non si mostra (v7.1): la lista di revoca pubblica ne elenca gli id.
    recipient: !raw.revoked && (raw.recipientName || raw.recipient) ? { name: raw.recipientName || raw.recipient?.name } : undefined,
    recipientName: raw.revoked ? undefined : raw.recipientName,
    issuer: raw.issuer ? { name: raw.issuer.name, url: raw.issuer.url, image: pickImage(raw.issuer.image) } : undefined,
    achievement: raw.achievement
      ? { name: raw.achievement.name, description: raw.achievement.description, image: pickImage(raw.achievement.image) }
      : undefined,
  }
}

// FORK: le credenziali nel vecchio formato CERTo serializzano il destinatario
// come mailto: in chiaro; nella risposta pubblica non deve comparire.
// FORK (v7.1): dal payload pubblico escono sempre sub, credentialSubject.id e
// credentialSubject.identifier (email in chiaro o hash con il suo sale, con cui si
// può confermare un'email indovinata). Il resto serve alla pagina di verifica.
function withoutRecipientIdentity(credential: any) {
  if (!credential || typeof credential !== 'object') return credential
  const { sub: _sub, credentialSubject, ...rest } = credential
  if (!credentialSubject || typeof credentialSubject !== 'object') return rest
  const { id: _id, identifier: _identifier, ...subject } = credentialSubject
  return { ...rest, credentialSubject: subject }
}

export function publicVerificationResult(result: any) {
  if (!result || typeof result !== 'object') return result
  const raw = result.rawCredential
  return {
    ...result,
    // FORK: senza JWT firmato la credenziale è nel vecchio formato CERTo, con URL
    // interni a id numerici (/api/profiles/<id>, /api/achievements/<id>): non si espone.
    credential: raw?.ob3Jwt ? withoutRecipientIdentity(result.credential) : undefined,
    // FORK (v7.1): il JWT firmato non esce dalla verifica pubblica (contiene l'identità
    // del destinatario); il destinatario lo ha nel kit ricevuto per email.
    jwt: undefined,
    rawCredential: publicRawCredential(raw),
  }
}
