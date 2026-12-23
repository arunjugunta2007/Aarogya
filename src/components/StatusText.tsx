import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  CalendarClock,
  ShieldAlert,
  CreditCard,
} from 'lucide-react';
import { normalizeConsultationFee } from '../utils/op';

export const StatusText: React.FC<{ status: string }> = ({ status }) => {
  switch (status) {
    case 'accepted':
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#2457D6]">
          <CheckCircle2 className="w-3.5 h-3.5" /> Accepted
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#15803D]">
          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#DC2626]">
          <XCircle className="w-3.5 h-3.5" /> Rejected
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#727780]">
          <XCircle className="w-3.5 h-3.5" /> Cancelled
        </span>
      );
    case 'follow_up_required':
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#6D28D9]">
          <CalendarClock className="w-3.5 h-3.5" /> Follow-up Required
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#D97706]">
          <Clock className="w-3.5 h-3.5" /> Pending
        </span>
      );
  }
};

export const PaymentStatusText: React.FC<{
  status?: string | null;
  fee?: number | null;
  isSimulated?: boolean;
}> = ({ status, fee, isSimulated }) => {
  const safeFee = normalizeConsultationFee(fee);
  const norm = String(status || (safeFee === 0 ? 'NOT_REQUIRED' : 'PENDING')).toUpperCase();

  if (safeFee === 0 || norm === 'FREE') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#15803D]">
        <CheckCircle2 className="w-3.5 h-3.5" /> Free (₹0)
      </span>
    );
  }
  if (norm === 'NOT_REQUIRED') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#727780]">
        No Payment Collected
      </span>
    );
  }
  if (norm === 'PAID') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#15803D]">
        <CheckCircle2 className="w-3.5 h-3.5" /> Paid ₹{safeFee}
        {isSimulated ? ' · Simulated' : ''}
      </span>
    );
  }
  if (norm === 'FAILED') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#DC2626]">
        <XCircle className="w-3.5 h-3.5" /> Payment Failed · ₹{safeFee}
      </span>
    );
  }
  if (norm === 'REFUNDED') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#727780]">
        <CreditCard className="w-3.5 h-3.5" /> Refunded
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#D97706]">
      <CreditCard className="w-3.5 h-3.5" /> Payment Pending · ₹{safeFee}
    </span>
  );
};

export const PriorityText: React.FC<{ priority: string }> = ({ priority }) => {
  switch (priority) {
    case 'emergency':
      return (
        <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#DC2626]">
          <ShieldAlert className="w-3.5 h-3.5" /> Emergency Flag
        </span>
      );
    case 'high':
      return (
        <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#EA580C]">
          <AlertTriangle className="w-3.5 h-3.5" /> High Priority
        </span>
      );
    case 'moderate':
      return <span className="text-[12px] font-semibold text-[#D97706]">Moderate Priority</span>;
    case 'routine':
      return <span className="text-[12px] font-semibold text-[#15803D]">Routine</span>;
    default:
      return <span className="text-[12px] font-medium text-[#727780]">Unclassified · Review</span>;
  }
};
