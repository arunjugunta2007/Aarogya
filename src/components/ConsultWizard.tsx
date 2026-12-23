import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Paperclip,
  Sparkles,
  Stethoscope,
  Calendar,
  Clock,
  Upload,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import { useApp } from '../context/AppContext';
import { db as firestoreDb } from '../lib/firebase';
import { VoiceSymptomInput } from './VoiceSymptomInput';
import { PriorityText } from './StatusText';
import { formatInrFee, resolveDoctorFee } from '../utils/op';
import {
  filterOpenFutureSlots,
  isDoctorEligibleForListing,
  sortDoctorsForConsultation,
} from '../utils/doctors';
import { detectRedFlagsLocally, formatSlotTime12h } from '../utils/triage';

interface ConsultWizardProps {
  patient: any;
  rebookConsultation?: any | null;
  onSubmitted: () => void;
  onCancel: () => void;
}

const STEPS = [
  'Patient Info',
  'Symptoms',
  'Documents',
  'AI Analysis',
  'Choose Doctor',
  'Confirm',
];

export const ConsultWizard: React.FC<ConsultWizardProps> = ({
  patient,
  rebookConsultation,
  onSubmitted,
  onCancel,
}) => {
  const { auth, notify, lang, t, lastWsEvent } = useApp();
  const [step, setStep] = useState(rebookConsultation ? 4 : 0);

  // Step 2: Symptoms
  const [speechLang, setSpeechLang] = useState<'te-IN' | 'en-IN'>(lang === 'te' ? 'te-IN' : 'en-IN');
  const [symptoms, setSymptoms] = useState(rebookConsultation?.symptoms || '');
  const [duration, setDuration] = useState(rebookConsultation?.duration || '2 days');
  const [severity, setSeverity] = useState(rebookConsultation?.severity || 'Moderate');
  const [additionalInfo, setAdditionalInfo] = useState(rebookConsultation?.additionalInfo || '');

  // Step 3: Documents
  const [existingReports, setExistingReports] = useState<any[]>([]);
  const [attachedIds, setAttachedIds] = useState<string[]>(rebookConsultation?.attachedReportIds || []);
  const [uploading, setUploading] = useState(false);

  // Step 4: AI Analysis
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<any | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const localRedFlag = detectRedFlagsLocally(symptoms);

  // Step 5: Doctor Matching
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [doctorsError, setDoctorsError] = useState<string | null>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<any | null>(null);

  // Step 6: Slot & Confirmation
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [slotDate, setSlotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slotTime, setSlotTime] = useState('10:00');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (rebookConsultation) {
      setStep(4);
      setSymptoms(rebookConsultation.symptoms || '');
      setDuration(rebookConsultation.duration || '2 days');
      setSeverity(rebookConsultation.severity || 'Moderate');
      setAdditionalInfo(rebookConsultation.additionalInfo || '');
      setAttachedIds(rebookConsultation.attachedReportIds || []);
    }
  }, [rebookConsultation?.id]);

  useEffect(() => {
    if (!patient?.id) return;
    apiFetch(`/api/reports?patientId=${encodeURIComponent(patient.id)}`)
      .then((res) => setExistingReports(res.reports || []))
      .catch(() => {});
  }, [patient?.id]);

  const fetchDoctors = async (specialty?: string) => {
    setLoadingDocs(true);
    setDoctorsError(null);
    try {
      const qs = specialty ? `?specialty=${encodeURIComponent(specialty)}` : '';
      const res = await apiFetch(`/api/doctors${qs}`);
      const list = sortDoctorsForConsultation(
        (res.doctors || []).filter((d: any) => isDoctorEligibleForListing(d)),
        specialty
      );
      setDoctors(list);
      setSelectedDoctor((prev: any) => (prev ? list.find((d: any) => d.id === prev.id) || prev : prev));
    } catch (err: any) {
      const msg = err?.message || 'Unable to fetch doctors.';
      setDoctorsError(msg);
      notify(msg, 'error');
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    if (step !== 4 && step !== 5) return;
    const spec = (analysis?.recommendedSpecialties?.[0] || '').toLowerCase();

    if (auth.provider === 'firebase' && firestoreDb) {
      setLoadingDocs(true);
      setDoctorsError(null);
      let latestDocs: any[] = [];
      let latestSlots: any[] = [];

      const mergeAndSet = () => {
        const eligible = latestDocs.filter((d) => isDoctorEligibleForListing(d));
        const enriched = eligible.map((d) => ({
          ...d,
          listed: d.listed !== false,
          availableSlots: filterOpenFutureSlots(latestSlots, d.id),
        }));
        const sorted = sortDoctorsForConsultation(enriched, spec);
        setDoctors(sorted);
        setSelectedDoctor((prev: any) => (prev ? sorted.find((d) => d.id === prev.id) || prev : prev));
        setLoadingDocs(false);
      };

      const unsubDocs = onSnapshot(
        query(collection(firestoreDb, 'doctors'), where('listed', '==', true), limit(50)),
        (snap) => {
          latestDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setDoctorsError(null);
          mergeAndSet();
        },
        (err) => {
          console.error('Firestore doctors listener error:', err);
          setDoctorsError('Unable to load doctors from Cloud Firestore. Please verify your session and retry.');
          setLoadingDocs(false);
        }
      );
      const unsubSlots = onSnapshot(
        query(collection(firestoreDb, 'appointmentSlots'), where('booked', '==', false), limit(200)),
        (snap) => {
          latestSlots = snap.docs.map((s) => ({ id: s.id, ...s.data() }));
          mergeAndSet();
        },
        (err) => {
          console.error('Firestore appointmentSlots listener error:', err);
        }
      );
      return () => {
        unsubDocs();
        unsubSlots();
      };
    }

    fetchDoctors(analysis?.recommendedSpecialties?.[0] || '');
  }, [step, auth.provider, analysis?.recommendedSpecialties?.[0]]);

  // Real-time refresh for Demo OTP fallback mode when doctors register, toggle status, or change slots
  useEffect(() => {
    if (auth.provider === 'firebase') return;
    if (step !== 4 && step !== 5) return;
    if (lastWsEvent?.event === 'availability:updated') {
      fetchDoctors(analysis?.recommendedSpecialties?.[0] || '');
    }
  }, [lastWsEvent?.ts, auth.provider, step, analysis?.recommendedSpecialties?.[0]]);

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      notify('Only PDF, JPEG, PNG, or WebP files are allowed.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('Maximum file size is 5 MB.', 'error');
      return;
    }
    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/reports/upload', {
        method: 'POST',
        body: JSON.stringify({
          patientId: patient.id,
          name: file.name,
          category: 'Other Documents',
          mimeType: file.type,
          dataBase64,
          source: 'uploaded',
        }),
      });
      setExistingReports((prev) => [res.report, ...prev]);
      setAttachedIds((prev) => [...prev, res.report.id]);
      notify('Document uploaded and attached.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Document upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const runAiAnalysis = async () => {
    setAnalysisError(null);
    setAnalyzing(true);
    try {
      const res = await apiFetch('/api/ai/analyze-symptoms', {
        method: 'POST',
        body: JSON.stringify({
          patientId: patient.id,
          symptoms,
          duration,
          severity,
          language: speechLang === 'te-IN' ? 'te' : 'en',
          additionalInfo,
        }),
      });
      setAnalysis(res.assessment);
    } catch (err: any) {
      setAnalysisError(err?.message || 'AI symptom analysis could not be completed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleLoadSampleDoctors = async () => {
    try {
      const res = await apiFetch('/api/dev/load-sample-data', { method: 'POST' });
      notify(res.message, 'success');
      fetchDoctors(analysis?.recommendedSpecialties?.[0] || '');
    } catch (err: any) {
      notify(err?.message || 'Failed to load sample doctors.', 'error');
    }
  };

  const handleSubmit = async () => {
    if (!selectedDoctor) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/consultations', {
        method: 'POST',
        body: JSON.stringify({
          patientId: patient.id,
          doctorId: selectedDoctor.id,
          slotId: selectedSlotId || undefined,
          slotDate,
          slotTime,
          symptoms,
          duration,
          severity,
          additionalInfo,
          language: speechLang === 'te-IN' ? 'te' : 'en',
          symptomAssessmentId: analysis?.id,
          symptomSummary: analysis?.symptomSummary,
          priority: analysis?.priority || (localRedFlag ? 'emergency' : 'unclassified'),
          redFlagDetected: Boolean(analysis?.redFlagDetected || localRedFlag),
          attachedReportIds: attachedIds,
        }),
      });
      notify('Consultation request submitted.', 'success');
      onSubmitted();
    } catch (err: any) {
      setSubmitError(err?.message || 'Could not submit consultation request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-5">
        <div>
          <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#101114]">
            {rebookConsultation ? 'Rebook Consultation' : 'Consult a Doctor'}
          </h2>
          <p className="text-[13px] text-[#727780] mt-0.5">
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </p>
        </div>
        <button
          onClick={onCancel}
          className="text-[13px] font-medium text-[#727780] hover:text-[#101114] cursor-pointer"
        >
          {t.common.cancel}
        </button>
      </div>

      {/* Progress Bar */}
      <div className="grid grid-cols-6 gap-2" aria-label="Consultation progress">
        {STEPS.map((label, idx) => (
          <div key={label} className="space-y-1.5">
            <div
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step ? 'bg-[#2457D6]' : 'bg-[#E5E7EB]'
              }`}
            />
            <p className={`hidden sm:block text-[11px] font-medium truncate ${idx === step ? 'text-[#2457D6]' : 'text-[#727780]'}`}>
              {label}
            </p>
          </div>
        ))}
      </div>

      {/* Step 1: Patient Info */}
      {step === 0 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F6F7F9] rounded-xl p-5 text-[14px]">
            <div>
              <p className="text-[12px] text-[#727780]">Patient Name</p>
              <p className="font-semibold text-[#101114] mt-0.5">{patient.fullName}</p>
            </div>
            <div>
              <p className="text-[12px] text-[#727780]">Patient ID</p>
              <p className="font-mono font-semibold text-[#2457D6] mt-0.5 tabular-nums">{patient.patientCode}</p>
            </div>
            <div>
              <p className="text-[12px] text-[#727780]">Mobile Number</p>
              <p className="font-medium text-[#101114] mt-0.5 tabular-nums">{patient.mobile || 'Not provided (ASHA-assisted)'}</p>
            </div>
            <div>
              <p className="text-[12px] text-[#727780]">Email</p>
              <p className="font-medium text-[#101114] mt-0.5">{patient.email || 'Not provided'}</p>
            </div>
            <div>
              <p className="text-[12px] text-[#727780]">Age</p>
              <p className="font-medium text-[#101114] mt-0.5">{patient.age ?? 'Not specified'}</p>
            </div>
            <div>
              <p className="text-[12px] text-[#727780]">Address</p>
              <p className="font-medium text-[#101114] mt-0.5">{patient.address || 'Not specified'}</p>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-medium hover:bg-[#2457D6] cursor-pointer"
            >
              Continue to Symptoms <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Symptoms */}
      {step === 1 && (
        <div className="space-y-5">
          <VoiceSymptomInput
            value={symptoms}
            onChange={setSymptoms}
            speechLang={speechLang}
            onLanguageChange={setSpeechLang}
          />

          {localRedFlag && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
              <div className="text-[13px] text-red-900 space-y-1">
                <p className="font-bold">Possible Emergency Warning Signs Detected</p>
                <p>
                  Do not wait for online consultation approval. Please call <strong>108</strong> immediately or visit the nearest emergency hospital.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sym-duration" className="block text-[13px] font-medium text-[#101114] mb-1.5">
                Duration of Symptoms
              </label>
              <input
                id="sym-duration"
                type="text"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="e.g., 3 days, since morning"
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div>
              <label htmlFor="sym-severity" className="block text-[13px] font-medium text-[#101114] mb-1.5">
                Severity (Optional)
              </label>
              <select
                id="sym-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              >
                <option value="Mild">Mild</option>
                <option value="Moderate">Moderate</option>
                <option value="Severe">Severe</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sym-extra" className="block text-[13px] font-medium text-[#101114] mb-1.5">
              Additional Information (Existing conditions, current medicines)
            </label>
            <input
              id="sym-extra"
              type="text"
              value={additionalInfo}
              onChange={(e) => setAdditionalInfo(e.target.value)}
              placeholder="Optional notes for the doctor"
              className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(0)} className="inline-flex items-center gap-1.5 text-[14px] text-[#727780] hover:text-[#101114] cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              disabled={symptoms.trim().length < 3}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-medium hover:bg-[#2457D6] disabled:opacity-50 cursor-pointer"
            >
              Continue to Documents <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Attach Documents */}
      {step === 2 && (
        <div className="space-y-5">
          <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#FAFAFB] p-6 text-center space-y-2">
            <Upload className="w-6 h-6 text-[#2457D6] mx-auto" />
            <p className="text-[14px] font-medium text-[#101114]">
              Attach blood reports, ECG, X-rays, scans, or previous prescriptions (Optional)
            </p>
            <p className="text-[12px] text-[#727780]">PDF, JPEG, PNG, or WebP · Max 5 MB</p>
            <label className="inline-flex items-center gap-2 mt-2 rounded-full bg-white border border-[#D1D5DB] px-4 py-2 text-[13px] font-medium text-[#101114] hover:bg-[#F6F7F9] cursor-pointer">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
              {uploading ? 'Uploading...' : 'Browse Files'}
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
            </label>
          </div>

          {existingReports.length > 0 && (
            <div className="space-y-2">
              <p className="text-[13px] font-semibold text-[#101114]">Select from saved medical reports</p>
              <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-xl">
                {existingReports.map((rep) => {
                  const checked = attachedIds.includes(rep.id);
                  return (
                    <label
                      key={rep.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-[#F6F7F9]"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setAttachedIds((prev) =>
                              checked ? prev.filter((id) => id !== rep.id) : [...prev, rep.id]
                            )
                          }
                          className="w-4 h-4 accent-[#2457D6]"
                        />
                        <span className="truncate text-[14px] text-[#101114] font-medium">{rep.name}</span>
                      </span>
                      <span className="text-[12px] text-[#727780] shrink-0">
                        {rep.category} · {rep.reportCode}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 text-[14px] text-[#727780] hover:text-[#101114] cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              onClick={() => {
                setStep(3);
                if (!analysis) runAiAnalysis();
              }}
              className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-medium hover:bg-[#2457D6] cursor-pointer"
            >
              Run AI Intake Analysis <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4: AI Symptom Analysis */}
      {step === 3 && (
        <div className="space-y-5">
          {analyzing ? (
            <div className="py-12 text-center space-y-3">
              <Loader2 className="w-6 h-6 animate-spin text-[#2457D6] mx-auto" />
              <p className="text-[14px] text-[#727780]">Analyzing symptoms with Gemini AI for clinical routing...</p>
            </div>
          ) : analysisError ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3">
              <p className="text-[14px] font-semibold text-amber-900">AI Analysis Unavailable</p>
              <p className="text-[13px] text-amber-800">{analysisError}</p>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={runAiAnalysis}
                  className="rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  Retry Analysis
                </button>
                <button
                  onClick={() => setStep(4)}
                  className="rounded-full border border-[#D1D5DB] bg-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  Continue Without AI Summary
                </button>
              </div>
            </div>
          ) : analysis ? (
            <div className="space-y-4">
              {analysis.redFlagDetected && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="text-[13px] text-red-900">
                    <p className="font-bold">Emergency Warning Flag</p>
                    <p>Your symptoms include potential urgent warning signs. Call <strong>108</strong> or visit the nearest emergency facility immediately rather than waiting for online approval.</p>
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-[#F6F7F9] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#2457D6]">
                    <Sparkles className="w-4 h-4" /> Structured Intake Summary (Advisory Only)
                  </div>
                  <PriorityText priority={analysis.priority} />
                </div>
                <p className="text-[15px] text-[#101114] leading-[1.6]">{analysis.symptomSummary}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                  <div>
                    <p className="text-[#727780] font-medium">Detected Language & Specialties</p>
                    <p className="text-[#101114] font-semibold mt-1">
                      {analysis.language} · {(analysis.recommendedSpecialties || []).join(', ')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#727780] font-medium">Extracted Symptoms</p>
                    <p className="text-[#101114] mt-1">{(analysis.symptoms || []).join(', ')}</p>
                  </div>
                </div>
                {analysis.additionalQuestions?.length > 0 && (
                  <div className="pt-2 border-t border-[#E5E7EB]">
                    <p className="text-[12px] font-semibold text-[#727780] mb-1.5">Questions your doctor may ask</p>
                    <ul className="list-disc pl-5 text-[13px] text-[#101114] space-y-1">
                      {analysis.additionalQuestions.map((q: string) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <p className="text-[12px] text-[#727780]">
                AI assists with routing and documentation only. It never diagnoses diseases or prescribes medicine.
              </p>
            </div>
          ) : null}

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(2)} className="inline-flex items-center gap-1.5 text-[14px] text-[#727780] hover:text-[#101114] cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-medium hover:bg-[#2457D6] cursor-pointer"
            >
              Find Matching Doctors <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 5: Doctor Recommendation */}
      {step === 4 && (
        <div className="space-y-5">
          {auth.provider === 'otp' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
              Showing doctors saved in local Demo Mode. If a doctor registered with Google Sign-In, sign in with Google here so all portals share Cloud Firestore.
            </div>
          )}

          {loadingDocs ? (
            <div className="py-10 text-center text-[#727780] text-[14px]">Loading registered doctors...</div>
          ) : doctorsError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
              <p className="text-[14px] font-semibold text-red-900">Could not load doctors</p>
              <p className="text-[13px] text-red-800">{doctorsError}</p>
              <button
                type="button"
                onClick={() => fetchDoctors(analysis?.recommendedSpecialties?.[0] || '')}
                className="rounded-full bg-[#101114] text-white px-5 py-2 text-[13px] font-medium hover:bg-[#2457D6] cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : doctors.length === 0 ? (
            <div className="rounded-xl bg-[#F6F7F9] p-8 text-center space-y-4">
              <Stethoscope className="w-7 h-7 text-[#727780] mx-auto" />
              <div className="space-y-1">
                <p className="text-[16px] font-semibold text-[#101114]">No doctors registered yet</p>
                <p className="text-[14px] text-[#727780] max-w-md mx-auto">
                  Register a doctor in the Doctor Portal using the same sign-in method (Google or Demo OTP), or load clearly labeled sample hackathon doctors to test end-to-end booking.
                </p>
              </div>
              <button
                onClick={handleLoadSampleDoctors}
                className="rounded-full bg-[#2457D6] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer"
              >
                {t.common.loadSample}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {doctors.map((doc) => {
                const isSelected = selectedDoctor?.id === doc.id;
                const docFee = resolveDoctorFee(doc);
                const slotPreview = (doc.availableSlots || []).slice(0, 3);
                return (
                  <div
                    key={doc.id}
                    className={`rounded-xl border p-5 space-y-3 transition-colors flex flex-col justify-between ${
                      isSelected ? 'border-[#2457D6] bg-[#EAF1FF]/40' : 'border-[#E5E7EB] bg-white'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {doc.profilePhotoUrl ? (
                            <img
                              src={doc.profilePhotoUrl}
                              alt={doc.fullName}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover shrink-0 border border-[#E5E7EB]"
                            />
                          ) : (
                            <span className="w-11 h-11 rounded-full bg-[#F1EBFF] text-[#4338CA] text-[15px] font-bold flex items-center justify-center shrink-0">
                              {doc.fullName.replace(/^Dr\.\s*/i, '').slice(0, 1).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0">
                            <h3 className="text-[15px] font-bold text-[#101114] truncate">{doc.fullName}</h3>
                            <p className="text-[13px] text-[#4B5563] truncate">
                              {doc.specialization}
                            </p>
                            <p className="text-[12px] text-[#727780] truncate">{doc.qualifications}</p>
                          </div>
                        </div>
                        <span className={`text-[12px] font-semibold shrink-0 ${doc.available ? 'text-[#15803D]' : 'text-[#727780]'}`}>
                          {doc.available ? 'Available' : 'Away'}
                        </span>
                      </div>

                      <div className="rounded-lg bg-[#F6F7F9] px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[#4B5563]">Consultation Fee</span>
                        <span
                          className={`text-[16px] font-extrabold tabular-nums ${
                            docFee === 0 ? 'text-[#15803D]' : 'text-[#2457D6]'
                          }`}
                        >
                          {formatInrFee(docFee)}
                        </span>
                      </div>

                      <div className="text-[13px] text-[#4B5563] space-y-1">
                        <p className="font-medium text-[#101114]">{doc.hospitalName}</p>
                        <p>
                          {doc.experienceYears} Years Experience · {(doc.languages || []).join(', ')}
                        </p>
                        <p className="text-[12px] text-[#727780]">
                          {doc.verificationStatus === 'verified' ? 'Verified Doctor' : 'Pending Verification'} ·{' '}
                          {doc.availableSlots?.length || 0} open {doc.availableSlots?.length === 1 ? 'slot' : 'slots'}
                        </p>
                      </div>

                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#727780]">
                          Available Time Slots
                        </p>
                        {slotPreview.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {slotPreview.map((slot: any) => (
                              <span
                                key={slot.id}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-mono tabular-nums text-[#101114]"
                              >
                                {slot.date.slice(5)} · {formatSlotTime12h(slot.time)}
                              </span>
                            ))}
                            {(doc.availableSlots?.length || 0) > 3 && (
                              <span className="inline-flex items-center px-2 py-1 text-[11px] font-medium text-[#2457D6]">
                                +{doc.availableSlots.length - 3} more
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="text-[12px] text-[#727780] italic">
                            No slots available
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setSelectedDoctor(doc);
                        const firstSlot = doc.availableSlots?.[0];
                        if (firstSlot) {
                          setSelectedSlotId(firstSlot.id);
                          setSlotDate(firstSlot.date);
                          setSlotTime(firstSlot.time);
                        } else {
                          setSelectedSlotId('');
                        }
                        setStep(5);
                      }}
                      className="w-full rounded-full bg-[#101114] text-white py-2.5 px-4 text-[13px] font-medium hover:bg-[#2457D6] transition-colors cursor-pointer"
                    >
                      Request Consultation
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(3)} className="inline-flex items-center gap-1.5 text-[14px] text-[#727780] hover:text-[#101114] cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          </div>
        </div>
      )}

      {/* Step 6: Slot & Confirmation */}
      {step === 5 && selectedDoctor && (
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-[15px] font-bold text-[#101114]">Select Appointment Slot</h3>
            {selectedDoctor.availableSlots?.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selectedDoctor.availableSlots.map((slot: any) => {
                  const active = selectedSlotId === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => {
                        setSelectedSlotId(slot.id);
                        setSlotDate(slot.date);
                        setSlotTime(slot.time);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-medium font-mono tabular-nums cursor-pointer ${
                        active
                          ? 'bg-[#2457D6] border-[#2457D6] text-white'
                          : 'bg-white border-[#D1D5DB] text-[#101114] hover:bg-[#F6F7F9]'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      {slot.date}
                      <Clock className="w-3.5 h-3.5 ml-1" />
                      {formatSlotTime12h(slot.time)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="rounded-lg bg-[#F6F7F9] px-3.5 py-2.5 text-[13px] text-[#4B5563]">
                  No slots available from this doctor right now. You can still submit a request with your preferred date and time.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[13px] font-medium mb-1">Preferred Date</label>
                    <input
                      type="date"
                      value={slotDate}
                      onChange={(e) => setSlotDate(e.target.value)}
                      className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1">Preferred Time (IST)</label>
                    <input
                      type="time"
                      value={slotTime}
                      onChange={(e) => setSlotTime(e.target.value)}
                      className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#F6F7F9] p-5 space-y-3 text-[14px]">
            <h4 className="font-bold text-[#101114] text-[15px]">Booking Summary</h4>
            <div className="space-y-2">
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Patient Name</span>
                <span className="font-semibold text-[#101114] text-right">
                  {patient.fullName} ({patient.patientCode})
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Doctor Name</span>
                <span className="font-semibold text-[#101114] text-right">{selectedDoctor.fullName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Specialization</span>
                <span className="font-medium text-[#101114] text-right">{selectedDoctor.specialization}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Appointment Date</span>
                <span className="font-mono tabular-nums text-[#101114]">{slotDate}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Appointment Time</span>
                <span className="font-mono tabular-nums text-[#101114]">{formatSlotTime12h(slotTime)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#727780]">Consultation Fee</span>
                <span className="font-semibold text-[#101114] tabular-nums">
                  {formatInrFee(resolveDoctorFee(selectedDoctor))}
                </span>
              </div>
              <div className="flex justify-between gap-3 border-t border-[#E5E7EB] pt-2.5 mt-2 text-[16px]">
                <span className="font-bold text-[#101114]">Total Payable Amount</span>
                <span
                  className={`font-extrabold tabular-nums ${
                    resolveDoctorFee(selectedDoctor) === 0 ? 'text-[#15803D]' : 'text-[#2457D6]'
                  }`}
                >
                  {formatInrFee(resolveDoctorFee(selectedDoctor))}
                </span>
              </div>
            </div>
            <p className="text-[12px] text-[#727780] pt-1">
              {resolveDoctorFee(selectedDoctor) > 0
                ? 'No payment is collected now. You will be asked to pay only after the doctor accepts your request.'
                : 'This is a free consultation (₹0). Once the doctor accepts, you can join the video room directly.'}
            </p>
            <div className="border-t border-[#E5E7EB] pt-2 text-[13px] text-[#4B5563]">
              <p><span className="text-[#727780]">Symptoms:</span> {symptoms}</p>
              <p><span className="text-[#727780]">Attached Reports:</span> {attachedIds.length}</p>
            </div>
          </div>

          {submitError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-900">
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(4)} className="inline-flex items-center gap-1.5 text-[14px] text-[#727780] hover:text-[#101114] cursor-pointer">
              <ArrowLeft className="w-4 h-4" /> Change Doctor
            </button>
            <button
              disabled={submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 rounded-full bg-[#2457D6] text-white px-6 py-3 text-[14px] font-medium hover:bg-[#1E47B0] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Submit Consultation Request
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
