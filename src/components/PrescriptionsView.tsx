import React, { useEffect, useState } from 'react';
import { Pill, Download } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { downloadPrescriptionPdf } from '../lib/pdf';
import { useApp } from '../context/AppContext';

export const PrescriptionsView: React.FC<{ patientId?: string }> = ({ patientId }) => {
  const { notify, t } = useApp();
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const qs = patientId ? `?patientId=${encodeURIComponent(patientId)}` : '';
    apiFetch(`/api/prescriptions${qs}`)
      .then((res) => setList(res.prescriptions || []))
      .catch((err) => notify(err?.message || 'Unable to load prescriptions.', 'error'))
      .finally(() => setLoading(false));
  }, [patientId]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">Doctor Prescriptions</h1>
        <p className="text-[14px] text-[#727780]">Approved Aarogya digital prescriptions issued by licensed doctors.</p>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center text-[14px] text-[#727780]">Loading prescriptions...</div>
      ) : list.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center space-y-2">
          <Pill className="w-6 h-6 text-[#9AA0A6] mx-auto" />
          <p className="text-[15px] font-semibold text-[#101114]">No prescriptions issued yet</p>
          <p className="text-[13px] text-[#727780]">Approved prescriptions from completed consultations will appear here with PDF download.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {list.map((rx) => (
            <div key={rx.id} className="bg-white border border-[#E5E7EB] rounded-xl p-5 md:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
                <div className="space-y-1">
                  <p className="text-[12px] font-mono text-[#2457D6] font-semibold tabular-nums">
                    {rx.prescriptionCode} · {rx.status === 'approved' ? 'Doctor Approved (Aarogya)' : 'Draft'}
                  </p>
                  <h3 className="text-[17px] font-bold text-[#101114]">
                    {rx.doctorName} <span className="font-normal text-[#727780]">· {rx.doctorSpecialization}</span>
                  </h3>
                  <p className="text-[13px] text-[#727780]">
                    Patient: {rx.patientName} ({rx.patientCode}) · {new Date(rx.issuedAt || rx.createdAt).toLocaleDateString('en-IN')}
                  </p>
                </div>
                <button
                  onClick={() => downloadPrescriptionPdf(rx)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-medium hover:bg-[#2457D6] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> {t.common.downloadPdf}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="text-[#727780] border-b border-[#E5E7EB]">
                      <th className="py-2 pr-3 font-medium">Medicine</th>
                      <th className="py-2 pr-3 font-medium">Dosage</th>
                      <th className="py-2 pr-3 font-medium">Frequency</th>
                      <th className="py-2 pr-3 font-medium">Duration</th>
                      <th className="py-2 font-medium">Instructions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F2F4]">
                    {(rx.medications || []).map((m: any) => (
                      <tr key={m.id || m.name}>
                        <td className="py-2.5 pr-3 font-semibold text-[#101114]">{m.name}</td>
                        <td className="py-2.5 pr-3">{m.dosage}</td>
                        <td className="py-2.5 pr-3">{m.frequency}</td>
                        <td className="py-2.5 pr-3">{m.duration}</td>
                        <td className="py-2.5 text-[#727780]">{m.timing}{m.instructions ? ` · ${m.instructions}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(rx.suggestions || rx.followUpDate) && (
                <div className="bg-[#F6F7F9] rounded-lg p-4 text-[13px] space-y-1.5">
                  {rx.suggestions && (
                    <p><strong className="text-[#101114]">Suggestions:</strong> <span className="text-[#4B5563]">{rx.suggestions}</span></p>
                  )}
                  {rx.lifestyle && (
                    <p><strong className="text-[#101114]">Lifestyle:</strong> <span className="text-[#4B5563]">{rx.lifestyle}</span></p>
                  )}
                  {rx.followUpDate && (
                    <p className="font-semibold text-[#6D28D9]">Follow-up recommended on {rx.followUpDate}</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
