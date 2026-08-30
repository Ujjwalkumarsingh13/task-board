const { db } = require('../config/db');

/**
 * Creates a notification for a user and, if an io instance is passed,
 * emits it immediately to that user's personal socket room so it shows
 * up live without a page refresh.
 */
function notify(io, { userId, message, projectId = null, taskId = null }) {
  // Don't notify someone about their own action
  const result = db
    .prepare(
      'INSERT INTO notifications (user_id, message, project_id, task_id) VALUES (?,?,?,?)'
    )
    .run(userId, message, projectId, taskId);

  const notification = db.prepare('SELECT * FROM notifications WHERE id = ?').get(result.lastInsertRowid);

  if (io) {
    io.to(`user:${userId}`).emit('notification:new', notification);
  }

  return notification;
}

module.exports = { notify };
