import { createStrapiEmailProvider, mailCopy } from '../strapi-email-provider'

function createFakeStrapi() {
  const sentEmails: any[] = []
  return {
    strapi: {
      plugins: {
        email: {
          services: {
            email: {
              send: async (options: any) => {
                sentEmails.push(options)
              },
            },
          },
        },
      },
    },
    sentEmails,
  }
}

describe('strapi-email-provider', () => {
  it('sends via the Strapi email plugin using the credential-issuance template', async () => {
    const { strapi, sentEmails } = createFakeStrapi()
    const provider = createStrapiEmailProvider(strapi)

    await provider.sendCredentialIssued({
      to: 'recipient@example.com',
      achievement: { name: 'Test Badge', description: 'A test badge' },
      credential: { id: 1, credentialId: 'urn:uuid:abc' },
      frontendUrl: 'http://localhost:3000',
      user: { username: 'recipient', email: 'recipient@example.com' },
    })

    expect(sentEmails).toHaveLength(1)
    expect(sentEmails[0].to).toBe('recipient@example.com')
    expect(sentEmails[0].subject).toMatch(/Test Badge/)
    expect(sentEmails[0].html).toMatch(/urn:uuid:abc/)
  })

  it('propagates errors from the underlying email plugin', async () => {
    const provider = createStrapiEmailProvider({
      plugins: { email: { services: { email: { send: async () => { throw new Error('SMTP down') } } } } },
    })

    await expect(
      provider.sendCredentialIssued({
        to: 'recipient@example.com',
        achievement: { name: 'Test Badge' },
        credential: { id: 1, credentialId: 'urn:uuid:abc' },
        frontendUrl: 'http://localhost:3000',
        user: null,
      })
    ).rejects.toThrow('SMTP down')
  })
})

describe('mailCopy (FORK)', () => {
  it('nessuna copia senza OB3_MAIL_COPY_TO', () => {
    expect(mailCopy({})).toEqual({})
    expect(mailCopy({ OB3_MAIL_COPY_TO: ' , ' })).toEqual({})
  })

  it('copia nascosta per impostazione predefinita, indirizzi validi e senza doppioni', () => {
    expect(mailCopy({ OB3_MAIL_COPY_TO: 'Archivio@Example.org, archivio@example.org,non-valido, a b@x.it' }))
      .toEqual({ bcc: ['archivio@example.org'] })
  })

  it('copia visibile con OB3_MAIL_COPY_MODE=cc', () => {
    expect(mailCopy({ OB3_MAIL_COPY_TO: 'a@example.org,b@example.org', OB3_MAIL_COPY_MODE: 'CC' }))
      .toEqual({ cc: ['a@example.org', 'b@example.org'] })
    expect(mailCopy({ OB3_MAIL_COPY_TO: 'a@example.org', OB3_MAIL_COPY_MODE: 'altro' })).toEqual({ bcc: ['a@example.org'] })
  })

  it("l'email di emissione porta la copia, quella di scadenza no", async () => {
    const prev = { to: process.env.OB3_MAIL_COPY_TO, mode: process.env.OB3_MAIL_COPY_MODE }
    process.env.OB3_MAIL_COPY_TO = 'archivio@example.org'
    delete process.env.OB3_MAIL_COPY_MODE
    try {
      const { strapi, sentEmails } = createFakeStrapi()
      const provider = createStrapiEmailProvider(strapi)
      const base = { to: 'r@example.com', achievement: { name: 'B' }, credential: { id: 1, credentialId: 'urn:uuid:abc' }, frontendUrl: 'http://x', user: null }
      await provider.sendCredentialIssued(base)
      await provider.sendExpirationWarning({ ...base, daysLeft: 5, expirationDate: new Date('2027-01-01') })
      expect(sentEmails[0].bcc).toEqual(['archivio@example.org'])
      expect(sentEmails[0].cc).toBeUndefined()
      expect(sentEmails[1].bcc).toBeUndefined()
    } finally {
      if (prev.to === undefined) delete process.env.OB3_MAIL_COPY_TO; else process.env.OB3_MAIL_COPY_TO = prev.to
      if (prev.mode !== undefined) process.env.OB3_MAIL_COPY_MODE = prev.mode
    }
  })
})
