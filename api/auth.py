import hashlib
import hmac
import os
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import Header, HTTPException

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SESSION_TTL_HOURS = 24


def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 3000;")
    return conn


def hash_password(password: str) -> str:
    pw_bytes = password[:1024].encode("utf-8")
    salt = os.urandom(16)
    digest = hashlib.scrypt(
        pw_bytes, salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=SCRYPT_DKLEN
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = stored_hash.split("$")
        if len(parts) != 6 or parts[0] != "scrypt":
            return False
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = bytes.fromhex(parts[4])
        expected = bytes.fromhex(parts[5])
        pw_bytes = password[:1024].encode("utf-8")
        derived = hashlib.scrypt(pw_bytes, salt=salt, n=n, r=r, p=p, dklen=len(expected))
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def init_auth_db() -> None:
    conn = _get_conn()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        demo_user = os.getenv("POWERWISE_DEMO_USER", "demo")
        demo_pass = os.getenv("POWERWISE_DEMO_PASS", "powerwise123")
        existing = conn.execute(
            "SELECT id FROM users WHERE username = ?", (demo_user,)
        ).fetchone()
        if not existing:
            now = datetime.now(timezone.utc).isoformat()
            conn.execute(
                "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)",
                (demo_user, hash_password(demo_pass), now),
            )
        conn.commit()
    finally:
        conn.close()


def create_session(conn: sqlite3.Connection, user_id: int) -> str:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=SESSION_TTL_HOURS)
    conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now.isoformat(),))
    token = secrets.token_urlsafe(32)
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        (_hash_token(token), user_id, expires.isoformat(), now.isoformat()),
    )
    return token


def register_user(username: str, password: str) -> dict:
    clean_user = username.strip()
    if not clean_user:
        raise HTTPException(status_code=400, detail="Username is required.")
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    conn = _get_conn()
    try:
        existing = conn.execute(
            "SELECT id FROM users WHERE username = ?", (clean_user,)
        ).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Username already exists.")
        now = datetime.now(timezone.utc).isoformat()
        cur = conn.execute(
            "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)",
            (clean_user, hash_password(password), now),
        )
        user_id = int(cur.lastrowid)
        token = create_session(conn, user_id)
        conn.commit()
        return {"token": token, "user": {"id": user_id, "username": clean_user}}
    finally:
        conn.close()


def login_user(username: str, password: str) -> dict:
    clean_user = username.strip()
    conn = _get_conn()
    try:
        row = conn.execute(
            "SELECT id, username, password_hash FROM users WHERE username = ?",
            (clean_user,),
        ).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        token = create_session(conn, int(row["id"]))
        conn.commit()
        return {"token": token, "user": {"id": int(row["id"]), "username": row["username"]}}
    finally:
        conn.close()


def logout_token(authorization: Optional[str]) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        return
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        return
    conn = _get_conn()
    try:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
        conn.commit()
    finally:
        conn.close()


def require_user(authorization: Optional[str] = Header(default=None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header.")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Empty bearer token.")

    conn = _get_conn()
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        row = conn.execute(
            """
            SELECT u.id, u.username, s.expires_at
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token_hash = ?
            """,
            (_hash_token(token),),
        ).fetchone()
        if not row or row["expires_at"] <= now_iso:
            raise HTTPException(status_code=401, detail="Session expired or invalid.")
        return {"id": int(row["id"]), "username": row["username"]}
    finally:
        conn.close()
