module.exports = async (req, res) => {
  if (String(req.query?.cc_route || '') === 'self-study-grade') {
    const { handleSelfStudyGrade } = require('../server/chat/self-study-grade');
    return handleSelfStudyGrade(req, res);
  }
  const { handleAdminRequest } = await import('../server/admin/api.mjs');
  return handleAdminRequest(req, res);
};
