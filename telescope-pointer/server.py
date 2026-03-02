#!/usr/bin/env python3
"""Serveur HTTPS local pour exposer Telescope Pointer sur le LAN."""

from __future__ import annotations

import argparse
import socket
import ssl
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Serveur HTTPS local 0.0.0.0 pour Telescope Pointer."
    )
    parser.add_argument("--host", default="0.0.0.0", help="Adresse d'écoute.")
    parser.add_argument(
        "--port",
        type=int,
        default=8443,
        help="Port d'écoute HTTPS.",
    )
    parser.add_argument(
        "--certfile",
        default="certs/lan-cert.pem",
        help="Chemin du certificat PEM.",
    )
    parser.add_argument(
        "--keyfile",
        default="certs/lan-key.pem",
        help="Chemin de la clé privée PEM.",
    )
    return parser.parse_args()


def list_candidate_ips() -> list[str]:
    """Retourne quelques IP locales utiles pour l'affichage."""
    addresses: set[str] = set()

    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                addresses.add(ip)
    except socket.gaierror:
        pass

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if not ip.startswith("127."):
                addresses.add(ip)
    except OSError:
        pass

    return sorted(addresses)


def build_tls_context(certfile: Path, keyfile: Path) -> ssl.SSLContext:
    if not certfile.exists():
        raise FileNotFoundError(
            f"Certificat introuvable: {certfile}. Générez-le avant de lancer le serveur."
        )
    if not keyfile.exists():
        raise FileNotFoundError(
            f"Clé privée introuvable: {keyfile}. Générez-la avant de lancer le serveur."
        )

    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile=str(certfile), keyfile=str(keyfile))
    return context


def main() -> None:
    args = parse_args()
    root = Path(__file__).resolve().parent
    certfile = (root / args.certfile).resolve()
    keyfile = (root / args.keyfile).resolve()
    handler = partial(SimpleHTTPRequestHandler, directory=str(root))

    # Le bind sur 0.0.0.0 rend le site visible depuis le LAN; TLS fournit le contexte sécurisé.
    server = ThreadingHTTPServer((args.host, args.port), handler)
    server.socket = build_tls_context(certfile, keyfile).wrap_socket(
        server.socket,
        server_side=True,
    )
    bind_host, bind_port = server.server_address

    print(f"Serving {root} on https://{bind_host}:{bind_port}")
    print(f"Certificate: {certfile}")
    candidate_ips = list_candidate_ips()
    for ip in candidate_ips:
        print(f"Accessible depuis le LAN: https://{ip}:{bind_port}")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt demandé.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
