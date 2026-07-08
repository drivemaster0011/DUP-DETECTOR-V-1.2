import React, { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, onSnapshot, query, orderBy, deleteDoc, doc, limit } from 'firebase/firestore';
import { Users, Search, Trash2, Calendar, MapPin, GraduationCap, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { Peserta, Pelatihan, JenisPeserta, OperationType } from '../types';
import { handleFirestoreError } from '../lib/errorHandler';
import { cn } from '../lib/utils';
import ConfirmModal from './ui/ConfirmModal';
import Modal from './ui/Modal';
import DataUploader from './DataUploader';

export default function ParticipantList() {
  const [participants, setParticipants] = useState<Peserta[]>([]);
  const [trainings, setTrainings] = useState<Pelatihan[]>([]);
  const [types, setTypes] = useState<JenisPeserta[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterYear, setFilterYear] = useState<string>('all');
  const [filterTypeId, setFilterTypeId] = useState<string>('all');
  const [filterTrainingId, setFilterTrainingId] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 100;
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: string | null }>({ isOpen: false, id: null });
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  useEffect(() => {
    // Fetch Master Data for joins
    const unsubT = onSnapshot(collection(db, 'pelatihan'), (s) => {
      setTrainings(s.docs.map(d => ({ id: d.id, ...d.data() } as Pelatihan)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'pelatihan');
    });
    const unsubY = onSnapshot(collection(db, 'jenis_peserta'), (s) => {
      setTypes(s.docs.map(d => ({ id: d.id, ...d.data() } as JenisPeserta)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'jenis_peserta');
    });

    const q = query(collection(db, 'peserta'), orderBy('tahun', 'desc'));
    const unsubP = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Peserta));
      setParticipants(data);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'peserta');
    });

    return () => { unsubT(); unsubY(); unsubP(); };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterYear, filterTypeId, filterTrainingId]);

  const handleDelete = async () => {
    if (!deleteConfirm.id) return;
    try {
      await deleteDoc(doc(db, 'peserta', deleteConfirm.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `peserta/${deleteConfirm.id}`);
    }
  };

  const years = Array.from(new Set(participants.map(p => p.tahun))).sort((a, b) => Number(b) - Number(a));

  const filteredData = participants.filter(p => {
    const matchesSearch = p.nama.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         p.alamat.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesYear = filterYear === 'all' || p.tahun.toString() === filterYear;
    const matchesType = filterTypeId === 'all' || p.jenis_peserta_id === filterTypeId;
    const matchesTraining = filterTrainingId === 'all' || p.pelatihan_id === filterTrainingId;
    
    return matchesSearch && matchesYear && matchesType && matchesTraining;
  });

  const totalPages = Math.ceil(filteredData.length / pageSize);
  const paginatedData = filteredData.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[#0f172a]">Daftar Data Peserta</h2>
        <p className="text-[#64748b] text-sm italic">Menampilkan data peserta yang tersimpan di sistem.</p>
      </div>

      <header className="flex flex-col md:flex-row md:items-center justify-end gap-4">
        <div className="flex flex-col md:flex-row items-center gap-3 w-full md:w-auto">
          <div className="flex items-center gap-2 w-full md:w-auto">
            <select
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="bg-white border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 shadow-sm transition-all font-bold text-slate-600 appearance-none cursor-pointer min-w-[100px]"
            >
              <option value="all">Semua Tahun</option>
              {years.map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              value={filterTypeId}
              onChange={(e) => setFilterTypeId(e.target.value)}
              className="bg-white border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 shadow-sm transition-all font-bold text-slate-600 appearance-none cursor-pointer min-w-[150px]"
            >
              <option value="all">Semua Jenis</option>
              {types.map(t => (
                <option key={t.id} value={t.id}>{t.nama_jenis}</option>
              ))}
            </select>
            <select
              value={filterTrainingId}
              onChange={(e) => setFilterTrainingId(e.target.value)}
              className="bg-white border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 shadow-sm transition-all font-bold text-slate-600 appearance-none cursor-pointer min-w-[150px]"
            >
              <option value="all">Semua Pelatihan</option>
              {trainings.map(t => (
                <option key={t.id} value={t.id}>{t.nama_pelatihan}</option>
              ))}
            </select>
          </div>
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cari nama/alamat..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-[#e2e8f0] rounded-lg pl-10 pr-4 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 shadow-sm transition-all"
            />
          </div>
          <button
            onClick={() => setIsUploadModalOpen(true)}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-lg transition-all text-sm shadow-md w-full md:w-auto shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Data
          </button>
        </div>
      </header>

      <div className="bg-white rounded-xl border border-[#e2e8f0] overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left font-sans text-[13px]">
            <thead>
              <tr className="bg-[#f1f5f9] border-b border-[#e2e8f0]">
                <th className="px-6 py-3 font-bold text-[#475569] uppercase tracking-wider">Identitas Peserta</th>
                <th className="px-6 py-3 font-bold text-[#475569] uppercase tracking-wider">Pelatihan & Sumber</th>
                <th className="px-6 py-3 font-bold text-[#475569] uppercase tracking-wider">Tahun</th>
                <th className="px-6 py-3 font-bold text-[#475569] uppercase tracking-wider text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-slate-400">Sedang memuat data...</td>
                </tr>
              ) : filteredData.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-slate-400">Tidak ada data ditemukan.</td>
                </tr>
              ) : (
                paginatedData.map((p) => {
                  const training = trainings.find(t => t.id === p.pelatihan_id);
                  const type = types.find(t => t.id === p.jenis_peserta_id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors group">
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#0f172a]">{p.nama}</span>
                          <span className="text-[11px] text-[#64748b] flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3 h-3" /> {p.alamat}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium text-[#475569] flex items-center gap-1.5">
                            <GraduationCap className="w-3.5 h-3.5 text-blue-500" />
                            {training?.nama_pelatihan || 'N/A'}
                          </span>
                          <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded w-fit font-bold uppercase tracking-wider">
                            {type?.nama_jenis || 'N/A'}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="flex items-center gap-1 font-mono font-bold text-slate-500">
                          <Calendar className="w-3.5 h-3.5" />
                          {p.tahun}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          onClick={() => p.id && setDeleteConfirm({ isOpen: true, id: p.id })}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="p-4 bg-slate-50 border-t border-[#e2e8f0] flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-[11px] text-[#64748b] font-medium order-2 md:order-1">
            Menampilkan <span className="text-slate-900 font-bold">{Math.min(filteredData.length, (currentPage - 1) * pageSize + 1)}-{Math.min(filteredData.length, currentPage * pageSize)}</span> dari <span className="text-slate-900 font-bold">{filteredData.length}</span> data peserta.
          </p>
          
          {totalPages > 1 && (
            <div className="flex items-center gap-1 order-1 md:order-2">
              <button
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              
              <div className="flex items-center gap-1 px-2">
                <span className="text-xs font-bold text-slate-700">Halaman {currentPage}</span>
                <span className="text-xs text-slate-400">dari {totalPages}</span>
              </div>

              <button
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        onClose={() => setDeleteConfirm({ isOpen: false, id: null })}
        onConfirm={handleDelete}
        title="Hapus Data Peserta"
        message="Apakah Anda yakin ingin menghapus data peserta ini? Data yang sudah dihapus tidak dapat dikembalikan."
      />

      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        title="Impor Histori Data Peserta"
      >
        <DataUploader 
          onSuccess={() => setIsUploadModalOpen(false)} 
          onCancel={() => setIsUploadModalOpen(false)}
          showHeader={false}
        />
      </Modal>
    </div>
  );
}
