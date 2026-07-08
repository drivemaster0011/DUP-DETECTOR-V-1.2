import React, { useState, useEffect, useRef } from 'react';
import { db } from '../lib/firebase';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { ClipboardCheck, FileSpreadsheet, Loader2, Download, CheckCircle2, AlertCircle, Info, ExternalLink, Search, AlertTriangle, History, MapPinOff, ShieldAlert } from 'lucide-react';
import { Pelatihan, JenisPeserta, CheckResult, OperationType, Peserta } from '../types';
import { readExcel, exportToExcel } from '../lib/excel';
import { getDetailedScore, getStatus } from '../lib/fuzzy';
import { handleFirestoreError } from '../lib/errorHandler';
import { cn } from '../lib/utils';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { stringSimilarity } from 'string-similarity-js';

const OFFICIAL_DISTRICTS = ['klojen', 'blimbing', 'lowokwaru', 'sukun', 'kedungkandang'];

const OFFICIAL_VILLAGES = [
  'bareng', 'gadingkasri', 'gading kasri', 'kasin', 'kauman', 'kiduldalem', 'kidul dalem', 
  'oro-oro dowo', 'oro oro dowo', 'penanggungan', 'rampal celaket', 'samaan', 'sukoharjo',
  'arjosari', 'balearjosari', 'bunulrejo', 'jodipan', 'kesatrian', 'pandanwangi', 'polehan', 
  'polowijen', 'purwantoro', 'purwodadi', 'arjowinangun', 'bumiayu', 'buring', 'cemorokandang', 
  'cemoro kandang', 'kotalama', 'lesanpuro', 'madyopuro', 'mergosono', 'sawojajar', 'tlogowaru', 
  'wonokoyo', 'dinoyo', 'jatimulyo', 'ketawanggede', 'merjosari', 'mojolangu', 'sumbersari', 
  'tasikmadu', 'tlogomas', 'tulusrejo', 'tunggulwulung', 'tunjungsekar', 'bakalankrajan', 
  'bandulan', 'bandungrejosari', 'ciptomulyo', 'gadang', 'karangbesuki', 'kebonsari', 
  'mulyorejo', 'pisangcandi', 'tanjungrejo'
];

