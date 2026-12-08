import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, messageFor } from './api';
import { readDraft, writeDraft } from './storage';

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, pollWhen?: (data: T) => boolean, cacheKey?: string) {
  const [snapshot, setSnapshot] = useState<{ cacheKey?: string; data: T }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const latestRevision = useRef(0);
  const refresh = useCallback(() => setRevision(++latestRevision.current), []);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && latestRevision.current === revision;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function request(first: boolean) {
      if (first) setLoading(true);
      setError('');
      try {
        const next = await load(controller.signal);
        if (!isCurrent()) return;
        setSnapshot({ cacheKey, data: next });
        if (cacheKey) void writeDraft(cacheKey, next).catch(() => undefined);
        if (pollWhen?.(next)) timer = setTimeout(() => void request(false), 3000);
      } catch (problem) {
        if (!isCurrent()) return;
        setError(messageFor(problem));
        if (problem instanceof ApiError && problem.status < 500) {
          setSnapshot(undefined);
        } else if (cacheKey) {
          const cached = await readDraft<T>(cacheKey).catch(() => undefined);
          if (cached !== undefined && isCurrent()) setSnapshot({ cacheKey, data: cached });
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    }
    void request(true);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [load, pollWhen, cacheKey, revision]));
  return { data: snapshot?.cacheKey === cacheKey ? snapshot?.data : undefined, error, loading, refresh };
}

export function useDraft<T>(key: string, initial: T) {
  const [state, setState] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const current = useRef(initial);
  useEffect(() => {
    let active = true;
    setReady(false);
    void readDraft<T>(key).then((saved) => {
      if (!active) return;
      if (saved !== undefined) current.current = saved;
      setState(current.current);
      setReady(true);
    }).catch((error: unknown) => { if (active) setStorageError(messageFor(error)); });
    return () => { active = false; };
  }, [key]);

  async function update(reduce: (previous: T) => T) {
    const next = reduce(current.current);
    if (next === current.current) return;
    current.current = next;
    setState(next);
    try {
      await writeDraft(key, next);
      setStorageError('');
    } catch (error) {
      setStorageError(messageFor(error));
      throw error;
    }
  }

  return { state, ready, update, storageError, persist: () => writeDraft(key, current.current) };
}

export function useRequest() {
  const request = useRef<AbortController | null>(null);
  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = null;
  }, []);
  useFocusEffect(useCallback(() => cancel, [cancel]));
  function start() {
    cancel();
    const controller = new AbortController();
    request.current = controller;
    return controller.signal;
  }
  return { start, cancel };
}
