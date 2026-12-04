import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { api, type CaseInfo, type ModelConfigState, type Run, type RunEvent } from "./api.ts";

type WsState = "connecting" | "open" | "closed";
type RunListener = (event: RunEvent) => void;

interface LiveContextValue {
  runs: Run[];
  cases: CaseInfo[];
  modelConfig: ModelConfigState;
  wsState: WsState;
  revision: number;
  refreshRuns: () => Promise<void>;
  refreshCases: () => Promise<void>;
  refreshModelConfig: () => Promise<void>;
  subscribeRun: (runId: string, listener: RunListener) => () => void;
}

const LiveContext = createContext<LiveContextValue | undefined>(undefined);

export function LiveProvider({ children }: { children: ReactNode }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [cases, setCases] = useState<CaseInfo[]>([]);
  const [modelConfig, setModelConfig] = useState<ModelConfigState>({ configured: false });
  const [wsState, setWsState] = useState<WsState>("connecting");
  const [revision, setRevision] = useState(0);
  const listeners = useRef(new Map<string, Set<RunListener>>());
  const selectedRef = useRef<string | undefined>(undefined);

  const refreshRuns = useCallback(async () => {
    const data = await api.runs();
    setRuns(data);
    selectedRef.current = data[0]?.id;
  }, []);

  const refreshCases = useCallback(async () => {
    setCases(await api.cases());
  }, []);

  const refreshModelConfig = useCallback(async () => {
    setModelConfig(await api.modelConfig());
  }, []);

  useEffect(() => {
    void Promise.all([refreshRuns(), refreshCases(), refreshModelConfig()]).catch(() => undefined);
  }, [refreshRuns, refreshCases, refreshModelConfig]);

  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let ws: WebSocket | undefined;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      setWsState("connecting");
      ws.onopen = () => setWsState("open");
      ws.onclose = () => {
        setWsState("closed");
        if (!closed) retry = setTimeout(connect, 1500);
      };
      ws.onerror = () => setWsState("closed");
      ws.onmessage = (message) => {
        try {
          const record = JSON.parse(message.data as string) as {
            type: string;
            event?: RunEvent;
          };
          if (record.type !== "event" || !record.event) return;
          const event = record.event;
          listeners.current.get(event.runId)?.forEach((listener) => listener(event));
          if (
            ["run_started", "run_finished", "approval_required", "plan_created"].includes(
              event.type
            )
          ) {
            setRevision((value) => value + 1);
            void refreshRuns();
          }
        } catch {
          // ignore malformed frames
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [refreshRuns]);

  const subscribeRun = useCallback((runId: string, listener: RunListener) => {
    let set = listeners.current.get(runId);
    if (!set) {
      set = new Set();
      listeners.current.set(runId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) listeners.current.delete(runId);
    };
  }, []);

  const value = useMemo(
    () => ({
      runs,
      cases,
      modelConfig,
      wsState,
      revision,
      refreshRuns,
      refreshCases,
      refreshModelConfig,
      subscribeRun
    }),
    [runs, cases, modelConfig, wsState, revision, refreshRuns, refreshCases, refreshModelConfig, subscribeRun]
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveContextValue {
  const value = useContext(LiveContext);
  if (!value) throw new Error("useLive must be used inside LiveProvider");
  return value;
}

export function useRunEvents(runId: string | undefined): RunEvent[] {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const { subscribeRun } = useLive();

  useEffect(() => {
    setEvents([]);
    if (!runId) return;
    let active = true;
    void api
      .runEvents(runId)
      .then((initial) => {
        if (active) setEvents((prev) => mergeEvents(prev, initial));
      })
      .catch(() => undefined);
    const unsubscribe = subscribeRun(runId, (event) => {
      setEvents((prev) => mergeEvents(prev, [event]));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [runId, subscribeRun]);

  return events;
}

function mergeEvents(previous: RunEvent[], next: RunEvent[]): RunEvent[] {
  const map = new Map(previous.map((event) => [event.seq, event]));
  for (const event of next) map.set(event.seq, event);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}
