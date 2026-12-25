export type LicenseType = 'PAID_5' | 'UNLIMITED_1Y' | 'PK_SPECIAL' | 'ADMIN';
export type PracticeTrack = 'TRACK1' | 'TRACK2' | 'TRACK3' | 'PK';
export type StudentGroup = 'PRIMARY' | 'JUNIOR';

export interface UserInput {
  name: string;
  phone: string;
  school: string;
  grade: string;
  className: string | null;
}

export interface UserRecord extends UserInput {
  id: string;
  isExpert: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewLicense {
  code: string;
  type: LicenseType;
  remaining: number;
}

export interface LicenseRecord extends NewLicense {
  id: string;
  isUsed: boolean;
  userId: string | null;
  activatedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LicenseWithUser extends LicenseRecord {
  user: UserRecord | null;
}

export interface UserWithDetails extends UserRecord {
  licenseCodes: LicenseRecord[];
  _count: { practiceRecords: number };
}

export interface NewPracticeRecord {
  userId: string;
  licenseCodeId?: string;
  track: PracticeTrack;
  studentGroup: StudentGroup;
  score: number;
  totalScore: number;
  questionCount: number;
  durationSec?: number;
  resultSummary?: unknown;
}

export interface PracticeRecord extends Omit<NewPracticeRecord, 'licenseCodeId' | 'durationSec' | 'resultSummary'> {
  id: string;
  licenseCodeId: string | null;
  durationSec: number | null;
  resultSummary: unknown;
  createdAt: Date;
}

export interface PracticeWithUser extends PracticeRecord {
  user: UserRecord;
}

export interface PageInput {
  skip: number;
  take: number;
}

export interface Page<T> {
  data: T[];
  totalItems: number;
}

export interface QuizStore {
  upsertUser(input: UserInput): Promise<UserRecord>;
  findUserByPhone(phone: string): Promise<UserRecord | null>;
  findLicenseByCode(code: string): Promise<LicenseWithUser | null>;
  findLicenseById(id: string): Promise<LicenseWithUser | null>;
  listLicensesByUser(userId: string): Promise<LicenseWithUser[]>;
  // 条件不满足时返回 null，由 API 按最新状态给出具体错误。
  activateLicense(id: string, userId: string, now: Date, yearExpiresAt: Date): Promise<LicenseWithUser | null>;
  consumePractice(id: string, userId: string, now: Date): Promise<LicenseWithUser | null>;
  createPractice(input: NewPracticeRecord): Promise<PracticeRecord>;
  createLicenses(inputs: NewLicense[]): Promise<LicenseRecord[]>;
  listLicenses(page: PageInput): Promise<Page<LicenseWithUser>>;
  listUsers(page: PageInput): Promise<Page<UserWithDetails>>;
  updateUserExpert(id: string, isExpert: boolean): Promise<UserWithDetails | null>;
  listPracticeRecords(page: PageInput): Promise<Page<PracticeWithUser>>;
}
