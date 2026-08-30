const { db } = require('../config/db');

// Attaches req.membership = { role } if the logged-in user belongs to the project
// referenced by req.params.projectId. 404 (not 403) on purpose - don't reveal
// whether a project exists to someone outside it.
function requireProjectMember(req, res, next) {
  const projectId = req.params.projectId || req.params.id;
  const membership = db
    .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, req.user.id);

  if (!membership) return res.status(404).json({ error: 'Project not found.' });

  req.membership = membership;
  req.projectId = Number(projectId);
  next();
}

function requireOwner(req, res, next) {
  if (req.membership.role !== 'owner') {
    return res.status(403).json({ error: 'Only the project owner can do this.' });
  }
  next();
}

module.exports = { requireProjectMember, requireOwner };
