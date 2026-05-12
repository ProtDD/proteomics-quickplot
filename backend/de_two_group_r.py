"""通过 Rscript 调用 `r/run_de_two_group.R` 完成两组差异表达（与 Python 接口返回结构一致）。"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any


def _resolve_rscript() -> str:
    """定位 Rscript：RSCRIPT_PATH → PATH → Windows 下 Program Files\\R\\R-*\\bin\\Rscript.exe。"""
    explicit = (os.environ.get("RSCRIPT_PATH") or "").strip()
    if explicit:
        p = Path(explicit)
        if p.is_file():
            return str(p)
        raise RuntimeError(f"环境变量 RSCRIPT_PATH 指向的路径不存在：{explicit}")

    w = shutil.which("Rscript")
    if w:
        return w

    if os.name == "nt":
        base = Path(r"C:\Program Files\R")
        if base.is_dir():
            candidates = sorted(base.glob("R-*/bin/Rscript.exe"), reverse=True)
            if candidates:
                return str(candidates[0])

    raise RuntimeError(
        "未找到 Rscript。请安装 R，将其 bin 加入 PATH，或设置环境变量 RSCRIPT_PATH "
        "（例如 Windows：C:\\\\Program Files\\\\R\\\\R-4.x.x\\\\bin\\\\Rscript.exe）。"
    )


def _data_suffix(filename: str) -> str:
    n = (filename or "").lower()
    for ext in (".csv", ".tsv", ".xlsx", ".xls"):
        if n.endswith(ext):
            return ext
    return ".csv"


def run_de_two_group_via_r(
    expr_bytes: bytes,
    group_bytes: bytes,
    expr_filename: str,
    group_filename: str,
    feature_id_col: str | None,
    sample_col: str,
    group_col: str,
    reference_group: str | None,
    *,
    min_idf: int = 3,
    min_idp: float = 0.1,
    test_method: str = "wilcox",
    min_fc_linear: float = 1.5,
    classify_p_cutoff: float = 0.05,
    classify_use_fdr: bool = True,
) -> dict[str, Any]:
    backend_dir = Path(__file__).resolve().parent
    script = backend_dir / "r" / "run_de_two_group.R"
    if not script.is_file():
        raise RuntimeError(f"未找到 R 脚本：{script}")

    rscript = _resolve_rscript()
    esuf = _data_suffix(expr_filename)
    gsuf = _data_suffix(group_filename)

    with tempfile.TemporaryDirectory(prefix="de_two_group_r_") as td:
        tdir = Path(td)
        expr_path = tdir / f"expression{esuf}"
        group_path = tdir / f"groups{gsuf}"
        cfg_path = tdir / "config.json"

        expr_path.write_bytes(expr_bytes)
        group_path.write_bytes(group_bytes)

        cfg: dict[str, Any] = {
            "expr_path": str(expr_path.resolve()),
            "group_path": str(group_path.resolve()),
            "sample_col": sample_col,
            "group_col": group_col,
            "feature_id_col": (feature_id_col or "").strip(),
            "reference_group": (reference_group or "").strip(),
            "min_idf": int(min_idf),
            "min_idp": float(min_idp),
            "test_method": test_method,
            "min_fc_linear": float(min_fc_linear),
            "classify_p_cutoff": float(classify_p_cutoff),
            "classify_use_fdr": bool(classify_use_fdr),
        }
        cfg_path.write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")

        try:
            proc = subprocess.run(
                [rscript, str(script), str(cfg_path)],
                cwd=str(tdir),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=600,
            )
        except FileNotFoundError as e:
            raise RuntimeError(
                "未找到 Rscript。请安装 R 并加入 PATH，或设置环境变量 RSCRIPT_PATH。"
            ) from e
        except subprocess.TimeoutExpired as e:
            raise RuntimeError("R 分析超时（>600s）。") from e

        raw_out = (proc.stdout or "").strip()

        if proc.returncode != 0:
            try:
                err_obj = json.loads(raw_out) if raw_out else {}
                if isinstance(err_obj, dict) and err_obj.get("error"):
                    raise ValueError(str(err_obj["error"]))
            except ValueError:
                raise
            except json.JSONDecodeError:
                pass
            tail = (proc.stderr or "")[:2000] or raw_out[:2000]
            raise RuntimeError(f"R 进程失败（退出码 {proc.returncode}）：{tail}")

        try:
            out: dict[str, Any] = json.loads(raw_out)
        except json.JSONDecodeError as e:
            raise RuntimeError(f"无法解析 R 输出为 JSON：{raw_out[:500]}") from e

        if not isinstance(out, dict) or "table" not in out or "meta" not in out:
            raise RuntimeError("R 返回结构无效（缺少 table / meta）。")

        return out
