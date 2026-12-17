#!/usr/bin/env python3
"""Verifica locale OB3: input immutabile, rete bloccata, output senza PII."""
import argparse
import hashlib
import json
import socket
import sys
from datetime import datetime, timezone
from pathlib import Path


def deny_network(*args, **kwargs):
    raise RuntimeError("NETWORK_DISABLED")


def verify(path, public_key, issuer, recipient=None):
    from openbadgeslib.ob3.verifier import OB3Verifier
    from openbadgeslib.ob3.ldp import OB3LdpVerifier

    raw = path.read_bytes()
    report = {"sha256": hashlib.sha256(raw).hexdigest(),
              "checked_at": datetime.now(timezone.utc).isoformat(),
              "library": "openbadgeslib 4.6.3", "network": "disabled",
              "signature": "NOT_VERIFIED", "status": "UNKNOWN",
              "result": "INDETERMINATE"}
    if len(raw) > 10 * 1024 * 1024:
        raise ValueError("INPUT_TOO_LARGE")
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        token = OB3Verifier.extract_token_from_png(raw)
        report["container"] = "PNG"
    elif path.suffix.lower() == ".svg":
        token = OB3Verifier.extract_token_from_svg(raw)
        report["container"] = "SVG"
    else:
        token = raw.decode("utf-8").strip()
        report["container"] = "text"
    pem = public_key.read_bytes()
    if b"PRIVATE KEY" in pem:
        raise ValueError("PUBLIC_KEY_REQUIRED")
    if token.startswith("{"):
        document = json.loads(token)
        proof = document.get("proof", {})
        if not isinstance(proof, dict) or proof.get("type") != "DataIntegrityProof" or proof.get("cryptosuite") != "eddsa-rdfc-2022":
            report.update(format="UNSUPPORTED_PROOF", result="UNSUPPORTED")
            return report, 3
        report["format"] = "DataIntegrityProof/eddsa-rdfc-2022"
        verifier = OB3LdpVerifier(pubkey_pem=pem, issuer_did=issuer)
    else:
        report["format"] = "JWT-VC"
        verifier = OB3Verifier(pubkey_pem=pem, issuer_did=issuer)
    # No status I/O on the first pass: distinguish signature failure from
    # unavailable status. This does not turn a partial result into VALID.
    try:
        credential = verifier.verify(token, expected_recipient=recipient,
                                     check_status=False, download=deny_network)
    except Exception as exc:
        report.update(result="REJECTED", error_type=type(exc).__name__)
        return report, 1
    report["signature"] = "VERIFIED"
    if not credential.credential_status:
        report["status"] = "NOT_DECLARED"
        return report, 2
    try:
        verifier.verify(token, expected_recipient=recipient,
                        check_status=True, verify_status_list=True,
                        download=deny_network)
    except Exception as exc:
        report["error_type"] = type(exc).__name__
        return report, 2
    # Offline mode cannot certify current revocation even if a future library
    # implementation accepts an embedded status. Keep the result indeterminate.
    return report, 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--public-key", type=Path, required=True)
    parser.add_argument("--issuer", required=True, help="Identità attesa verificata dall'operatore")
    parser.add_argument("--recipient", help="Destinatario atteso; può restare nella shell history")
    args = parser.parse_args()
    # Defence in depth: no library path may resolve or open a socket.
    socket.create_connection = deny_network
    socket.socket.connect = deny_network
    socket.getaddrinfo = deny_network
    try:
        report, code = verify(args.input, args.public_key, args.issuer, args.recipient)
    except Exception as exc:
        report, code = {"result": "ERROR", "error_type": type(exc).__name__}, 4
    print(json.dumps(report, indent=2))
    return code


if __name__ == "__main__":
    sys.exit(main())
