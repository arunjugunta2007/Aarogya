import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  Globe,
  Mic,
  FileText,
  Video,
  Bell,
  ShieldCheck,
  Users,
  Menu,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ASSETS } from '../i18n/translations';
import { AarogyaLogo } from '../components/AarogyaLogo';

const FEATURE_ICONS = [Users, Mic, FileText, Video, Bell, ShieldCheck];

export const LandingPage: React.FC = () => {
  const { t, lang, toggleLang, auth } = useApp();
  const navigate = useNavigate();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleConsultClick = () => {
    if (auth.user?.role === 'patient') {
      navigate('/patient/consult');
    } else if (auth.user?.role === 'health_worker') {
      navigate('/health-worker');
    } else {
      navigate('/patient/register');
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#101114]">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E5E7EB]">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-6">
          <Link to="/" className="whitespace-nowrap shrink-0" aria-label="Aarogya Home">
            <AarogyaLogo brandText={t.brand} />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-[14px] font-medium text-[#727780]">
            <Link
              to="/patient/login"
              className="hover:text-[#101114] transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.patient}
            </Link>
            <Link
              to="/health-worker/login"
              className="hover:text-[#101114] transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.healthWorker}
            </Link>
            <Link
              to="/doctor/login"
              className="hover:text-[#101114] transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.doctor}
            </Link>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] px-3.5 py-1.5 text-[13px] font-medium text-[#101114] hover:bg-[#F6F7F9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Switch language"
            >
              <Globe className="w-3.5 h-3.5 text-[#2457D6]" />
              {lang === 'en' ? 'EN / తెలుగు' : 'తెలుగు / EN'}
            </button>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg border border-[#E5E7EB] text-[#101114]"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E5E7EB] bg-white px-5 py-4 flex flex-col gap-3 text-sm font-medium">
            <Link to="/patient/login" onClick={() => setMobileMenuOpen(false)} className="py-2 text-[#101114]">
              {t.nav.patient}
            </Link>
            <Link to="/health-worker/login" onClick={() => setMobileMenuOpen(false)} className="py-2 text-[#101114]">
              {t.nav.healthWorker}
            </Link>
            <Link to="/doctor/login" onClick={() => setMobileMenuOpen(false)} className="py-2 text-[#101114]">
              {t.nav.doctor}
            </Link>
          </div>
        )}
      </header>

      <main>
        {/* Hero Split Section — Framewell editorial black + soft grey heading */}
        <section className="max-w-[1200px] mx-auto px-5 md:px-8 pt-12 pb-16 md:pt-20 md:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 space-y-6"
            >
              <h1 className="text-[clamp(2.5rem,5vw,4.1rem)] font-bold tracking-[-0.035em] leading-[1.06] text-balance">
                <span className="text-[#101114] block">{t.hero.titleLine1}</span>
                <span className="text-[#9499A3] block">{t.hero.titleAccent}</span>
              </h1>
              <p className="text-[16px] md:text-[17px] leading-[1.65] text-[#727780] max-w-[46ch]">
                {t.hero.subtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={handleConsultClick}
                  className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-3 text-[14px] font-medium hover:bg-[#2457D6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t.hero.primaryCta}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center gap-2 rounded-full bg-[#F3F4F6] text-[#101114] px-6 py-3 text-[14px] font-medium hover:bg-[#E5E7EB] transition-colors whitespace-nowrap shrink-0"
                >
                  {t.hero.secondaryCta}
                </a>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex justify-center"
            >
              <div className="w-full max-w-[560px] rounded-2xl overflow-hidden bg-white">
                <img
                  src={ASSETS.heroDoctor}
                  alt="Indian female doctor holding a tablet with a rural Indian village illustration"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto object-cover mix-blend-multiply"
                />
              </div>
            </motion.div>
          </div>
        </section>

        {/* Three Role Selection Cards */}
        <section id="portals" className="max-w-[1200px] mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-[#E5E7EB]">
          <div className="space-y-3 mb-10">
            <p className="text-[12px] font-semibold tracking-[0.06em] text-[#727780]">{t.roles.eyebrow}</p>
            <h2 className="text-[clamp(1.85rem,3vw,2.6rem)] font-bold tracking-[-0.03em] leading-[1.12]">
              <span className="text-[#101114]">{t.roles.headingMain} </span>
              <span className="text-[#9499A3]">{t.roles.headingAccent}</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                key: 'patient',
                bg: 'bg-[#EAF1FF]',
                img: ASSETS.rolePatient,
                alt: 'Patient consulting a doctor using a smartphone at home',
                title: t.roles.patientTitle,
                desc: t.roles.patientDesc,
                cta: t.roles.patientCta,
                to: '/patient/register',
                btnClass: 'bg-[#2457D6] text-white hover:bg-[#1E47B0]',
              },
              {
                key: 'health-worker',
                bg: 'bg-[#E3F5EF]',
                img: ASSETS.roleAsha,
                alt: 'ASHA community health worker assisting rural patients',
                title: t.roles.ashaTitle,
                desc: t.roles.ashaDesc,
                cta: t.roles.ashaCta,
                to: '/health-worker/register',
                btnClass: 'bg-[#101114] text-white hover:bg-[#15604A]',
              },
              {
                key: 'doctor',
                bg: 'bg-[#F1EBFF]',
                img: ASSETS.roleDoctor,
                alt: 'Doctor reviewing a digital consultation at a desk',
                title: t.roles.doctorTitle,
                desc: t.roles.doctorDesc,
                cta: t.roles.doctorCta,
                to: '/doctor/register',
                btnClass: 'bg-[#101114] text-white hover:bg-[#4338CA]',
              },
            ].map((card) => (
              <motion.div
                key={card.key}
                whileHover={{ y: -4 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className={`${card.bg} rounded-2xl p-5 flex flex-col justify-between gap-6`}
              >
                <div className="space-y-5">
                  <div className="aspect-[4/3] w-full rounded-xl overflow-hidden bg-white/40">
                    <img
                      src={card.img}
                      alt={card.alt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="space-y-2 px-1">
                    <h3 className="text-[20px] font-bold tracking-[-0.02em] text-[#101114]">
                      {card.title}
                    </h3>
                    <p className="text-[14px] leading-[1.6] text-[#4B5563]">
                      {card.desc}
                    </p>
                  </div>
                </div>
                <Link
                  to={card.to}
                  className={`${card.btnClass} w-full inline-flex items-center justify-center gap-2 rounded-full py-3 px-5 text-[14px] font-medium transition-colors whitespace-nowrap`}
                >
                  {card.cta}
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Step-by-Step Section — Direct homage to Framewell pages 4–5 */}
        <section id="how-it-works" className="max-w-[1200px] mx-auto px-5 md:px-8 py-16 md:py-24 border-t border-[#E5E7EB]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-2">
              <p className="text-[12px] font-semibold tracking-[0.06em] text-[#727780]">
                {t.howItWorks.eyebrow}
              </p>
              <h2 className="text-[clamp(2rem,3.5vw,3rem)] font-bold tracking-[-0.035em] text-[#101114]">
                {t.howItWorks.stickyTitle}
              </h2>
            </div>

            <div className="lg:col-span-7 divide-y divide-[#E5E7EB] border-t border-b border-[#E5E7EB]">
              {t.howItWorks.steps.map((step) => (
                <div key={step.num} className="py-8 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                  <div className="sm:col-span-2 text-[22px] font-bold tracking-tight text-[#101114] font-mono tabular-nums">
                    {step.num}
                  </div>
                  <div className="sm:col-span-10 space-y-2">
                    <h3 className="text-[18px] font-semibold tracking-[-0.01em] text-[#101114]">
                      {step.title}
                    </h3>
                    <p className="text-[15px] leading-[1.65] text-[#727780] max-w-[54ch]">
                      {step.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Capabilities Bento Grid — Clean minimal Framewell soft cards */}
        <section className="max-w-[1200px] mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-[#E5E7EB]">
          <div className="space-y-3 mb-10">
            <p className="text-[12px] font-semibold tracking-[0.06em] text-[#727780]">
              {t.features.eyebrow}
            </p>
            <h2 className="text-[clamp(1.85rem,3vw,2.6rem)] font-bold tracking-[-0.03em] leading-[1.12]">
              <span className="text-[#101114]">{t.features.headingMain} </span>
              <span className="text-[#9499A3]">{t.features.headingAccent}</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {t.features.items.map((item, idx) => {
              const Icon = FEATURE_ICONS[idx % FEATURE_ICONS.length];
              return (
                <div
                  key={item.title}
                  className="bg-[#F6F7F9] rounded-xl p-6 flex flex-col justify-between gap-10 min-h-[190px]"
                >
                  <Icon className="w-5 h-5 text-[#101114]" strokeWidth={1.75} />
                  <div className="space-y-2">
                    <h3 className="text-[16px] font-semibold text-[#101114]">{item.title}</h3>
                    <p className="text-[14px] leading-[1.6] text-[#727780]">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* FAQ Accordion */}
        <section className="max-w-[1200px] mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-[#E5E7EB]">
          <div className="space-y-3 mb-10">
            <p className="text-[12px] font-semibold tracking-[0.06em] text-[#727780]">
              {t.faq.eyebrow}
            </p>
            <h2 className="text-[clamp(1.85rem,3vw,2.6rem)] font-bold tracking-[-0.03em] leading-[1.12]">
              <span className="text-[#101114]">{t.faq.headingMain} </span>
              <span className="text-[#9499A3]">{t.faq.headingAccent}</span>
            </h2>
          </div>

          <div className="max-w-[780px] divide-y divide-[#E5E7EB] border-t border-b border-[#E5E7EB]">
            {t.faq.items.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-[16px] font-semibold text-[#101114]">{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#727780] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="pb-5 text-[15px] leading-[1.65] text-[#727780] max-w-[65ch]">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Editorial Footer — Homage to Framewell bottom banner */}
      <footer className="bg-[#F6F7F9] border-t border-[#E5E7EB] mt-8">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-14 md:py-16 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2 max-w-md">
              <button
                onClick={handleConsultClick}
                className="group inline-flex items-center gap-3 text-[clamp(1.85rem,3vw,2.6rem)] font-bold tracking-[-0.03em] text-[#101114] hover:text-[#2457D6] transition-colors cursor-pointer"
              >
                {t.footer.cta}
                <ArrowRight className="w-6 h-6 transition-transform group-hover:translate-x-1" />
              </button>
              <p className="text-[14px] leading-[1.6] text-[#727780]">{t.footer.sub}</p>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-[13px] font-medium text-[#727780]">
              <Link to="/patient/register" className="hover:text-[#101114]">
                {t.nav.patient}
              </Link>
              <Link to="/health-worker/register" className="hover:text-[#101114]">
                {t.nav.healthWorker}
              </Link>
              <Link to="/doctor/register" className="hover:text-[#101114]">
                {t.nav.doctor}
              </Link>
              <button onClick={toggleLang} className="hover:text-[#101114] cursor-pointer">
                {t.nav.switchLang}
              </button>
            </div>
          </div>
          <div className="pt-6 border-t border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-[#727780]">
            <span>{t.footer.copy}</span>
            <span>{t.footer.note}</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
