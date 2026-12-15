import { useMemo, useState } from 'react';
import { ChevronDown, Info, Layers, List, Map as MapIcon, Minus, Plus, Scan } from 'lucide-react';
import { assignmentCoverage, timeLabel } from '../../../features/operations/staffShifts.js';
import { shiftRoomTitle } from '../../../features/operations/shiftRoomLabels.js';
import { useShiftRoomMap } from '../../../features/operations/useShiftRoomMap.js';
import ShiftRoomPlan, { RoomSymbol } from './ShiftRoomPlan.jsx';

const labels = { full: 'Đủ giờ', partial: 'Thiếu giờ', empty: 'Chưa phân', chosen: 'Đang chọn' };

function RoomList({ rooms, roomId, coverage, onChange }) {
  return <div className="ss-pick-list">
    <div className="ss-pick-columns"><span>Phòng</span><span>Độ phủ</span><span>Nhân viên theo lịch</span></div>
    {rooms.map(room => {
      const { state, names } = coverage.get(room.roomId);
      return <button key={room.roomId} type="button" className="ss-pick-row" data-room-id={room.roomId}
        data-coverage={state} aria-pressed={room.roomId === roomId} onClick={() => onChange(room.roomId)}>
        <span className="ss-list-name"><RoomSymbol room={room} size={18} />
          <span>{shiftRoomTitle(room)}<small>{room.roomCode}</small></span>
        </span>
        <span className="ss-room-tone">{labels[state]}</span>
        <span className="ss-list-team">{names.join(', ') || '—'}</span>
        <i aria-hidden="true" />
      </button>;
    })}
    {!rooms.length && <p className="ss-pick-message">Chưa có phòng đang hoạt động.</p>}
  </div>;
}

function SelectionInfo({ room, period, coverage, unlinked }) {
  if (!room) return <>Chọn phòng cho {period.name.toLocaleLowerCase('vi')}. Màu sắc thể hiện độ phủ theo lịch đã phân.</>;
  const gaps = coverage.gaps.map(gap => timeLabel(gap.start) + '–' + timeLabel(gap.end)).join(', ');
  return <span>
    <strong>{shiftRoomTitle(room)}</strong> · {period.name}
    {coverage.state === 'empty' ? ' chưa có nhân viên phụ trách.' :
      <> đã phân{coverage.names.length ? ' cho ' + coverage.names.join(', ') : ' công'}.
        {coverage.state === 'partial' && ' Còn trống ' + gaps + '.'}</>}
    {unlinked && ' Phòng này chưa có vị trí trên bản đồ đang xem.'}
  </span>;
}

export default function ShiftRoomPicker({ rooms, roomId, onChange, period, shifts, staff, disabled }) {
  const { map, maps, selectMap, asset, loading, error, retry, outlines, markers } = useShiftRoomMap({ rooms, roomId });
  const [mode, setMode] = useState('map');
  const [zoom, setZoom] = useState(1);
  const start = Date.parse(period.startsAt), end = Date.parse(period.endsAt);
  const coverage = useMemo(() => assignmentCoverage(rooms, shifts, staff, start, end), [rooms, shifts, staff, start, end]);
  const room = rooms.find(item => item.roomId === roomId);
  const listedRooms = maps.length > 1 && map
    ? rooms.filter(row => row.floorId === map.floorId || !maps.some(other => other.floorId === row.floorId))
    : rooms;
  const available = !!asset && !!(outlines.length || markers.length);
  const showMap = mode === 'map' && (available || loading);
  const unlinked = showMap && !loading && room && ![...outlines, ...markers].some(row => row.room.roomId === roomId);
  const changeMap = event => {
    selectMap(event.target.value);
    setZoom(1);
    onChange('');
  };
  const mapSelect = map && <div className="ss-map-choice">
    <Layers size={16} />
    {maps.length > 1 ? <>
      <select aria-label="Tầng và bản đồ" value={map.mapId} onChange={changeMap}>
        {maps.map(row => <option key={row.mapId} value={row.mapId}>{row.label}</option>)}
      </select>
      <ChevronDown size={14} />
    </> : <span title={map.label}>{map.label}</span>}
  </div>;
  return <section className="ss-room-picker" aria-label="Chọn phòng trực">
    <div className="ss-picker-head">
      <h3>Chọn phòng trực</h3>
      <div className="ss-picker-switch">
        <button type="button" aria-pressed={showMap} disabled={!loading && !available} onClick={() => setMode('map')}>
          <MapIcon size={17} />Bản đồ
        </button>
        <button type="button" aria-pressed={!showMap} onClick={() => setMode('list')}><List size={17} />Danh sách</button>
      </div>
    </div>
    {showMap ? <div className="ss-pick-map">
      <div className="ss-map-bar">
        {mapSelect}
        {available && <div className="ss-map-zoom">
          <button type="button" aria-label="Thu nhỏ bản đồ" disabled={zoom <= 1} onClick={() => setZoom(value => value - .25)}><Minus size={15} /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Phóng to bản đồ" disabled={zoom >= 4} onClick={() => setZoom(value => value + .25)}><Plus size={15} /></button>
          <button type="button" aria-label="Vừa khung" title="Vừa khung" onClick={() => setZoom(1)}><Scan size={16} /></button>
        </div>}
      </div>
      {available ? <ShiftRoomPlan key={asset.mapId} asset={asset} outlines={outlines} markers={markers} coverage={coverage}
        roomId={roomId} onChange={onChange} zoom={zoom} period={period} disabled={disabled} />
        : <p role="status" className="ss-pick-message">Đang tải bản đồ phòng…</p>}
      <div className="ss-pick-legend">{Object.entries(labels).map(([state, label]) =>
        <span key={state} data-coverage={state}>{label}</span>)}</div>
    </div> : <>
      {(!available && !loading || maps.length > 1) && <div className="ss-map-fallback">
        {maps.length > 1 && mapSelect}
        {!available && !loading && <><span role="status">{error || 'Chưa có vị trí phòng trên bản đồ. Hãy chọn trong danh sách.'}</span>
          <button type="button" onClick={() => { setMode('map'); retry(); }}>Thử lại</button></>}
      </div>}
      <RoomList rooms={listedRooms} roomId={roomId} coverage={coverage} onChange={onChange} />
    </>}
    <div className="ss-pick-info" role="status"><Info size={16} />
      <SelectionInfo room={room} coverage={coverage.get(roomId)} period={period} unlinked={unlinked} />
    </div>
  </section>;
}
