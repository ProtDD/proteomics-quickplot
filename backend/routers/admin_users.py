"""管理员：用户列表、编辑、重置密码、删除。"""

from __future__ import annotations

import re
import sqlite3
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from db import (
    count_admins,
    count_users_search,
    delete_user_by_id,
    get_user_by_email,
    get_user_by_id,
    get_user_by_username,
    list_users_public,
    set_user_password_hash,
    update_user_admin_fields,
)
from deps import require_admin
from routers.auth import _EMAIL_RE, _PHONE_RE, _USER_RE, _RESERVED_EMAIL_SUFFIXES
from security import hash_password

router = APIRouter(prefix="/api/admin", tags=["admin-users"])


class AdminUserOut(BaseModel):
    id: int
    username: str
    is_admin: bool
    email: str | None = None
    phone: str | None = None
    organization: str | None = None
    real_name: str | None = None
    job_title: str | None = None
    created_at: str


class UserListResponse(BaseModel):
    items: list[AdminUserOut]
    total: int


def _row_to_out(row: dict[str, Any]) -> AdminUserOut:
    return AdminUserOut(
        id=int(row["id"]),
        username=str(row["username"]),
        is_admin=bool(row.get("is_admin")),
        email=(str(row["email"]).strip() if row.get("email") else None),
        phone=(str(row["phone"]) if row.get("phone") else None),
        organization=(str(row["organization"]) if row.get("organization") else None),
        real_name=(str(row["real_name"]) if row.get("real_name") else None),
        job_title=(str(row["job_title"]) if row.get("job_title") else None),
        created_at=str(row.get("created_at") or ""),
    )


class AdminUserPatch(BaseModel):
    username: str | None = Field(default=None, min_length=2, max_length=32)
    email: str | None = None
    phone: str | None = None
    organization: str | None = None
    real_name: str | None = None
    job_title: str | None = None
    is_admin: bool | None = None

    @field_validator("username")
    @classmethod
    def username_ok(cls, v: str | None) -> str | None:
        if v is None:
            return None
        u = v.strip()
        if not _USER_RE.match(u):
            raise ValueError("用户名须为 2–32 位字母、数字、下划线、中文等")
        return u

    @field_validator("email")
    @classmethod
    def email_ok(cls, v: str | None) -> str | None:
        if v is None:
            return None
        e = v.strip().lower()
        if not _EMAIL_RE.match(e):
            raise ValueError("邮箱格式无效")
        return e

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v: str | None) -> str | None:
        if v is None:
            return None
        p = re.sub(r"\s+", "", v.strip())
        if p == "-":
            return "-"
        if not _PHONE_RE.match(p):
            raise ValueError("请输入 11 位中国大陆手机号（1 开头），或保持为 -")
        return p

    @field_validator("organization")
    @classmethod
    def org_ok(cls, v: str | None) -> str | None:
        if v is None:
            return None
        o = v.strip()
        if len(o) < 2:
            raise ValueError("单位名称至少 2 个字符")
        return o

    @field_validator("real_name", "job_title")
    @classmethod
    def strip_opt(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v.strip()


class ResetPasswordBody(BaseModel):
    password: str = Field(min_length=6, max_length=128)


@router.get("/users", response_model=UserListResponse)
def admin_list_users(
    _: Annotated[dict[str, Any], Depends(require_admin)],
    limit: int = 50,
    offset: int = 0,
    q: str | None = None,
) -> UserListResponse:
    lim = min(max(limit, 1), 200)
    off = max(offset, 0)
    total = count_users_search(q)
    rows = list_users_public(limit=lim, offset=off, q=q)
    return UserListResponse(items=[_row_to_out(r) for r in rows], total=total)


@router.patch("/users/{user_id}", response_model=AdminUserOut)
def admin_patch_user(
    user_id: int,
    body: AdminUserPatch,
    admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> AdminUserOut:
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")

    data = body.model_dump(exclude_unset=True)
    if not data:
        raise HTTPException(status_code=400, detail="无更新字段")

    if "username" in data:
        other = get_user_by_username(data["username"])
        if other and int(other["id"]) != user_id:
            raise HTTPException(status_code=400, detail="用户名已被占用")

    if "email" in data and data["email"] is not None:
        old_em = (str(target.get("email") or "").strip().lower())
        new_em = data["email"].strip().lower()
        if new_em != old_em:
            for suf in _RESERVED_EMAIL_SUFFIXES:
                if new_em.endswith(suf):
                    raise HTTPException(status_code=400, detail="该邮箱后缀不可用于用户资料")
        ex = get_user_by_email(new_em)
        if ex and int(ex["id"]) != user_id:
            raise HTTPException(status_code=400, detail="该邮箱已被其他用户使用")

    if "is_admin" in data and data["is_admin"] is False:
        if bool(target.get("is_admin")) and int(admin["id"]) == user_id:
            raise HTTPException(status_code=400, detail="不能取消自己的管理员权限")
        if bool(target.get("is_admin")) and count_admins() <= 1:
            raise HTTPException(status_code=400, detail="系统至少保留一名管理员")

    kw: dict[str, Any] = {}
    for k in ("username", "email", "phone", "organization", "real_name", "job_title", "is_admin"):
        if k in data:
            kw[k] = data[k]

    if kw:
        try:
            ok = update_user_admin_fields(user_id, **kw)
        except sqlite3.IntegrityError as e:
            raise HTTPException(status_code=400, detail="用户名或邮箱与其他用户冲突") from e
        if not ok:
            raise HTTPException(status_code=404, detail="用户不存在")

    row = get_user_by_id(user_id)
    if not row:
        raise HTTPException(status_code=500, detail="更新后读取用户失败")
    return _row_to_out(row)


@router.post("/users/{user_id}/reset-password", response_model=AdminUserOut)
def admin_reset_password(
    user_id: int,
    body: ResetPasswordBody,
    _: Annotated[dict[str, Any], Depends(require_admin)],
) -> AdminUserOut:
    if not get_user_by_id(user_id):
        raise HTTPException(status_code=404, detail="用户不存在")
    if not set_user_password_hash(user_id, hash_password(body.password)):
        raise HTTPException(status_code=404, detail="用户不存在")
    row = get_user_by_id(user_id)
    assert row is not None
    return _row_to_out(row)


@router.delete("/users/{user_id}")
def admin_delete_user(
    user_id: int,
    admin: Annotated[dict[str, Any], Depends(require_admin)],
) -> dict[str, str]:
    if int(admin["id"]) == user_id:
        raise HTTPException(status_code=400, detail="不能删除当前登录账号")
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")
    if bool(target.get("is_admin")):
        from db import count_admins

        if count_admins() <= 1:
            raise HTTPException(status_code=400, detail="不能删除唯一的管理员账号")
    if not delete_user_by_id(user_id):
        raise HTTPException(status_code=404, detail="用户不存在")
    return {"ok": "true"}
