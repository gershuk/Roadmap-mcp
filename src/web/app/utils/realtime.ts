import { useEffect, useRef, useState } from 'react';

export type RealtimeStatus = 'connecting' | 'live' | 'polling';

const POLL_INTERVAL_MS = 5000;
const RECONNECT_INTERVAL_MS = 30000;
const ERROR_THRESHOLD = 3;

interface ProjectChangedPayload {
  projectId?: string;
}

/**
 * Subscribe to server-side project changes over SSE.
 * Falls back to polling when the stream cannot be established.
 */
export function useProjectEvents(
  projectId: string | null,
  onProjectChanged: (projectId: string) => void
): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const projectIdRef = useRef(projectId);
  const handlerRef = useRef(onProjectChanged);
  projectIdRef.current = projectId;
  handlerRef.current = onProjectChanged;

  useEffect(() => {
    let disposed = false;
    let errorCount = 0;
    let hasConnected = false;
    let source: EventSource | null = null;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;

    const notify = () => {
      const currentProjectId = projectIdRef.current;
      if (currentProjectId) {
        handlerRef.current(currentProjectId);
      }
    };

    const stopPolling = () => {
      if (pollTimer === null) {
        return;
      }

      window.clearInterval(pollTimer);
      pollTimer = null;
    };

    const startPolling = () => {
      if (pollTimer !== null) {
        return;
      }

      pollTimer = window.setInterval(notify, POLL_INTERVAL_MS);
    };

    const clearReconnect = () => {
      if (reconnectTimer === null) {
        return;
      }

      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    };

    const scheduleReconnect = () => {
      if (reconnectTimer !== null) {
        return;
      }

      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, RECONNECT_INTERVAL_MS);
    };

    const connect = () => {
      if (disposed) {
        return;
      }

      source?.close();
      source = new EventSource('/api/events');

      source.addEventListener('hello', () => {
        if (disposed) {
          return;
        }

        errorCount = 0;
        setStatus('live');
        stopPolling();
        clearReconnect();

        if (hasConnected) {
          notify();
        }
        hasConnected = true;
      });

      source.addEventListener('project-changed', (event) => {
        if (disposed) {
          return;
        }

        let payload: ProjectChangedPayload;
        try {
          payload = JSON.parse((event as MessageEvent<string>).data ?? '{}') as ProjectChangedPayload;
        } catch {
          return;
        }

        if (payload.projectId && payload.projectId === projectIdRef.current) {
          handlerRef.current(payload.projectId);
        }
      });

      source.addEventListener('error', () => {
        if (disposed) {
          return;
        }

        errorCount += 1;
        const isClosed = source?.readyState === EventSource.CLOSED;

        if (!isClosed && errorCount < ERROR_THRESHOLD) {
          setStatus('connecting');
          return;
        }

        source?.close();
        setStatus('polling');
        startPolling();
        scheduleReconnect();
      });
    };

    if (typeof EventSource === 'undefined') {
      setStatus('polling');
      startPolling();
      return () => {
        disposed = true;
        stopPolling();
      };
    }

    connect();

    return () => {
      disposed = true;
      source?.close();
      stopPolling();
      clearReconnect();
    };
  }, []);

  return status;
}
