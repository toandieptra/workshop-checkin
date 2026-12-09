"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { WS_URL } from "@/lib/api";

/**
 * Kết nối WebSocket nhận welcome event của MỘT workshop.
 * Backend bắt buộc `workshop_id` và chỉ gửi event của workshop đó; khi chưa có id thì không kết nối.
 */
export function useWebSocket(workshopId: string, onMessage: (data: any) => void) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const cbRef = useRef(onMessage);
  cbRef.current = onMessage;

  useEffect(() => {
    if (!workshopId) return;
    let alive = true;
    let retry: any;
    const url = `${WS_URL}${WS_URL.includes("?") ? "&" : "?"}workshop_id=${encodeURIComponent(workshopId)}`;

    const connect = () => {
      if (!alive) return;
      const ws = new WebSocket(url);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (alive) retry = setTimeout(connect, 2000);
      };
      ws.onerror = () => ws.close();
      ws.onmessage = (e) => {
        try { cbRef.current(JSON.parse(e.data)); } catch {}
      };
    };
    connect();
    return () => {
      alive = false;
      clearTimeout(retry);
      wsRef.current?.close();
      setConnected(false);
    };
  }, [workshopId]);

  const send = useCallback((obj: any) => {
    wsRef.current?.readyState === WebSocket.OPEN && wsRef.current.send(JSON.stringify(obj));
  }, []);

  return { connected, send };
}
