import { useEffect, useReducer, useRef, useState } from 'react';
import { callBackend } from '../../shared/api/contractRequest.js';
import { readNotificationHistory } from './notificationHistory.js';

export function useNotificationHistory(limit, enabled) {
  const cache = useRef(null);
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const [feed, setFeed] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const previous = cache.current?.revision === revision ? cache.current.value : null;
    setFeed(current => ({ ...current, loading: true, error: '' }));
    const fetchPage = (key, query) => callBackend(key, { query }, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    });
    readNotificationHistory(fetchPage, { limit: limit + 1, previous }).then(value => {
      if (controller.signal.aborted) return;
      cache.current = { revision, value };
      setFeed({ value, limit, loading: false, error: '' });
    }).catch(error => {
      if (controller.signal.aborted) return;
      controller.abort();
      setFeed(current => ({ ...current, loading: false, error: error.message || 'Chưa tải được thông báo.' }));
    });
    return () => controller.abort();
  }, [enabled, limit, revision]);

  return { ...feed, loading: !feed || feed.loading, refresh };
}
