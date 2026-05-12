import logging
import os
import uuid
from typing import Annotated, Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from db import DB_PATH, create_user, count_admins, init_db, insert_task
from deps import get_current_user
from de_two_group import run_de_two_group
from de_two_group_r import run_de_two_group_via_r
from routers.admin_users import router as admin_users_router
from routers.auth import router as auth_router
from routers.tasks import router as tasks_router
from security import hash_password

app = FastAPI()

# CORS：本机开发 + 局域网访问 Vite（http(s)://内网IP:端口）。额外来源见环境变量 CORS_ORIGINS（逗号分隔）。
# 关闭正则匹配（仅白名单）：CORS_ORIGIN_REGEX=0
_DEFAULT_CORS_ORIGIN_REGEX = (
    r"^https?://("
    r"localhost|127\.0\.0\.1|"
    r"192\.168\.\d{1,3}\.\d{1,3}|"
    r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"172\.(1[6-9]|2[0-9]|3[01])\.\d{1,3}\.\d{1,3}"
    r")(\:\d+)?$"
)


def _build_cors_kwargs() -> dict[str, Any]:
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    extra = os.environ.get("CORS_ORIGINS", "").strip()
    if extra:
        origins.extend([x.strip() for x in extra.split(",") if x.strip()])
    raw_rx = os.environ.get("CORS_ORIGIN_REGEX", "").strip()
    if raw_rx.lower() in ("0", "false", "no", "off"):
        origin_regex: str | None = None
    elif raw_rx:
        origin_regex = raw_rx
    else:
        origin_regex = _DEFAULT_CORS_ORIGIN_REGEX
    out: dict[str, Any] = {
        "allow_origins": origins,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }
    if origin_regex:
        out["allow_origin_regex"] = origin_regex
    return out


app.add_middleware(CORSMiddleware, **_build_cors_kwargs())

app.include_router(auth_router)
app.include_router(tasks_router)
app.include_router(admin_users_router)


@app.on_event("startup")
def _startup() -> None:
    logging.getLogger("uvicorn.error").info("SQLite 数据库文件: %s", DB_PATH)
    init_db()
    if count_admins() == 0:
        admin_u = os.environ.get("ADMIN_INITIAL_USERNAME", "admin").strip() or "admin"
        admin_p = os.environ.get("ADMIN_INITIAL_PASSWORD", "admin123")
        admin_em = (os.environ.get("ADMIN_INITIAL_EMAIL", "") or f"{admin_u}@admin.local").strip().lower()
        create_user(
            admin_u,
            hash_password(admin_p),
            is_admin=True,
            email=admin_em,
            phone="-",
            organization="系统",
            real_name="系统管理员",
            job_title="",
        )


@app.get("/")
def root():
    return {"message": "Backend is running"}


@app.post("/api/de-two-group")
async def de_two_group(
    user: Annotated[dict[str, Any], Depends(get_current_user)],
    expression: UploadFile = File(..., description="表达矩阵：首列为特征 ID，其余列为样本表达值"),
    groups: UploadFile = File(..., description="分组表：样本列 + 分组列"),
    sample_col: str = Form("sample"),
    group_col: str = Form("group"),
    feature_id_col: str = Form(""),
    reference_group: str = Form(""),
    min_idf: int = Form(3),
    min_idp: float = Form(0.1),
    test_method: str = Form("wilcox"),
    min_fc_linear: float = Form(1.5),
    classify_p_cutoff: float = Form(0.05),
    classify_use_fdr: str = Form("true"),
    engine: str = Form("python"),
):
    """两组差异表达：Python（默认）或 R（Rscript + jsonlite）。需登录；完成后写入任务。"""
    try:
        expr_bytes = await expression.read()
        group_bytes = await groups.read()
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"读取上传文件失败：{e}") from e

    fid = feature_id_col.strip() or None
    tm = (test_method or "wilcox").strip().lower()
    if tm not in ("wilcox", "ttest"):
        raise HTTPException(status_code=400, detail="test_method 须为 wilcox 或 ttest")
    use_fdr = str(classify_use_fdr).strip().lower() in ("1", "true", "yes", "on")
    eng = (engine or "python").strip().lower()
    if eng not in ("python", "r"):
        raise HTTPException(status_code=400, detail="engine 须为 python 或 r")

    expr_name = expression.filename or "expression.csv"
    grp_name = groups.filename or "groups.csv"

    try:
        if eng == "r":
            out = run_de_two_group_via_r(
                expr_bytes,
                group_bytes,
                expr_name,
                grp_name,
                fid,
                sample_col.strip() or "sample",
                group_col.strip() or "group",
                reference_group.strip() or None,
                min_idf=int(min_idf),
                min_idp=float(min_idp),
                test_method=tm,
                min_fc_linear=float(min_fc_linear),
                classify_p_cutoff=float(classify_p_cutoff),
                classify_use_fdr=use_fdr,
            )
        else:
            out = run_de_two_group(
                expr_bytes,
                group_bytes,
                expr_name,
                grp_name,
                fid,
                sample_col.strip() or "sample",
                group_col.strip() or "group",
                reference_group.strip() or None,
                min_idf=int(min_idf),
                min_idp=float(min_idp),
                test_method=tm,  # type: ignore[arg-type]
                min_fc_linear=float(min_fc_linear),
                classify_p_cutoff=float(classify_p_cutoff),
                classify_use_fdr=use_fdr,
            )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    meta = out.get("meta") or {}
    params: dict[str, Any] = {
        "expression_filename": expr_name,
        "groups_filename": grp_name,
        "sample_col": sample_col.strip() or "sample",
        "group_col": group_col.strip() or "group",
        "feature_id_col": (feature_id_col or "").strip(),
        "reference_group": (reference_group or "").strip(),
        "engine": eng,
        "test_method": tm,
        "min_idf": int(min_idf),
        "min_idp": float(min_idp),
        "min_fc_linear": float(min_fc_linear),
        "classify_p_cutoff": float(classify_p_cutoff),
        "classify_use_fdr": use_fdr,
        "reference_group_result": meta.get("reference_group"),
        "comparison_group_result": meta.get("comparison_group"),
    }
    task_id = str(uuid.uuid4())
    insert_task(task_id, int(user["id"]), "de_two_group", params, out)
    return {"task_id": task_id, **out}
