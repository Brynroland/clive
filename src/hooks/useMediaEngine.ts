import { useCallback, useEffect, useState } from 'react';
import {
  mediaEngineClient,
  type EngineDeviceDescriptor,
  type EnginePerformanceStats,
  type EngineSourceCatalogItem,
  type EngineSourceRecord,
  type EngineStatusResponse,
} from '../utils/mediaEngineClient';

export function useMediaEngine() {
  const [status, setStatus] = useState<EngineStatusResponse | null>(null);
  const [devices, setDevices] = useState<EngineDeviceDescriptor[]>([]);
  const [sources, setSources] = useState<EngineSourceRecord[]>([]);
  const [catalog, setCatalog] = useState<EngineSourceCatalogItem[]>([]);
  const [performance, setPerformance] = useState<EnginePerformanceStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await mediaEngineClient.getStatus();
      setStatus(next);
      setPerformance(next.performance);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach media engine.');
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await mediaEngineClient.refreshDevices();
      setDevices(res.devices);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan media devices.');
    }
  }, []);

  const refreshSources = useCallback(async () => {
    try {
      const res = await mediaEngineClient.listSources();
      setSources(res.sources);
    } catch {}
  }, []);

  const createSource = useCallback(async (payload: Record<string, unknown>) => {
    await mediaEngineClient.createSource(payload);
    await refreshSources();
  }, [refreshSources]);

  const updateSource = useCallback(async (id: string, patch: Record<string, unknown>) => {
    await mediaEngineClient.updateSource(id, patch);
    await refreshSources();
  }, [refreshSources]);

  const deleteSource = useCallback(async (id: string) => {
    await mediaEngineClient.deleteSource(id);
    await refreshSources();
  }, [refreshSources]);

  const duplicateSource = useCallback(async (id: string) => {
    await mediaEngineClient.duplicateSource(id);
    await refreshSources();
  }, [refreshSources]);

  const reorderSources = useCallback(async (orderedIds: string[]) => {
    const res = await mediaEngineClient.reorderSources(orderedIds);
    setSources(res.sources);
  }, []);

  const connectSource = useCallback(async (id: string) => {
    await mediaEngineClient.connectSource(id);
    await refreshSources();
  }, [refreshSources]);

  const disconnectSource = useCallback(async (id: string) => {
    await mediaEngineClient.disconnectSource(id);
    await refreshSources();
  }, [refreshSources]);

  const reconnectSource = useCallback(async (id: string) => {
    await mediaEngineClient.reconnectSource(id);
    await refreshSources();
  }, [refreshSources]);

  useEffect(() => {
    let active = true;
    void mediaEngineClient
      .getStatus()
      .then((next) => {
        if (!active) return;
        setStatus(next);
        setPerformance(next.performance);
      })
      .catch(() => {});

    void mediaEngineClient
      .getDevices()
      .then((res) => {
        if (!active) return;
        setDevices(res.devices);
      })
      .catch(() => {});

    void mediaEngineClient
      .listSources()
      .then((res) => {
        if (!active) return;
        setSources(res.sources);
      })
      .catch(() => {});

    void mediaEngineClient
      .getCatalog()
      .then((res) => {
        if (!active) return;
        setCatalog(res.catalog);
      })
      .catch(() => {});

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      void mediaEngineClient
        .getPerformance()
        .then((perf) => {
          if (active) setPerformance(perf);
        })
        .catch(() => {});
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return {
    status,
    devices,
    sources,
    catalog,
    performance,
    error,
    refreshStatus,
    refreshDevices,
    refreshSources,
    createSource,
    updateSource,
    deleteSource,
    duplicateSource,
    reorderSources,
    connectSource,
    disconnectSource,
    reconnectSource,
  };
}
