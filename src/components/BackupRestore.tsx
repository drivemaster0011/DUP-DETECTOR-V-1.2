import React, { useState, useEffect, useRef } from 'react';
import { db } from '../lib/firebase';
import { collection, getDocs, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { Database, Download, Upload, AlertTriangle, CheckCircle2, RefreshCw, HelpCircle, ArrowRight, Loader2 } from 'lucide-react';
import { Pelatihan, JenisPeserta, Peserta, OperationType } from '../types';
import { handleFirestoreError } from '../lib/errorHandler';

interface BackupData {
  version: string;
  exportedAt: string;
  pelatihan: Pelatihan[];
  jenis_peserta: JenisPeserta[];
  peserta: Peserta[];
}

export default function BackupRestore() {
  // Counts in current Firestore
  const [dbStats, setDbStats] = useState({
    pelatihan: 0,
    jenis_peserta: 0,
    peserta: 0,
    loading: true
  });

  // Action states
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'clean'>('merge');
  
  // File import state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<BackupData | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  
  // Progress tracking
  const [importStep, setImportStep] = useState<string>('');
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0 });
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load current stats
  const fetchStats = async () => {
    setDbStats(prev => ({ ...prev, loading: true }));
    try {
      const [pelatihanSnap, jenisSnap, pesertaSnap] = await Promise.all([
        getDocs(collection(db, 'pelatihan')),
        getDocs(collection(db, 'jenis_peserta')),
        getDocs(collection(db, 'peserta'))
      ]);

      setDbStats({
        pelatihan: pelatihanSnap.size,
        jenis_peserta: jenisSnap.size,
        peserta: pesertaSnap.size,
        loading: false
      });
    } catch (err) {
      console.error("Gagal memuat statistik database:", err);
      setDbStats(prev => ({ ...prev, loading: false }));
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  // Handle Export
  const handleExport = async () => {
    setExporting(true);
    setErrorMessage(null);
    try {
      // 1. Fetch all data in parallel
      const [pelatihanSnap, jenisSnap, pesertaSnap] = await Promise.all([
        getDocs(collection(db, 'pelatihan')),
        getDocs(collection(db, 'jenis_peserta')),
        getDocs(collection(db, 'peserta'))
      ]);

      const pelatihanList = pelatihanSnap.docs.map(d => ({ id: d.id, ...d.data() } as Pelatihan));
      const jenisList = jenisSnap.docs.map(d => ({ id: d.id, ...d.data() } as JenisPeserta));
      const pesertaList = pesertaSnap.docs.map(d => ({ id: d.id, ...d.data() } as Peserta));

      // 2. Format backup payload
      const backupPayload: BackupData = {
        version: '1.0',
        exportedAt: new Date().toISOString(),
        pelatihan: pelatihanList,
        jenis_peserta: jenisList,
        peserta: pesertaList
      };

      // 3. Create blob and trigger download
      const jsonString = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = url;
      
      // Filename format: backup_dup_detector_YYYY_MM_DD.json
      const dateStr = new Date().toISOString().split('T')[0].replace(/-/g, '_');
      link.download = `backup_dup_detector_${dateStr}.json`;
      
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

    } catch (err) {
      setErrorMessage("Gagal melakukan ekspor data. Silakan coba kembali.");
      console.error(err);
    } finally {
      setExporting(false);
    }
  };

  // Handle File Input Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setValidationError(null);
    setParsedData(null);
    setSuccessMessage(null);
    setErrorMessage(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string) as BackupData;
        
        // Validation check
        if (!json || typeof json !== 'object') {
          throw new Error("Format file JSON tidak valid.");
        }
        
        if (!Array.isArray(json.pelatihan) || !Array.isArray(json.jenis_peserta) || !Array.isArray(json.peserta)) {
          throw new Error("Struktur cadangan tidak cocok. Harus mengandung data 'pelatihan', 'jenis_peserta', dan 'peserta'.");
        }

        setParsedData(json);
      } catch (err: any) {
        setValidationError(err.message || "Gagal membaca berkas JSON.");
      }
    };
    reader.readAsText(file);
  };

  // Run Import Database
  const handleImport = async () => {
    if (!parsedData) return;
    setImporting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      // MODE 2: Clean and Overwrite
      if (importMode === 'clean') {
        setImportStep('Menghapus data pelatihan lama...');
        const pelatihanSnap = await getDocs(collection(db, 'pelatihan'));
        setImportProgress({ current: 0, total: pelatihanSnap.size });
        let pCount = 0;
        for (const docItem of pelatihanSnap.docs) {
          await deleteDoc(doc(db, 'pelatihan', docItem.id));
          pCount++;
          setImportProgress({ current: pCount, total: pelatihanSnap.size });
        }

        setImportStep('Menghapus data jenis peserta lama...');
        const jenisSnap = await getDocs(collection(db, 'jenis_peserta'));
        setImportProgress({ current: 0, total: jenisSnap.size });
        let jCount = 0;
        for (const docItem of jenisSnap.docs) {
          await deleteDoc(doc(db, 'jenis_peserta', docItem.id));
          jCount++;
          setImportProgress({ current: jCount, total: jenisSnap.size });
        }

        setImportStep('Menghapus data peserta lama (ini memerlukan waktu beberapa saat)...');
        const pesertaSnap = await getDocs(collection(db, 'peserta'));
        setImportProgress({ current: 0, total: pesertaSnap.size });
        let peCount = 0;
        for (const docItem of pesertaSnap.docs) {
          await deleteDoc(doc(db, 'peserta', docItem.id));
          peCount++;
          // Batch UI updates
          if (peCount % 10 === 0 || peCount === pesertaSnap.size) {
            setImportProgress({ current: peCount, total: pesertaSnap.size });
          }
        }
      }

      // IMPORT NEW DATA
      // 1. Import Pelatihan
      setImportStep('Mengimpor data Pelatihan...');
      setImportProgress({ current: 0, total: parsedData.pelatihan.length });
      for (let i = 0; i < parsedData.pelatihan.length; i++) {
        const item = parsedData.pelatihan[i];
        if (item.id) {
          const { id, ...data } = item;
          await setDoc(doc(db, 'pelatihan', id), data);
        }
        setImportProgress({ current: i + 1, total: parsedData.pelatihan.length });
      }

      // 2. Import Jenis Peserta
      setImportStep('Mengimpor data Jenis Peserta...');
      setImportProgress({ current: 0, total: parsedData.jenis_peserta.length });
      for (let i = 0; i < parsedData.jenis_peserta.length; i++) {
        const item = parsedData.jenis_peserta[i];
        if (item.id) {
          const { id, ...data } = item;
          await setDoc(doc(db, 'jenis_peserta', id), data);
        }
        setImportProgress({ current: i + 1, total: parsedData.jenis_peserta.length });
      }

      // 3. Import Peserta
      setImportStep('Mengimpor data Peserta...');
      setImportProgress({ current: 0, total: parsedData.peserta.length });
      for (let i = 0; i < parsedData.peserta.length; i++) {
        const item = parsedData.peserta[i];
        if (item.id) {
          const { id, ...data } = item;
          await setDoc(doc(db, 'peserta', id), data);
        }
        if ((i + 1) % 10 === 0 || (i + 1) === parsedData.peserta.length) {
          setImportProgress({ current: i + 1, total: parsedData.peserta.length });
        }
      }

      setSuccessMessage(`Berhasil memulihkan ${parsedData.pelatihan.length} Pelatihan, ${parsedData.jenis_peserta.length} Jenis Peserta, dan ${parsedData.peserta.length} Peserta.`);
      setSelectedFile(null);
      setParsedData(null);
      fetchStats();
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || "Gagal mengimpor data cadangan. Pastikan koneksi internet stabil.");
    } finally {
      setImporting(false);
      setImportStep('');
    }
  };

  const cancelSelection = () => {
    setSelectedFile(null);
    setParsedData(null);
    setValidationError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <div>
        <h2 className="text-2xl font-bold text-[#0f172a]">Ekspor & Impor Data Cadangan (Backup / Restore)</h2>
        <p className="text-[#64748b] text-sm italic">
          Ekspor semua data ke dalam satu berkas terpadu untuk dicadangkan atau dipindahkan ke perangkat laptop lainnya.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* EXPORT DATA CARD */}
        <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Ekspor Data Aplikasi (Backup)</h3>
                <p className="text-xs text-slate-500">Unduh data sistem saat ini ke dalam satu file berkas JSON.</p>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-lg border border-slate-100 space-y-3">
              <div className="text-[11px] font-bold text-[#475569] uppercase tracking-wider">Statistik Database Saat Ini</div>
              {dbStats.loading ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menghitung jumlah data...</span>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-white p-2.5 rounded border border-slate-200/60 text-center">
                    <div className="text-xs text-slate-500 font-medium">Pelatihan</div>
                    <div className="text-lg font-extrabold text-slate-800">{dbStats.pelatihan}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded border border-slate-200/60 text-center">
                    <div className="text-xs text-slate-500 font-medium">Jenis</div>
                    <div className="text-lg font-extrabold text-slate-800">{dbStats.jenis_peserta}</div>
                  </div>
                  <div className="bg-white p-2.5 rounded border border-slate-200/60 text-center">
                    <div className="text-xs text-slate-500 font-medium">Peserta</div>
                    <div className="text-lg font-extrabold text-slate-800">{dbStats.peserta}</div>
                  </div>
                </div>
              )}
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Berkas hasil ekspor akan menyimpan seluruh entri master pelatihan, jenis peserta, dan daftar seluruh peserta termasuk struktur relasinya. File ini aman disimpan secara offline.
            </p>
          </div>

          <button
            onClick={handleExport}
            disabled={exporting || dbStats.loading}
            className="w-full flex items-center justify-center gap-2 bg-[#0f172a] hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold py-3 px-4 rounded-lg transition-all text-sm shadow-sm"
          >
            {exporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Mengekspor Data...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Unduh Berkas Cadangan (.json)
              </>
            )}
          </button>
        </div>

        {/* IMPORT DATA CARD */}
        <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Impor Data Aplikasi (Restore)</h3>
                <p className="text-xs text-slate-500">Pulihkan sistem dari berkas cadangan JSON.</p>
              </div>
            </div>

            {/* Error & Success States */}
            {successMessage && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex gap-3 text-emerald-800 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                <div>
                  <p className="font-bold mb-1">Pemulihan Sukses!</p>
                  <p className="leading-relaxed">{successMessage}</p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex gap-3 text-rose-800 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <p className="font-bold mb-1">Gagal Impor</p>
                  <p className="leading-relaxed">{errorMessage}</p>
                </div>
              </div>
            )}

            {/* Step: Choose File */}
            {!parsedData ? (
              <div className="space-y-4">
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-200 hover:border-indigo-400 bg-slate-50/50 hover:bg-indigo-50/20 rounded-xl p-8 text-center cursor-pointer transition-all"
                >
                  <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
                  <span className="text-xs font-bold text-slate-600 block mb-1">Pilih File Cadangan JSON</span>
                  <span className="text-[10px] text-slate-400 block">Klik untuk menelusuri komputer Anda</span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>
                {validationError && (
                  <p className="text-xs text-rose-600 font-bold bg-rose-50 p-2.5 rounded border border-rose-100">{validationError}</p>
                )}
              </div>
            ) : (
              /* Step: Configure Import & Warnings */
              <div className="space-y-4">
                <div className="bg-indigo-50/50 p-4 rounded-lg border border-indigo-100/80 space-y-2 text-xs text-indigo-900">
                  <p className="font-bold flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-indigo-900 mb-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                    Validasi File Berhasil
                  </p>
                  <p className="font-medium text-slate-600">Terdeteksi dalam berkas cadangan:</p>
                  <ul className="list-disc list-inside space-y-1 text-slate-700 font-bold pl-1">
                    <li>{parsedData.pelatihan.length} Data Pelatihan</li>
                    <li>{parsedData.jenis_peserta.length} Data Jenis Peserta</li>
                    <li>{parsedData.peserta.length} Data Peserta</li>
                  </ul>
                  <p className="text-[10px] text-slate-500 pt-1 border-t border-indigo-200/50 mt-1">
                    Dibuat pada: {new Date(parsedData.exportedAt).toLocaleString('id-ID')}
                  </p>
                </div>

                {/* Import Strategy Selectors */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">Pilih Metode Impor</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        importMode === 'merge'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900 font-bold shadow-sm'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      <div className="text-xs font-bold mb-0.5">Gabungkan (Merge)</div>
                      <div className="text-[10px] text-slate-500 font-normal leading-tight">Ganti data dengan ID yang sama, biarkan data unik lama tetap ada.</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportMode('clean')}
                      className={`p-3 rounded-lg border text-left transition-all ${
                        importMode === 'clean'
                          ? 'border-rose-600 bg-rose-50 text-rose-900 font-bold shadow-sm'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      <div className="text-xs font-bold mb-0.5 text-rose-800">Bersihkan & Timpa</div>
                      <div className="text-[10px] text-slate-500 font-normal leading-tight">Menghapus SELURUH data lama terlebih dahulu sebelum mengimpor.</div>
                    </button>
                  </div>
                </div>

                {/* Confirm Warn */}
                <div className="p-3.5 bg-amber-50/60 rounded-lg border border-amber-200 text-xs text-amber-900 leading-relaxed flex gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <span className="font-bold">Peringatan: </span>
                    {importMode === 'clean' 
                      ? 'Seluruh data pelatihan, jenis peserta, dan peserta saat ini di sistem akan dihapus permanen sebelum proses pemulihan.'
                      : 'Data dengan ID yang sama di database akan langsung ditimpa oleh data dari berkas cadangan.'
                    } Tindakan ini tidak dapat dibatalkan.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action Footer Button */}
          {parsedData ? (
            <div className="flex gap-2 w-full">
              <button
                onClick={cancelSelection}
                disabled={importing}
                className="w-1/3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-bold py-3 px-4 rounded-lg transition-all text-sm"
              >
                Batal
              </button>
              <button
                onClick={handleImport}
                disabled={importing}
                className={`w-2/3 flex items-center justify-center gap-2 text-white font-bold py-3 px-4 rounded-lg transition-all text-sm shadow-sm ${
                  importMode === 'clean' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {importing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Memulihkan...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Mulai Impor Data
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="text-center text-[11px] text-slate-400">
              Pilih file cadangan berformat .json yang valid untuk melanjutkan.
            </div>
          )}
        </div>
      </div>

      {/* DETAILED IMPORT PROGRESS OVERLAY */}
      {importing && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full p-6 space-y-6">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto animate-bounce">
                <Database className="w-6 h-6" />
              </div>
              <h3 className="font-extrabold text-slate-900 text-lg">Mengimpor Berkas Cadangan</h3>
              <p className="text-xs text-slate-500">Tolong jangan tutup aplikasi atau segarkan halaman ini.</p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-slate-600 font-medium">
                <span className="truncate max-w-[280px]">{importStep}</span>
                {importProgress.total > 0 && (
                  <span>{importProgress.current} / {importProgress.total}</span>
                )}
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div 
                  className="bg-indigo-600 h-full transition-all duration-300 rounded-full"
                  style={{ 
                    width: `${importProgress.total > 0 ? (importProgress.current / importProgress.total) * 100 : 0}%` 
                  }}
                ></div>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-lg text-[11px] text-slate-500 text-center leading-relaxed">
              Algoritma memulihkan relasi id master dan peserta secara utuh untuk menjamin kualitas pengecekan duplikasi tetap bekerja sempurna.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
