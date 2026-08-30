const express = require('express');
const { db } = require('../config/db');
const { authMiddleware } = require('../middleware/auth');
const { notify } = require('../utils/notify');

const router = express.Router();

router.use(authMiddleware);

// Confirms the current user can see this task (i.e. is a member of its project)
function loadTaskForMember(req, res, next) {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.taskId);
  if (!task) return res.status(404).json({ error: 'Task not found.' });

  const isMember = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(task.project_id, req.user.id);
  if (!isMember) return res.status(404).json({ error: 'Task not found.' });

  req.task = task;
  next();
}

// GET /api/tasks/:taskId/comments
router.get('/tasks/:taskId/comments', loadTaskForMember, (req, res) => {
  const comments = db
    .prepare(
      `SELECT cm.*, u.name as author_name
       FROM comments cm JOIN users u ON u.id = cm.user_id
       WHERE cm.task_id = ?
       ORDER BY cm.created_at ASC`
    )
    .all(req.params.taskId);
  res.json(comments);
});

// POST /api/tasks/:taskId/comments { content }
router.post('/tasks/:taskId/comments', loadTaskForMember, (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Comment cannot be empty.' });

  const result = db
    .prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?,?,?)')
    .run(req.task.id, req.user.id, content.trim());

  const comment = db
    .prepare(
      `SELECT cm.*, u.name as author_name FROM comments cm JOIN users u ON u.id = cm.user_id WHERE cm.id = ?`
    )
    .get(result.lastInsertRowid);

  const io = req.app.get('io');
  io.to(`project:${req.task.project_id}`).emit('comment:added', comment);

  // Notify the task's assignee and creator (if they're not the one commenting)
  const notifyTargets = new Set();
  if (req.task.assignee_id) notifyTargets.add(req.task.assignee_id);
  notifyTargets.add(req.task.created_by);
  notifyTargets.delete(req.user.id);

  notifyTargets.forEach((userId) => {
    notify(io, {
      userId,
      message: `${req.user.name} commented on "${req.task.title}"`,
      projectId: req.task.project_id,
      taskId: req.task.id,
    });
  });

  res.status(201).json(comment);
});

module.exports = router;
