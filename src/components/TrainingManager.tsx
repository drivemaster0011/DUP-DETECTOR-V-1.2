import { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, query, orderBy } from 'firebase/firestore';
import { GraduationCap, Plus, Pencil, Trash2, X, Check } from 'lucide-react';
import { Pelatihan, OperationType } from '../types';
import { handleFirestoreError } from '../lib/errorHandler';
import ConfirmModal from './ui/ConfirmModal';

export default function TrainingManager() {
  const [trainings, setTrainings] = useState<Pelatihan[]>([]);
  const [newTraining, setNewTraining] = useState('');
  const [newCatatan, setNewCatatan] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editCatatan, setEditCatatan] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: string | null }>({ isOpen: false, id: null });

  useEffect(() => {
    const q = query(collection(db, 'pelatihan'), orderBy('nama_pelatihan'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Pelatihan));
      setTrainings(data);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'pelatihan');
    });
    return unsubscribe;
  }, []);

  const handleAdd = async () => {
    if (!newTraining.trim()) return;
    try {
      await addDoc(collection(db, 'pelatihan'), { 
        nama_pelatihan: newTraining.trim(),
        catatan: newCatatan.trim() 
      });
      setNewTraining('');
      setNewCatatan('');
      setIsAdding(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'pelatihan');
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editValue.trim()) return;
    try {
      await updateDoc(doc(db, 'pelatihan', id), { 
        nama_pelatihan: editValue.trim(),
        catatan: editCatatan.trim()
      });
      setEditingId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `pelatihan/${id}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm.id) return;
    try {
      await deleteDoc(doc(db, 'pelatihan', deleteConfirm.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `pelatihan/${deleteConfirm.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-[#0f172a]">Master Data Pelatihan</h2>
          <p className="text-[#64748b] text-sm">Konfigurasi parameter jenis pelatihan sistem.</p>
        </div>
        <button
          onClick={() => setIsAdding(true)}
          className="flex items-center gap-2 bg-[#0f172a] hover:bg-slate-800 text-white px-4 py-2 rounded-lg transition-all shadow-sm text-sm"
        >
          <Plus className="w-4 h-4" />
          Add Training
        </button>
      </div>

      <div className="bg-white rounded-xl border border-[#e2e8f0] overflow-hidden shadow-sm">
        <table className="w-full text-left">
          <thead>
            <tr className="bg-[#f1f5f9] border-b border-[#e2e8f0]">
              <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase tracking-wider">Nama Pelatihan</th>
              <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase tracking-wider">Catatan</th>
              <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase tracking-wider text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {isAdding && (
              <tr className="bg-slate-50">
                <td className="px-6 py-4">
                  <input
                    autoFocus
                    type="text"
                    value={newTraining}
                    onChange={(e) => setNewTraining(e.target.value)}
                    placeholder="Masukkan nama pelatihan..."
                    className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                    onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                  />
                </td>
                <td className="px-6 py-4">
                  <input
                    type="text"
                    value={newCatatan}
                    onChange={(e) => setNewCatatan(e.target.value)}
                    placeholder="Tambahkan catatan (opsional)..."
                    className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                    onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                  />
                </td>
                <td className="px-6 py-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button onClick={handleAdd} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all">
                      <Check className="w-5 h-5" />
                    </button>
                    <button onClick={() => setIsAdding(false)} className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-all">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </td>
              </tr>
            )}
            {trainings.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-6 py-4">
                  {editingId === t.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                      onKeyDown={(e) => e.key === 'Enter' && handleUpdate(t.id)}
                    />
                  ) : (
                    <span className="text-slate-700 font-medium text-sm">{t.nama_pelatihan}</span>
                  )}
                </td>
                <td className="px-6 py-4 text-sm text-slate-500">
                  {editingId === t.id ? (
                    <input
                      type="text"
                      value={editCatatan}
                      onChange={(e) => setEditCatatan(e.target.value)}
                      placeholder="Catatan..."
                      className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                      onKeyDown={(e) => e.key === 'Enter' && handleUpdate(t.id)}
                    />
                  ) : (
                    t.catatan || '-'
                  )}
                </td>
                <td className="px-6 py-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    {editingId === t.id ? (
                      <>
                        <button onClick={() => handleUpdate(t.id)} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all">
                          <Check className="w-5 h-5" />
                        </button>
                        <button onClick={() => setEditingId(null)} className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-all">
                          <X className="w-5 h-5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            setEditingId(t.id);
                            setEditValue(t.nama_pelatihan);
                            setEditCatatan(t.catatan || '');
                          }}
                          className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => setDeleteConfirm({ isOpen: true, id: t.id })} 
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {trainings.length === 0 && !isAdding && (
              <tr>
                <td colSpan={3} className="px-6 py-12 text-center text-slate-500">
                  Belum ada data pelatihan.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        onClose={() => setDeleteConfirm({ isOpen: false, id: null })}
        onConfirm={handleDelete}
        title="Hapus Pelatihan"
        message="Apakah Anda yakin ingin menghapus data pelatihan ini? Data yang sudah dihapus tidak dapat dikembalikan."
      />
    </div>
  );
}
