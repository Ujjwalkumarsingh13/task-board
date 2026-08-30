const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');
const { db } = require('../config/db');

function setupSocket(io) {
  // Verify the JWT sent by the client when it connects
  io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) return next(new Error('Not authenticated'));

    try {
      socket.user = jwt.verify(token, JWT_SECRET);
      next();
    } catch (err) {
      next(new Error('Invalid or expired session'));
    }
  });

  io.on('connection', (socket) => {
    // Every user gets a private room for personal notifications
    socket.join(`user:${socket.user.id}`);

    // Client asks to join a specific project's room once it opens that board
    socket.on('join_project', (projectId) => {
      const isMember = db
        .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
        .get(projectId, socket.user.id);

      if (isMember) socket.join(`project:${projectId}`);
    });

    socket.on('leave_project', (projectId) => {
      socket.leave(`project:${projectId}`);
    });
  });
}

module.exports = { setupSocket };
