// FORK: LEGGIMI del kit, in italiano, con verifica sul portale dell'emittente e controprova sul
// validatore ufficiale 1EdTech.

import { formatItalianDate } from './pdf'

export interface ReadmeInfo {
  serviceName: string
  issuerName: string
  issuerUrl?: string
  issuerDid: string
  recipientName?: string
  badgeName: string
  issuanceDate: string
  expirationDate?: string
  credentialId: string
  verifyUrl: string
  verifyPageUrl: string
  statusUrl?: string
  test: boolean
  fileNames?: { pdf: string, png: string, jwt: string, json: string, sums: string }
}

export function buildReadme(i: ReadmeInfo): string {
  const f = i.fileNames || { pdf: 'attestato.pdf', png: 'badge.png', jwt: 'credential.jwt', json: 'credential.json', sums: 'SHA256SUMS.txt' }
  const lines = [
    `${i.serviceName} - riconoscimento digitale Open Badges 3.0`,
    '='.repeat(60),
    ...(i.test ? ['', 'ATTENZIONE: credenziale di PROVA, emessa in collaudo. Non attesta nulla.'] : []),
    '',
    `Riconoscimento:   ${i.badgeName}`,
    ...(i.recipientName ? [`Conferito a:      ${i.recipientName}`] : []),
    `Emittente:        ${i.issuerName}${i.issuerUrl ? ` (${i.issuerUrl})` : ''}`,
    `Data:             ${formatItalianDate(i.issuanceDate)}`,
    ...(i.expirationDate ? [`Scadenza:         ${formatItalianDate(i.expirationDate)}`] : []),
    `ID credenziale:   ${i.credentialId}`,
    `Verifica:         ${i.verifyUrl}`,
    '',
    'CONTENUTO',
    `- ${f.pdf}`,
    `    Attestato in PDF/A-3 firmato digitalmente da ${i.issuerName}, con QR di verifica.`,
    '    Allegati al PDF: la credenziale firmata (.jwt) e il badge (.png).',
    `- ${f.png}`,
    '    Immagine del badge con la credenziale firmata incorporata ("baked badge",',
    '    Open Badges 3.0). Si carica sui validatori e nei portafogli digitali.',
    `- ${f.jwt}`,
    '    La credenziale firmata (VC-JWT, RS256). È il documento originale.',
    `- ${f.json}`,
    '    Il contenuto della credenziale in chiaro, solo da leggere: la firma è nel',
    '    file .jwt (e dentro il .png).',
    `- ${f.sums}`,
    '    Impronte SHA-256 dei file, per controllare che siano integri.',
    '',
    'NON MODIFICARE I FILE: anche un solo carattere cambiato rende la credenziale non valida.',
    '',
    '1) VERIFICA SUL PORTALE DELL\'EMITTENTE',
    `   Apri ${i.verifyUrl}`,
    '   oppure inquadra il QR stampato sull\'attestato.',
    '   La pagina mostra badge, emittente, date e stato (valida, scaduta o revocata).',
    `   Per verificare un file (credential.jwt o badge.png) usa il validatore indicato qui sotto.`,
    '',
    '2) CONTROPROVA SUL VALIDATORE UFFICIALE 1EdTech (indipendente dall\'emittente)',
    '   a. Apri https://verifybadge.org',
    `   b. Carica il file ${f.jwt} oppure ${f.png} di questo kit.`,
    '      (Il validatore non accetta PDF e ZIP: sono contenitori, non credenziali.)',
    '   c. Esito atteso: "VALID", 0 errori.',
    '   Il validatore controlla la firma con la chiave pubblicata dall\'emittente sul proprio',
    `   dominio (${i.issuerDid}) e, se la credenziale è stata revocata, lo segnala.`,
    '',
    '3) REVOCA',
    '   Se l\'emittente revoca la credenziale, la verifica sul portale e i validatori la indicano',
    '   come revocata. L\'elenco pubblico delle revoche è:',
    `   ${i.statusUrl || '(non dichiarato)'}`,
    '',
    'LINKEDIN',
    '   Profilo > Aggiungi sezione > Licenze e certificazioni.',
    `   Nome: ${i.badgeName}`,
    `   Organizzazione emittente: ${i.issuerName}`,
    `   ID credenziale: ${i.credentialId}`,
    `   URL credenziale: ${i.verifyUrl}`,
    '',
    'CONSERVAZIONE',
    '   Conserva lo ZIP in un luogo sicuro. Per dimostrare il riconoscimento basta il link',
    '   di verifica; i file servono come copia personale e per i portafogli digitali.',
    '',
    `Software: CERTo (Schroedinger Hat, AGPL-3.0), versione modificata. Per informazioni: ${i.issuerName}${i.issuerUrl ? `, ${i.issuerUrl}` : ''}.`,
  ]
  return `﻿${lines.join('\r\n')}\r\n`
}
