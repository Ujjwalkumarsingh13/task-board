const express = require('express');
const { db } = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { requireProjectMember, requireOwner } = require('../middleware/project');
const { notify } = require('../utils/notify');

const router = express.Router();

router.use(authMiddleware);

// GET /api/projects - all projects the current user belongs to
router.get('/', (req, res) => {
  const projects = db
    .prepare(
      `SELECT p.*, pm.role,
              (SELECT COUNT(*) FROM tasks WHERE project_id = p.id) as task_count,
              (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) as member_count
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user.id);
  res.json(projects);
});

// POST /api/projects - create a project, creator becomes owner
router.post('/', (req, res) => {
  const { name, description } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Project name is required.' });

  const createProject = db.transaction(() => {
    const result = db
      .prepare('INSERT INTO projects (name, description, owner_id) VALUES (?,?,?)')
      .run(name.trim(), description || '', req.user.id);
    db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,?)').run(
      result.lastInsertRowid,
      req.user.id,
      'owner'
    );
    return result.lastInsertRowid;
  });

  const projectId = createProject();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  res.status(201).json(project);
});

// GET /api/projects/:id - project detail + member list (must be a member)
router.get('/:id', requireProjectMember, (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.projectId);
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.email, pm.role
       FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.role = 'owner' DESC, u.name`
    )
    .all(req.projectId);

  res.json({ ...project, members, myRole: req.membership.role });
});

// POST /api/projects/:id/invite { email } - owner adds an existing user by email
router.post('/:id/invite', requireProjectMember, requireOwner, (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required.' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  if (!user) {
    return res.status(404).json({ error: 'No account found with that email. They need to register first.' });
  }

  const already = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(req.projectId, user.id);
  if (already) return res.status(409).json({ error: 'That person is already on this project.' });

  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,?)').run(
    req.projectId,
    user.id,
    'member'
  );

  const project = db.prepare('SELECT name FROM projects WHERE id = ?').get(req.projectId);
  const io = req.app.get('io');
  notify(io, {
    userId: user.id,
    message: `${req.user.name} added you to the project "${project.name}"`,
    projectId: req.projectId,
  });

  res.status(201).json({ message: `${user.name} added to the project.` });
});

// DELETE /api/projects/:id/members/:userId - owner removes a member
router.delete('/:id/members/:userId', requireProjectMember, requireOwner, (req, res) => {
  const targetId = Number(req.params.userId);
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'Owners cannot remove themselves. Delete the project instead.' });
  }
  db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(req.projectId, targetId);
  res.json({ message: 'Member removed.' });
});

module.exports = router;
