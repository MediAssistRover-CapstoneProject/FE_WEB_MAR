import { useEffect, useState } from 'react';
import { knowledgeError } from './knowledgeErrors.js';

// A change of document, search or page invalidates both the read and its polling timer.
export function useKnowledgeQuery(load, revision, pollWhile) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let timer;
    let lastData = null;
    async function read() {
      try {
        const data = await load(controller.signal);
        if (controller.signal.aborted) return;
        lastData = data;
        setResult({ load, revision, attempt, data, error: '' });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResult({ load, revision, attempt, data: lastData, error: knowledgeError(error) });
      }
      if (lastData && pollWhile?.(lastData)) timer = setTimeout(read, 3000);
    }
    read();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, revision, attempt, pollWhile]);

  const current = result?.load === load && result.revision === revision && result.attempt === attempt ? result : null;
  return { data: current?.data, error: current?.error, loading: !!load && !current, reload: () => setAttempt(n => n + 1) };
}
