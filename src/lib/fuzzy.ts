import { stringSimilarity } from 'string-similarity-js';

export function normalizeText(text: string): string {
  if (!text) return '';
  
  let processed = text.toLowerCase();
  
  // Normalize common abbreviations (can be expanded)
  processed = processed.replace(/\bm\.\s/g, 'mohammad ');
  processed = processed.replace(/\bh\.\s/g, 'haji ');
  processed = processed.replace(/\bst\.\s/g, 'santo ');
  processed = processed.replace(/\bdr\.\s/g, 'doktor ');
  processed = processed.replace(/\bir\.\s/g, 'insinyur ');
  
  // Remove punctuation
  processed = processed.replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, " ");
  
  // Remove extra whitespaces
  processed = processed.replace(/\s{2,}/g, " ").trim();
  
  return processed;
}

export function calculateScore(name1: string, addr1: string, name2: string, addr2: string): number {
  const { total } = getDetailedScore(name1, addr1, name2, addr2);
  return total;
}

export function getDetailedScore(name1: string, addr1: string, name2: string, addr2: string) {
  const normName1 = normalizeText(name1);
  const normAddr1 = normalizeText(addr1);
  const normName2 = normalizeText(name2);
  const normAddr2 = normalizeText(addr2);
  
  const nameScore = stringSimilarity(normName1, normName2) * 100;
  const addrScore = stringSimilarity(normAddr1, normAddr2) * 100;
  
  return {
    name: Math.round(nameScore),
    address: Math.round(addrScore),
    total: (nameScore * 0.7) + (addrScore * 0.3)
  };
}

export function getStatus(score: number): 'Duplikat' | 'Peserta Lama' | 'Verifikasi' | 'Aman' {
  if (score >= 85) return 'Peserta Lama';
  if (score >= 70) return 'Verifikasi';
  return 'Aman';
}
