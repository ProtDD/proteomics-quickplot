"""SQLite 持久化：用户与任务。

数据库文件位置（按优先级，任选其一配置环境变量即可）：
1. SQLITE_DB_PATH — 数据库文件完整路径，例如 D:\\SoftwareLib\\sqlite\\quickplot_app.db
2. SQLITE_DATA_DIR — 存放 app.db 的目录（文件名固定为 app.db）
3. APP_DATA_DIR — 与 SQLITE_DATA_DIR 相同含义（兼容旧变量）

未设置上述变量时：Windows 默认尝试 D:\\SoftwareLib\\sqlite（可写则使用）；否则使用项目 backend/data 目录。
"""

from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path
from typing import Any


def _resolve_db_path() -> Path:
    """返回 app.db 的绝对路径。"""
    explicit_file = os.environ.get("SQLITE_DB_PATH", "").strip()
    if explicit_file:
        return Path(explicit_file).expanduser().resolve()

    for key in ("SQLITE_DATA_DIR", "APP_DATA_DIR"):
        raw = os.environ.get(key, "").strip()
        if raw:
            return (Path(raw).expanduser().resolve() / "app.db")

    if os.name == "nt":
        win_dir = Path(r"D:\SoftwareLib\sqlite")
        try:
            win_dir.mkdir(parents=True, exist_ok=True)
            test = win_dir / ".write_test"
            test.write_text("ok", encoding="utf-8")
            test.unlink(missing_ok=True)
            return (win_dir / "app.db").resolve()
        except OSError:
            pass

    return (Path(__file__).resolve().parent / "data" / "app.db").resolve()


DB_PATH = _resolve_db_path()
DB_DIR = DB_PATH.parent


def get_conn() -> sqlite3.Connection:
    DB_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def _user_column_names(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute("PRAGMA table_info(users)").fetchall()
    return {str(r[1]) for r in rows}


def _migrate_users_table(conn: sqlite3.Connection) -> None:
    """为旧库追加邮箱、手机、单位等字段，并回填占位数据。"""
    cols = _user_column_names(conn)
    to_add: list[tuple[str, str]] = [
        ("email", "TEXT"),
        ("phone", "TEXT"),
        ("organization", "TEXT"),
        ("real_name", "TEXT"),
        ("job_title", "TEXT"),
    ]
    for name, typ in to_add:
        if name not in cols:
            conn.execute(f"ALTER TABLE users ADD COLUMN {name} {typ}")
    conn.commit()

    # 回填缺失邮箱（保证唯一，便于 UNIQUE 索引）
    rows = conn.execute("SELECT id, username FROM users WHERE email IS NULL OR trim(email) = ''").fetchall()
    for r in rows:
        uid = int(r["id"])
        uname = str(r["username"])
        gen = f"{uid}_{uname}@migrated.local".lower()
        conn.execute("UPDATE users SET email = ? WHERE id = ?", (gen, uid))
    conn.execute(
        "UPDATE users SET phone = '-' WHERE phone IS NULL OR trim(phone) = ''"
    )
    conn.execute(
        "UPDATE users SET organization = '未填写' WHERE organization IS NULL OR trim(organization) = ''"
    )
    conn.commit()

    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email)")
    conn.commit()


def init_db() -> None:
    conn = get_conn()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            is_admin INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL DEFAULT 'de_two_group',
            params_json TEXT NOT NULL,
            result_json TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_tasks_user_created ON tasks(user_id, created_at DESC);
        """
    )
    conn.commit()
    _migrate_users_table(conn)
    conn.close()


def count_admins() -> int:
    conn = get_conn()
    try:
        row = conn.execute("SELECT COUNT(*) AS c FROM users WHERE is_admin = 1").fetchone()
        return int(row["c"]) if row else 0
    finally:
        conn.close()


def create_user(
    username: str,
    password_hash: str,
    *,
    is_admin: bool = False,
    email: str | None = None,
    phone: str | None = None,
    organization: str | None = None,
    real_name: str | None = None,
    job_title: str | None = None,
) -> int:
    em = (email or "").strip().lower() or None
    ph = (phone or "").strip() or "-"
    org = (organization or "").strip() or "未填写"
    rn = (real_name or "").strip() or None
    jt = (job_title or "").strip() or None
    conn = get_conn()
    try:
        cur = conn.execute(
            """
            INSERT INTO users (username, password_hash, is_admin, email, phone, organization, real_name, job_title)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (username, password_hash, 1 if is_admin else 0, em, ph, org, rn, jt),
        )
        conn.commit()
        return int(cur.lastrowid)
    finally:
        conn.close()


