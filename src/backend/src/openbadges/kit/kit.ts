// FORK: kit della credenziale, generato dal server a partire dal JWT salvato.
// attestato.pdf (PDF/A-3b firmato), badge.png (baked), credential.jwt,
// credential.json, LEGGIMI.txt, SHA256SUMS.txt, tutto in kit.zip.

import { personalIdLabel, personalIdSettings } from '../identity/personal-id' // FORK
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
import QRCode from 'qrcode'
import sharp from 'sharp'
import { didWebDocumentUrl } from '../../utils/did-web'
import { decodeOb3Jwt, getOb3Runtime } from '../ob3/runtime'
import { bakePng } from './baking'
import { buildAttestatoPdf } from './pdf'
import { pdfSignerFor, signAttestato } from './pdf-sign'
import { buildReadme } from './readme'
import { createZip } from './zip'
import { serviceIdentity } from '../identity'

export const KIT_FILES = ['kit.zip', 'attestato.pdf', 'badge.png', 'credential.jwt', 'credential.json', 'LEGGIMI.txt'] as const
export type KitFile = typeof KIT_FILES[number]

export const KIT_MIME: Record<KitFile, string> = {
  'kit.zip': 'application/zip',
  'attestato.pdf': 'application/pdf',
  'badge.png': 'image/png',
  'credential.jwt': 'application/jwt',
  'credential.json': 'application/json; charset=utf-8',
  'LEGGIMI.txt': 'text/plain; charset=utf-8',
}

export class KitError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex')

export function slug(text: string, max = 60) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '')
}

/** Nome leggibile e sicuro su ogni sistema: destinatario_badge_emittente_id. */
export function kitBaseName(parts: { recipient?: string, badge: string, issuer: string, credentialId: string, test?: boolean }) {
  const id8 = String(parts.credentialId).replace(/^urn:uuid:/, '').slice(0, 8)
  return [parts.test ? 'prova' : '', slug(parts.recipient || '', 40), slug(parts.badge, 50) || 'badge', slug(parts.issuer, 30), id8]
    .filter(Boolean).join('_')
}

/** Nome di ogni file generato (download, ZIP, allegati PDF ed email): base_tipo. */
export const KIT_LABEL: Record<KitFile, string> = {
  'kit.zip': 'kit.zip',
  'attestato.pdf': 'attestato.pdf',
  'badge.png': 'badge.png',
  'credential.jwt': 'credenziale.jwt',
  'credential.json': 'credenziale.json',
  'LEGGIMI.txt': 'LEGGIMI.txt',
}
export const kitFileName = (baseName: string, file: KitFile | 'SHA256SUMS.txt') =>
  `${baseName}_${file === 'SHA256SUMS.txt' ? 'SHA256SUMS.txt' : KIT_LABEL[file]}`

