// FORK (F-19): identità visiva dell'ente dalla configurazione, con valori validati.
import { serviceIdentity } from '../identity'

it('valori predefiniti neutri e validazione', () => {
  expect(serviceIdentity({})).toMatchObject({ brandDark: '#1f2937', brandAccent: '#ffffff', issuerCountry: 'IT', issuerLocation: 'Italia' })
  expect(serviceIdentity({ OB3_BRAND_DARK: '#0A0B0C', OB3_BRAND_ACCENT: '#FFEE00', OB3_ISSUER_COUNTRY: 'CH', OB3_ISSUER_LOCATION: 'Lugano' })).toMatchObject({ brandDark: '#0A0B0C', brandAccent: '#FFEE00', issuerCountry: 'CH', issuerLocation: 'Lugano' })
  expect(serviceIdentity({ OB3_BRAND_DARK: 'red;}</style><script>', OB3_ISSUER_COUNTRY: 'italia' })).toMatchObject({ brandDark: '#1f2937', issuerCountry: 'IT' })
})
