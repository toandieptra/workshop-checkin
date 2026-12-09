import asyncio
import json
from fastapi import WebSocket


class WSManager:
    """Quản lý các WebSocket client của màn hình /welcome.

    Mỗi client đăng ký đúng một workshop khi kết nối và chỉ nhận event của workshop đó,
    để tên khách của workshop này không lộ sang màn hình (hay bất kỳ ai) đang nghe workshop khác.
    """

    def __init__(self) -> None:
        self.active: dict[WebSocket, str] = {}
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket, workshop_id: str) -> None:
        await ws.accept()
        async with self._lock:
            self.active[ws] = workshop_id

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self.active.pop(ws, None)

    async def broadcast(self, message: dict) -> None:
        target = str(message.get("workshop_id") or "")
        if not target:
            return
        payload = json.dumps(message, default=str)
        dead: list[WebSocket] = []
        for ws, workshop_id in list(self.active.items()):
            if workshop_id != target:
                continue
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            await self.disconnect(ws)


manager = WSManager()
