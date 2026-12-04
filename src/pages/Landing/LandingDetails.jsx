import { vi } from '../../shared/i18n/vi.js';
import robotImage from '../../shared/assets/mentorpi-m1.png';

const Icon = {
  shield: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></svg>,
  clock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  heart: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.8 8.6a5 5 0 00-8.8-3.2 5 5 0 00-8.8 3.2c0 5.4 8.8 11 8.8 11s8.8-5.6 8.8-11z" /><path d="M7 12h3l1.5-2.5L13 14l1.5-2H17" /></svg>,
  users: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6.5 6.5 0 013.5 5.5" /></svg>,
  box: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8" /></svg>,
  guide: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>,
  monitor: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="12" rx="2.5" /><path d="M8 20h8M12 16v4M7 12l3-3 2 2 4-4" /></svg>,
};

const features = [
  { tag: '01', icon: Icon.box, c: '#1f8fff', c2: '#38bdf8', title: 'Mỗi chuyến giao hàng, một điểm đến rõ ràng.', text: 'Điều phối vật tư y tế từ lúc nhận đến khi bàn giao, tự động lập lộ trình tối ưu giữa các khoa.', foot: 'Khoa Dược  →  Phòng 305', featured: true },
  { tag: '02', icon: Icon.guide, c: '#14b8a6', c2: '#2dd4bf', title: 'Người dẫn đường quen thuộc ở nơi xa lạ.', text: 'Hỗ trợ bệnh nhân và người nhà tìm đúng phòng khám, quầy xét nghiệm hay khu điều trị.', foot: 'Dẫn đường bệnh nhân' },
  { tag: '03', icon: Icon.monitor, c: '#8b5cf6', c2: '#a78bfa', title: 'Toàn bộ vận hành trong một màn hình.', text: 'Theo dõi nhiệm vụ, bản đồ và trạng thái robot theo thời gian thực trong một không gian làm việc.', foot: 'Giám sát trực tiếp' },
];

const specs = [
  { icon: Icon.clock, title: 'Vận hành 24/7', text: 'Hỗ trợ liên tục cả ca ngày lẫn ca đêm' },
  { icon: Icon.shield, title: 'An toàn trong bệnh viện', text: 'Di chuyển chậm rãi, tự tránh người và vật cản' },
  { icon: Icon.heart, title: 'Giảm tải cho điều dưỡng', text: 'Nhận các chuyến vận chuyển lặp lại mỗi ngày' },
  { icon: Icon.users, title: 'Thân thiện với bệnh nhân', text: 'Dẫn đường và thông báo rõ ràng, dễ hiểu' },
];

const steps = [
  ['01', 'Thiết lập khu vực', 'Quản trị viên cấu hình bản đồ khoa phòng, điểm nhận – giao và các quy trình mẫu.'],
  ['02', 'Gửi yêu cầu', 'Điều dưỡng hoặc nhân viên tạo nhiệm vụ chỉ với một cú nhấp từ máy trạm.'],
  ['03', 'Theo dõi & hoàn tất', 'MediAssistRover thực hiện nhiệm vụ, đội ngũ theo dõi tiến độ và nhận xác nhận khi hoàn tất.'],
];

export function LandingDetails() {
  return <>
    <section id="features" className="lp-section">
      <div className="lp-head-row" data-reveal="">
        <div>
          <span className="lp-eyebrow">Tính năng</span>
          <h2>Ít đi lại hơn.<br /><em>Nhiều thời gian chăm sóc hơn.</em></h2>
        </div>
        <p className="lp-lead">{vi('Practical support for the moments that keep your hospital moving.')}</p>
      </div>
      <div className="lp-features">
        {features.map((f, i) => <article key={f.tag} data-reveal="" style={{ '--d': `${i * 0.12}s`, '--c': f.c, '--c2': f.c2 }} className={`lp-card ${f.featured ? 'lp-card--featured' : ''}`}>
          <span className="lp-card-tag">{f.tag}</span>
          <span className="lp-card-icon">{f.icon}</span>
          <h3>{f.title}</h3>
          <p>{f.text}</p>
          <div className="lp-card-foot">{f.foot}</div>
        </article>)}
      </div>
    </section>

    <section id="robot" className="lp-section">
      <div className="lp-spec">
        <div className="lp-spec-visual" data-reveal="">
          <img src={robotImage} alt="Robot MediAssistRover" loading="lazy" />
        </div>
        <div data-reveal="" style={{ '--d': '.15s' }}>
          <span className="lp-eyebrow">Về MediAssistRover</span>
          <h2>Người đồng hành <em>thầm lặng</em> của đội ngũ y tế.</h2>
          <p className="lp-lead">MediAssistRover là robot dịch vụ dành riêng cho bệnh viện: đảm nhận những chuyến di chuyển lặp đi lặp lại giữa các khoa phòng, để bác sĩ và điều dưỡng dành trọn thời gian cho người bệnh.</p>
          <div className="lp-spec-list">
            {specs.map(s => <div key={s.title} className="lp-spec-item"><i>{s.icon}</i><div><b>{s.title}</b><span>{s.text}</span></div></div>)}
          </div>
        </div>
      </div>
    </section>

    <section id="how-it-works" className="lp-section">
      <div data-reveal="">
        <span className="lp-eyebrow">{vi('Simple by design')}</span>
        <h2>Kết nối chu đáo.<br /><em>Từ yêu cầu đến khi tới nơi.</em></h2>
      </div>
      <div className="lp-steps">
        {steps.map(([n, title, text], i) => <article key={n} className="lp-step" data-reveal="" style={{ '--d': `${i * 0.15}s` }}>
          <span className="lp-step-num">{n}</span>
          <h3>{title}</h3>
          <p>{text}</p>
        </article>)}
      </div>
    </section>
  </>;
}
