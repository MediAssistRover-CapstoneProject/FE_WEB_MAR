import { useEffect, useReducer, useRef, useState } from 'react';
import { apiRequest } from '../../../features/api/client.js';
import { getSession } from '../../../features/auth/session.js';
import { batteryBlockReason, batteryLevel } from '../../../features/robotOperations/batteryPolicy.js';

const reads = [
  { key: 'policy', path: '/battery-policy', label: 'trạng thái về sạc', interval: 10000 },
  { key: 'battery', path: '/battery', label: 'thông số pin', interval: 10000 },
  { key: 'chargers', path: '/chargers', label: 'danh sách điểm sạc', interval: 30000 },
  { key: 'robot', path: '', label: 'thông tin robot', interval: 30000 },
];
const freshMs = 60000; // The battery service accepts a sensor capture for up to 60 seconds.
const activeReturnStates = ['RETURN_REQUESTED', 'WAITING_FOR_STOP', 'RETURNING'];

function percentOf(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null;
}

function readIssue(error, label) {
  if (error.status === 404 && /API endpoint not found|No static resource/i.test(error.message))
    return { unsupported: true, message: `Máy chủ chưa cung cấp ${label}.` };
  if (error.status === 404 && /Robot not found/i.test(error.message))
    return { message: 'Máy chủ không tìm thấy robot này.' };
  if (error.status === 403) return { message: `Tài khoản chưa có quyền xem ${label}.` };
  return { message: `Chưa đọc được ${label}. ${error.status ? `Máy chủ trả HTTP ${error.status}.` : 'Kiểm tra kết nối rồi tải lại.'}` };
}

function record(previous, key, value, receivedAt) {
  const entry = { value, receivedAt };
  if (key === 'battery') {
    entry.lastMeasured = percentOf(value.batteryPercent) === null ? previous[key]?.lastMeasured : value;
  }
  return { ...previous, [key]: entry };
}

