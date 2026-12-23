import React, { useState } from 'react';
import { X, FlaskConical, CheckCircle2, XCircle, Loader2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatInrFee } from '../utils/op';

interface SimulatedPaymentModalProps {
  consultation: {
    id: string;
    consultationCode?: string;
    patientName: string;
    patientCode?: string;
    doctorName: string;
    doctorSpecialization?: string;
    slotDate: string;
    slotTime: string;
    consultationFee: number;
  };
  onClose: () => void;
  onComplete: (result: { outcome: 'success' | 'failed'; consultation: any }) => void;
}

export const SimulatedPaymentModal: React.FC<SimulatedPaymentModalProps> = ({
  consultation,
  onClose,
  onComplete,
}) => {
  const [submitting, setSubmitting] = useState<'success' | 'failed' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSimulation = async (outcome: 'success' | 'failed') => {
    setError(null);
    setSubmitting(outcome);
    try {
      const res = await apiFetch(`/api/consultations/${consultation.id}/dev-pay`, {
        method: 'POST',
        body: JSON.stringify({ outcome }),
      });
      onComplete({ outcome, consultation: res.consultation });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process simulated payment.');
      setSubmitting(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sim-pay-title"
        className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#EAEBEF]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3C7] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#92400E]">
              <FlaskConical className="w-3.5 h-3.5" />
              Development Mode — Simulated Payment
            </div>
            <h2 id="sim-pay-title" className="mt-3 text-[20px] font-bold text-[#101114]">
              Complete Consultation Fee
            </h2>
          </div>
          <button
            onClick={onClose}
            disabled={submitting !== null}
            className="rounded-full p-2 text-[#727780] hover:bg-[#F6F7F9]"
            aria-label="Close payment modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-[12px] text-[#78350F] flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>
            Hackathon testing only — no real money is charged. Simulated payments are stored separately from future Razorpay transactions.
          </span>
        </div>

        <div className="mt-4 space-y-2 rounded-2xl bg-[#F6F7F9] p-4 text-[14px]">
          <div className="flex justify-between gap-3">
            <span className="text-[#727780]">Patient</span>
            <span className="font-semibold text-[#101114] text-right">
              {consultation.patientName}
              {consultation.patientCode ? ` (${consultation.patientCode})` : ''}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#727780]">Doctor</span>
            <span className="font-semibold text-[#101114] text-right">{consultation.doctorName}</span>
          </div>
          {consultation.doctorSpecialization && (
            <div className="flex justify-between gap-3">
              <span className="text-[#727780]">Specialization</span>
              <span className="font-medium text-[#101114] text-right">{consultation.doctorSpecialization}</span>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <span className="text-[#727780]">Appointment</span>
            <span className="font-medium text-[#101114]">
              {consultation.slotDate} · {consultation.slotTime}
            </span>
          </div>
          <div className="flex justify-between gap-3 border-t border-[#E5E7EB] pt-2.5 mt-2.5 text-[16px]">
            <span className="font-bold text-[#101114]">Total Payable Amount</span>
            <span className="font-extrabold text-[#2457D6] tabular-nums">
              {formatInrFee(consultation.consultationFee)}
            </span>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-[13px] text-[#DC2626]">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-2.5">
          <button
            onClick={() => runSimulation('success')}
            disabled={submitting !== null}
            className="w-full h-12 rounded-full bg-[#15803D] text-white font-semibold text-[14px] hover:bg-[#166534] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition"
          >
            {submitting === 'success' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            Simulate Successful Payment ({formatInrFee(consultation.consultationFee)})
          </button>

          <button
            onClick={() => runSimulation('failed')}
            disabled={submitting !== null}
            className="w-full h-11 rounded-full border border-[#DC2626] bg-white text-[#DC2626] font-semibold text-[14px] hover:bg-[#FEF2F2] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition"
          >
            {submitting === 'failed' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <XCircle className="w-4 h-4" />
            )}
            Simulate Failed Payment
          </button>

          <button
            onClick={onClose}
            disabled={submitting !== null}
            className="w-full h-10 rounded-full text-[13px] font-medium text-[#727780] hover:bg-[#F6F7F9]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
