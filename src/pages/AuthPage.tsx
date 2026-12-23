import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Globe, Loader2, ShieldCheck, AlertCircle, RefreshCw } from 'lucide-react';
import { useApp, type UserRole } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { signInAnonymouslyDemo, signInWithGoogle } from '../lib/firebase';
import { fetchFirebaseProfileBundle, registerFirebaseUserProfile } from '../lib/firestoreApi';
import { ASSETS } from '../i18n/translations';
import { AarogyaLogo } from '../components/AarogyaLogo';
import { isValidIndianMobile } from '../utils/triage';

interface AuthPageProps {
  role: UserRole;
  mode: 'register' | 'login';
}

const ROLE_META: Record<
  UserRole,
  {
    labelEn: string;
    labelTe: string;
    basePath: string;
    dashboardPath: string;
    welcomeEn: string;
    welcomeTe: string;
    accentBg: string;
  }
> = {
  patient: {
    labelEn: 'Patient',
    labelTe: 'రోగి',
    basePath: '/patient',
    dashboardPath: '/patient',
    welcomeEn: 'Simple, passwordless access to doctors, prescriptions, and medical reports.',
    welcomeTe: 'పాస్‌వర్డ్ లేకుండానే వైద్యులు, ప్రిస్క్రిప్షన్లు మరియు రిపోర్టులను సులభంగా పొందండి.',
    accentBg: 'bg-[#EAF1FF]',
  },
  health_worker: {
    labelEn: 'ASHA Health Worker',
    labelTe: 'ఆశా కార్యకర్త',
    basePath: '/health-worker',
    dashboardPath: '/health-worker',
    welcomeEn: 'Register patients without smartphones and coordinate rural consultations.',
    welcomeTe: 'స్మార్ట్‌ఫోన్ లేని గ్రామస్తులను నమోదు చేసి వైద్య సంప్రదింపులకు సహాయపడండి.',
    accentBg: 'bg-[#E3F5EF]',
  },
  doctor: {
    labelEn: 'Doctor',
    labelTe: 'వైద్యులు',
    basePath: '/doctor',
    dashboardPath: '/doctor',
    welcomeEn: 'Review priority requests, conduct video consultations, and issue prescriptions.',
    welcomeTe: 'ప్రాధాన్యతా అభ్యర్థనలను పరిశీలించి వీడియో సంప్రదింపులు మరియు ప్రిస్క్రిప్షన్లు అందించండి.',
    accentBg: 'bg-[#F1EBFF]',
  },
};

const SPECIALIZATIONS = [
  'General Medicine',
  'Pediatrics',
  'Cardiology',
  'Gynecology & Obstetrics',
  'Dermatology',
  'Orthopedics',
  'ENT',
  'Psychiatry',
];