export function useBatteryRobot(selected, paused = false) {
  const id = selected?.robotId;
  const [feeds, setFeeds] = useState({});
  const [endpointId, setEndpoint] = useState('');
  const [revision, reload] = useReducer(n => n + 1, 0);
  const [, updateAge] = useReducer(n => n + 1, 0);
  const absent = useRef(new Set());
  const lastConfirmed = useRef(null);

  useEffect(() => {
    if (!id || paused) return;
    const controller = new AbortController();
    const prefix = `/api/v1/robots/${encodeURIComponent(id)}`;
    const timers = new Map(), pending = new Set();
    async function poll(resource) {
      const { key, path, label, interval } = resource;
      clearTimeout(timers.get(key));
      if (controller.signal.aborted || document.hidden || pending.has(key) || absent.current.has(path)) return;
      pending.add(key);
      try {
        const value = await apiRequest(prefix + path, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted) return;
        if (key === 'chargers' ? !Array.isArray(value) : value?.robotId !== id)
          throw Error('Dữ liệu không khớp robot đang chọn.');
        if (key === 'policy' && typeof value.state !== 'string')
          throw Error('Thiếu trạng thái về sạc.');
        const receivedAt = Date.now();
        setFeeds(previous => record(previous, key, value, receivedAt));
        if (key === 'chargers') {
          setEndpoint(selectedId => value.some(row => row.endpointId === selectedId) ? selectedId : '');
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const issue = readIssue(error, label);
        if (issue.unsupported) absent.current.add(path);
        setFeeds(previous => ({ ...previous, [key]: { ...previous[key], error: issue } }));
      } finally {
        pending.delete(key);
        if (!controller.signal.aborted && !document.hidden && !absent.current.has(path))
          timers.set(key, setTimeout(() => poll(resource), interval));
      }
    }
    const resume = () => { if (!document.hidden) reads.forEach(poll); };
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      controller.abort();
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [id, revision, paused]);

  const robot = feeds.robot?.value || selected;
  const battery = feeds.battery?.value, policy = feeds.policy?.value;
  const chargers = feeds.chargers?.value ?? null;
  const offline = robot?.status === 'OFFLINE';
  const now = Date.now();
  const telemetryExpires = (feeds.battery?.receivedAt || 0) + freshMs - Math.max(0, Number(battery?.ageSec) || 0) * 1000;
  const policyExpires = (feeds.policy?.receivedAt || 0) + freshMs;
  const nextExpiry = Math.min(...[telemetryExpires, policyExpires].filter(expiry => expiry > now));
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(updateAge, Math.max(1, nextExpiry - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  const policyError = feeds.policy?.error || (policy && policyExpires <= now
    ? { message: 'Trạng thái về sạc đã cũ. Hãy tải lại để cập nhật.' } : null);
  const chargerError = feeds.chargers?.error || null;
  const sensor = percentOf(battery?.batteryPercent), estimate = percentOf(policy?.measuredPercent);
  const sensorFresh = sensor !== null && battery.fresh === true && battery.estimateStatus !== 'STALE'
    && !offline && !feeds.battery?.error && telemetryExpires > now;
  // A successful sensor read explicitly reporting a stale/unknown estimate takes precedence.
  const policyFresh = (!battery || !!feeds.battery?.error) && estimate !== null
    && policy.measuredFresh === true && !offline && !policyError;
  const fresh = sensorFresh || policyFresh;
  const measuredPercent = sensorFresh ? sensor : estimate;
  const measuredAt = sensorFresh ? battery.capturedAt : null;
  const measuredVoltage = sensorFresh ? battery.voltageV : null;
  const observedAt = sensorFresh ? feeds.battery?.receivedAt : feeds.policy?.receivedAt;
  useEffect(() => {
    if (fresh) lastConfirmed.current = { percent: measuredPercent, capturedAt: measuredAt, voltageV: measuredVoltage, observedAt };
  }, [fresh, measuredPercent, measuredAt, measuredVoltage, observedAt]);

  const recorded = feeds.battery?.lastMeasured;
  const saved = percentOf(robot?.batteryPercent), lastReading = percentOf(recorded?.batteryPercent);
  const previous = lastConfirmed.current || (lastReading === null ? null : {
    percent: lastReading, capturedAt: recorded.capturedAt, voltageV: recorded.voltageV,
  });
  const previousAt = Date.parse(previous?.capturedAt) || previous?.observedAt || 0;
  const useSaved = saved !== null && (!previous || Date.parse(robot.batteryCapturedAt) > previousAt);
  const percent = fresh ? measuredPercent : useSaved ? saved : previous?.percent ?? saved ?? estimate;
  const capturedAt = fresh ? measuredAt : useSaved ? robot.batteryCapturedAt : previous?.capturedAt;
  const sensorCapturedAt = battery?.capturedAt || robot?.batteryCapturedAt || recorded?.capturedAt || null;
  const voltageV = fresh ? measuredVoltage : useSaved ? null : previous?.voltageV ?? null;
  const level = fresh && !policyError ? batteryLevel(percent, policy) : '';
  const batteryNote = percent === null ? 'Chưa có dữ liệu pin được ghi nhận' : fresh ? 'Dữ liệu pin mới'
    : 'Lần ghi nhận cuối' + (offline ? ' · Robot ngoại tuyến' : '');
  const target = chargers?.find(row => row.endpointId === policy?.chargerEndpointId)
    || policy?.eligibleChargers?.find(row => row.endpointId === policy.chargerEndpointId);
  const returnUnderway = activeReturnStates.includes(policy?.state) || (policy?.state === 'ARRIVED' && policy.foregroundBlocked);
  const unavailable = offline || robot?.status === 'RETIRED' || (policy?.state === 'BLOCKED' && policy.blockedReason === 'ROBOT_UNAVAILABLE');
  const canReturn = !!(getSession()?.account?.role === 'ADMIN' && policy && !policyError && !chargerError
    && chargers?.length && !unavailable && !returnUnderway && !policy.testMode);

  function refresh() { absent.current.clear(); reload(); }
  function acceptPolicy(result) {
    if (result?.robotId === id && typeof result.state === 'string' && result.dryRun !== true) {
      const receivedAt = Date.now();
      setFeeds(previous => record(previous, 'policy', result, receivedAt));
    }
    reload();
  }
  return {
    robot, battery, policy, chargers, endpointId, setEndpoint, policyError, chargerError,
    batteryError: feeds.battery?.error?.message || '', percent, fresh, level, batteryNote, target,
    blockedReason: batteryBlockReason(policy?.blockedReason), returnUnderway, canReturn, refresh, acceptPolicy,
    updatedAt: Math.max(feeds.battery?.receivedAt || 0, feeds.policy?.receivedAt || 0) || null,
    capturedAt, sensorCapturedAt, voltageV, offline,
  };
}
