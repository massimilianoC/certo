import { safeMessage } from '../safe-error'

describe('safeMessage', () => {
  it('nasconde gli errori SQL e di sistema', () => {
    const sql = new Error('Undefined binding(s) detected when compiling WHERE. Undefined column(s): [t2.id] query: where "t2"."id" = ? and "t0"."status_purpose" = ?')
    expect(safeMessage(sql, 'Operazione non riuscita')).toBe('Operazione non riuscita')
    expect(safeMessage(new Error('insert into "credentials" ... violates foreign key'), 'x')).toBe('x')
    expect(safeMessage(new Error('ENOENT: no such file'), 'x')).toBe('x')
  })
  it('lascia passare i messaggi applicativi', () => {
    expect(safeMessage(new Error('Credenziale revocata: non si può rinnovare.'), 'x')).toBe('Credenziale revocata: non si può rinnovare.')
    expect(safeMessage(new Error('Firma OB3 non configurata: mancano OB3_STATUS_URL'), 'x')).toMatch(/OB3_STATUS_URL/)
  })
})
