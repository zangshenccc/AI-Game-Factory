"""路径安全层：所有文件操作必须限制在 GameAssets 目录内。

设计要点：
1. 任何来自请求的路径都先归一化为绝对路径，再校验是否位于素材根目录之内。
2. 拒绝包含 `..` 的路径、绝对路径、盘符路径、符号链接逃逸。
3. 对 Windows 保留名（CON/PRN 等）做处理，避免创建出无法访问的文件。
"""
from __future__ import annotations

import os
import re
import shutil
import unicodedata
from pathlib import Path, PureWindowsPath

# Windows 保留设备名
_WINDOWS_RESERVED = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}
_ILLEGAL_CHARS = re.compile(r'[<>:"|?*/\\\x00-\x1f]')


class PathSecurityError(ValueError):
    """路径越界或非法时抛出。"""


def _assets_root() -> Path:
    """素材根目录。允许通过 GAMEASSETS_ROOT 环境变量覆盖，默认项目根下的 GameAssets。"""
    env = os.environ.get("GAMEASSETS_ROOT")
    if env:
        root = Path(env).expanduser().resolve()
    else:
        root = Path(__file__).resolve().parents[2] / "GameAssets"
    root.mkdir(parents=True, exist_ok=True)
    return root


ROOT: Path = _assets_root()


def normalize_rel_path(rel: str | None) -> str:
    """把用户传入的相对路径归一化成正斜杠分隔的相对路径。

    归一化只处理表示形式，不做存在性检查；越界校验由 resolve_within 完成。
    """
    if rel is None:
        return ""
    raw = str(rel).replace("\\", "/").strip()
    if not raw or raw == ".":
        return ""
    if raw.startswith("/") or PureWindowsPath(raw).drive:
        raise PathSecurityError("必须使用素材目录内的相对路径")
    parts: list[str] = []
    for part in raw.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            raise PathSecurityError("路径中不允许出现 '..'")
        parts.append(part)
    return "/".join(parts)


def resolve_within(rel: str | None) -> Path:
    """解析为素材根目录内的绝对路径，越界则抛 PathSecurityError。"""
    rel_norm = normalize_rel_path(rel)
    candidate = (ROOT / rel_norm) if rel_norm else ROOT

    # 逐级解析，捕获符号链接逃逸
    resolved = candidate.resolve()

    root_resolved = ROOT.resolve()
    if resolved != root_resolved and root_resolved not in resolved.parents:
        raise PathSecurityError(f"路径超出素材目录范围: {rel}")

    return resolved


def to_rel_path(absolute: Path) -> str:
    """把绝对路径转回相对于素材根的 posix 相对路径。"""
    rel = absolute.resolve().relative_to(ROOT.resolve())
    return rel.as_posix()


def is_inside(rel: str | None) -> bool:
    try:
        resolve_within(rel)
        return True
    except PathSecurityError:
        return False


def sanitize_name(name: str) -> str:
    """清洗单个文件名/目录名：去非法字符、去首尾空白和点、避开 Windows 保留名。"""
    cleaned = unicodedata.normalize("NFC", str(name or ""))
    cleaned = _ILLEGAL_CHARS.sub("_", cleaned)
    cleaned = cleaned.strip().strip(".")
    cleaned = cleaned.strip()
    if not cleaned:
        raise PathSecurityError("名称不能为空")
    if cleaned.upper() in _WINDOWS_RESERVED:
        cleaned = f"_{cleaned}"
    if len(cleaned) > 200:
        cleaned = cleaned[:200]
    return cleaned


def unique_path(target: Path) -> Path:
    """若目标已存在，追加 -1 / -2 … 直到不冲突。"""
    if not os.path.lexists(target):
        return target
    stem, suffix = target.stem, target.suffix
    parent = target.parent
    for i in range(1, 1000):
        candidate = parent / f"{stem}-{i}{suffix}"
        if not os.path.lexists(candidate):
            return candidate
    raise PathSecurityError("无法生成唯一文件名")


def safe_delete(path: Path) -> None:
    """删除文件或目录树，禁止删到素材根之外。"""
    root = ROOT.resolve()
    resolved = path.resolve()
    if resolved == root:
        raise PathSecurityError("不能删除素材根目录")
    if root not in resolved.parents:
        raise PathSecurityError("删除目标超出素材目录范围")
    if resolved.is_dir():
        shutil.rmtree(resolved)
    elif resolved.exists():
        resolved.unlink()


def rel_to_abs(rel: str) -> Path:
    """public API 别名，保持调用处可读。"""
    return resolve_within(rel)
