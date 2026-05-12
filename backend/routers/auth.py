"""注册、登录、当前用户。"""

from __future__ import annotations

import os
import re
import sqlite3
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from db import create_user, get_user_by_email, get_user_by_id, get_user_by_login, get_user_by_username
from deps import get_current_user
from security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

_USER_RE = re.compile(r"^[a-zA-Z0-9_\-\u4e00-\u9fff]{2,32}$")
_EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$")
_PHONE_RE = re.compile(r"^1[3-9]\d{9}$")
_RESERVED_EMAIL_SUFFIXES = ("@migrated.local", "@admin.local")


class LoginBody(BaseModel):
    """登录：账号为「用户名」或「注册邮箱」。"""

    login: str = Field(min_length=1, max_length=128, description="用户名或邮箱")
    password: str = Field(min_length=4, max_length=128)

    @model_validator(mode="before")
    @classmethod
    def _username_alias(cls, data: Any) -> Any:
        if isinstance(data, dict) and "login" not in data and "username" in data:
            return {**data, "login": data["username"]}
        return data

    @field_validator("login")
    @classmethod
    def strip_login(cls, v: str) -> str:
        return v.strip()


class RegisterBody(BaseModel):
    username: str = Field(min_length=2, max_length=32)
    email: str = Field(min_length=5, max_length=128)
    password: str = Field(min_length=6, max_length=128)
    phone: str = Field(min_length=11, max_length=11, description="11 位中国大陆手机号")
    organization: str = Field(min_length=2, max_length=200, description="单位 / 机构全称")
    real_name: str = Field(default="", max_length=64, description="真实姓名（选填）")
    job_title: str = Field(default="", max_length=64, description="职务（选填）")

    @field_validator("username")
    @classmethod
    def username_ok(cls, v: str) -> str:
        u = v.strip()
        if not _USER_RE.match(u):
            raise ValueError("用户名须为 2–32 位字母、数字、下划线、中文等")
        return u

    @field_validator("email")
    @classmethod
    def email_ok(cls, v: str) -> str:
        e = v.strip().lower()
        if not _EMAIL_RE.match(e):
            raise ValueError("邮箱格式无效")
        for suf in _RESERVED_EMAIL_SUFFIXES:
            if e.endswith(suf):
                raise ValueError("该邮箱后缀不可用于注册")
        return e

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v: str) -> str:
        p = re.sub(r"\s+", "", v.strip())
        if not _PHONE_RE.match(p):
            raise ValueError("请输入 11 位中国大陆手机号（1 开头）")
        return p

    @field_validator("organization")
    @classmethod
    def org_ok(cls, v: str) -> str:
        o = v.strip()
        if len(o) < 2:
            raise ValueError("单位名称至少 2 个字符")
        return o

    @field_validator("real_name", "job_title")
    @classmethod
    def strip_opt(cls, v: str) -> str:
        return v.strip()


class UserPublic(BaseModel):
    id: int
    username: str
    is_admin: bool
    email: str | None = None
    phone: str | None = None
    organization: str | None = None
    real_name: str | None = None
    job_title: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


def _allow_register() -> bool:
    return os.environ.get("ALLOW_PUBLIC_REGISTER", "true").lower() in ("1", "true", "yes", "on")


def _row_to_public(row: dict[str, Any]) -> UserPublic:
    return UserPublic(
        id=int(row["id"]),
        username=str(row["username"]),
        is_admin=bool(row.get("is_admin")),
        email=(str(row["email"]).strip() if row.get("email") else None),
        phone=(str(row["phone"]) if row.get("phone") else None),
        organization=(str(row["organization"]) if row.get("organization") else None),
        real_name=(str(row["real_name"]) if row.get("real_name") else None),
        job_title=(str(row["job_title"]) if row.get("job_title") else None),
    )


@router.post("/register", response_model=TokenResponse)
def register(body: RegisterBody) -> TokenResponse:
    if not _allow_register():
        raise HTTPException(status_code=403, detail="当前已关闭自助注册，请联系管理员。")
    if get_user_by_username(body.username):
        raise HTTPException(status_code=400, detail="用户名已存在")
    if get_user_by_email(body.email):
        raise HTTPException(status_code=400, detail="该邮箱已被注册")
    try:
        uid = create_user(
            body.username,
            hash_password(body.password),
            is_admin=False,
            email=body.email,
            phone=body.phone,
            organization=body.organization,
            real_name=body.real_name or None,
            job_title=body.job_title or None,
        )
    except sqlite3.IntegrityError as e:
        raise HTTPException(status_code=400, detail="用户名或邮箱已存在") from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"注册失败：{e}") from e
    row = get_user_by_id(uid)
    if not row:
        raise HTTPException(status_code=500, detail="注册后读取用户失败")
    token = create_access_token(user_id=uid, username=body.username, is_admin=False)
    return TokenResponse(access_token=token, user=_row_to_public(row))


@router.post("/login", response_model=TokenResponse)
def login(body: LoginBody) -> TokenResponse:
    row = get_user_by_login(body.login)
    if not row or not verify_password(body.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="账号或密码错误")
    is_admin = bool(row["is_admin"])
    token = create_access_token(user_id=int(row["id"]), username=row["username"], is_admin=is_admin)
    return TokenResponse(access_token=token, user=_row_to_public(row))


@router.get("/me", response_model=UserPublic)
def me(user: Annotated[dict[str, Any], Depends(get_current_user)]) -> UserPublic:
    return _row_to_public(user)
