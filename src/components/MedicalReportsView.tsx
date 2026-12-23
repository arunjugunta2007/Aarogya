import React, { useEffect, useState } from 'react';
import { FileText, Upload, Download, Search, Loader2 } from 'lucide-react';
import { apiFetch, getActiveAuthToken } from '../lib/api';
import { downloadReportFromFirestore } from '../lib/firestoreApi';
import { useApp } from '../context/AppContext';

const CATEGORIES = [
  'Blood Test',
  'ECG',
  'X-Ray',
  'MRI',
  'CT Scan',
  'Laboratory Report',
  'Previous Prescription',
  'Other Documents',
];

interface MedicalReportsViewProps {
  patientId?: string;
  canUpload?: boolean;
}

export const MedicalReportsView: React.FC<MedicalReportsViewProps> = ({
  patientId,
  canUpload = true,
}) => {
  const { notify } = useApp();
  const [reports, setReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [category, setCategory] = useState('Blood Test');
  const [source, setSource] = useState<'uploaded' | 'external_prescription'>('uploaded');
  const [uploading, setUploading] = useState(false);

  const load = async () => {
    try {
      const qs = patientId ? `?patientId=${encodeURIComponent(patientId)}` : '';
      const res = await apiFetch(`/api/reports${qs}`);
      setReports(res.reports || []);
    } catch (err: any) {
      notify(err?.message || 'Unable to load reports.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [patientId]);

  const handleUpload = async (file: File | undefined) => {
    if (!file || !patientId) return;
    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/reports/upload', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          name: file.name,
          category,
          mimeType: file.type,
          dataBase64,
          source: category === 'Previous Prescription' ? 'external_prescription' : source,
        }),
      });
      setReports((prev) => [res.report, ...prev]);
      notify('Medical report saved securely.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (report: any) => {
    try {
      let blob: Blob;
      if (typeof report.storageKey === 'string' && report.storageKey.startsWith('fs:')) {
        blob = await downloadReportFromFirestore(report.id, report.mimeType);
      } else {
        const token = await getActiveAuthToken();
        const res = await fetch(`/api/reports/${report.id}/download`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include',
        });
        if (!res.ok) throw new Error('Download denied or file missing.');
        blob = await res.blob();
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = report.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      notify(err?.message || 'Download failed.', 'error');
    }
  };

  const filtered = reports.filter((r) => {
    const matchesQ = !query || r.name.toLowerCase().includes(query.toLowerCase()) || r.reportCode.toLowerCase().includes(query.toLowerCase());
    const matchesCat = catFilter === 'All' || r.category === catFilter;
    return matchesQ && matchesCat;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">Medical Reports</h1>
        <p className="text-[14px] text-[#727780]">Securely stored diagnostic reports, scans, and outside prescriptions.</p>
      </div>

      {canUpload && patientId && (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[12px] font-medium text-[#727780] mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setSource(e.target.value === 'Previous Prescription' ? 'external_prescription' : 'uploaded');
              }}
              className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#2457D6] cursor-pointer">
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {uploading ? 'Uploading...' : 'Upload Report (PDF/JPG/PNG)'}
            <input
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleUpload(e.target.files?.[0])}
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by file name or report ID..."
            className="w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-4 py-2 text-[14px]"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[14px]"
        >
          <option value="All">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center text-[14px] text-[#727780]">Loading reports...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center space-y-2">
          <FileText className="w-6 h-6 text-[#9AA0A6] mx-auto" />
          <p className="text-[15px] font-semibold text-[#101114]">No medical reports yet</p>
          <p className="text-[13px] text-[#727780]">Upload blood tests, scans, or previous prescriptions to keep them ready for doctors.</p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
          {filtered.map((rep) => (
            <div key={rep.id} className="p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[14px] font-semibold text-[#101114] truncate">{rep.name}</p>
                <p className="text-[12px] text-[#727780] tabular-nums">
                  {rep.reportCode} · {rep.category} · {rep.patientCode} ·{' '}
                  {rep.source === 'external_prescription' ? 'External Prescription' : 'Uploaded Report'} ·{' '}
                  {new Date(rep.createdAt).toLocaleDateString('en-IN')}
                </p>
              </div>
              <button
                onClick={() => handleDownload(rep)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
