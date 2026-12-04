import { useEffect, useRef } from 'react';
import { vi } from '../../shared/i18n/vi.js';
import robotImage from '../../shared/assets/mentorpi-m1.png';
import { LandingAccountActions, LandingFooter, LandingHeader } from './LandingNavigation.jsx';
import { LandingHero } from './LandingHero.jsx';
import { LandingDetails } from './LandingDetails.jsx';
import './landing.css';

function useReveal() {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const nodes = root.querySelectorAll('[data-reveal], .lp-steps');
    if (!('IntersectionObserver' in window)) { nodes.forEach(n => n.classList.add('is-visible')); return undefined; }
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
    }), { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    nodes.forEach(n => io.observe(n));
    return () => io.disconnect();
  }, []);
  return ref;
}

export default function LandingPage({ onLogin, onRegister }) {
  const rootRef = useReveal();

  return <div className="landing-page" ref={rootRef}>
    <LandingHeader onLogin={onLogin} onRegister={onRegister} />
    <main>
      <LandingHero onLogin={onLogin} onRegister={onRegister} />
      <LandingDetails />
      <div className="lp-cta-wrap">
        <section className="lp-cta" data-reveal="">
          <div>
            <h2>{vi('A better flow starts here.')}</h2>
            <p>{vi('Give your team a workspace that moves with them.')}</p>
            <LandingAccountActions idPrefix="cta" loginLabel="Log in" onLogin={onLogin} onRegister={onRegister} />
          </div>
          <div className="lp-cta-robot"><img src={robotImage} alt="" loading="lazy" /></div>
        </section>
      </div>
    </main>
    <LandingFooter onLogin={onLogin} onRegister={onRegister} />
  </div>;
}
