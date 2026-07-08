import React, { useState, useEffect, useRef } from 'react';
import { db } from '../lib/firebase';
import { collection, onSnapshot, addDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2, Loader2, Trash2, Download } from 'lucide-react';
import { Pelatihan, JenisPeserta, OperationType } from '../types';
import { readExcel, exportToExcel } from '../lib/excel';
import { normalizeText } from '../lib/fuzzy';
import { handleFirestoreError } from '../lib/errorHandler';
import { cn } from '../lib/utils';

interface DataUploaderProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  showHeader?: boolean;
}

export default function DataUploader({ onSuccess, onCancel, showHeader = true }: DataUploaderProps) {
  const [trainings, setTrainings] = useState<Pelatihan[]>([]);
  const [types, setTypes] = useState<JenisPeserta[]>([]);
  const [selectedTrainingId, setSelectedTrainingId] = useState<string>('');
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [fileData, setFileData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsubT = onSnapshot(collection(db, 'pelatihan'), (s) => {
      const data = s.docs.map(d => ({ id: d.id, ...d.data() } as Pelatihan));
      setTrainings(data);
      if (data.length > 0 && !selectedTrainingId) setSelectedTrainingId(data[0].id);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'pelatihan');
    });
    const unsubY = onSnapshot(collection(db, 'jenis_peserta'), (s) => {
      const data = s.docs.map(d => ({ id: d.id, ...d.data() } as JenisPeserta));
      setTypes(data);
      if (data.length > 0 && !selectedTypeId) setSelectedTypeId(data[0].id);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'jenis_peserta');
    });
    return () => { unsubT(); unsubY(); };
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!selectedTrainingId || !selectedTypeId) {
      setError('Silakan pilih Pelatihan dan Jenis Peserta terlebih dahulu.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const data = await readExcel(file);
      if (data.length === 0) throw new Error('File Excel kosong atau format tidak valid.');
      setFileData(data);
    } catch (err: any) {
      setError(err.message || 'Gagal membaca file Excel.');
    } finally {
      setIsLoading(false);
    }
  };

  const clearFile = () => {
    setFileData([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setError(null);
    setSuccess(null);
  };

  const downloadTemplate = () => {
    const templateData = [
      {
        nama: 'Contoh Nama Peserta',
        alamat: 'Alamat Lengkap Contoh',
        tahun: 2024
      }
    ];
    exportToExcel(templateData, 'template_upload_peserta');
  };

  const handleUpload = async () => {
    if (fileData.length === 0 || !selectedTrainingId || !selectedTypeId) return;
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    setProgress(0);

    const total = fileData.length;
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < fileData.length; i++) {
      const row = fileData[i];
      try {
        const nama = row.nama || row.Nama || '';
        const alamat = row.alamat || row.Alamat || '';
        const tahun = parseInt(row.tahun || row.Tahun || '0');

        if (!nama || !alamat || !tahun) {
          console.warn('Row validation failed', row);
          failCount++;
          continue;
        }

        await addDoc(collection(db, 'peserta'), {
          nama,
          alamat,
          tahun,
          pelatihan_id: selectedTrainingId,
          jenis_peserta_id: selectedTypeId,
          normalized_nama: normalizeText(nama),
          normalized_alamat: normalizeText(alamat)
        });
        successCount++;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'peserta');
      }
      setProgress(Math.round(((i + 1) / total) * 100));
    }

    setIsLoading(false);
    setSuccess(`Berhasil mengunggah ${successCount} data ke database.`);
    setFileData([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (onSuccess) setTimeout(onSuccess, 1500);
  };

  return (
    <div className="space-y-6">
      {showHeader && (
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[#0f172a]">Upload Data Peserta</h2>
            <p className="text-[#64748b] text-sm italic tracking-tight">Impor histori peserta dari berkas eksternal.</p>
          </div>
          <div className="flex gap-2">
            <button 
              onClick={downloadTemplate}
              className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold py-2 px-4 rounded-lg transition-all text-xs flex items-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              Download Template
            </button>
            {onCancel && (
              <button 
                onClick={onCancel}
                className="bg-white hover:bg-slate-50 text-rose-600 border border-rose-200 font-bold py-2 px-4 rounded-lg transition-all text-xs flex items-center gap-2 shadow-sm"
              >
                Tutup
              </button>
            )}
          </div>
        </header>
      )}

      <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-2 border-b border-slate-50 mb-4">
          <p className="text-sm font-medium text-slate-700">Pilih berkas Excel (.xlsx/xls) untuk diunggah</p>
          {!showHeader && (
            <button 
              onClick={downloadTemplate}
              className="text-blue-600 hover:text-blue-700 font-bold text-xs flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download Template Excel
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider">Target Pelatihan</label>
            <select
              value={selectedTrainingId}
              onChange={(e) => setSelectedTrainingId(e.target.value)}
              className="w-full bg-slate-50 border border-[#e2e8f0] rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 transition-all font-medium"
            >
              <option value="">Pilih Pelatihan...</option>
              {trainings.map(t => (
                <option key={t.id} value={t.id}>{t.nama_pelatihan}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider">Jenis Peserta</label>
            <select
              value={selectedTypeId}
              onChange={(e) => setSelectedTypeId(e.target.value)}
              className="w-full bg-slate-50 border border-[#e2e8f0] rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 transition-all font-medium"
            >
              <option value="">Pilih Jenis...</option>
              {types.map(t => (
                <option key={t.id} value={t.id}>{t.nama_jenis}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="bg-slate-50 p-8 rounded-xl border border-dashed border-[#cbd5e1] flex flex-col items-center justify-center gap-4 text-center">
          <div className="p-4 bg-white rounded-lg shadow-sm">
            <Upload className="w-8 h-8 text-[#0f172a]" />
          </div>
          <div>
            <p className="font-bold text-[#0f172a]">Pilih file Excel (.xlsx, .xls)</p>
            <p className="text-[11px] text-[#64748b] uppercase tracking-wider font-semibold">Kolom wajib: nama, alamat, tahun</p>
          </div>
          <input
            type="file"
            accept=".xlsx, .xls"
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
            id="excel-upload"
            disabled={!selectedTrainingId || !selectedTypeId}
          />
          <label
            htmlFor="excel-upload"
            className={cn(
              "cursor-pointer font-bold py-2.5 px-10 rounded-lg transition-all text-sm shadow-md",
              (!selectedTrainingId || !selectedTypeId)
                ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                : "bg-[#0f172a] hover:bg-slate-800 text-white"
            )}
          >
            Select Workbook
          </label>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl flex items-center gap-3 text-rose-600">
          <AlertCircle className="w-5 h-5" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {success && (
        <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-xl flex items-center gap-3 text-emerald-600">
          <CheckCircle2 className="w-5 h-5" />
          <p className="text-sm font-medium">{success}</p>
        </div>
      )}

      {fileData.length > 0 && !isLoading && (
        <div className="bg-white rounded-xl border border-[#e2e8f0] overflow-hidden shadow-sm animate-in fade-in slide-in-from-bottom-4">
          <div className="p-4 border-b border-[#f1f5f9] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              <span className="font-bold text-[#0f172a] text-sm">{fileData.length} Baris Terdeteksi</span>
            </div>
            <div className="flex gap-2">
              <button onClick={clearFile} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all">
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={handleUpload}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-6 rounded-lg transition-all text-sm shadow-sm"
              >
                Konfirmasi Impor
              </button>
            </div>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-[11px] font-sans">
              <thead className="sticky top-0 bg-[#f1f5f9] border-b border-[#e2e8f0] z-10">
                <tr>
                  {Object.keys(fileData[0]).map(key => (
                    <th key={key} className="px-4 py-2 font-bold text-[#475569] uppercase tracking-wider">{key}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {fileData.slice(0, 50).map((row, i) => (
                  <tr key={i}>
                    {Object.values(row).map((val: any, j) => (
                      <td key={j} className="px-4 py-2 text-slate-600 truncate max-w-[200px]">{val?.toString() || '-'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {fileData.length > 50 && (
              <div className="p-4 text-center text-slate-400 text-xs italic">Menampilkan 50 baris pertama...</div>
            )}
          </div>
        </div>
      )}

      {isLoading && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="flex flex-col items-center gap-4 text-center">
            <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
            <div>
              <p className="text-xl font-bold text-slate-900">Sedang Mengunggah...</p>
              <p className="text-slate-500">{progress}% Selesai</p>
            </div>
            <div className="w-64 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }}></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
