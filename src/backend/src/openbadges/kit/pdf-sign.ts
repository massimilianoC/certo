// FORK: firma PAdES dell'attestato con la chiave dell'emittente OB3.
// Il certificato X.509 è emesso dall'emittente per la propria chiave (autofirmato) e
// porta nel SubjectAltName il DID e l'URL del did.json: chi verifica la firma
// può confrontare la chiave con quella pubblicata sul dominio dell'emittente.
// Un certificato riconosciuto (AATL / sigillo qualificato) si sostituisce qui.

import { createHash, KeyObject } from 'node:crypto'
import forge from 'node-forge'
import { PDFDocument } from 'pdf-lib'
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib'
import signpdf from '@signpdf/signpdf'
import { P12Signer } from '@signpdf/signer-p12'
import { serviceIdentity } from '../identity' // FORK (F-19)

export interface PdfSigner {
  p12: Buffer
  passphrase: string
  certificatePem: string
}

const cached = new Map<string, PdfSigner>()

export function pdfSignerFor(privateKey: KeyObject, issuer: { did: string, didDocumentUrl: string, name: string }): PdfSigner {
  const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const fingerprint = createHash('sha256').update(pkcs8).digest('hex')
  const key = `${fingerprint}|${issuer.did}`
  if (cached.has(key)) return cached.get(key)!

  const forgeKey = forge.pki.privateKeyFromPem(pkcs8) as forge.pki.rsa.PrivateKey
  const publicKey = forge.pki.setRsaPublicKey(forgeKey.n, forgeKey.e)
  const cert = forge.pki.createCertificate()
  cert.publicKey = publicKey
  cert.serialNumber = `01${fingerprint.slice(0, 30)}` // positivo, derivato dalla chiave
  // FORK (F-19): validità dal primo giorno dell'anno di avvio, per 5 anni (stabile tra riavvii nello stesso anno)
  const year = new Date().getUTCFullYear()
  cert.validity.notBefore = new Date(Date.UTC(year, 0, 1))
  cert.validity.notAfter = new Date(Date.UTC(year + 5, 0, 1))
  const attrs = [
    { name: 'commonName', value: `${issuer.name} - Open Badge` },
    { name: 'organizationName', value: issuer.name },
    { name: 'countryName', value: serviceIdentity().issuerCountry }, // FORK (F-19)
  ]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.setExtensions([
    { name: 'basicConstraints', cA: false, critical: true },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true, critical: true },
    { name: 'extKeyUsage', emailProtection: false, '1.2.840.113583.1.1.5': true }, // Adobe Authentic Documents
    { name: 'subjectAltName', altNames: [{ type: 6, value: issuer.did }, { type: 6, value: issuer.didDocumentUrl }] },
    { name: 'subjectKeyIdentifier' },
  ])
  cert.sign(forgeKey, forge.md.sha256.create())

  const passphrase = fingerprint.slice(0, 32) // solo in memoria
  const asn1 = forge.pkcs12.toPkcs12Asn1(forgeKey, [cert], passphrase, { algorithm: 'aes256', friendlyName: issuer.name })
  const p12 = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary')
  const signer = { p12, passphrase, certificatePem: forge.pki.certificateToPem(cert) }
  cached.set(key, signer)
  return signer
}

export async function signAttestato(pdf: PDFDocument, signer: PdfSigner, meta: { reason: string, location: string, name: string, contactInfo: string }) {
  pdflibAddPlaceholder({
    pdfDoc: pdf,
    reason: meta.reason,
    contactInfo: meta.contactInfo,
    name: meta.name,
    location: meta.location,
    signatureLength: 16384,
    subFilter: 'ETSI.CAdES.detached', // PAdES baseline
  })
  const unsigned = Buffer.from(await pdf.save({ useObjectStreams: false }))
  const p12 = new P12Signer(signer.p12, { passphrase: signer.passphrase })
  return await signpdf.sign(unsigned, p12)
}
