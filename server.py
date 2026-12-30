# -*- coding: utf-8 -*-
"""辅导员素质能力大赛本地备考工作台 HTTP 服务（防缓存 + 本地 JSON/Markdown 双向持久化）"""
import json
import mimetypes
import sys
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
DATA_DIR = APP_DIR / "data"
KB_FILE = DATA_DIR / "kb_data.json"
STATE_FILE = DATA_DIR / "user_state.json"
NOTES_MD = APP_DIR / "knowledge_base" / "05_训练营新增复盘笔记.md"


def load_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def sync_notes_markdown(notes: list):
    lines = [
        "# 训练营新增复盘笔记与自定义卡片\n",
        f"> 最后同步时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} ｜ 共 {len(notes)} 条记录\n"
    ]
    for idx, n in enumerate(notes, 1):
        lines.append(
            f"## {idx}. 【{n.get('category', '复盘笔记')}】{n.get('title', '')}\n"
            f"- **更新时间**：{n.get('updated_at', '')}\n\n"
            f"{n.get('content', '')}\n\n---\n"
        )
    NOTES_MD.parent.mkdir(parents=True, exist_ok=True)
    NOTES_MD.write_text("\n".join(lines), encoding="utf-8")


class WorkbenchHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, data: dict, status: int = 200):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 5 * 1024 * 1024:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/kb":
            kb = load_json(KB_FILE, {"policies": [], "cases": [], "talks": [], "questions": []})
            state = load_json(STATE_FILE, {
                "mastered_policies": [],
                "wrong_questions": [],
                "answered_questions": {},
                "bookmarked_ids": [],
                "checked_2027_tasks": [],
                "custom_notes": []
            })
            self._send_json({"ok": True, "kb": kb, "state": state})
            return
        if parsed.path == "/api/health":
            self._send_json({"ok": True, "time": datetime.now().isoformat()})
            return
        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        try:
            body = self._read_json_body()
        except Exception as exc:
            self._send_json({"ok": False, "error": f"JSON解析失败: {exc}"}, 400)
            return

        if parsed.path == "/api/state":
            state = load_json(STATE_FILE, {})
            for key in ("mastered_policies", "wrong_questions", "answered_questions", "bookmarked_ids", "checked_2027_tasks"):
                if key in body:
                    state[key] = body[key]
            save_json(STATE_FILE, state)
            self._send_json({"ok": True, "state": state})
            return

        if parsed.path == "/api/note":
            state = load_json(STATE_FILE, {"custom_notes": []})
            notes = state.get("custom_notes", [])
            note_id = str(body.get("id") or f"note-{int(datetime.now().timestamp() * 1000)}").strip()
            title = str(body.get("title") or "").strip()
            content = str(body.get("content") or "").strip()
            category = str(body.get("category") or "导师点评复盘").strip()
            if not title or not content:
                self._send_json({"ok": False, "error": "标题与正文不能为空"}, 400)
                return
            entry = {
                "id": note_id,
                "category": category,
                "title": title,
                "content": content,
                "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M")
            }
            replaced = False
            for i, item in enumerate(notes):
                if item.get("id") == note_id:
                    notes[i] = entry
                    replaced = True
                    break
            if not replaced:
                notes.insert(0, entry)
            state["custom_notes"] = notes
            save_json(STATE_FILE, state)
            sync_notes_markdown(notes)
            self._send_json({"ok": True, "note": entry, "custom_notes": notes})
            return

        if parsed.path == "/api/note/delete":
            note_id = str(body.get("id") or "").strip()
            state = load_json(STATE_FILE, {"custom_notes": []})
            notes = [n for n in state.get("custom_notes", []) if n.get("id") != note_id]
            state["custom_notes"] = notes
            save_json(STATE_FILE, state)
            sync_notes_markdown(notes)
            self._send_json({"ok": True, "custom_notes": notes})
            return

        if parsed.path == "/api/card/edit":
            # 支持网页端直接修订内置政策卡、案例卡或谈心卡并持久化回本地 JSON
            kind = body.get("kind")
            card = body.get("card") or {}
            cid = str(card.get("id") or "").strip()
            kb = load_json(KB_FILE, {})
            bucket_map = {"policy": "policies", "case": "cases", "talk": "talks"}
            bucket_key = bucket_map.get(kind)
            if not bucket_key or not cid:
                self._send_json({"ok": False, "error": "卡片类型或编号无效"}, 400)
                return
            items = kb.get(bucket_key, [])
            updated = False
            for idx, existing in enumerate(items):
                if existing.get("id") == cid:
                    merged = dict(existing)
                    for k, v in card.items():
                        if k != "id":
                            merged[k] = v
                    items[idx] = merged
                    updated = True
                    break
            if not updated:
                items.insert(0, card)
            kb[bucket_key] = items
            save_json(KB_FILE, kb)
            self._send_json({"ok": True, "kb": kb})
            return

        self._send_json({"ok": False, "error": "未知接口路径"}, 404)


def run_server(host: str = "127.0.0.1", port: int = 8765):
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    httpd = ThreadingHTTPServer((host, port), WorkbenchHandler)
    print(f"Workbench serving at http://{host}:{port}/", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    p = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    run_server("127.0.0.1", p)
