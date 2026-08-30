const express = require('express');
const { db } = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { requireProjectMember } = require('../middleware/project');
const { notify } = require('../utils/notify');

const router = express.Router();

router.use(authMiddleware);

// GET /api/projects/:projectId/tasks - full board for a project
router.get('/projects/:projectId/tasks', requireProjectMember, (req, res) => {
  const tasks = db
    .prepare(
      `SELECT t.*, u.name as assignee_name, c.name as creator_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       JOIN users c ON c.id = t.created_by
       WHERE t.project_id = ?
       ORDER BY t.created_at DESC`
    )
    .all(req.projectId);
  res.json(tasks);
});

// POST /api/projects/:projectId/tasks - create a task on the board
router.post('/projects/:projectId/tasks', requireProjectMember, (req, res) => {
  const { title, description, assignee_id, due_date } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Task title is required.' });

  if (assignee_id) {
    const isMember = db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(req.projectId, assignee_id);
    if (!isMember) return res.status(400).json({ error: 'Assignee must be a member of this project.' });
  }

  const result = db
    .prepare(
      `INSERT INTO tasks (project_id, title, description, assignee_id, due_date, created_by)
       VALUES (?,?,?,?,?,?)`
    )
    .run(req.projectId, title.trim(), description || '', assignee_id || null, due_date || null, req.user.id);

  const task = db
    .prepare(
      `SELECT t.*, u.name as assignee_name, c.name as creator_name
       FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
       JOIN users c ON c.id = t.created_by WHERE t.id = ?`
    )
    .get(result.lastInsertRowid);

  const io = req.app.get('io');
  io.to(`project:${req.projectId}`).emit('task:created', task);

  if (assignee_id && Number(assignee_id) !== req.user.id) {
    notify(io, {
      userId: assignee_id,
      message: `${req.user.name} assigned you a task: "${task.title}"`,
      projectId: req.projectId,
      taskId: task.id,
    });
  }

  res.status(201).json(task);
});

// Helper: load a task and confirm the current user is a member of its project.
// Used by the /tasks/:taskId routes below, which don't have projectId in the URL.
function loadTaskForMember(req, res, next) {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.taskId);
  if (!task) return res.status(404).json({ error: 'Task not found.' });

  const isMember = db
    .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(task.project_id, req.user.id);
  if (!isMember) return res.status(404).json({ error: 'Task not found.' });

  req.task = task;
  req.membership = isMember;
  next();
}

// PUT /api/tasks/:taskId - update status, assignee, title, description, due date
router.put('/tasks/:taskId', loadTaskForMember, (req, res) => {
  const { title, description, status, assignee_id, due_date } = req.body;
  const t = req.task;

  const validStatuses = ['todo', 'in_progress', 'done'];
  const newStatus = status && validStatuses.includes(status) ? status : t.status;

  if (assignee_id) {
    const isMember = db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(t.project_id, assignee_id);
    if (!isMember) return res.status(400).json({ error: 'Assignee must be a member of this project.' });
  }

  const newAssignee = assignee_id !== undefined ? (assignee_id || null) : t.assignee_id;

  db.prepare(
    `UPDATE tasks SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ? WHERE id = ?`
  ).run(
    title !== undefined ? title.trim() : t.title,
    description !== undefined ? description : t.description,
    newStatus,
    newAssignee,
    due_date !== undefined ? due_date : t.due_date,
    t.id
  );

  const updated = db
    .prepare(
      `SELECT t.*, u.name as assignee_name, c.name as creator_name
       FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
       JOIN users c ON c.id = t.created_by WHERE t.id = ?`
    )
    .get(t.id);

  const io = req.app.get('io');
  io.to(`project:${t.project_id}`).emit('task:updated', updated);

  // Notify newly assigned person (only if the assignee actually changed and isn't themself).
  // Coerce both sides to Number - newAssignee comes from JSON (string), t.assignee_id from
  // SQLite (number), so a strict !== here would fire on every save, not just real changes.
  if (newAssignee && Number(newAssignee) !== Number(t.assignee_id) && Number(newAssignee) !== req.user.id) {
    notify(io, {
      userId: newAssignee,
      message: `${req.user.name} assigned you a task: "${updated.title}"`,
      projectId: t.project_id,
      taskId: t.id,
    });
  }

  res.json(updated);
});

// DELETE /api/tasks/:taskId - creator, or project owner, can delete
router.delete('/tasks/:taskId', loadTaskForMember, (req, res) => {
  const t = req.task;
  const canDelete = req.membership.role === 'owner' || t.created_by === req.user.id;
  if (!canDelete) return res.status(403).json({ error: 'Only the task creator or project owner can delete this.' });

  db.prepare('DELETE FROM comments WHERE task_id = ?').run(t.id);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);

  const io = req.app.get('io');
  io.to(`project:${t.project_id}`).emit('task:deleted', { id: t.id });

  res.json({ message: 'Task deleted.' });
});

module.exports = router;
