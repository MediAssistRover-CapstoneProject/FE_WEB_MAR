import { Check, ChevronDown, Clock3, Info, Plus } from 'lucide-react';
import { DAY_MS, dayStart, displayBlocks, roomCoverage, roomName, timeLabel } from '../../../features/operations/staffShifts.js';

function coverageLabel(coverage, block) {
  if (coverage.state === 'empty') return 'Chưa phân';
  if (coverage.state === 'full') return 'Đủ giờ';
  const minutes = Math.ceil((block.end - block.start - coverage.coveredMs) / 60000);
  const hours = Math.floor(minutes / 60);
  return 'Thiếu ' + [hours && hours + ' giờ', minutes % 60 && minutes % 60 + ' phút'].filter(Boolean).join(' ');
}

export default function ShiftCoverage({ rooms, day, shifts, hours, setHours, now, create, roomFilter }) {
  const blocks = displayBlocks(day, hours);
  const range = (start, end) => timeLabel(start) + '–' + timeLabel(end) + (end === dayStart(day) + DAY_MS ? ' (+1 ngày)' : '');
  return <div className="sr-coverage" style={{ '--sr-blocks': blocks.length, '--sr-mobile-blocks': blocks.length % 3 === 0 ? 3 : 2 }}>
    <div className="sr-line sr-coverage-tools">
      {roomFilter}
      <label className="sr-input">
        <Clock3 size={16} />
        <select aria-label="Khung hiển thị" value={hours} onChange={e => setHours(Number(e.target.value))}>
          {[4, 6, 8, 12].map(n => <option key={n} value={n}>Khung {n} giờ</option>)}
        </select>
      </label>
      <div className="ss-legend">
        <span className="ss-dot-full">Đủ giờ</span><span className="ss-dot-partial">Thiếu giờ</span><span>Chưa phân</span>
      </div>
    </div>
    {!shifts || !rooms.length ? <p className="ss-empty">{shifts ? 'Không có phòng đang hoạt động phù hợp.' : 'Cần tải đủ lịch và danh mục phòng để tính độ phủ.'}</p>
      : <div className="sr-matrix">
        <div className="sr-matrix-head">
          <span>Phòng phụ trách</span>
          {blocks.map(block => <span key={block.start}>{hours === 6 ? 'Ca ' + block.name.toLowerCase() : block.name}
            <small>{timeLabel(block.start)} – {timeLabel(block.end)}</small></span>)}
        </div>
        {rooms.map(room => {
          const cells = blocks.map(block => {
            const coverage = roomCoverage(shifts, room.roomId, block.start, block.end, now);
            return { block, coverage, label: coverageLabel(coverage, block) };
          });
          return <details className="ss-room-coverage" key={room.roomId}>
            <summary>
              <span><b>{roomName(room)}</b>{room.roomCode && room.roomName && <small>{room.roomCode}</small>}</span>
              {cells.map(({ block, coverage, label }) =>
                <span key={block.start} className={'ss-coverage-cell is-' + coverage.state} title={range(block.start, block.end) + ' · ' + label}>
                  <small>{timeLabel(block.start)} – {timeLabel(block.end)}</small>
                  <span>{coverage.state === 'full' && <Check size={15} />}{label}</span>
                </span>)}
              <ChevronDown className="sr-expand" size={16} />
            </summary>
            <div className="sr-gaps">
              {cells.every(cell => cell.coverage.state === 'full') && <p>Đã phân đủ giờ cho tất cả các khung.</p>}
              {cells.map(({ block, coverage }) => coverage.gaps.map(gap => <div className="ss-gap" key={gap.start}>
                <span><strong>{block.name}</strong> · Chưa phân · {range(gap.start, gap.end)}</span>
                {create && gap.end > now && <button type="button" onClick={() => create(gap, room.roomId)}><Plus size={15} />Phân bổ sung</button>}
              </div>))}
            </div>
          </details>;
        })}
      </div>}
    <div className="sr-line sr-note"><Info size={16} />
      <span>Độ phủ dựa trên lịch đã phân. Xem điểm danh trong <b>Danh sách ca</b> để biết ai đang có mặt.
        {hours !== 6 && ' Khi phân bổ sung, hệ thống vẫn dùng ca cố định 6 giờ.'}</span>
    </div>
  </div>;
}