/** Immagine dell'achievement come PNG quadrato (max 600 px); segnaposto se assente. */
async function badgeImage(strapi: any, image: any, badgeName: string): Promise<Buffer> {
  const url: string | undefined = image?.url
  if (url && url.startsWith('/uploads/')) {
    const root = strapi.dirs?.static?.public || join(process.cwd(), 'public')
    const file = normalize(join(root, url))
    if (file.startsWith(normalize(join(root, 'uploads')))) {
      try {
        const raw = readFileSync(file)
        const isSvg = /\.svg$/i.test(url) || String(image.mime || '').includes('svg')
        return await sharp(raw, isSvg ? { density: 300 } : {})
          .resize(600, 600, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 }, withoutEnlargement: !isSvg })
          .png().toBuffer()
      } catch (error) {
        strapi.log?.warn?.(`[ob3-kit] immagine non leggibile (${url}): ${(error as Error).message}`)
      }
    }
  }
  const label = badgeName.replace(/[<&>"]/g, '').slice(0, 40)
  const { brandDark, brandAccent } = serviceIdentity() // FORK (F-19)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><circle cx="300" cy="300" r="280" fill="${brandDark}"/><text x="300" y="320" font-family="sans-serif" font-size="40" fill="${brandAccent}" text-anchor="middle">${label}</text></svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

export async function loadCredentialForKit(strapi: any, id: string, { allowRevoked = false }: { allowRevoked?: boolean } = {}) {
  const where = /^\d+$/.test(id) ? { id: Number(id) } : { credentialId: id }
  const row = await strapi.db.query('api::credential.credential').findOne({
    where,
    populate: { achievement: { populate: ['image'] }, recipient: true },
  })
  if (!row) throw new KitError(404, 'Credenziale non trovata')
  if (!row.ob3Jwt) throw new KitError(409, 'Credenziale emessa prima della firma OB3: nessun kit disponibile')
  if (row.revoked && !allowRevoked) throw new KitError(410, 'Credenziale revocata: il kit non è più disponibile') // FORK: l'archivio la legge comunque
  return row
}

/** Solo il badge PNG con la credenziale incorporata (anteprima e download), senza PDF. */
// FORK: anteprima pubblica dell'immagine del badge, SENZA credenziale incorporata
// (il PNG "baked" contiene il JWT, e nelle credenziali con mailto: l'email).
export async function buildBadgePreview(strapi: any, id: string): Promise<Buffer> {
  const row = await loadCredentialForKit(strapi, id)
  const payload = await decodeOb3Jwt(row.ob3Jwt)
  const badgeName: string = payload.credentialSubject?.achievement?.name || row.name
  const image = await badgeImage(strapi, row.achievement?.image, badgeName)
  return sharp(image).flatten({ background: '#ffffff' }).resize(600, 600, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()
}

export async function buildBadgePng(strapi: any, id: string): Promise<{ baseName: string, png: Buffer }> {
  const row = await loadCredentialForKit(strapi, id)
  const { config } = getOb3Runtime()
  const payload = await decodeOb3Jwt(row.ob3Jwt)
  const achievement = payload.credentialSubject?.achievement || {}
  const issuer = typeof payload.issuer === 'object' ? payload.issuer : { name: config.issuerName }
  const rawName = row.recipientName || row.recipient?.name
  const recipientName = rawName && !String(rawName).includes('@') ? rawName : undefined
  const badgeName: string = achievement.name || row.name
  const image = await badgeImage(strapi, row.achievement?.image, badgeName)
  return {
    baseName: kitBaseName({ recipient: recipientName, badge: badgeName, issuer: issuer.name || config.issuerName, credentialId: payload.id, test: config.markTest }),
    png: bakePng(image, row.ob3Jwt),
  }
}

export interface Kit {
  baseName: string
  files: Record<KitFile, Buffer>
}

export async function buildKit(strapi: any, id: string, now = new Date(), opts: { allowRevoked?: boolean } = {}): Promise<Kit> {
  const row = await loadCredentialForKit(strapi, id, opts)
  const { config, key } = getOb3Runtime()
  const jwt: string = row.ob3Jwt
  const payload = await decodeOb3Jwt(jwt)
  const achievement = payload.credentialSubject?.achievement || {}
  const issuer = typeof payload.issuer === 'object' ? payload.issuer : { id: payload.issuer, name: config.issuerName }
  const frontendUrl = String(strapi.config.get('frontend.url', 'http://localhost:3000')).replace(/\/+$/, '')
  const verifyUrl = `${frontendUrl}/credentials/${encodeURIComponent(payload.id)}`
  const rawName = row.recipientName || row.recipient?.name
  const recipientName = rawName && !String(rawName).includes('@') ? rawName : undefined
  const badgeName: string = achievement.name || row.name
  const test = config.markTest

  const baseName = kitBaseName({ recipient: recipientName, badge: badgeName, issuer: issuer.name || config.issuerName, credentialId: payload.id, test })
  const image = await badgeImage(strapi, row.achievement?.image, badgeName)
  const bakedPng = bakePng(image, jwt)
  const flatPng = await sharp(image).flatten({ background: '#ffffff' }).png().toBuffer()
  const qrPng = await QRCode.toBuffer(verifyUrl, { type: 'png', width: 400, margin: 1, errorCorrectionLevel: 'M' })

  const info = {
    serviceName: serviceIdentity().serviceName,
    issuerName: issuer.name || config.issuerName,
    issuerUrl: issuer.url || config.issuerUrl,
    recipientName,
    // FORK: identificativo sull'attestato solo per gli achievement che lo chiedono
    ...(row.achievement?.printPersonalId && row.recipientIdNumber
      ? { personalIdLine: `${personalIdLabel({ type: row.recipientIdType, number: row.recipientIdNumber, country: row.recipientIdCountry || undefined }, personalIdSettings())}: ${row.recipientIdNumber}` }
      : {}),
    badgeName,
    badgeDescription: achievement.description,
    criteria: achievement.criteria?.narrative,
    issuanceDate: payload.validFrom,
    expirationDate: payload.validUntil,
    credentialId: payload.id,
    verifyUrl,
    issuerDid: config.issuerDid,
    test,
  }
  const doc = await buildAttestatoPdf(info, {
    badgePng: flatPng, bakedPng, qrPng, jwt, now,
    jwtFileName: kitFileName(baseName, 'credential.jwt'),
    pngFileName: kitFileName(baseName, 'badge.png'),
  })
  const signer = pdfSignerFor(key.privateKey, { did: config.issuerDid, didDocumentUrl: didWebDocumentUrl(config.issuerDid), name: info.issuerName })
  const pdf = await signAttestato(doc, signer, {
    reason: `Attestato Open Badges 3.0 ${payload.id}`,
    location: serviceIdentity().issuerLocation, // FORK (F-19)
    name: info.issuerName,
    contactInfo: config.issuerEmail || '',
  })

  const files: Partial<Record<KitFile, Buffer>> = {
    'attestato.pdf': pdf,
    'badge.png': bakedPng,
    'credential.jwt': Buffer.from(jwt, 'utf8'),
    'credential.json': Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'),
    'LEGGIMI.txt': Buffer.from(buildReadme({
      ...info,
      verifyPageUrl: `${frontendUrl}/verify`,
      fileNames: {
        pdf: kitFileName(baseName, 'attestato.pdf'),
        png: kitFileName(baseName, 'badge.png'),
        jwt: kitFileName(baseName, 'credential.jwt'),
        json: kitFileName(baseName, 'credential.json'),
        sums: kitFileName(baseName, 'SHA256SUMS.txt'),
      },
      statusUrl: config.statusUrl,
    }), 'utf8'),
  }
  const order: KitFile[] = ['attestato.pdf', 'badge.png', 'credential.jwt', 'credential.json', 'LEGGIMI.txt']
  const sums = order.map(n => `${sha256(files[n]!)}  ${kitFileName(baseName, n)}`).join('\n') + '\n'
  files['kit.zip'] = createZip([
    ...order.map(n => ({ name: kitFileName(baseName, n), data: files[n]! })),
    { name: kitFileName(baseName, 'SHA256SUMS.txt'), data: Buffer.from(sums, 'utf8') },
  ], now)

  return { baseName, files: files as Record<KitFile, Buffer> }
}
