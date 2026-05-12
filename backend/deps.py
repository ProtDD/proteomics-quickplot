"""FastAPI 依赖：当前用户 / 管理员。"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError

from db import get_user_by_id
from security import decode_token

security = HTTPBearer(auto_error=False)


async def get_current_user(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
) -> dict[str, Any]:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="未登录或缺少 Authorization: Bearer")
    try:
        payload = decode_token(creds.credentials)
        uid = int(payload["sub"])
    except (JWTError, ValueError, KeyError):
        raise HTTPException(status_code=401, detail="无效或已过期的令牌") from None
    user = get_user_by_id(uid)
    if not user:
        raise HTTPException(status_code=401, detail="用户不存在")
    user["is_admin"] = bool(user.get("is_admin"))
    return user


async def require_admin(user: Annotated[dict[str, Any], Depends(get_current_user)]) -> dict[str, Any]:
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user
