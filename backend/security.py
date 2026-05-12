"""密码哈希与 JWT。"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from jose import JWTError, jwt

JWT_SECRET = os.environ.get("JWT_SECRET", "dev-change-me-use-long-random-string")
JWT_ALG = "HS256"
ACCESS_DAYS = int(os.environ.get("JWT_EXPIRE_DAYS", "7"))


def hash_password(plain: str) -> str:
    return bcrypt.hashpw(plain.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("ascii"))
    except ValueError:
        return False


def create_access_token(*, user_id: int, username: str, is_admin: bool) -> str:
    now = datetime.now(timezone.utc)
    exp_dt = now + timedelta(days=ACCESS_DAYS)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "username": username,
        "adm": bool(is_admin),
        "exp": int(exp_dt.timestamp()),
        "iat": int(now.timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
