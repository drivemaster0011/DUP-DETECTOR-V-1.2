export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export interface Pelatihan {
  id: string;
  nama_pelatihan: string;
  catatan?: string;
}

export interface JenisPeserta {
  id: string;
  nama_jenis: string;
}

export interface Peserta {
  id?: string;
  nama: string;
  alamat: string;
  tahun: number;
  pelatihan_id: string;
  jenis_peserta_id: string;
  normalized_nama?: string;
  normalized_alamat?: string;
}

export interface CheckResult {
  user_data: {
    nama: string;
    alamat: string;
    tahun: number;
    pelatihan_nama: string;
    jenis_peserta_nama: string;
  };
  matched_data?: {
    nama: string;
    alamat: string;
    tahun: number;
    pelatihan_nama: string;
    jenis_peserta_nama: string;
  };
  score: number;
  name_score?: number;
  address_score?: number;
  status: 'Duplikat' | 'Peserta Lama' | 'Verifikasi' | 'Aman' | 'Luar Wilayah';
  catatan?: string;
}
