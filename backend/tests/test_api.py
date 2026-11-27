"""后端自动化测试。

每个测试使用独立的临时素材根目录，互不干扰。
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def assets_root(tmp_path, monkeypatch):
    """把素材根目录指向临时目录，并让 safe_paths 使用新根。"""
    root = tmp_path / "GameAssets"
    root.mkdir()
    monkeypatch.setenv("GAMEASSETS_ROOT", str(root))

    import app.safe_paths as sp
    import app.file_service as fs

    # 重新计算根目录
    monkeypatch.setattr(sp, "ROOT", root.resolve())
    monkeypatch.setattr(fs, "sp", sp)

    from app.main import app as fastapi_app
    # main 模块在导入时已持有 sp 引用，重新绑定即可
    import app.main as main_mod
    monkeypatch.setattr(main_mod, "sp", sp)

    yield root

    shutil.rmtree(root, ignore_errors=True)


@pytest.fixture()
def client(assets_root):
    from app.main import app as fastapi_app
    with TestClient(fastapi_app) as c:
        yield c


# ---------------- 路径安全 ----------------

class TestPathSecurity:
    def test_reject_parent_traversal(self, client):
        r = client.get("/api/list", params={"path": "../../../etc"})
        assert r.status_code == 400

    def test_reject_encoded_traversal(self, client):
        r = client.get("/api/files/..%2F..%2F..%2Fwindows%2Fwin.ini")
        assert r.status_code in (400, 404)

    def test_reject_absolute_path(self, client):
        r = client.get("/api/list", params={"path": "C:/Windows"})
        assert r.status_code == 400

    def test_mkdir_traversal_blocked(self, client):
        r = client.post("/api/dirs", json={"path": "../escape", "name": "x"})
        assert r.status_code == 400

    def test_normal_path_allowed(self, client):
        r = client.post("/api/dirs", json={"path": "", "name": "正常目录"})
        assert r.status_code == 200
        assert r.json()["name"] == "正常目录"


# ---------------- 目录操作 ----------------

class TestDirectories:
    def test_mkdir_and_list(self, client):
        client.post("/api/dirs", json={"path": "", "name": "历史资料"})
        client.post("/api/dirs", json={"path": "历史资料", "name": "金融数据"})

        r = client.get("/api/list", params={"path": "历史资料"})
        assert r.status_code == 200
        data = r.json()
        assert len(data["folders"]) == 1
        assert data["folders"][0]["name"] == "金融数据"

    def test_mkdir_duplicate_rejected(self, client):
        client.post("/api/dirs", json={"path": "", "name": "A"})
        r = client.post("/api/dirs", json={"path": "", "name": "A"})
        assert r.status_code == 409

    def test_rename(self, client):
        client.post("/api/dirs", json={"path": "", "name": "旧名字"})
        r = client.post("/api/rename", json={"path": "旧名字", "new_name": "新名字"})
        assert r.status_code == 200
        assert r.json()["name"] == "新名字"
        assert (client.get("/api/list").json()["folders"][0]["name"]) == "新名字"

    def test_rename_duplicate_rejected(self, client):
        client.post("/api/dirs", json={"path": "", "name": "A"})
        client.post("/api/dirs", json={"path": "", "name": "B"})
        r = client.post("/api/rename", json={"path": "A", "new_name": "B"})
        assert r.status_code == 409

    def test_illegal_name_sanitized(self, client):
        r = client.post("/api/dirs", json={"path": "", "name": "a/b:c"})
        assert r.status_code == 200
        assert "/" not in r.json()["name"]


# ---------------- 上传与文件 ----------------

class TestUpload:
    def test_upload_single(self, client):
        r = client.post(
            "/api/upload",
            files=[("files", ("测试.png", b"\x89PNG\r\n\x1a\nfake", "image/png"))],
            data={"path": ""},
        )
        assert r.status_code == 200
        saved = r.json()["saved"]
        assert len(saved) == 1
        assert saved[0]["name"] == "测试.png"
        assert saved[0]["kind"] == "image"

    def test_upload_multiple(self, client):
        r = client.post(
            "/api/upload",
            files=[
                ("files", ("a.png", b"x", "image/png")),
                ("files", ("b.mp3", b"y", "audio/mpeg")),
                ("files", ("c.md", "# 标题".encode("utf-8"), "text/markdown")),
            ],
            data={"path": ""},
        )
        assert r.status_code == 200
        kinds = sorted(f["kind"] for f in r.json()["saved"])
        assert kinds == ["audio", "document", "image"]

    def test_upload_to_subdir(self, client):
        client.post("/api/dirs", json={"path": "", "name": "子目录"})
        r = client.post(
            "/api/upload",
            files=[("files", ("x.png", b"x", "image/png"))],
            data={"path": "子目录"},
        )
        assert r.status_code == 200
        assert r.json()["saved"][0]["path"] == "子目录/x.png"

    def test_duplicate_name_not_overwritten(self, client):
        for _ in range(2):
            client.post("/api/upload", files=[("files", ("same.png", b"x", "image/png"))], data={"path": ""})
        listing = client.get("/api/list").json()
        assert len(listing["files"]) == 2
        assert {f["name"] for f in listing["files"]} == {"same.png", "same-1.png"}


# ---------------- 移动 / 复制 ----------------

class TestMoveCopy:
    def _make_tree(self, client):
        client.post("/api/dirs", json={"path": "", "name": "目标"})
        client.post("/api/upload", files=[("files", ("f.txt", b"hello", "text/plain"))], data={"path": ""})

    def test_move(self, client):
        self._make_tree(client)
        r = client.post("/api/move", json={"paths": ["f.txt"], "dest": "目标"})
        assert r.status_code == 200
        assert r.json()[0]["path"] == "目标/f.txt"
        assert client.get("/api/list").json()["files"] == []
        assert len(client.get("/api/list", params={"path": "目标"}).json()["files"]) == 1

    def test_copy(self, client):
        self._make_tree(client)
        r = client.post("/api/copy", json={"paths": ["f.txt"], "dest": "目标"})
        assert r.status_code == 200
        assert client.get("/api/list").json()["files"] != []   # 源仍在
        assert len(client.get("/api/list", params={"path": "目标"}).json()["files"]) == 1

    def test_move_into_self_rejected(self, client):
        client.post("/api/dirs", json={"path": "", "name": "父"})
        client.post("/api/dirs", json={"path": "父", "name": "子"})
        r = client.post("/api/move", json={"paths": ["父"], "dest": "父/子"})
        assert r.status_code == 400

    def test_move_nonexistent(self, client):
        r = client.post("/api/move", json={"paths": ["不存在.txt"], "dest": ""})
        assert r.status_code == 404


# ---------------- 回收站 ----------------

class TestTrash:
    def test_delete_goes_to_trash(self, client):
        client.post("/api/upload", files=[("files", ("del.txt", b"x", "text/plain"))], data={"path": ""})
        r = client.post("/api/delete", json={"paths": ["del.txt"], "permanent": False})
        assert r.status_code == 200
        assert r.json()["permanent"] is False
        assert client.get("/api/list").json()["files"] == []

        trash = client.get("/api/trash").json()
        assert len(trash["items"]) == 1
        assert trash["items"][0]["name"] == "del.txt"

    def test_restore(self, client):
        client.post("/api/upload", files=[("files", ("back.txt", b"x", "text/plain"))], data={"path": ""})
        client.post("/api/delete", json={"paths": ["back.txt"]})
        item = client.get("/api/trash").json()["items"][0]
        r = client.post("/api/trash/restore", json={"trash_path": item["trash_path"]})
        assert r.status_code == 200
        assert r.json()["name"] == "back.txt"
        assert len(client.get("/api/list").json()["files"]) == 1

    def test_restore_returns_to_original_directory(self, client):
        """恢复后应回到删除前的原始目录，而不是素材根目录。"""
        client.post("/api/dirs", json={"path": "", "name": "游戏素材"})
        client.post("/api/dirs", json={"path": "游戏素材", "name": "图片"})
        client.post(
            "/api/upload",
            files=[("files", ("烤串.png", b"x", "image/png"))],
            data={"path": "游戏素材/图片"},
        )
        client.post("/api/delete", json={"paths": ["游戏素材/图片/烤串.png"]})

        item = client.get("/api/trash").json()["items"][0]
        assert item["original_path"] == "游戏素材/图片/烤串.png"

        r = client.post("/api/trash/restore", json={"trash_path": item["trash_path"]})
        assert r.status_code == 200
        assert r.json()["path"] == "游戏素材/图片/烤串.png"

        listing = client.get("/api/list", params={"path": "游戏素材/图片"}).json()
        assert [f["name"] for f in listing["files"]] == ["烤串.png"]

    def test_restore_directory_preserves_nesting(self, client):
        client.post("/api/dirs", json={"path": "", "name": "A"})
        client.post("/api/dirs", json={"path": "A", "name": "B"})
        client.post("/api/upload", files=[("files", ("x.txt", b"x", "text/plain"))], data={"path": "A/B"})
        client.post("/api/delete", json={"paths": ["A/B"]})

        item = client.get("/api/trash").json()["items"][0]
        assert item["is_dir"] is True
        assert item["original_path"] == "A/B"

        r = client.post("/api/trash/restore", json={"trash_path": item["trash_path"]})
        assert r.status_code == 200
        assert r.json()["path"] == "A/B"
        assert client.get("/api/list", params={"path": "A"}).json()["folders"][0]["name"] == "B"

    def test_purge(self, client):
        client.post("/api/upload", files=[("files", ("gone.txt", b"x", "text/plain"))], data={"path": ""})
        client.post("/api/delete", json={"paths": ["gone.txt"]})
        r = client.post("/api/trash/purge", json={})
        assert r.status_code == 200
        assert r.json()["deleted"] == 1
        assert client.get("/api/trash").json()["items"] == []

    def test_permanent_delete(self, client):
        client.post("/api/upload", files=[("files", ("perm.txt", b"x", "text/plain"))], data={"path": ""})
        r = client.post("/api/delete", json={"paths": ["perm.txt"], "permanent": True})
        assert r.status_code == 200
        assert r.json()["permanent"] is True
        assert client.get("/api/trash").json()["items"] == []

    def test_trash_hidden_from_listing(self, client):
        client.post("/api/upload", files=[("files", ("t.txt", b"x", "text/plain"))], data={"path": ""})
        client.post("/api/delete", json={"paths": ["t.txt"]})
        names = [f["name"] for f in client.get("/api/list").json()["folders"]]
        assert ".trash" not in names


# ---------------- 预览 ----------------

class TestPreview:
    def test_markdown_preview_with_table(self, client):
        md = """# 标题