export const AuthPage: React.FC<AuthPageProps> = ({ role, mode }) => {
  const { t, lang, toggleLang, setAuthSession, notify, auth } = useApp();
  const navigate = useNavigate();
  const meta = ROLE_META[role];

  // Form fields (always explicitly visible with dark text on white)
  const [step, setStep] = useState<'details' | 'otp'>('details');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');

  // ASHA Worker fields
  const [workerCode, setWorkerCode] = useState('');
  const [village, setVillage] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('Andhra Pradesh');

  // Doctor fields
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [medicalCouncil, setMedicalCouncil] = useState('');
  const [specialization, setSpecialization] = useState('General Medicine');
  const [qualifications, setQualifications] = useState('');
  const [experienceYears, setExperienceYears] = useState('5');
  const [hospitalName, setHospitalName] = useState('');
  const [docCity, setDocCity] = useState('');
  const [docDistrict, setDocDistrict] = useState('');
  const [docState, setDocState] = useState('Andhra Pradesh');
  const [consultationFee, setConsultationFee] = useState('0');
  const [languages, setLanguages] = useState<string[]>(['Telugu', 'English']);
  const [verificationDocName, setVerificationDocName] = useState('');

  // OTP state
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [otpExpiresIn, setOtpExpiresIn] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If already logged into this exact role, gently redirect
  useEffect(() => {
    if (auth.user?.role === role) {
      navigate(meta.dashboardPath, { replace: true });
    }
  }, [auth.user?.role, role, meta.dashboardPath, navigate]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (otpExpiresIn <= 0 || step !== 'otp') return;
    const timer = window.setInterval(() => {
      setOtpExpiresIn((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpExpiresIn, step]);

  // Reset OTP when switching role or mode
  useEffect(() => {
    setStep('details');
    setError(null);
    setOtp('');
    setDevOtp(null);
    setOtpExpiresIn(0);
    setCooldown(0);
  }, [role, mode]);

  const toggleLanguageChoice = (choice: string) => {
    setLanguages((prev) =>
      prev.includes(choice) ? prev.filter((x) => x !== choice) : [...prev, choice]
    );
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const fbUser = await signInWithGoogle();
      const existing = await fetchFirebaseProfileBundle();
      const bundle = existing.user
        ? existing
        : await registerFirebaseUserProfile({
            role,
            fullName: fullName.trim() || fbUser.displayName || undefined,
            mobile: mobile.trim() || undefined,
            workerCode: workerCode.trim() || undefined,
            village: village.trim() || undefined,
            district: (role === 'doctor' ? docDistrict : district).trim() || undefined,
            state: (role === 'doctor' ? docState : stateName).trim() || undefined,
            registrationNumber: registrationNumber.trim() || undefined,
            medicalCouncil: medicalCouncil.trim() || undefined,
            specialization,
            qualifications: qualifications.trim() || undefined,
            experienceYears: Number(experienceYears) || 1,
            hospitalName: hospitalName.trim() || undefined,
            city: docCity.trim() || undefined,
            consultationFee: Math.max(0, Math.round(Number(consultationFee) || 0)),
            languages,
          });
      const idToken = await fbUser.getIdToken();
      const resolvedRole: UserRole = bundle.user.role;
      setAuthSession({
        token: idToken,
        user: bundle.user,
        patient: bundle.patient,
        healthWorker: bundle.healthWorker,
        doctor: bundle.doctor,
        provider: 'firebase',
      });
      if (resolvedRole !== role) {
        notify(`Signed in to your existing ${ROLE_META[resolvedRole].labelEn} account.`, 'info');
      } else {
        notify('Signed in with Google & connected to Cloud Firestore.', 'success');
      }
      navigate(ROLE_META[resolvedRole].dashboardPath, { replace: true });
    } catch (err: any) {
      const msg = err?.message || 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    if (mode === 'register' && fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!isValidIndianMobile(mobile)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    if (mode === 'register' && role === 'health_worker') {
      if (!workerCode.trim() || !village.trim() || !district.trim() || !stateName.trim()) {
        setError('Please fill in ASHA Worker ID, Village, District, and State.');
        return;
      }
    }
    if (mode === 'register' && role === 'doctor') {
      if (!email.trim() || !registrationNumber.trim() || !medicalCouncil.trim() || !qualifications.trim() || !hospitalName.trim()) {
        setError('Please complete all required doctor registration fields.');
        return;
      }
      const parsedFee = Number(consultationFee);
      if (consultationFee.trim() === '' || !Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
        setError('Please enter a valid Consultation Fee (OP Fee) in ₹ (0 or more for free consultations).');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({
          role,
          mode,
          fullName: fullName.trim(),
          mobile: mobile.trim(),
          email: email.trim() || undefined,
          workerCode: workerCode.trim() || undefined,
          village: village.trim() || undefined,
          district: (role === 'doctor' ? docDistrict : district).trim() || undefined,
          state: (role === 'doctor' ? docState : stateName).trim() || undefined,
          registrationNumber: registrationNumber.trim() || undefined,
          medicalCouncil: medicalCouncil.trim() || undefined,
          specialization: specialization || undefined,
          qualifications: qualifications.trim() || undefined,
          experienceYears: Number(experienceYears) || 0,
          hospitalName: hospitalName.trim() || undefined,
          city: docCity.trim() || undefined,
          consultationFee: Math.max(0, Math.round(Number(consultationFee) || 0)),
          languages,
          verificationDocName: verificationDocName.trim() || undefined,
        }),
      });
      setDevOtp(res.devOtp || null);
      setOtp('');
      setOtpExpiresIn(res.expiresInSec || 300);
      setCooldown(res.resendCooldownSec || 30);
      setStep('otp');
      notify(res.demoOtp ? 'Demo OTP generated on screen.' : 'OTP sent successfully.', 'success');
    } catch (err: any) {
      setError(err?.message || 'Unable to send OTP. Please check your connection and retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit numeric OTP.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          role,
          mobile: mobile.trim(),
          otp: otp.trim(),
        }),
      });

      // For Demo OTP hackathon sessions, use an isolated Firebase Anonymous Auth identity
      // (when enabled in Firebase Console) so all 3 portals share Cloud Firestore directly.
      // Demo OTP is NOT treated as verified Firebase phone authentication.
      const anon = await signInAnonymouslyDemo();
      if (anon.enabled && anon.user) {
        try {
          const existing = await fetchFirebaseProfileBundle();
          const bundle = existing.user
            ? existing
            : await registerFirebaseUserProfile({
                role,
                authProvider: 'demo_anonymous',
                isDemo: true,
                fullName: res.user?.fullName || fullName.trim() || undefined,
                mobile: mobile.trim() || undefined,
                email: email.trim() || res.user?.email || undefined,
                workerCode: workerCode.trim() || res.healthWorker?.workerCode || undefined,
                village: village.trim() || res.healthWorker?.village || undefined,
                district: (role === 'doctor' ? docDistrict : district).trim() || res.doctor?.district || res.healthWorker?.district || undefined,
                state: (role === 'doctor' ? docState : stateName).trim() || res.doctor?.state || res.healthWorker?.state || undefined,
                registrationNumber: registrationNumber.trim() || res.doctor?.registrationNumber || undefined,
                medicalCouncil: medicalCouncil.trim() || res.doctor?.medicalCouncil || undefined,
                specialization: specialization || res.doctor?.specialization,
                qualifications: qualifications.trim() || res.doctor?.qualifications || undefined,
                experienceYears: Number(experienceYears) || res.doctor?.experienceYears || 1,
                hospitalName: hospitalName.trim() || res.doctor?.hospitalName || undefined,
                city: docCity.trim() || res.doctor?.city || undefined,
                consultationFee: Math.max(0, Math.round(Number(consultationFee) || 0)),
                languages,
              });
          const idToken = await anon.user.getIdToken();
          setAuthSession({
            token: idToken,
            user: bundle.user,
            patient: bundle.patient,
            healthWorker: bundle.healthWorker,
            doctor: bundle.doctor,
            provider: 'firebase',
          });
          notify('Demo OTP verified & connected to isolated Firestore session. Link Google anytime to persist.', 'success');
          navigate(meta.dashboardPath, { replace: true });
          return;
        } catch {
          // Fall through cleanly if Firestore profile creation fails
        }
      }

      setAuthSession({
        token: res.token,
        user: res.user,
        patient: res.patient,
        healthWorker: res.healthWorker,
        doctor: res.doctor,
        provider: 'otp',
      });
      notify(
        mode === 'register'
          ? 'Account created successfully (Demo Mode).'
          : 'Signed in successfully (Demo Mode).',
        'success'
      );
      navigate(meta.dashboardPath, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Invalid OTP. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2.5 text-[14px] text-[#101114] placeholder:text-[#9AA0A6] focus:border-[#2457D6] focus:outline-none focus:ring-2 focus:ring-[#2457D6]/15';
  const labelCls = 'block text-[13px] font-medium text-[#101114] mb-1.5';

  return (
    <div className="min-h-screen bg-white text-[#101114] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-[#E5E7EB] bg-white">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link to="/" aria-label="Aarogya Home">
              <AarogyaLogo brandText={t.brand} />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] px-3.5 py-1.5 text-[13px] font-medium text-[#101114] hover:bg-[#F6F7F9] cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#2457D6]" />
              {t.nav.switchLang}
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#727780] hover:text-[#101114] whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.auth.backHome}
            </Link>
          </div>
        </div>
      </header>

      {/* Two-Column Content */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-5 md:px-8 py-8 md:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left Column — Illustration & Welcome (hidden on small mobile to prioritize form) */}
        <div className={`hidden lg:flex lg:col-span-5 flex-col gap-6 rounded-2xl p-8 ${meta.accentBg}`}>
          <div className="space-y-2">
            <p className="text-[12px] font-semibold tracking-[0.06em] text-[#4B5563]">
              {lang === 'en' ? meta.labelEn.toUpperCase() : meta.labelTe}
            </p>
            <h2 className="text-[28px] font-bold tracking-[-0.03em] leading-[1.15] text-[#101114]">
              {mode === 'register'
                ? `Join Aarogya as ${role === 'health_worker' ? 'an' : 'a'} ${meta.labelEn}`
                : `Welcome back, ${meta.labelEn}`}
            </h2>
            <p className="text-[15px] leading-[1.6] text-[#4B5563]">
              {lang === 'en' ? meta.welcomeEn : meta.welcomeTe}
            </p>
          </div>
          <div className="rounded-xl overflow-hidden bg-white p-4">
            <img
              src={ASSETS.authScene}
              alt="Connected rural telemedicine illustration"
              referrerPolicy="no-referrer"
              className="w-full h-[380px] object-contain"
            />
          </div>
        </div>

        {/* Right Column — Completely Visible White Auth Card */}
        <div className="lg:col-span-7 w-full max-w-[600px] mx-auto lg:mx-0 lg:ml-auto">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 space-y-6">
            {/* Role Switcher */}
            <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg" role="tablist" aria-label="Select portal role">
              {(['patient', 'health_worker', 'doctor'] as UserRole[]).map((r) => {
                const active = r === role;
                const rMeta = ROLE_META[r];
                return (
                  <button
                    key={r}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => navigate(`${rMeta.basePath}/${mode}`)}
                    className={`flex-1 px-2.5 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white text-[#101114] shadow-sm'
                        : 'text-[#727780] hover:text-[#101114]'
                    }`}
                  >
                    {lang === 'en' ? rMeta.labelEn : rMeta.labelTe}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">
                {step === 'otp'
                  ? t.auth.otpHeading
                  : `${lang === 'en' ? meta.labelEn : meta.labelTe} ${
                      mode === 'register'
                        ? lang === 'en'
                          ? 'Registration'
                          : 'నమోదు'
                        : lang === 'en'
                        ? 'Sign In'
                        : 'లాగిన్'
                    }`}
              </h1>
              <p className="text-[14px] text-[#727780]">
                {step === 'otp'
                  ? `${t.auth.otpSubtitle} +91 ${mobile.replace(/\D/g, '').slice(-10)}`
                  : t.auth.noPasswordNote}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-900"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span>{error}</span>
              </div>
            )}

            {step === 'details' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading || submitting}
                  className="w-full inline-flex items-center justify-center gap-2.5 rounded-full border border-[#D1D5DB] bg-white text-[#101114] py-3 px-6 text-[14px] font-medium hover:bg-[#F6F7F9] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {googleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#2457D6]" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"/>
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.94H1.3v3.1A12 12 0 0 0 12 24z"/>
                      <path fill="#FBBC05" d="M5.3 14.31A7.2 7.2 0 0 1 4.92 12c0-.8.14-1.58.38-2.31v-3.1H1.3A12 12 0 0 0 0 12c0 1.94.46 3.77 1.3 5.41l4-3.1z"/>
                      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.3 6.59l4 3.1C6.24 6.86 8.88 4.75 12 4.75z"/>
                    </svg>
                  )}
                  {lang === 'en' ? 'Continue with Google (Firebase Sync)' : 'Google తో కొనసాగండి (Firebase)'}
                </button>
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-[#E5E7EB]" />
                  <span className="text-[11px] font-medium tracking-[0.06em] text-[#9AA0A6] uppercase">
                    {lang === 'en' ? 'or use +91 mobile OTP' : 'లేదా +91 మొబైల్ OTP'}
                  </span>
                  <div className="h-px flex-1 bg-[#E5E7EB]" />
                </div>
              </div>
            )}

            {step === 'details' ? (
              <form onSubmit={handleSendOtp} className="space-y-4" noValidate>
                {mode === 'register' && (
                  <div>
                    <label htmlFor="fullName" className={labelCls}>
                      {t.auth.fullName} *
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={role === 'doctor' ? 'Dr. Kavitha Reddy' : 'Enter your full name'}
                      className={inputCls}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="mobile" className={labelCls}>
                    {t.auth.mobileNumber} *
                  </label>
                  <div className="flex items-center">
                    <span className="inline-flex items-center px-3.5 py-2.5 text-[14px] font-medium text-[#101114] bg-[#F6F7F9] border border-r-0 border-[#D1D5DB] rounded-l-lg font-mono">
                      +91
                    </span>
                    <input
                      id="mobile"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="9876543210"
                      className={`${inputCls} rounded-l-none font-mono tabular-nums`}
                    />
                  </div>
                </div>

                {role === 'patient' && mode === 'register' && (
                  <div>
                    <label htmlFor="email" className={labelCls}>
                      {t.auth.emailOptional}
                    </label>
                    <input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={inputCls}
                    />
                  </div>
                )}

                {role === 'health_worker' && mode === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label htmlFor="workerCode" className={labelCls}>
                        ASHA / Health Worker ID *
                      </label>
                      <input
                        id="workerCode"
                        type="text"
                        required
                        value={workerCode}
                        onChange={(e) => setWorkerCode(e.target.value)}
                        placeholder="ASHA-GNT-042"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="village" className={labelCls}>
                        Assigned Village *
                      </label>
                      <input
                        id="village"
                        type="text"
                        required
                        value={village}
                        onChange={(e) => setVillage(e.target.value)}
                        placeholder="Mangalagiri"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="district" className={labelCls}>
                        District *
                      </label>
                      <input
                        id="district"
                        type="text"
                        required
                        value={district}
                        onChange={(e) => setDistrict(e.target.value)}
                        placeholder="Guntur"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="stateName" className={labelCls}>
                        State *
                      </label>
                      <input
                        id="stateName"
                        type="text"
                        required
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="Andhra Pradesh"
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}

                {role === 'doctor' && mode === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div className="sm:col-span-2">
                      <label htmlFor="docEmail" className={labelCls}>
                        {t.auth.emailRequired} *
                      </label>
                      <input
                        id="docEmail"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="doctor@hospital.in"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="regNo" className={labelCls}>
                        Medical Registration Number *
                      </label>
                      <input
                        id="regNo"
                        type="text"
                        required
                        value={registrationNumber}
                        onChange={(e) => setRegistrationNumber(e.target.value)}
                        placeholder="APMC-88241"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="council" className={labelCls}>
                        Medical Council *
                      </label>
                      <input
                        id="council"
                        type="text"
                        required
                        value={medicalCouncil}
                        onChange={(e) => setMedicalCouncil(e.target.value)}
                        placeholder="AP Medical Council"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="spec" className={labelCls}>
                        Specialization *
                      </label>
                      <select
                        id="spec"
                        value={specialization}
                        onChange={(e) => setSpecialization(e.target.value)}
                        className={inputCls}
                      >
                        {SPECIALIZATIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="qual" className={labelCls}>
                        Qualifications *
                      </label>
                      <input
                        id="qual"
                        type="text"
                        required
                        value={qualifications}
                        onChange={(e) => setQualifications(e.target.value)}
                        placeholder="MBBS, MD"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="exp" className={labelCls}>
                        Years of Experience *
                      </label>
                      <input
                        id="exp"
                        type="number"
                        min={0}
                        max={70}
                        required
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(e.target.value)}
                        className={`${inputCls} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label htmlFor="hospital" className={labelCls}>
                        Hospital or Clinic Name *
                      </label>
                      <input
                        id="hospital"
                        type="text"
                        required
                        value={hospitalName}
                        onChange={(e) => setHospitalName(e.target.value)}
                        placeholder="Rural Health Clinic"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="docCity" className={labelCls}>
                        City / Town
                      </label>
                      <input
                        id="docCity"
                        type="text"
                        value={docCity}
                        onChange={(e) => setDocCity(e.target.value)}
                        placeholder="e.g. Mangalagiri"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="docDistrict" className={labelCls}>
                        District
                      </label>
                      <input
                        id="docDistrict"
                        type="text"
                        value={docDistrict}
                        onChange={(e) => setDocDistrict(e.target.value)}
                        placeholder="e.g. Guntur"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="consultationFee" className={labelCls}>
                        Consultation Fee (OP Fee) ₹ *
                      </label>
                      <div className="flex items-center">
                        <span className="inline-flex items-center px-3.5 py-2.5 text-[14px] font-semibold text-[#101114] bg-[#F6F7F9] border border-r-0 border-[#D1D5DB] rounded-l-lg">
                          ₹
                        </span>
                        <input
                          id="consultationFee"
                          type="number"
                          min={0}
                          max={100000}
                          step={1}
                          required
                          value={consultationFee}
                          onChange={(e) => setConsultationFee(e.target.value)}
                          placeholder="0"
                          className={`${inputCls} rounded-l-none font-mono tabular-nums`}
                        />
                      </div>
                      <p className="text-[12px] text-[#727780] mt-1">
                        Fixed fee charged for an online video consultation. Enter 0 for free consultations.
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <span className={labelCls}>Languages Supported</span>
                      <div className="flex flex-wrap gap-2">
                        {['Telugu', 'English', 'Hindi', 'Tamil'].map((l) => {
                          const active = languages.includes(l);
                          return (
                            <button
                              key={l}
                              type="button"
                              onClick={() => toggleLanguageChoice(l)}
                              className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium border transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#2457D6] border-[#2457D6] text-white'
                                  : 'bg-white border-[#D1D5DB] text-[#101114] hover:bg-[#F6F7F9]'
                              }`}
                            >
                              {l}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="verDoc" className={labelCls}>
                        Verification Document Reference (Optional upload name)
                      </label>
                      <input
                        id="verDoc"
                        type="text"
                        value={verificationDocName}
                        onChange={(e) => setVerificationDocName(e.target.value)}
                        placeholder="MBBS_Degree_Certificate.pdf"
                        className={inputCls}
                      />
                      <p className="text-[12px] text-[#727780] mt-1">
                        New doctor profiles start as pending verification until reviewed.
                      </p>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#101114] text-white py-3 px-6 text-[14px] font-medium hover:bg-[#2457D6] disabled:opacity-60 transition-colors cursor-pointer mt-2"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {t.auth.sendOtp}
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-5" noValidate>
                {devOtp && (
                  <div className="rounded-xl border border-[#2457D6]/30 bg-[#EAF1FF] p-4 space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#2457D6]">
                          {t.auth.devOtpLabel}
                        </p>
                        <p className="text-[24px] font-bold tracking-[0.22em] text-[#101114] font-mono tabular-nums mt-0.5">
                          {devOtp}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOtp(devOtp)}
                        className="rounded-full bg-[#2457D6] text-white text-[12px] font-medium px-4 py-2 hover:bg-[#1E47B0] whitespace-nowrap cursor-pointer"
                      >
                        Fill OTP
                      </button>
                    </div>
                    <p className="text-[12px] text-[#4B5563]">
                      {otpExpiresIn > 0
                        ? `Expires in ${Math.floor(otpExpiresIn / 60)}:${String(otpExpiresIn % 60).padStart(2, '0')} · Hackathon preview mode (no real SMS sent)`
                        : 'OTP expired — click Resend OTP below to generate a new code.'}
                    </p>
                  </div>
                )}

                <div>
                  <label htmlFor="otp" className={labelCls}>
                    6-Digit OTP *
                  </label>
                  <input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className={`${inputCls} text-center text-[20px] font-mono tracking-[0.3em] tabular-nums py-3`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#2457D6] text-white py-3 px-6 text-[14px] font-medium hover:bg-[#1E47B0] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  {t.auth.verifyOtp}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[13px]">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('details');
                      setOtp('');
                      setError(null);
                    }}
                    className="text-[#727780] hover:text-[#101114] font-medium cursor-pointer"
                  >
                    {t.auth.changeNumber}
                  </button>
                  <button
                    type="button"
                    disabled={cooldown > 0 || submitting}
                    onClick={() => handleSendOtp()}
                    className="inline-flex items-center gap-1.5 text-[#2457D6] font-medium disabled:text-[#9AA0A6] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {cooldown > 0 ? `${t.auth.resendOtp} (${cooldown}s)` : t.auth.resendOtp}
                  </button>
                </div>
              </form>
            )}

            <div className="pt-4 border-t border-[#E5E7EB] text-center text-[13px]">
              {mode === 'register' ? (
                <Link to={`${meta.basePath}/login`} className="font-medium text-[#2457D6] hover:underline">
                  {t.auth.switchToLogin}
                </Link>
              ) : (
                <Link to={`${meta.basePath}/register`} className="font-medium text-[#2457D6] hover:underline">
                  {t.auth.switchToRegister}
                </Link>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
