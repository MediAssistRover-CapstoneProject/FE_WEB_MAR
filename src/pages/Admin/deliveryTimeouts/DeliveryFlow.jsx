import robot from '../../../shared/assets/mentorpi-m1.png';
import { isDeliveryTimeout } from '../../../features/workflows/deliveryTimeouts.js';

function duration(value) {
  if (!isDeliveryTimeout(value)) return '—';
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return [
    minutes > 0 && minutes.toLocaleString('vi-VN') + ' phút',
    seconds > 0 && seconds + ' giây',
  ].filter(Boolean).join(' ');
}

function RouteArt() {
  return <div className="dt-route-art" aria-hidden="true">
    <svg viewBox="0 0 340 120" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g stroke="#dae9fb" strokeWidth="1.3">
        <path d="M-70 32h96v-51M68-6v26h36v51m0 37v30M36 120v-16h31V70H-30"/>
        <path d="M215 0v25h42V0m-12 120V90h28v30m4-118v25h94m-39 1v49h54m-86 20h93"/>
      </g>
      <path d="M32 50H78Q89 50 89 61V77Q89 88 100 88H231Q246 88 246 73V67Q246 56 257 56H303"
        stroke="#72a4ed" strokeWidth="2.3" strokeDasharray="4 6"/>
      <circle cx="32" cy="50" r="13" fill="#d3e5ff" />
      <circle cx="32" cy="50" r="7" fill="#367bf2" stroke="white" strokeWidth="3"/>
      <ellipse cx="303" cy="56" rx="12" ry="4" fill="#b6e8df" />
      <path d="M303 56c-3-4-12-13-12-20a12 12 0 0124 0c0 7-9 16-12 20Z" fill="#08a591" stroke="white" strokeWidth="2" />
      <circle cx="303" cy="36" r="4" fill="white" />
    </svg>
    <img src={robot} alt="" width="912" height="644" />
  </div>;
}

export default function DeliveryFlow({ kind, values, current }) {
  const stages = [
    ['AUTH_SENDER', 'Người gửi', 'Quét mã QR để gửi hàng.'],
    ['AUTH_RECEIVER', 'Người nhận', kind === 'important' ? 'Xác thực khuôn mặt để nhận hàng.' : 'Quét mã QR để nhận hàng.'],
    ['AUTH_SOS', 'Bàn giao tại SOS', 'Nhân viên quét mã QR tại điểm SOS.'],
  ];
  return <aside className="dt-preview" aria-label="Xem trước luồng giao hàng">
    <RouteArt />
    <div className="dt-flow">
      <h2>Luồng giao hàng</h2>
      <ol>
        {stages.map(([code, title, description], index) => <li key={code} className={code === 'AUTH_SOS' ? 'dt-fallback' : ''}>
          {code === 'AUTH_SOS' && <span className="dt-condition">Nếu hết thời gian chờ nhận</span>}
          <div className="dt-stage">
            <span className="dt-marker" aria-hidden="true">{index < 2 ? index + 1 : '!'}</span>
            <strong>{title}</strong>
            <span className={values[code] !== current[code] ? 'dt-duration dt-updated' : 'dt-duration'}>{duration(values[code])}</span>
          </div>
          <p>{description}</p>
        </li>)}
      </ol>
    </div>
  </aside>;
}
