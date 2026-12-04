const crypto = require('crypto');
const admin = require('firebase-admin');

class ChatRateLimitError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ChatRateLimitError';
    this.status = 429;
    this.code = 'daily_limit_reached';
    this.remaining = 0;
    this.resetAt = details.resetAt || null;
  }
}

function getVietnamDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const day = `${values.year}-${values.month}-${values.day}`;
  // 17:00 UTC của ngày hiện tại là 00:00 ngày kế tiếp tại Việt Nam (UTC+7).
  const resetAt = new Date(`${day}T17:00:00.000Z`);
  return { day, resetAt: resetAt.toISOString() };
}

function getClientIp(req) {
  return String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim()
    .slice(0, 180);
}

function rateLimitDocumentId(req) {
  const salt = process.env.CHAT_RATE_LIMIT_SALT || process.env.GEMINI_API_KEY || 'chat-rate-limit';
  return crypto.createHash('sha256').update(`${salt}\n${getClientIp(req)}`).digest('hex');
}

function hasFirebaseConfiguration() {
  return ['FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY'].every((name) => Boolean(process.env[name]));
}

function getFirestore() {
  if (!admin.apps.length) {
    if (!hasFirebaseConfiguration()) return null;
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
      })
    });
  }
  return admin.firestore();
}

async function consumeDailyLimit(req, options = {}) {
  const limit = Math.max(1, Math.min(Number(options.limit) || 20, 500));
  const clock = options.now instanceof Date ? options.now : new Date();
  const { day, resetAt } = getVietnamDay(clock);
  const db = options.db === undefined ? getFirestore() : options.db;
  if (!db) return { enforced: false, limit, remaining: null, resetAt };

  const ref = db.collection('chatRateLimits').doc(rateLimitDocumentId(req));
  try {
    const count = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const data = snapshot.exists ? snapshot.data() : {};
      const currentCount = data.day === day ? Math.max(0, Number(data.count) || 0) : 0;
      if (currentCount >= limit) throw new ChatRateLimitError('Bạn đã dùng hết lượt AI hôm nay.', { resetAt });
      const nextCount = currentCount + 1;
      transaction.set(ref, {
        day,
        count: nextCount,
        limit,
        resetAt,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      return nextCount;
    });
    return { enforced: true, limit, remaining: Math.max(0, limit - count), resetAt };
  } catch (error) {
    if (error instanceof ChatRateLimitError) throw error;
    console.warn(`[chat] durable_rate_limit_unavailable: ${String(error?.code || error?.name || 'unknown')}`);
    return { enforced: false, limit, remaining: null, resetAt };
  }
}

module.exports = {
  ChatRateLimitError,
  consumeDailyLimit,
  getVietnamDay,
  rateLimitDocumentId
};
