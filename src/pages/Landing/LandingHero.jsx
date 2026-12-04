import { vi } from '../../shared/i18n/vi.js';
import RobotIllustration from '../../shared/ui/RobotIllustration.jsx';
import { LandingAccountActions } from './LandingNavigation.jsx';

const marquee = ['Giao thuốc & vật tư y tế', 'Dẫn đường bệnh nhân', 'Vận chuyển mẫu xét nghiệm', 'Thông báo bằng giọng nói', 'Kết nối các khoa phòng', 'Giám sát thời gian thực', 'Quản lý ca trực', 'Điều phối nhiều robot'];

export function LandingHero({ onLogin, onRegister }) {
  return <>
    <section className="lp-hero">
      <div className="lp-grid-bg" aria-hidden="true" />
      <div className="lp-aurora lp-aurora--1" aria-hidden="true" />
      <div className="lp-aurora lp-aurora--2" aria-hidden="true" />
      <div className="lp-aurora lp-aurora--3" aria-hidden="true" />

      <div className="lp-hero-inner">
        <div className="lp-hero-copy">
          <span className="lp-badge"><i>LIVE</i>Robot dịch vụ bệnh viện thông minh</span>
          <h1>Thêm thời gian cho <em>sự chăm sóc</em> của con người.</h1>
          <p>{vi('MediAssistRover quietly takes care of the little journeys, so your team can stay present for the moments that matter.')}</p>
          <LandingAccountActions idPrefix="hero" loginLabel="Log in to workspace" onLogin={onLogin} onRegister={onRegister} />
          <div className="lp-stats">
            <div><b>24/7</b><span>Hỗ trợ đội ngũ y tế</span></div>
            <div><b>Mọi khoa</b><span>Kết nối liền mạch</span></div>
            <div><b>1 chạm</b><span>Giao nhiệm vụ</span></div>
          </div>
        </div>

        <figure className="lp-stage">
          <div className="lp-stage-glow" aria-hidden="true" />
          <div className="lp-ring lp-ring--static" aria-hidden="true" />
          <div className="lp-ring lp-ring--pulse" aria-hidden="true" />
          <div className="lp-ring lp-ring--pulse d2" aria-hidden="true" />
          <div className="lp-ring lp-ring--pulse d3" aria-hidden="true" />
          <div className="lp-shadow" aria-hidden="true" />
          <RobotIllustration className="lp-robot" />

        </figure>
      </div>
    </section>

    <div className="lp-marquee" aria-hidden="true">
      <div className="lp-marquee-track">
        <div className="lp-marquee-inner">{[...marquee, ...marquee].map((m, i) => <span key={i}>{m}</span>)}</div>
      </div>
    </div>
  </>;
}
