import core from '../../functions/writing-grading-core.js';

export async function gradeAttempt(db, Timestamp, userId, attemptId) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_CHAT_API_KEY;
  if (!apiKey) return false;
  await core.processDueWritingSubmissions({
    db, Timestamp, apiKey, scope: { userId, attemptId },
    model: process.env.GEMINI_GRADING_MODEL || process.env.GEMINI_MODEL || core.DEFAULT_MODEL
  });
  return true;
}
