import { randomUUID } from 'node:crypto';
import type {
  LicenseRecord, LicenseWithUser, NewLicense, NewPracticeRecord,
  PageInput, PracticeRecord, PracticeWithUser, QuizStore, UserInput, UserRecord
} from './store';

type D1Value = string | number | null;

interface D1Rows<Row> {
  results: Row[];
}

interface D1Statement {
  bind(...values: D1Value[]): D1Statement;
  first<Row>(): Promise<Row | null>;
  all<Row>(): Promise<D1Rows<Row>>;
}

export interface D1Binding {
  prepare(sql: string): D1Statement;
  batch<Row>(statements: D1Statement[]): Promise<D1Rows<Row>[]>;
}

type UserRow = Omit<UserRecord, 'isExpert' | 'createdAt' | 'updatedAt'> & {
  isExpert: 0 | 1;
  createdAt: string;
  updatedAt: string;
};

type LicenseRow = Omit<LicenseRecord, 'isUsed' | 'activatedAt' | 'expiresAt' | 'createdAt' | 'updatedAt'> & {
  isUsed: 0 | 1;
  activatedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type PracticeRow = Omit<PracticeRecord, 'resultSummary' | 'createdAt'> & {
  resultSummary: string | null;
  createdAt: string;
};

type UserListRow = UserRow & { practiceCount: number };
type LicenseJoinedRow = LicenseRow & { joinedUser: string | null };
type PracticeJoinedRow = PracticeRow & { joinedUser: string };

const USER_JOINED_JSON = `json_object(
  'id', u."id", 'name', u."name", 'phone', u."phone", 'school', u."school",
  'grade', u."grade", 'className', u."className", 'isExpert', u."isExpert",
  'createdAt', u."createdAt", 'updatedAt', u."updatedAt"
)`;

const LICENSE_JOIN = `SELECT c.*, CASE WHEN u."id" IS NOT NULL THEN ${USER_JOINED_JSON} END AS "joinedUser"
  FROM "XqdQuiz_LicenseCode" c LEFT JOIN "XqdQuiz_User" u ON c."userId" = u."id"`;

function readUser(row: UserRow): UserRecord {
  return {
    ...row,
    isExpert: row.isExpert === 1,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt)
  };
}

function readLicense(row: LicenseRow): LicenseRecord {
  return {
    ...row,
    isUsed: row.isUsed === 1,
    activatedAt: row.activatedAt === null ? null : new Date(row.activatedAt),
    expiresAt: row.expiresAt === null ? null : new Date(row.expiresAt),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt)
  };
}

function readPractice(row: PracticeRow): PracticeRecord {
  return {
    ...row,
    resultSummary: row.resultSummary === null ? null : JSON.parse(row.resultSummary),
    createdAt: new Date(row.createdAt)
  };
}

function readJoinedLicense({ joinedUser, ...row }: LicenseJoinedRow): LicenseWithUser {
  return { ...readLicense(row), user: joinedUser === null ? null : readUser(JSON.parse(joinedUser) as UserRow) };
}

