"""任务列表与详情（用户仅本人；管理员可看全部）。"""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException

from db import get_task, list_all_tasks, list_tasks_for_user
from deps import get_current_user, require_admin

router = APIRouter(prefix="/api", tags=["tasks"])


def _summary_from_row(row: dict[str, Any]) -> dict[str, Any]:
    params = json.loads(row["params_json"])
    out: dict[str, Any] = {
        "id": row["id"],
        "kind": row["kind"],
        "created_at": row["created_at"],
        "username": row.get("username"),
        "expression_filename": params.get("expression_filename"),
        "groups_filename": params.get("groups_filename"),
        "engine": params.get("engine"),
        "reference_group": params.get("reference_group_result") or params.get("reference_group"),
        "comparison_group": params.get("comparison_group_result") or params.get("comparison_group"),
    }
    return out


@router.get("/tasks")
def list_my_tasks(
    user: Annotated[dict[str, Any], Depends(get_current_user)],
    limit: int = 100,
) -> list[dict[str, Any]]:
    rows = list_tasks_for_user(int(user["id"]), limit=min(max(limit, 1), 200))
    return [_summary_from_row(r) for r in rows]


@router.get("/admin/tasks")
def list_all_tasks_admin(
    _: Annotated[dict[str, Any], Depends(require_admin)],
    limit: int = 200,
) -> list[dict[str, Any]]:
    rows = list_all_tasks(limit=min(max(limit, 1), 1000))
    return [_summary_from_row(r) for r in rows]


@router.get("/tasks/{task_id}")
def get_task_detail(
    task_id: str,
    user: Annotated[dict[str, Any], Depends(get_current_user)],
) -> dict[str, Any]:
    row = get_task(task_id)
    if not row:
        raise HTTPException(status_code=404, detail="任务不存在")
    owner_id = int(row["user_id"])
    if owner_id != int(user["id"]) and not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="无权查看该任务")
    result = json.loads(row["result_json"])
    params = json.loads(row["params_json"])
    return {
        "id": row["id"],
        "kind": row["kind"],
        "created_at": row["created_at"],
        "owner_id": owner_id,
        "owner_username": row.get("username"),
        "params": params,
        "result": result,
    }
