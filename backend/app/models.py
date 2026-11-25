"""API 数据模型。"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

Kind = Literal["image", "audio", "video", "document", "archive", "other"]


class FileInfo(BaseModel):
    name: str
    path: str                       # 相对于 GameAssets 的 posix 路径
    kind: Kind
    is_dir: bool = False
    size: int = 0
    ext: str = ""
    modified: float = 0.0
    created: float = 0.0
    child_count: Optional[int] = None   # 目录内直接子项数
    previewable: bool = False


class DirNode(BaseModel):
    name: str
    path: str
    parent: Optional[str] = None


class ListResponse(BaseModel):
    path: str
    parent: Optional[str] = None
    folders: list[FileInfo] = []
    files: list[FileInfo] = []


class MkDirRequest(BaseModel):
    path: str = ""
    name: str


class RenameRequest(BaseModel):
    path: str
    new_name: str


class MoveRequest(BaseModel):
    paths: list[str]
    dest: str


class CopyRequest(BaseModel):
    paths: list[str]
    dest: str


class DeleteRequest(BaseModel):
    paths: list[str]
    permanent: bool = False


class SearchHit(BaseModel):
    name: str
    path: str
    kind: Kind
    is_dir: bool = False
    size: int = 0
    modified: float = 0.0
    match_type: Literal["name", "content"] = "name"
    snippet: Optional[str] = None


class SearchResponse(BaseModel):
    query: str
    hits: list[SearchHit] = []
    total: int = 0
    truncated: bool = False


class SaveDocRequest(BaseModel):
    path: str
    content: str
    create: bool = False


class UploadMeta(BaseModel):
    path: str = ""            # 目标目录
    overwrite: bool = False


class TrashItem(BaseModel):
    original_path: str
    trash_path: str
    name: str
    is_dir: bool
    size: int = 0
    deleted_at: float = 0.0


class TrashList(BaseModel):
    items: list[TrashItem] = []