| 月份 | 价格 |
| --- | --- |
| 1月 | 100 |
"""
        client.post("/api/upload", files=[("files", ("btc.md", md.encode("utf-8"), "text/markdown"))], data={"path": ""})
        r = client.get("/api/preview/btc.md")
        assert r.status_code == 200
        data = r.json()
        assert data["type"] == "markdown"
        assert "<table>" in data["html"]
        assert "标题" in data["html"]

    def test_markdown_image_rewritten(self, client):
        md = "![图](sub/pic.png)"
        client.post("/api/upload", files=[("files", ("i.md", md.encode("utf-8"), "text/markdown"))], data={"path": ""})
        data = client.get("/api/preview/i.md").json()
        assert '/api/files/sub/pic.png' in data["html"]

    def test_text_preview(self, client):
        client.post("/api/upload", files=[("files", ("t.txt", "你好世界".encode("utf-8"), "text/plain"))], data={"path": ""})
        data = client.get("/api/preview/t.txt").json()
        assert data["type"] == "text"
        assert "你好世界" in data["raw"]

    def test_unsupported_type_415(self, client):
        client.post("/api/upload", files=[("files", ("x.bin", b"\x00", "application/octet-stream"))], data={"path": ""})
        r = client.get("/api/preview/x.bin")
        assert r.status_code == 415


# ---------------- 保存 Markdown ----------------

class TestSave:
    def test_create_and_save(self, client):
        r = client.post("/api/save", json={
            "path": "新建文档.md", "content": "# 内容", "create": True,
        })
        assert r.status_code == 200
        assert r.json()["name"] == "新建文档.md"

        r = client.post("/api/save", json={
            "path": "新建文档.md", "content": "# 改过的内容",
        })
        assert r.status_code == 200
        preview = client.get("/api/preview/新建文档.md").json()
        assert "改过的内容" in preview["raw"]

    def test_save_without_create_404(self, client):
        r = client.post("/api/save", json={"path": "不存在.md", "content": "x"})
        assert r.status_code == 404

    def test_save_path_traversal_blocked(self, client):
        r = client.post("/api/save", json={
            "path": "../逃逸.md", "content": "x", "create": True,
        })
        assert r.status_code == 400


# ---------------- 搜索 ----------------

class TestSearch:
    def test_search_by_filename(self, client):
        client.post("/api/upload", files=[("files", ("比特币.md", b"# a", "text/markdown"))], data={"path": ""})
        r = client.get("/api/search", params={"q": "比特币"})
        assert r.status_code == 200
        assert r.json()["total"] >= 1
        assert any(h["match_type"] == "name" for h in r.json()["hits"])

    def test_search_markdown_body(self, client):
        md = "# 英伟达\n\n季度营收创历史新高，GPU 需求旺盛。\n"
        client.post("/api/upload", files=[("files", ("nvda.md", md.encode("utf-8"), "text/markdown"))], data={"path": ""})
        r = client.get("/api/search", params={"q": "GPU 需求"})
        assert r.json()["total"] >= 1
        hit = r.json()["hits"][0]
        assert hit["match_type"] == "content"
        assert hit["snippet"]

    def test_search_empty_query(self, client):
        r = client.get("/api/search", params={"q": ""})
        assert r.json()["total"] == 0

    def test_search_no_match(self, client):
        client.post("/api/upload", files=[("files", ("a.md", b"# a", "text/markdown"))], data={"path": ""})
        r = client.get("/api/search", params={"q": "绝不可能出现的词xyz"})
        assert r.json()["total"] == 0


# ---------------- 文件访问 ----------------

class TestFileAccess:
    def test_get_file(self, client):
        client.post("/api/upload", files=[("files", ("pic.png", b"\x89PNG data", "image/png"))], data={"path": ""})
        r = client.get("/api/files/pic.png")
        assert r.status_code == 200
        assert r.content == b"\x89PNG data"

    def test_download_attachment(self, client):
        client.post("/api/upload", files=[("files", ("d.txt", b"data", "text/plain"))], data={"path": ""})
        r = client.get("/api/download/d.txt")
        assert r.status_code == 200
        assert "attachment" in r.headers.get("content-disposition", "")

    def test_missing_file_404(self, client):
        assert client.get("/api/files/没有这个.txt").status_code == 404


# ---------------- 目录树 ----------------

class TestTree:
    def test_tree_nested(self, client):
        client.post("/api/dirs", json={"path": "", "name": "历史资料"})
        client.post("/api/dirs", json={"path": "历史资料", "name": "金融数据"})
        r = client.get("/api/tree", params={"path": ""})
        names = [c["name"] for c in r.json()["children"]]
        assert "历史资料" in names

        r = client.get("/api/tree", params={"path": "历史资料"})
        names = [c["name"] for c in r.json()["children"]]
        assert names == ["金融数据"]


class TestFileOperationRegressions:
    def test_download_unicode_name(self, client, assets_root):
        name = "灯笼 01.png"
        (assets_root / name).write_bytes(b"image")
        encoded = quote(name)
        for url in (f"/api/download/{encoded}", f"/api/files/{encoded}?download=true"):
            response = client.get(url)
            assert response.status_code == 200
            assert response.content == b"image"
            assert response.headers["content-disposition"] == f"attachment; filename*=UTF-8''{encoded}"

    def test_upload_does_not_follow_file_alias(self, client, assets_root):
        target = assets_root / "original.txt"
        target.write_bytes(b"original")
        (assets_root / "alias.txt").symlink_to(target.name)
        response = client.post("/api/upload", files={"files": ("alias.txt", b"new")},
                               data={"overwrite": "true"})
        assert response.status_code == 400
        assert target.read_bytes() == b"original"
        assert (assets_root / "alias.txt").is_symlink()

    def test_restore_preserves_double_underscores_and_conflicts(self, client, assets_root):
        folder = assets_root / "美术__原图"
        folder.mkdir()
        original = folder / "草地__背景.md"
        original.write_text("first", encoding="utf-8")
        client.post("/api/delete", json={"paths": ["美术__原图/草地__背景.md"]})
        original.write_text("second", encoding="utf-8")
        client.post("/api/delete", json={"paths": ["美术__原图/草地__背景.md"]})
        entries = client.get("/api/trash").json()["items"]
        assert [item["original_path"] for item in entries] == ["美术__原图/草地__背景.md"] * 2
        for item in entries:
            assert client.post("/api/trash/restore", json={"trash_path": item["trash_path"]}).status_code == 200
        assert {p.read_text(encoding="utf-8") for p in folder.iterdir()} == {"first", "second"}

    def test_legacy_trash_entry_can_still_be_restored(self, client, assets_root):
        trash = assets_root / ".trash"
        trash.mkdir()
        (trash / "20261124-120000_资料__旧稿.md").write_text("legacy", encoding="utf-8")
        item = client.get("/api/trash").json()["items"][0]
        response = client.post("/api/trash/restore", json={"trash_path": item["trash_path"]})
        assert response.status_code == 200
        assert (assets_root / "资料/旧稿.md").read_text(encoding="utf-8") == "legacy"

    def test_trash_actions_require_an_entry_reference(self, client, assets_root):
        existing = assets_root / "draft.md"
        existing.write_text("draft", encoding="utf-8")
        for action in ("purge", "restore"):
            response = client.post(f"/api/trash/{action}", json={"trash_path": "draft.md"})
            assert response.status_code == 400
        assert existing.read_text(encoding="utf-8") == "draft"

    def test_batch_move_missing_item_leaves_all_sources_in_place(self, client, assets_root):
        first = assets_root / "first.txt"
        first.write_text("first", encoding="utf-8")
        response = client.post("/api/move", json={"paths": [first.name, "missing.txt"], "dest": "dest"})
        assert response.status_code == 404
        assert first.is_file()
        assert not (assets_root / "dest").exists()

    def test_batch_move_rolls_back_when_second_move_fails(self, client, assets_root, monkeypatch):
        from app import file_service
        first, second = [assets_root / name for name in ("first.txt", "second.txt")]
        for source in (first, second):
            source.write_text(source.name, encoding="utf-8")
        move = file_service.shutil.move

        def fail_second(source, target):
            if Path(source) == second:
                raise OSError("simulated move failure")
            return move(source, target)

        monkeypatch.setattr(file_service.shutil, "move", fail_second)
        response = client.post("/api/move", json={"paths": [first.name, second.name], "dest": "dest"})
        assert response.status_code == 500
        assert all(source.is_file() for source in (first, second))
        assert list((assets_root / "dest").iterdir()) == []
