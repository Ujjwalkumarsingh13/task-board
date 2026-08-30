require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const path = require('path');
const { Server } = require('socket.io');

const { initDB } = require('./config/db');
const { setupSocket } = require('./sockets/socket');

const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const taskRoutes = require('./routes/tasks');
const commentRoutes = require('./routes/comments');
const notificationRoutes = require('./routes/notifications');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Make the socket instance reachable from inside route handlers via req.app.get('io')
app.set('io', io);

initDB();
setupSocket(io);

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api', taskRoutes); // has its own /projects/:projectId/tasks and /tasks/:taskId paths
app.use('/api', commentRoutes); // /tasks/:taskId/comments
app.use('/api/notifications', notificationRoutes);

app.get('/api/*', (req, res) => res.status(404).json({ error: 'Not found' }));

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
