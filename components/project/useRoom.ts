"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerMessage } from "@/lib/domain/protocol";
import type { Snapshot } from "@/lib/domain/types";

export function useRoom(seat: string | null) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);

  const send = useCallback((message: ClientMessage) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("Reconnecting to the room.");
      return;
    }
    // Clear stale errors when the user takes a new action (not on every snapshot —
    // sync polls were wiping Grok Build launch failures before anyone could read them).
    if (message.type !== "join") setError(null);
    socket.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    let stopped = false;
    let retry = 0;
    let attempt = 0;

    const open = () => {
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      const socket = new WebSocket(`${proto}://${window.location.host}/api/realtime`);
      socketRef.current = socket;
      socket.onopen = () => {
        if (stopped || socketRef.current !== socket) {
          socket.close();
          return;
        }
        attempt = 0;
        setConnected(true);
      };
      socket.onmessage = (event) => {
        let message: ServerMessage;
        try {
          message = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        if (message.type === "snapshot") {
          setSnapshot(message.room);
        } else {
          setError(message.message);
        }
      };
      socket.onclose = () => {
        if (stopped || socketRef.current !== socket) return;
        setConnected(false);
        const delay = Math.min(5000, 400 * 2 ** attempt);
        attempt += 1;
        retry = window.setTimeout(open, delay);
      };
    };

    open();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      const current = socketRef.current;
      socketRef.current = null;
      if (current && current.readyState !== WebSocket.CONNECTING) current.close();
    };
  }, []);

  useEffect(() => {
    if (!seat || !connected) return;
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    // Join through the socket directly so this effect does not call setState via send().
    socket.send(JSON.stringify({ type: "join", personId: seat } satisfies ClientMessage));
  }, [seat, connected]);

  return { snapshot, connected, error, send };
}
