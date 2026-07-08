import React, { useEffect, useState } from 'react';
import { auth, signIn, logOut } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { LayoutDashboard, Users, GraduationCap, ClipboardCheck, LogOut, LogIn, Database } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import TrainingManager from './components/TrainingManager';
import ParticipantTypeManager from './components/ParticipantTypeManager';
import DataUploader from './components/DataUploader';
import DuplicateChecker from './components/DuplicateChecker';
import ParticipantList from './components/ParticipantList';
import BackupRestore from './components/BackupRestore';

type Tab = 'dashboard' | 'participants' | 'training' | 'type' | 'check' | 'backup';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-600 font-medium">Memuat aplikasi...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 px-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center"
        >
          <div className="w-20 h-20 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <GraduationCap className="w-10 h-10 text-blue-600" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mb-2">Deteksi Duplikasi Peserta</h1>
          <p className="text-slate-600 mb-8">Silakan masuk menggunakan akun Google Anda untuk mengakses sistem.</p>
          <button
            onClick={signIn}
            className="w-full flex items-center justify-center gap-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-6 rounded-xl transition-all shadow-lg shadow-blue-200"
          >
            <LogIn className="w-5 h-5" />
            Masuk dengan Google
          </button>
        </motion.div>
      </div>
    );
  }

  const tabs: { id: Tab; label: string; icon: any }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'participants', label: 'Data Peserta', icon: Users },
    { id: 'training', label: 'Pelatihan', icon: GraduationCap },
    { id: 'type', label: 'Jenis Peserta', icon: Users },
    { id: 'check', label: 'Analisa Data', icon: ClipboardCheck },
    { id: 'backup', label: 'Ekspor / Impor', icon: Database },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-[#0f172a] flex flex-col shrink-0 text-[#f1f5f9]">
        <div className="p-8 mb-8">
          <h1 className="text-xl font-extrabold tracking-tighter text-white">DUP-DETECTOR</h1>
        </div>
        
        <nav className="flex-1 px-4 flex flex-col gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-3 px-4 py-3 rounded-lg transition-all font-medium text-sm text-left",
                activeTab === tab.id 
                  ? "bg-[#334155] text-white shadow-sm" 
                  : "text-slate-400 hover:bg-[#1e293b] hover:text-slate-200"
              )}
            >
              <tab.icon className={cn("w-5 h-5", activeTab === tab.id ? "text-white" : "text-slate-500")} />
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="p-6 border-t border-[#334155] mt-auto">
          <div className="mb-6">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3">Aturan Pengecekan</div>
            <ul className="text-[12px] text-slate-400 space-y-1">
              <li>• Pelatihan Sama (3 Thn)</li>
              <li>• Nama (70%) / Alamat (30%)</li>
            </ul>
          </div>
          <div className="flex items-center gap-3 mb-4">
            <img src={user.photoURL || ''} alt="User" className="w-8 h-8 rounded-full border border-slate-700" />
            <div className="overflow-hidden">
              <p className="text-xs font-semibold text-white truncate">{user.displayName}</p>
              <p className="text-[10px] text-slate-500 truncate">{user.email}</p>
            </div>
          </div>
          <button
            onClick={logOut}
            className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium py-2 px-4 rounded-lg transition-all text-xs"
          >
            <LogOut className="w-3 h-3" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 md:p-10 overflow-y-auto max-h-screen">
        <div className="max-w-6xl mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2 }}
            >
              {activeTab === 'dashboard' && <Dashboard user={user} />}
              {activeTab === 'participants' && <ParticipantList />}
              {activeTab === 'training' && <TrainingManager />}
              {activeTab === 'type' && <ParticipantTypeManager />}
              {activeTab === 'check' && <DuplicateChecker />}
              {activeTab === 'backup' && <BackupRestore />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function Dashboard({ user }: { user: User }) {
  const steps = [
    {
      icon: <Users className="w-5 h-5" />,
      title: "Input Riwayat Peserta",
      desc: "Gunakan tombol 'Tambah Data' di menu Data Peserta untuk mengunggah riwayat.",
      color: "blue"
    },
    {
      icon: <Users className="w-5 h-5" />,
      title: "Validasi Wilayah",
      desc: "Sistem memvalidasi alamat (5 Kecamatan & 57 Kelurahan) Kota Malang.",
      color: "rose"
    },
    {
      icon: <GraduationCap className="w-5 h-5" />,
      title: "Fuzzy Matching",
      desc: "Komparasi Nama (70%) & Alamat (30%) dengan data histori 3 tahun terakhir.",
      color: "indigo"
    },
    {
      icon: <LayoutDashboard className="w-5 h-5" />,
      title: "Analisis & Export",
      desc: "Hasil dikategorikan (Duplikat, Peserta Lama, Verifikasi, dll) dan dapat diunduh (Excel/PDF).",
      color: "emerald"
    }
  ];

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      <header>
        <h2 className="text-3xl font-bold text-[#0f172a]">Selamat Datang, {user.displayName?.split(' ')[0]}!</h2>
        <p className="text-[#64748b] mt-1 text-sm">Gunakan menu di samping untuk mengelola data pelatihan dan mendeteksi duplikasi.</p>
      </header>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm hover:shadow-md transition-shadow">
          <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center mb-4">
            <Users className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-[#0f172a] mb-1">Master Data</h3>
          <p className="text-xs text-[#64748b] leading-relaxed">Kelola daftar Pelatihan dan Jenis Peserta secara terpusat.</p>
        </div>
        <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm hover:shadow-md transition-shadow">
          <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center mb-4">
            <LogOut className="w-5 h-5 rotate-180" />
          </div>
          <h3 className="font-bold text-[#0f172a] mb-1">Upload Riwayat</h3>
          <p className="text-xs text-[#64748b] leading-relaxed">Simpan data peserta lama untuk menjadi basis deteksi duplikasi.</p>
        </div>
        <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm hover:shadow-md transition-shadow">
          <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-lg flex items-center justify-center mb-4">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-[#0f172a] mb-1">Cek Relevansi</h3>
          <p className="text-xs text-[#64748b] leading-relaxed">Gunakan algoritma fuzzy untuk verifikasi keabsahan usulan baru.</p>
        </div>
      </div>

      {/* Workflow Section */}
      <section className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-8">
          <div className="w-1.5 h-6 bg-blue-600 rounded-full"></div>
          <h3 className="text-lg font-bold text-slate-900">Alur Proses Pengecekan</h3>
        </div>

        <div className="relative">
          {/* Connector Line (Desktop) */}
          <div className="hidden md:block absolute top-[26px] left-[40px] right-[40px] h-0.5 bg-slate-100 -z-0"></div>
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 relative z-10">
            {steps.map((step, idx) => (
              <div key={idx} className="flex flex-col items-center md:items-start text-center md:text-left group">
                <div className={cn(
                  "w-14 h-14 rounded-2xl flex items-center justify-center mb-4 transition-all shadow-sm ring-4 ring-white",
                  step.color === 'blue' ? 'bg-blue-600 text-white shadow-blue-100' :
                  step.color === 'rose' ? 'bg-rose-600 text-white shadow-rose-100' :
                  step.color === 'indigo' ? 'bg-indigo-600 text-white shadow-indigo-100' :
                  'bg-emerald-600 text-white shadow-emerald-100'
                )}>
                  {step.icon}
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[10px] font-bold text-slate-400 font-mono tracking-tighter">0{idx + 1}.</span>
                  <h4 className="font-bold text-slate-900 text-sm group-hover:text-blue-600 transition-colors">{step.title}</h4>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