def get_user_by_username(username: str) -> dict[str, Any] | None:
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_user_by_email(email: str) -> dict[str, Any] | None:
    e = email.strip().lower()
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE lower(trim(email)) = ?", (e,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_user_by_login(login: str) -> dict[str, Any] | None:
    """先按用户名精确匹配，再按邮箱（不区分大小写）匹配。"""
    raw = login.strip()
    if not raw:
        return None
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (raw,)).fetchone()
        if row:
            return dict(row)
        row = conn.execute(
            "SELECT * FROM users WHERE lower(trim(email)) = lower(trim(?))",
            (raw,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_user_by_id(user_id: int) -> dict[str, Any] | None:
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def insert_task(
    task_id: str,
    user_id: int,
    kind: str,
    params: dict[str, Any],
    result: dict[str, Any],
) -> None:
    conn = get_conn()
    try:
        conn.execute(
            "INSERT INTO tasks (id, user_id, kind, params_json, result_json) VALUES (?, ?, ?, ?, ?)",
            (task_id, user_id, kind, json.dumps(params, ensure_ascii=False), json.dumps(result, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()


def get_task(task_id: str) -> dict[str, Any] | None:
    conn = get_conn()
    try:
        row = conn.execute(
            """
            SELECT t.*, u.username
            FROM tasks t JOIN users u ON u.id = t.user_id
            WHERE t.id = ?
            """,
            (task_id,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def list_tasks_for_user(user_id: int, limit: int = 100) -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        rows = conn.execute(
            """
            SELECT t.id, t.user_id, t.kind, t.params_json, t.created_at, u.username
            FROM tasks t JOIN users u ON u.id = t.user_id
            WHERE t.user_id = ?
            ORDER BY t.created_at DESC
            LIMIT ?
            """,
            (user_id, limit),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def list_all_tasks(limit: int = 500) -> list[dict[str, Any]]:
    conn = get_conn()
    try:
        rows = conn.execute(
            """
            SELECT t.id, t.user_id, t.kind, t.params_json, t.created_at, u.username
            FROM tasks t JOIN users u ON u.id = t.user_id
            ORDER BY t.created_at DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def _users_search_where(q: str | None) -> tuple[str, tuple[Any, ...]]:
    if not (q and q.strip()):
        return "", ()
    pattern = f"%{q.strip()}%"
    wh = (
        " WHERE (username LIKE ? OR IFNULL(email,'') LIKE ? OR IFNULL(organization,'') LIKE ? "
        "OR IFNULL(real_name,'') LIKE ? OR CAST(id AS TEXT) LIKE ?)"
    )
    return wh, (pattern, pattern, pattern, pattern, pattern)


def count_users_search(q: str | None = None) -> int:
    conn = get_conn()
    try:
        wh, params = _users_search_where(q)
        row = conn.execute(f"SELECT COUNT(*) AS c FROM users{wh}", params).fetchone()
        return int(row["c"]) if row else 0
    finally:
        conn.close()


def list_users_public(
    *,
    limit: int = 100,
    offset: int = 0,
    q: str | None = None,
) -> list[dict[str, Any]]:
    """不含 password_hash，供管理员列表。"""
    conn = get_conn()
    try:
        lim = min(max(int(limit), 1), 500)
        off = max(int(offset), 0)
        wh, params = _users_search_where(q)
        rows = conn.execute(
            f"""
            SELECT id, username, is_admin, email, phone, organization, real_name, job_title, created_at
            FROM users
            {wh}
            ORDER BY id ASC
            LIMIT ? OFFSET ?
            """,
            (*params, lim, off),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def update_user_admin_fields(
    user_id: int,
    *,
    username: str | None = None,
    email: str | None = None,
    phone: str | None = None,
    organization: str | None = None,
    real_name: str | None = None,
    job_title: str | None = None,
    is_admin: bool | None = None,
) -> bool:
    """按非 None 字段更新；至少一个字段须传入。返回是否更新了行。"""
    sets: list[str] = []
    vals: list[Any] = []
    if username is not None:
        sets.append("username = ?")
        vals.append(username.strip())
    if email is not None:
        em = email.strip().lower() or None
        sets.append("email = ?")
        vals.append(em)
    if phone is not None:
        sets.append("phone = ?")
        vals.append((phone.strip() or "-"))
    if organization is not None:
        sets.append("organization = ?")
        vals.append((organization.strip() or "未填写"))
    if real_name is not None:
        sets.append("real_name = ?")
        vals.append((real_name.strip() or None))
    if job_title is not None:
        sets.append("job_title = ?")
        vals.append((job_title.strip() or None))
    if is_admin is not None:
        sets.append("is_admin = ?")
        vals.append(1 if is_admin else 0)
    if not sets:
        return False
    vals.append(user_id)
    conn = get_conn()
    try:
        cur = conn.execute(
            f"UPDATE users SET {', '.join(sets)} WHERE id = ?",
            vals,
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def set_user_password_hash(user_id: int, password_hash: str) -> bool:
    conn = get_conn()
    try:
        cur = conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (password_hash, user_id),
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def delete_user_by_id(user_id: int) -> bool:
    conn = get_conn()
    try:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()
