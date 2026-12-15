"""Postgres connection helper. Reads DATABASE_URL from the repo's .env."""

from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

# libpq rejects Prisma-only query params; keep just the ones it understands.
_LIBPQ_PARAMS = {"sslmode", "connect_timeout", "application_name", "options", "sslrootcert"}


def _clean_url(url: str) -> str:
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k in _LIBPQ_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(query)))


def connect() -> psycopg.Connection:
    import os

    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("DATABASE_URL is not set (see .env)")
    return psycopg.connect(_clean_url(url))