export function createD1Store(db: D1Binding): QuizStore {
  async function totalRows(table: 'User' | 'LicenseCode' | 'PracticeRecord'): Promise<number> {
    const row = await db.prepare('SELECT COUNT(*) AS total FROM "XqdQuiz_' + table + '"').first<{ total: number }>();
    return row?.total ?? 0;
  }

  async function attachLicenseUser(row: LicenseRow | null): Promise<LicenseWithUser | null> {
    if (!row) return null;
    const user = row.userId === null
      ? null
      : await db.prepare('SELECT * FROM "XqdQuiz_User" WHERE "id" = ?').bind(row.userId).first<UserRow>();
    return { ...readLicense(row), user: user ? readUser(user) : null };
  }

  return {
    async upsertUser(input: UserInput) {
      const now = new Date().toISOString();
      const row = await db.prepare(`
        INSERT INTO "XqdQuiz_User" ("id", "name", "phone", "school", "grade", "className", "createdAt", "updatedAt")
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT ("phone") DO UPDATE SET
          "name" = excluded."name",
          "school" = excluded."school",
          "grade" = excluded."grade",
          "className" = excluded."className",
          "updatedAt" = excluded."updatedAt"
        RETURNING *
      `).bind(randomUUID(), input.name, input.phone, input.school, input.grade, input.className, now, now).first<UserRow>();
      if (!row) throw new Error('D1 未返回已保存学员');
      return readUser(row);
    },

    async findUserByPhone(phone: string) {
      const row = await db.prepare('SELECT * FROM "XqdQuiz_User" WHERE "phone" = ?').bind(phone).first<UserRow>();
      return row ? readUser(row) : null;
    },

    async findLicenseByCode(code: string) {
      const row = await db.prepare(LICENSE_JOIN + ' WHERE c."code" = ?').bind(code).first<LicenseJoinedRow>();
      return row ? readJoinedLicense(row) : null;
    },

    async findLicenseById(id: string) {
      const row = await db.prepare(LICENSE_JOIN + ' WHERE c."id" = ?').bind(id).first<LicenseJoinedRow>();
      return row ? readJoinedLicense(row) : null;
    },

    async listLicensesByUser(userId: string) {
      const result = await db.prepare(
        LICENSE_JOIN + ' WHERE c."userId" = ? ORDER BY c."updatedAt" DESC'
      ).bind(userId).all<LicenseJoinedRow>();
      return result.results.map(readJoinedLicense);
    },

    async activateLicense(id: string, userId: string, now: Date, yearExpiresAt: Date) {
      const timestamp = now.toISOString();
      // 绑定、剩余次数、过期时间都在同一次条件更新中检查，避免两个学员同时抢绑。
      const row = await db.prepare(`
        UPDATE "XqdQuiz_LicenseCode"
        SET "isUsed" = 1,
            "userId" = ?,
            "activatedAt" = COALESCE("activatedAt", ?),
            "expiresAt" = CASE
              WHEN "type" = 'UNLIMITED_1Y' AND "expiresAt" IS NULL THEN ?
              ELSE "expiresAt"
            END,
            "updatedAt" = ?
        WHERE "id" = ?
          AND ("userId" IS NULL OR "userId" = ?)
          AND "remaining" > 0
          AND ("expiresAt" IS NULL OR "expiresAt" >= ?)
        RETURNING *
      `).bind(userId, timestamp, yearExpiresAt.toISOString(), timestamp, id, userId, timestamp).first<LicenseRow>();
      return attachLicenseUser(row);
    },

    async consumePractice(id: string, userId: string, now: Date) {
      const timestamp = now.toISOString();
      // 剩余次数大于零才扣减，让并发请求共享同一个原子条件。
      const row = await db.prepare(`
        UPDATE "XqdQuiz_LicenseCode"
        SET "remaining" = "remaining" - 1, "updatedAt" = ?
        WHERE "id" = ?
          AND "userId" = ?
          AND "type" = 'PAID_5'
          AND "remaining" > 0
          AND ("expiresAt" IS NULL OR "expiresAt" >= ?)
        RETURNING *
      `).bind(timestamp, id, userId, timestamp).first<LicenseRow>();
      return attachLicenseUser(row);
    },

    async createPractice(input: NewPracticeRecord) {
      const row = await db.prepare(`
        INSERT INTO "XqdQuiz_PracticeRecord" (
          "id", "userId", "licenseCodeId", "track", "studentGroup", "score",
          "totalScore", "questionCount", "durationSec", "resultSummary"
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING *
      `).bind(
        randomUUID(),
        input.userId,
        input.licenseCodeId ?? null,
        input.track,
        input.studentGroup,
        input.score,
        input.totalScore,
        input.questionCount,
        input.durationSec ?? null,
        input.resultSummary == null ? null : JSON.stringify(input.resultSummary)
      ).first<PracticeRow>();
      if (!row) throw new Error('D1 未返回已保存练习记录');
      return readPractice(row);
    },

    async createLicenses(inputs: NewLicense[]) {
      if (inputs.length === 0) return [];
      if (inputs.length > 200) throw new Error('一次最多生成 200 个授权码');
      const now = new Date().toISOString();
      const records = inputs.map(input => ({ ...input, id: randomUUID() }));
      // 用一个绑定参数传入整批数据，避免触及 D1 单条 SQL 的参数数量上限。
      const [result] = await db.batch<LicenseRow>([
        db.prepare(`
          INSERT INTO "XqdQuiz_LicenseCode" ("id", "code", "type", "remaining", "createdAt", "updatedAt")
          SELECT json_extract(value, '$.id'), json_extract(value, '$.code'),
                 json_extract(value, '$.type'), json_extract(value, '$.remaining'), ?2, ?2
          FROM json_each(?1)
          RETURNING *
        `).bind(JSON.stringify(records), now)
      ]);
      const byId = new Map(result.results.map(row => [row.id, row]));
      return records.map(({ id }) => {
        const row = byId.get(id);
        if (!row) throw new Error('D1 未返回已生成授权码');
        return readLicense(row);
      });
    },

    async listLicenses(page: PageInput) {
      const [rows, totalItems] = await Promise.all([
        db.prepare(LICENSE_JOIN + ' ORDER BY c."createdAt" DESC, c."id" DESC LIMIT ? OFFSET ?')
          .bind(page.take, page.skip).all<LicenseJoinedRow>(),
        totalRows('LicenseCode')
      ]);
      return { data: rows.results.map(readJoinedLicense), totalItems };
    },

    async listUsers(page: PageInput) {
      const [rows, totalItems] = await Promise.all([
        db.prepare(`
          SELECT u.*, (SELECT COUNT(*) FROM "XqdQuiz_PracticeRecord" r WHERE r."userId" = u."id") AS "practiceCount"
          FROM "XqdQuiz_User" u ORDER BY u."createdAt" DESC, u."id" DESC LIMIT ? OFFSET ?
        `).bind(page.take, page.skip).all<UserListRow>(),
        totalRows('User')
      ]);
      if (rows.results.length === 0) return { data: [], totalItems };

      const licenses = await db.prepare(`
        SELECT * FROM "XqdQuiz_LicenseCode"
        WHERE "userId" IN (SELECT value FROM json_each(?))
        ORDER BY "createdAt" DESC, "id" DESC
      `).bind(JSON.stringify(rows.results.map(row => row.id))).all<LicenseRow>();
      const licensesByUser = new Map<string | null, LicenseRecord[]>();
      for (const row of licenses.results) {
        const userLicenses = licensesByUser.get(row.userId) ?? [];
        userLicenses.push(readLicense(row));
        licensesByUser.set(row.userId, userLicenses);
      }
      const data = rows.results.map(({ practiceCount, ...row }) => ({
        ...readUser(row),
        licenseCodes: licensesByUser.get(row.id) ?? [],
        _count: { practiceRecords: practiceCount }
      }));
      return { data, totalItems };
    },

    async updateUserExpert(id: string, isExpert: boolean) {
      const row = await db.prepare(`
        UPDATE "XqdQuiz_User" SET "isExpert" = ?, "updatedAt" = ? WHERE "id" = ? RETURNING *
      `).bind(isExpert ? 1 : 0, new Date().toISOString(), id).first<UserRow>();
      if (!row) return null;

      const [licenses, practice] = await Promise.all([
        db.prepare('SELECT * FROM "XqdQuiz_LicenseCode" WHERE "userId" = ? ORDER BY "createdAt" DESC, "id" DESC')
          .bind(id).all<LicenseRow>(),
        db.prepare('SELECT COUNT(*) AS total FROM "XqdQuiz_PracticeRecord" WHERE "userId" = ?').bind(id).first<{ total: number }>()
      ]);
      return {
        ...readUser(row),
        licenseCodes: licenses.results.map(readLicense),
        _count: { practiceRecords: practice?.total ?? 0 }
      };
    },

    async listPracticeRecords(page: PageInput) {
      const [rows, totalItems] = await Promise.all([
        db.prepare(`
          SELECT r.*, ${USER_JOINED_JSON} AS "joinedUser"
          FROM "XqdQuiz_PracticeRecord" r JOIN "XqdQuiz_User" u ON r."userId" = u."id"
          ORDER BY r."createdAt" DESC, r."id" DESC LIMIT ? OFFSET ?
        `).bind(page.take, page.skip).all<PracticeJoinedRow>(),
        totalRows('PracticeRecord')
      ]);
      const data = rows.results.map(({ joinedUser, ...row }) => ({
        ...readPractice(row),
        user: readUser(JSON.parse(joinedUser) as UserRow)
      }));
      return { data, totalItems };
    }
  };
}