function capitalizeWords(str: string): string {
  return str.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function hasWordOrPhrase(address: string, target: string): boolean {
  const escapedTarget = target.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
  const regex = new RegExp(`\\b${escapedTarget}\\b`, 'i');
  return regex.test(address);
}

function analyzeAddressLocation(cleanAddress: string): {
  status: 'Aman' | 'Luar Wilayah' | 'Verifikasi';
  catatan: string;
} {
  // 1. Check for explicit outside keywords using word boundary regex
  const outsideKeywords = [
    'batu', 'surabaya', 'sidoarjo', 'pasuruan', 'blitar', 'kediri', 'probolinggo',
    'singosari', 'karangploso', 'dau', 'wagir', 'pakisaji', 'bululawang', 'tumpang', 'lawang', 'kepanjen', 'pakis', 'tajinan',
    'turen', 'gondanglegi', 'dampit', 'ngantang', 'pujon', 'kasembon'
  ];

  let matchedOutsideKeyword: string | null = null;
  for (const kw of outsideKeywords) {
    const kwRegex = new RegExp(`\\b${kw}\\b`, 'i');
    if (kwRegex.test(cleanAddress)) {
      // make sure it's not a street name starting with jl/jalan
      const streetRegex = new RegExp(`(?:jl\\.?|jalan)\\s+${kw}\\b`, 'i');
      if (!streetRegex.test(cleanAddress)) {
        matchedOutsideKeyword = kw;
        break;
      }
    }
  }

  const isExplicitOutside = matchedOutsideKeyword !== null || 
                            (/\bkab(?:upaten)?\s+malang\b/i.test(cleanAddress));

  // 2. Check for Kota Malang indicators
  const hasExactDistrict = OFFICIAL_DISTRICTS.some(d => hasWordOrPhrase(cleanAddress, d));
  const hasExactVillage = OFFICIAL_VILLAGES.some(v => hasWordOrPhrase(cleanAddress, v));
  const hasExactMalang = cleanAddress.includes('kota malang') || 
                         (cleanAddress.includes('malang') && !(/\bkab(?:upaten)?\s+malang\b/i.test(cleanAddress)));

  // Count Malang supportive elements
  let malangScore = 0;
  if (hasExactDistrict) malangScore++;
  if (hasExactVillage) malangScore++;
  if (hasExactMalang) malangScore++;

  // Let's check fuzzy match for village/district in case of typos
  let bestFuzzyMatch: { official: string; score: number; type: 'village' | 'district' } | null = null;
  
  if (malangScore < 2) {
    const words = cleanAddress.split(/\s+/).filter(w => w.length >= 3);
    const segments: string[] = [];
    words.forEach(w => segments.push(w));
    for (let k = 0; k < words.length - 1; k++) {
      segments.push(`${words[k]} ${words[k+1]}`);
    }

    const cleanOfficialDistricts = OFFICIAL_DISTRICTS.map(d => d.replace(/\s+/g, ''));
    const cleanOfficialVillages = OFFICIAL_VILLAGES.map(v => v.replace(/\s+/g, ''));

    for (const segment of segments) {
      const normSeg = segment.replace(/\s+/g, '');
      
      // Match districts
      for (let idx = 0; idx < cleanOfficialDistricts.length; idx++) {
        const dNorm = cleanOfficialDistricts[idx];
        const score = stringSimilarity(normSeg, dNorm);
        if (score >= 0.82) {
          const original = OFFICIAL_DISTRICTS[idx];
          if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
            bestFuzzyMatch = { official: original, score, type: 'district' };
          }
        }
      }
      
      // Match villages
      for (let idx = 0; idx < cleanOfficialVillages.length; idx++) {
        const vNorm = cleanOfficialVillages[idx];
        const score = stringSimilarity(normSeg, vNorm);
        if (score >= 0.82) {
          const original = OFFICIAL_VILLAGES[idx];
          if (!bestFuzzyMatch || score > bestFuzzyMatch.score) {
            bestFuzzyMatch = { official: original, score, type: 'village' };
          }
        }
      }
    }
  }

  // If we found a fuzzy match, we can count it as half-matched or full-matched
  const hasFuzzyMatch = bestFuzzyMatch !== null;
  const fuzzyLabel = bestFuzzyMatch ? capitalizeWords(bestFuzzyMatch.official) : '';

  if (isExplicitOutside) {
    // There is an outside indicator like "Batu", "Singosari", or "Kabupaten Malang"
    // BUT does it ALSO contain strong Malang indicators?
    // E.g., if it has BOTH a Malang village AND district, or has "Kota Malang"
    if (malangScore >= 2 || (hasExactMalang && (hasExactDistrict || hasExactVillage))) {
      // It has both Pandanwangi and Blimbing, but also matched something like "Batu" (e.g. Batubara)
      // This is highly suspicious/ambiguous. Put it in Verifikasi instead of Luar Wilayah!
      return {
        status: 'Verifikasi',
        catatan: `Alamat terdeteksi luar wilayah (${capitalizeWords(matchedOutsideKeyword || 'Kab. Malang')}) namun memiliki petunjuk kuat Kota Malang (${hasExactVillage ? 'Kel. ' + capitalizeWords(OFFICIAL_VILLAGES.find(v => hasWordOrPhrase(cleanAddress, v)) || '') : ''} ${hasExactDistrict ? 'Kec. ' + capitalizeWords(OFFICIAL_DISTRICTS.find(d => hasWordOrPhrase(cleanAddress, d)) || '') : ''}). Perlu verifikasi.`
      };
    } else {
      // No strong contradictory indicators => Luar Wilayah
      return {
        status: 'Luar Wilayah',
        catatan: `Alamat teridentifikasi di luar Kota Malang (${capitalizeWords(matchedOutsideKeyword || 'Kab. Malang')})`
      };
    }
  }

  // Now, what if there's NO explicit outside keyword?
  if (malangScore >= 2 || hasExactMalang) {
    // Both Kelurahan and Kecamatan match, or says "Kota Malang" -> definitely Aman
    return {
      status: 'Aman',
      catatan: ''
    };
  }

  if (hasExactVillage || hasExactDistrict) {
    // It has either a village OR a district. E.g. only "Pandanwangi" or only "Blimbing"
    return {
      status: 'Aman',
      catatan: ''
    };
  }

  if (hasFuzzyMatch) {
    // It contains a typo but matches one of our villages/districts (e.g. "sawajajar" -> "Sawojajar")
    return {
      status: 'Verifikasi',
      catatan: `Alamat typo atau kurang jelas (Mendekati Kelurahan/Kecamatan: ${fuzzyLabel})`
    };
  }

  // If there are standard indicators like jl, rt, rw, perumahan, etc., but we couldn't match any village/district of Malang
  const hasAddressIndicators = /\b(?:jl|jalan|gang|gg|rt|rw|no|perum|perumahan|blok|kav|kavling|residence|cluster|wisma|villa|griya|dusun|raya|kapling|complex|kompleks?)\b/i.test(cleanAddress) || 
                               /(?:^|\s)jl?\.?\s+/i.test(cleanAddress);
  if (hasAddressIndicators) {
    return {
      status: 'Verifikasi',
      catatan: 'Alamat kurang lengkap (Tidak mencantumkan Kelurahan/Kecamatan)'
    };
  }

  // Completely unrecognized address and no address indicators -> Luar Wilayah
  return {
    status: 'Luar Wilayah',
    catatan: 'Alamat tidak dikenali sebagai wilayah Kota Malang'
  };
}

