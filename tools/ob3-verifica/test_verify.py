"""Solo dati sintetici in memoria/TemporaryDirectory; nessuna chiave reale."""
import base64
import json
import tempfile
import unittest
from pathlib import Path

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from verify import deny_network, verify


class VerificationTests(unittest.TestCase):
    def test_signed_and_tampered_exact_token(self):
        key = Ed25519PrivateKey.generate()
        issuer = "https://issuer.example"
        payload = {
            "@context": ["https://www.w3.org/ns/credentials/v2",
                         "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json"],
            "id": "urn:uuid:00000000-0000-4000-8000-000000000001",
            "type": ["VerifiableCredential", "OpenBadgeCredential"],
            "issuer": {"id": issuer, "name": "Synthetic test"},
            "credentialSubject": {"id": "mailto:synthetic@example.invalid",
                                  "achievement": {"id": "urn:example:achievement",
                                                  "name": "Synthetic"}},
            "iss": issuer, "nbf": 1700000000,
            "sub": "mailto:synthetic@example.invalid",
            "jti": "urn:uuid:00000000-0000-4000-8000-000000000001"}
        token = jwt.encode(payload, key, algorithm="EdDSA")
        with tempfile.TemporaryDirectory() as tmp:
            badge, pem = Path(tmp) / "badge.jwt", Path(tmp) / "public.pem"
            pem.write_bytes(key.public_key().public_bytes(
                serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
            badge.write_text(token)
            report, code = verify(badge, pem, issuer)
            self.assertEqual((report["signature"], report["result"], code),
                             ("VERIFIED", "INDETERMINATE", 2))
            self.assertEqual(verify(badge, pem, "https://different.example")[1], 1)
            self.assertEqual(verify(badge, pem, issuer, "mailto:other@example.invalid")[1], 1)
            parts = token.split(".")
            payload["credentialSubject"]["achievement"]["name"] = "Tampered"
            parts[1] = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
            badge.write_text(".".join(parts))
            report, code = verify(badge, pem, issuer)
            self.assertEqual((report["result"], code), ("REJECTED", 1))
            badge.write_text(json.dumps({"proof": {"type": "Ed25519Signature2020", "jws": token}}))
            self.assertEqual(verify(badge, pem, issuer)[1], 3)

    def test_network_denied(self):
        with self.assertRaisesRegex(RuntimeError, "NETWORK_DISABLED"):
            deny_network("https://example.invalid")


if __name__ == "__main__":
    unittest.main()