const isAddressLuarWilayah = (addr: string): boolean => {
  const clean = addr.toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return analyzeAddressLocation(clean).status === 'Luar Wilayah';
};

export default function DuplicateChecker() {
  const currentYear = new Date().getFullYear();
  const [trainings, setTrainings] = useState<Pelatihan[]>([]);
  const [selectedTrainingId, setSelectedTrainingId] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [results, setResults] = useState<CheckResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchNotes, setSearchNotes] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function fetchData() {
      try {
        const [tS] = await Promise.all([
          getDocs(collection(db, 'pelatihan')),
        ]);
        const tData = tS.docs.map(d => ({ id: d.id, ...d.data() } as Pelatihan));
        setTrainings(tData);
        if (tData.length > 0) setSelectedTrainingId(tData[0].id);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'master_data');
      }
    }
    fetchData();
  }, []);

  const handleFileCheck = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!selectedTrainingId) {
      setError('Silakan pilih Pelatihan terlebih dahulu.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsLoading(true);
    setResults([]);
    setError(null);
    setProgress(0);
    setFilterStatus('all');
    setSearchNotes('');

    try {
      const data = await readExcel(file);
      if (data.length === 0) throw new Error('File Excel kosong.');

      const training = trainings.find(t => t.id === selectedTrainingId);
      if (!training) throw new Error('Data Master tidak ditemukan.');

      const threeYearsAgo = selectedYear - 3;
      const allResults: CheckResult[] = [];

      // Fetch DB data once outside for performance
      const q = query(
        collection(db, 'peserta'),
        where('pelatihan_id', '==', training.id)
      );
      let snapshot;
      try {
        snapshot = await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'peserta');
        throw err;
      }
      const dbPeserta = snapshot.docs
        .map(d => d.data() as Peserta)
        .filter(p => p.tahun >= threeYearsAgo);

      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        const nama = row.nama || row.Nama || '';
        const alamat = row.alamat || row.Alamat || '';
        const tahun = selectedYear;

        // Clean address for analysis
        const cleanAddress = alamat.toLowerCase()
          .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, " ")
          .replace(/\s{2,}/g, " ")
          .trim();

        const { status: addressStatus, catatan: addressCatatan } = analyzeAddressLocation(cleanAddress);

        if (addressStatus === 'Luar Wilayah') {
          allResults.push({
            user_data: { 
              nama, 
              alamat, 
              tahun, 
              pelatihan_nama: training.nama_pelatihan, 
              jenis_peserta_nama: '-' 
            },
            score: 100,
            status: 'Luar Wilayah',
            catatan: addressCatatan
          });
          setProgress(Math.round(((i + 1) / data.length) * 100));
          continue;
        }

        // 1. One-to-many comparison inside file upload (excluding row i itself)
        let bestUploadMatch: {
          index: number;
          nama: string;
          alamat: string;
          tahun: number;
          score: number;
          name_score: number;
          address_score: number;
        } | null = null;

        for (let j = 0; j < data.length; j++) {
          if (i === j) continue;
          const rowJ = data[j];
          const namaJ = rowJ.nama || rowJ.Nama || '';
          const alamatJ = rowJ.alamat || rowJ.Alamat || '';
          const isLuarJ = isAddressLuarWilayah(alamatJ);
          if (isLuarJ) continue;

          const scoreDetails = getDetailedScore(nama, alamat, namaJ, alamatJ);
          if (bestUploadMatch === null || scoreDetails.total > bestUploadMatch.score) {
            bestUploadMatch = {
              index: j,
              nama: namaJ,
              alamat: alamatJ,
              tahun: selectedYear,
              score: Math.round(scoreDetails.total),
              name_score: scoreDetails.name,
              address_score: scoreDetails.address
            };
          }
        }

        // 2. Database search for historical participants
        let bestDbMatch: {
          dbP: Peserta;
          score: number;
          name_score: number;
          address_score: number;
        } | null = null;

        for (const dbP of dbPeserta) {
          const scoreDetails = getDetailedScore(nama, alamat, dbP.nama, dbP.alamat);
          if (bestDbMatch === null || scoreDetails.total > bestDbMatch.score) {
            bestDbMatch = {
              dbP,
              score: Math.round(scoreDetails.total),
              name_score: scoreDetails.name,
              address_score: scoreDetails.address
            };
          }
        }

        // 3. Classification logic
        // Check for file upload duplicates first
        if (bestUploadMatch && bestUploadMatch.name_score === 100 && bestUploadMatch.address_score >= 80) {
          // Identical within upload file => Duplikat
          allResults.push({
            user_data: { 
              nama, 
              alamat, 
              tahun, 
              pelatihan_nama: training.nama_pelatihan, 
              jenis_peserta_nama: '-' 
            },
            matched_data: {
              nama: bestUploadMatch.nama,
              alamat: bestUploadMatch.alamat,
              tahun: bestUploadMatch.tahun,
              pelatihan_nama: training.nama_pelatihan,
              jenis_peserta_nama: '-'
            },
            score: bestUploadMatch.score,
            name_score: bestUploadMatch.name_score,
            address_score: bestUploadMatch.address_score,
            status: 'Duplikat',
            catatan: `Duplikasi pada file upload dengan baris ke-${bestUploadMatch.index + 1}` + (addressStatus === 'Verifikasi' ? ` | ${addressCatatan}` : '')
          });
        } else if (bestUploadMatch && bestUploadMatch.score >= 70) {
          // High similarity within upload file but not identical => Verifikasi
          allResults.push({
            user_data: { 
              nama, 
              alamat, 
              tahun, 
              pelatihan_nama: training.nama_pelatihan, 
              jenis_peserta_nama: '-' 
            },
            matched_data: {
              nama: bestUploadMatch.nama,
              alamat: bestUploadMatch.alamat,
              tahun: bestUploadMatch.tahun,
              pelatihan_nama: training.nama_pelatihan,
              jenis_peserta_nama: '-'
            },
            score: bestUploadMatch.score,
            name_score: bestUploadMatch.name_score,
            address_score: bestUploadMatch.address_score,
            status: 'Verifikasi',
            catatan: "Kemungkinan duplikasi pada file upload." + (addressStatus === 'Verifikasi' ? ` | ${addressCatatan}` : '')
          });
        } else if (bestDbMatch && bestDbMatch.score >= 85) {
          // Found matching historical record => Peserta Lama
          const dbTraining = trainings.find(t => t.id === bestDbMatch.dbP.pelatihan_id);
          allResults.push({
            user_data: { 
              nama, 
              alamat, 
              tahun, 
              pelatihan_nama: training.nama_pelatihan, 
              jenis_peserta_nama: '-' 
            },
            matched_data: {
              nama: bestDbMatch.dbP.nama,
              alamat: bestDbMatch.dbP.alamat,
              tahun: bestDbMatch.dbP.tahun,
              pelatihan_nama: dbTraining?.nama_pelatihan || 'Unknown',
              jenis_peserta_nama: '-'
            },
            score: bestDbMatch.score,
            name_score: bestDbMatch.name_score,
            address_score: bestDbMatch.address_score,
            status: 'Peserta Lama',
            catatan: "Peserta sudah terdaftar pada database historis." + (addressStatus === 'Verifikasi' ? ` | ${addressCatatan}` : '')
          });
        } else if (bestDbMatch && bestDbMatch.score >= 70) {
          // High similarity historical record => Verifikasi
          const dbTraining = trainings.find(t => t.id === bestDbMatch.dbP.pelatihan_id);
          allResults.push({
            user_data: { 
              nama, 
              alamat, 
              tahun, 
              pelatihan_nama: training.nama_pelatihan, 
              jenis_peserta_nama: '-' 
            },
            matched_data: {
              nama: bestDbMatch.dbP.nama,
              alamat: bestDbMatch.dbP.alamat,
              tahun: bestDbMatch.dbP.tahun,
              pelatihan_nama: dbTraining?.nama_pelatihan || 'Unknown',
              jenis_peserta_nama: '-'
            },
            score: bestDbMatch.score,
            name_score: bestDbMatch.name_score,
            address_score: bestDbMatch.address_score,
            status: 'Verifikasi',
            catatan: "Kemungkinan peserta pernah mengikuti pelatihan sebelumnya." + (addressStatus === 'Verifikasi' ? ` | ${addressCatatan}` : '')
          });
        } else {
          // No duplicate issues found.
          // Is it Verifikasi because of address?
          if (addressStatus === 'Verifikasi') {
            allResults.push({
              user_data: { 
                nama, 
                alamat, 
                tahun, 
                pelatihan_nama: training.nama_pelatihan, 
                jenis_peserta_nama: '-' 
              },
              score: 0,
              name_score: 0,
              address_score: 0,
              status: 'Verifikasi',
              catatan: addressCatatan
            });
          } else {
            // No issues found => Aman
            allResults.push({
              user_data: { 
                nama, 
                alamat, 
                tahun, 
                pelatihan_nama: training.nama_pelatihan, 
                jenis_peserta_nama: '-' 
              },
              score: bestDbMatch ? bestDbMatch.score : 0,
              name_score: bestDbMatch?.name_score || 0,
              address_score: bestDbMatch?.address_score || 0,
              status: 'Aman',
              catatan: 'Data baru dan siap digunakan.'
            });
          }
        }
        
        setProgress(Math.round(((i + 1) / data.length) * 100));
      }

      setResults(allResults);
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan saat memeriksa duplikasi.');
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const downloadTemplate = () => {
    const templateData = [
      {
        nama: 'Contoh Nama',
        alamat: 'Contoh Alamat'
      }
    ];
    exportToExcel(templateData, 'template_cek_duplikat');
  };

  const handleDownloadSample = () => {
    const fileId = '1UnjwEAXt6AMpLs1gu_yv97lhzpotbYus';
    const downloadUrl = `https://docs.google.com/spreadsheets/d/${fileId}/export?format=xlsx`;
    window.open(downloadUrl, '_blank');
  };

  const handleExportByStatus = (status: string, fileName: string) => {
    const filtered = status === 'all' ? results : results.filter(r => r.status === status);
    if (filtered.length === 0) {
      alert('Tidak ada data dalam kategori ini.');
      return;
    }
    
    const exportData = filtered.map(r => ({
      'Nama (Input)': r.user_data.nama,
      'Alamat (Input)': r.user_data.alamat,
      'Pelatihan (Input)': r.user_data.pelatihan_nama,
      'Tahun (Input)': r.user_data.tahun,
      'Nama (Pembanding)': r.matched_data?.nama || '-',
      'Alamat (Pembanding)': r.matched_data?.alamat || '-',
      'Pelatihan (Pembanding)': r.matched_data?.pelatihan_nama || '-',
      'Tahun (Pembanding)': r.matched_data?.tahun || '-',
      'Skor Nama': r.name_score || (r.catatan ? 100 : 0),
      'Skor Alamat': r.address_score || (r.catatan ? 100 : 0),
      'Skor Kemiripan': r.score,
      'Status': r.status,
      'Catatan': r.catatan || '-'
    }));
    
    exportToExcel(exportData, fileName);
  };

  const handleExportPDF = (fileName: string) => {
    const doc = new jsPDF('l', 'mm', 'a4');
    
    doc.setFontSize(16);
    doc.text('Laporan Hasil Pengecekan Duplikasi Peserta', 14, 15);
    doc.setFontSize(10);
    doc.text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 14, 22);
    
    const tableData = results.map(r => [
      `${r.user_data.nama}\n${r.user_data.alamat}\n(${r.user_data.pelatihan_nama} - ${r.user_data.tahun})`,
      r.matched_data 
        ? `${r.matched_data.nama}\n${r.matched_data.alamat}\n(Pembanding: ${r.matched_data.tahun})`
        : (r.catatan ? 'Bukan Wilayah Kota Malang' : '-'),
      `Total: ${r.score}%\nNama: ${r.name_score ?? (r.catatan ? 100 : 0)}%\nAlamat: ${r.address_score ?? (r.catatan ? 100 : 0)}%`,
      `${r.status}${r.catatan ? `\n(${r.catatan})` : ''}`
    ]);

    autoTable(doc, {
      startY: 30,
      head: [['Data User (Input)', 'Data Pembanding (DB)', 'Analisis Skor', 'Status / Catatan']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 9, fontStyle: 'bold' },
      bodyStyles: { fontSize: 8, cellPadding: 5 },
      columnStyles: {
        0: { cellWidth: 70 },
        1: { cellWidth: 70 },
        2: { cellWidth: 50 },
        3: { cellWidth: 50 }
      }
    });

    doc.save(`${fileName}.pdf`);
  };

  const duplikatCount = results.filter(r => r.status === 'Duplikat').length;
  const pesertaLamaCount = results.filter(r => r.status === 'Peserta Lama').length;
  const verifikasiCount = results.filter(r => r.status === 'Verifikasi').length;
  const luarWilayahCount = results.filter(r => r.status === 'Luar Wilayah').length;
  const amanCount = results.filter(r => r.status === 'Aman').length;

  const filteredResults = results.filter(res => {
    const matchesStatus = filterStatus === 'all' || res.status === filterStatus;
    
    const searchLower = searchNotes.toLowerCase();
    const matchesSearch = !searchNotes || 
      res.user_data.nama.toLowerCase().includes(searchLower) ||
      res.user_data.alamat.toLowerCase().includes(searchLower) ||
      (res.catatan && res.catatan.toLowerCase().includes(searchLower)) ||
      (res.matched_data && res.matched_data.nama.toLowerCase().includes(searchLower)) ||
      (res.matched_data && res.matched_data.alamat.toLowerCase().includes(searchLower));
      
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-8">
      <div className="bg-white p-6 rounded-xl border border-[#e2e8f0] shadow-sm space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-2 md:col-span-3">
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
            <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider">Tahun Pelatihan</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(parseInt(e.target.value))}
              className="w-full bg-slate-50 border border-[#e2e8f0] rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 transition-all font-medium"
            >
              <option value={currentYear - 1}>{currentYear - 1}</option>
              <option value={currentYear}>{currentYear}</option>
              <option value={currentYear + 1}>{currentYear + 1}</option>
            </select>
          </div>
        </div>

        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-4 border-t border-slate-100">
          <div>
            <h2 className="text-xl font-bold text-[#0f172a]">Analisis Excel</h2>
            <p className="text-[#64748b] text-xs">Excel cukup berisi kolom: <span className="font-mono bg-slate-100 px-1 rounded">nama</span> dan <span className="font-mono bg-slate-100 px-1 rounded">alamat</span></p>
          </div>
          <div className="flex gap-2">
            <button 
              onClick={downloadTemplate}
              className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold py-2.5 px-4 rounded-lg transition-all text-xs flex items-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              Template
            </button>
            <button 
              onClick={handleDownloadSample}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100 font-bold py-2.5 px-4 rounded-lg transition-all text-xs flex items-center gap-2 shadow-sm"
            >
              <ClipboardCheck className="w-4 h-4" />
              Download Data Uji
            </button>
            <input
              type="file"
              accept=".xlsx, .xls"
              ref={fileInputRef}
              onChange={handleFileCheck}
              className="hidden"
              id="check-upload"
              disabled={!selectedTrainingId}
            />
            <label
              htmlFor="check-upload"
              className={cn(
                "cursor-pointer font-semibold py-2.5 px-8 rounded-lg transition-all flex items-center gap-2 text-sm shadow-sm",
                (!selectedTrainingId) 
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                  : "bg-[#0f172a] hover:bg-slate-800 text-white"
              )}
            >
              <FileSpreadsheet className="w-4 h-4" />
              Upload & Deteksi
            </label>
          </div>
        </header>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl flex items-center gap-3 text-rose-600">
          <AlertCircle className="w-5 h-5" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {results.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
            {/* Duplikat */}
            <div className="bg-gradient-to-br from-red-50/50 to-white p-5 rounded-2xl border border-red-100 border-t-4 border-t-red-500 shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-red-100 rounded-xl text-red-600">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <span className="text-[9px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full uppercase tracking-wider">Upload</span>
                </div>
                <p className="text-[#64748b] text-[10px] font-bold uppercase tracking-wider">Duplikat</p>
                <p className="text-2xl font-black text-red-800 tracking-tight mt-0.5">{duplikatCount}</p>
                <p className="text-[10px] text-slate-500 mt-1 leading-normal">Data duplikat terdeteksi dalam file Excel yang sama.</p>
              </div>
              <div className="flex justify-end mt-4 border-t border-red-50/50 pt-3">
                <button
                  onClick={() => handleExportByStatus('Duplikat', 'Data_Duplikat_Upload')}
                  className="bg-red-600 hover:bg-red-700 text-white p-1.5 rounded-lg transition-all shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold px-2.5"
                  title="Unduh Data Duplikat"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>

            {/* Peserta Lama */}
            <div className="bg-gradient-to-br from-purple-50/50 to-white p-5 rounded-2xl border border-purple-100 border-t-4 border-t-purple-500 shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-purple-100 rounded-xl text-purple-600">
                    <History className="w-5 h-5" />
                  </div>
                  <span className="text-[9px] font-bold text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full uppercase tracking-wider">Database</span>
                </div>
                <p className="text-[#64748b] text-[10px] font-bold uppercase tracking-wider">Peserta Lama</p>
                <p className="text-2xl font-black text-purple-800 tracking-tight mt-0.5">{pesertaLamaCount}</p>
                <p className="text-[10px] text-slate-500 mt-1 leading-normal">Telah terdaftar pada database pelatihan sebelumnya.</p>
              </div>
              <div className="flex justify-end mt-4 border-t border-purple-50/50 pt-3">
                <button
                  onClick={() => handleExportByStatus('Peserta Lama', 'Data_Peserta_Lama')}
                  className="bg-purple-600 hover:bg-purple-700 text-white p-1.5 rounded-lg transition-all shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold px-2.5"
                  title="Unduh Data Peserta Lama"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>

            {/* Verifikasi */}
            <div className="bg-gradient-to-br from-amber-50/50 to-white p-5 rounded-2xl border border-amber-100 border-t-4 border-t-amber-500 shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-amber-100 rounded-xl text-amber-600">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full uppercase tracking-wider">Fuzzy Match</span>
                </div>
                <p className="text-[#64748b] text-[10px] font-bold uppercase tracking-wider">Perlu Verifikasi</p>
                <p className="text-2xl font-black text-amber-800 tracking-tight mt-0.5">{verifikasiCount}</p>
                <p className="text-[10px] text-slate-500 mt-1 leading-normal">Terdapat kemiripan nama/alamat, butuh pengecekan.</p>
              </div>
              <div className="flex justify-end mt-4 border-t border-amber-50/50 pt-3">
                <button
                  onClick={() => handleExportByStatus('Verifikasi', 'Data_Perlu_Verifikasi')}
                  className="bg-amber-600 hover:bg-amber-700 text-white p-1.5 rounded-lg transition-all shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold px-2.5"
                  title="Unduh Data Perlu Verifikasi"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>

            {/* Aman */}
            <div className="bg-gradient-to-br from-emerald-50/50 to-white p-5 rounded-2xl border border-emerald-100 border-t-4 border-t-emerald-500 shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-emerald-100 rounded-xl text-emerald-600">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full uppercase tracking-wider">Aman</span>
                </div>
                <p className="text-[#64748b] text-[10px] font-bold uppercase tracking-wider">Data Aman</p>
                <p className="text-2xl font-black text-emerald-800 tracking-tight mt-0.5">{amanCount}</p>
                <p className="text-[10px] text-slate-500 mt-1 leading-normal">Data bersih dan aman untuk diproses sebagai peserta.</p>
              </div>
              <div className="flex justify-end mt-4 border-t border-emerald-50/50 pt-3">
                <button
                  onClick={() => handleExportByStatus('Aman', 'Data_Aman')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white p-1.5 rounded-lg transition-all shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold px-2.5"
                  title="Unduh Data Aman"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>

            {/* Luar Wilayah */}
            <div className="bg-gradient-to-br from-rose-50/50 to-white p-5 rounded-2xl border border-rose-100 border-t-4 border-t-rose-500 shadow-sm hover:shadow-md hover:scale-[1.01] transition-all duration-300 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-rose-100 rounded-xl text-rose-600">
                    <MapPinOff className="w-5 h-5" />
                  </div>
                  <span className="text-[9px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full uppercase tracking-wider">KTP</span>
                </div>
                <p className="text-[#64748b] text-[10px] font-bold uppercase tracking-wider">Luar Wilayah</p>
                <p className="text-2xl font-black text-rose-800 tracking-tight mt-0.5">{luarWilayahCount}</p>
                <p className="text-[10px] text-slate-500 mt-1 leading-normal">Alamat KTP berada di luar wilayah Kota Malang.</p>
              </div>
              <div className="flex justify-end mt-4 border-t border-rose-50/50 pt-3">
                <button
                  onClick={() => handleExportByStatus('Luar Wilayah', 'Data_Luar_Wilayah')}
                  className="bg-rose-600 hover:bg-rose-700 text-white p-1.5 rounded-lg transition-all shadow-sm hover:shadow-md cursor-pointer flex items-center justify-center gap-1 text-[11px] font-bold px-2.5"
                  title="Unduh Data Luar Wilayah"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#e2e8f0] overflow-hidden shadow-sm">
            <div className="p-4 bg-slate-50 border-b border-[#e2e8f0] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-[#64748b]" />
                <p className="text-[11px] text-[#64748b] font-semibold uppercase tracking-wider">Hasil Pemrosesan Terakhir</p>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => handleExportByStatus('all', `seluruh_hasil_cek_${new Date().toISOString().split('T')[0]}`)}
                  className="bg-white hover:bg-slate-50 text-[#0f172a] border border-slate-200 font-bold py-1.5 px-3 rounded-lg transition-all text-[10px] flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Excel
                </button>
                <button 
                  onClick={() => handleExportPDF(`seluruh_hasil_cek_${new Date().toISOString().split('T')[0]}`)}
                  className="bg-white hover:bg-slate-50 text-rose-600 border border-slate-200 font-bold py-1.5 px-3 rounded-lg transition-all text-[10px] flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
              </div>
            </div>

            {/* Filter controls row */}
            <div className="p-4 bg-white border-b border-[#e2e8f0] flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col md:flex-row md:items-center gap-4 w-full">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Filter Status:</span>
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="bg-slate-50 border border-[#e2e8f0] rounded-lg px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all font-bold text-slate-600 cursor-pointer min-w-[130px]"
                  >
                    <option value="all">Semua Status</option>
                    <option value="Duplikat">DUPLIKAT</option>
                    <option value="Peserta Lama">PESERTA LAMA</option>
                    <option value="Verifikasi">VERIFIKASI</option>
                    <option value="Aman">AMAN</option>
                    <option value="Luar Wilayah">LUAR WILAYAH</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 w-full md:w-auto">
                  <span className="text-xs font-bold text-slate-500 whitespace-nowrap">Cari Catatan / Nama:</span>
                  <div className="relative w-full md:w-80">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari kata kunci nama, alamat, atau catatan..."
                      value={searchNotes}
                      onChange={(e) => setSearchNotes(e.target.value)}
                      className="w-full bg-slate-50 border border-[#e2e8f0] rounded-lg pl-9 pr-3 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500 transition-all shadow-sm"
                    />
                  </div>
                </div>
              </div>

              {(filterStatus !== 'all' || searchNotes !== '') && (
                <button
                  onClick={() => {
                    setFilterStatus('all');
                    setSearchNotes('');
                  }}
                  className="text-xs text-blue-600 hover:text-blue-800 font-bold transition-all shrink-0 cursor-pointer"
                >
                  Reset Filter
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-sans">
                <thead>
                  <tr className="bg-[#f1f5f9] border-b border-[#e2e8f0]">
                    <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase">Data User (Input)</th>
                    <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase">Data Pembanding (DB)</th>
                    <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase text-center">Analisis Skor</th>
                    <th className="px-6 py-3 text-[11px] font-bold text-[#475569] uppercase">Status / Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {filteredResults.slice(0, 200).map((res, i) => (
                    <tr key={i} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="space-y-0.5">
                          <p className="font-bold text-[#0f172a] text-[13px]">{res.user_data.nama}</p>
                          <p className="text-[11px] text-[#64748b] leading-tight mb-1">{res.user_data.alamat}</p>
                          <div className="flex gap-1.5 pt-1">
                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">{res.user_data.pelatihan_nama}</span>
                            <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">{res.user_data.tahun}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {res.matched_data ? (
                          <div className="space-y-0.5">
                            <p className="font-bold text-[#0f172a] text-[13px]">{res.matched_data.nama}</p>
                            <p className="text-[11px] text-[#64748b] leading-tight">{res.matched_data.alamat}</p>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="text-[9px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded uppercase tracking-tighter">Histori: {res.matched_data.tahun}</span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic font-medium">Bukan wilayah Kota Malang</span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex flex-col items-center">
                          <span className="font-mono font-bold text-[15px] text-slate-900 leading-none">
                            {res.score}%
                          </span>
                          <div className="mt-1.5 flex flex-col gap-0.5">
                            <span className="text-[9px] text-slate-500 font-medium bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                              Nama: {res.name_score ?? (res.catatan ? 100 : 0)}%
                            </span>
                            <span className="text-[9px] text-slate-500 font-medium bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                              Alamat: {res.address_score ?? (res.catatan ? 100 : 0)}%
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1.5">
                          <span className={cn(
                            "inline-block px-2 py-1 rounded-[6px] text-[10px] font-bold uppercase tracking-wider w-fit",
                            res.status === 'Duplikat' ? "bg-[#fee2e2] text-[#991b1b]" :
                            res.status === 'Peserta Lama' ? "bg-[#f3e8ff] text-[#6b21a8]" :
                            res.status === 'Verifikasi' ? "bg-[#fef3c7] text-[#92400e]" :
                            res.status === 'Luar Wilayah' ? "bg-rose-100 text-rose-700" :
                            "bg-[#dcfce7] text-[#166534]"
                          )}>
                            {res.status.toUpperCase()}
                          </span>
                          {res.catatan && (
                            <span className="text-[10px] text-rose-600 font-medium italic flex items-center gap-1">
                              <AlertCircle className="w-3 h-3" />
                              {res.catatan}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Table count footer */}
            <div className="p-4 bg-slate-50 border-t border-[#e2e8f0] text-center text-xs text-[#64748b]">
              {filteredResults.length === 0 ? (
                <p className="font-medium text-rose-600">Tidak ada data yang cocok dengan filter yang diterapkan.</p>
              ) : (
                <p>
                  Menampilkan <span className="font-bold text-slate-800">{Math.min(filteredResults.length, 200)}</span> dari <span className="font-bold text-slate-800">{filteredResults.length}</span> hasil cek 
                  {(filterStatus !== 'all' || searchNotes !== '') && <span className="text-blue-600 font-medium"> (disaring dari total {results.length} data)</span>}.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {isLoading && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="flex flex-col items-center gap-4 text-center">
            <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
            <div>
              <p className="text-xl font-bold text-slate-900">Menganalisis Duplikasi...</p>
              <p className="text-slate-500">{progress}% Membandingkan dengan Database</p>
            </div>
            <div className="w-64 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${progress}%` }}></div>
            </div>
          </div>
        </div>
      )}

      {results.length === 0 && !isLoading && (
        <div className="bg-white p-12 rounded-2xl border border-slate-200 flex flex-col items-center justify-center text-center gap-4">
          <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center">
            <ClipboardCheck className="w-8 h-8 text-slate-300" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900">Belum Ada Hasil</h3>
            <p className="text-slate-500 max-w-sm">Unggah file Excel untuk mulai memeriksa apakah peserta sudah pernah mengikuti pelatihan yang sama.</p>
          </div>
        </div>
      )}
    </div>
  );
}
