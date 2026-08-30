const projectId = qs('id');
let currentProject = null;
let currentTasks = [];
let currentTaskId = null; // task currently open in the detail modal

const STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };

// ---------- Load ----------
async function loadProject() {
  if (!requireLogin()) return;
  if (!projectId) {
    document.getElementById('boardArea').innerHTML = `<div class="empty-state">No project specified.</div>`;
    return;
  }

  try {
    currentProject = await api(`/projects/${projectId}`);
    document.title = `${currentProject.name} — TaskBoard`;
    document.getElementById('projectName').textContent = currentProject.name;
    document.getElementById('projectDescription').textContent = currentProject.description || '';

    renderMembers();
    if (currentProject.myRole === 'owner') {
      document.getElementById('inviteBtn').style.display = 'inline-block';
    }

    await loadTasks();
    joinSocketRoom();
  } catch (e) {
    document.getElementById('boardArea').innerHTML = `<div class="empty-state">Project not found or you don't have access.</div>`;
  }
}

async function loadTasks() {
  currentTasks = await api(`/projects/${projectId}/tasks`);
  renderBoard();
}

function joinSocketRoom() {
  const socket = connectSocket();
  if (!socket) return;
  socket.emit('join_project', projectId);

  socket.off('task:created').on('task:created', (task) => {
    currentTasks.unshift(task);
    renderBoard();
  });
  socket.off('task:updated').on('task:updated', (task) => {
    const idx = currentTasks.findIndex((t) => t.id === task.id);
    if (idx !== -1) currentTasks[idx] = task;
    renderBoard();
    if (currentTaskId === task.id) renderTaskDetailFields(task);
  });
  socket.off('task:deleted').on('task:deleted', ({ id }) => {
    currentTasks = currentTasks.filter((t) => t.id !== id);
    renderBoard();
    if (currentTaskId === id) closeTaskModal();
  });
  socket.off('comment:added').on('comment:added', (comment) => {
    if (currentTaskId === comment.task_id) appendComment(comment);
  });
}

// ---------- Board rendering ----------
function renderBoard() {
  ['todo', 'in_progress', 'done'].forEach((status) => {
    const tasksForColumn = currentTasks.filter((t) => t.status === status);
    document.getElementById(`count-${status}`).textContent = tasksForColumn.length;
    const container = document.getElementById(`cards-${status}`);
    container.innerHTML = tasksForColumn.map(taskCardHtml).join('');

    container.querySelectorAll('.task-card').forEach((card) => {
      card.addEventListener('click', () => openTaskModal(Number(card.dataset.id)));
      card.addEventListener('dragstart', (e) => {
        card.classList.add('dragging');
        e.dataTransfer.setData('text/plain', card.dataset.id);
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
    });
  });
}

function taskCardHtml(t) {
  const overdue = t.status !== 'done' && isOverdue(t.due_date);
  return `
    <div class="task-card" draggable="true" data-id="${t.id}">
      <h4>${escapeHtml(t.title)}</h4>
      <div class="task-meta-row">
        ${t.assignee_name ? `<span class="assignee-chip">${escapeHtml(t.assignee_name)}</span>` : '<span></span>'}
        ${t.due_date ? `<span class="due-chip ${overdue ? 'overdue' : ''}">${formatDate(t.due_date)}</span>` : ''}
      </div>
    </div>
  `;
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- Drag and drop columns ----------
function setupColumnDropzones() {
  document.querySelectorAll('.column').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const taskId = Number(e.dataTransfer.getData('text/plain'));
      const newStatus = col.dataset.status;
      const task = currentTasks.find((t) => t.id === taskId);
      if (!task || task.status === newStatus) return;

      // Optimistic update so the drag feels instant
      task.status = newStatus;
      renderBoard();
      try {
        await api(`/tasks/${taskId}`, { method: 'PUT', body: { status: newStatus } });
      } catch (err) {
        await loadTasks(); // revert to server truth if it failed
      }
    });
  });
}

// ---------- Create task ----------
function openCreateTaskModal(status) {
  document.getElementById('newTaskStatus').value = status;
  populateAssigneeSelect('newTaskAssignee');
  document.getElementById('createTaskModal').classList.add('open');
  document.getElementById('newTaskTitle').focus();
}
function closeCreateTaskModal() {
  document.getElementById('createTaskModal').classList.remove('open');
  document.getElementById('createTaskForm').reset();
  document.getElementById('createTaskError').classList.remove('show');
}

async function handleCreateTask(e) {
  e.preventDefault();
  const errorBox = document.getElementById('createTaskError');
  errorBox.classList.remove('show');

  const title = document.getElementById('newTaskTitle').value.trim();
  const description = document.getElementById('newTaskDesc').value.trim();
  const assignee_id = document.getElementById('newTaskAssignee').value || null;
  const due_date = document.getElementById('newTaskDue').value || null;
  const status = document.getElementById('newTaskStatus').value;

  const btn = document.getElementById('createTaskSubmit');
  btn.disabled = true;
  btn.textContent = 'Adding…';

  try {
    const task = await api(`/projects/${projectId}/tasks`, {
      method: 'POST',
      body: { title, description, assignee_id, due_date },
    });
    if (status !== 'todo') {
      await api(`/tasks/${task.id}`, { method: 'PUT', body: { status } });
    }
    closeCreateTaskModal();
    await loadTasks();
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.add('show');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Add task';
  }
}

// ---------- Task detail modal ----------
async function openTaskModal(taskId) {
  currentTaskId = taskId;
  const task = currentTasks.find((t) => t.id === taskId);
  if (!task) return;

  populateAssigneeSelect('detailAssignee');
  renderTaskDetailFields(task);

  const canDelete = currentProject.myRole === 'owner' || task.created_by === getUser().id;
  document.getElementById('deleteTaskBtn').style.display = canDelete ? 'inline-block' : 'none';

  document.getElementById('taskDetailModal').classList.add('open');
  await loadComments(taskId);
}

function renderTaskDetailFields(task) {
  document.getElementById('detailTitle').textContent = task.title;
  document.getElementById('detailDesc').textContent = task.description || 'No description.';
  document.getElementById('detailStatus').value = task.status;
  document.getElementById('detailAssignee').value = task.assignee_id || '';
  document.getElementById('detailDue').value = task.due_date || '';
  document.getElementById('detailCreator').textContent = task.creator_name;
}

function closeTaskModal() {
  document.getElementById('taskDetailModal').classList.remove('open');
  currentTaskId = null;
}

async function handleDetailFieldChange() {
  if (!currentTaskId) return;
  const status = document.getElementById('detailStatus').value;
  const assignee_id = document.getElementById('detailAssignee').value || null;
  const due_date = document.getElementById('detailDue').value || null;

  try {
    await api(`/tasks/${currentTaskId}`, { method: 'PUT', body: { status, assignee_id, due_date } });
    await loadTasks();
  } catch (err) {
    alert(err.message);
  }
}

async function handleDeleteTask() {
  if (!currentTaskId) return;
  if (!confirm('Delete this task? This cannot be undone.')) return;
  try {
    await api(`/tasks/${currentTaskId}`, { method: 'DELETE' });
    closeTaskModal();
    await loadTasks();
  } catch (err) {
    alert(err.message);
  }
}

// ---------- Comments ----------
async function loadComments(taskId) {
  const list = document.getElementById('commentList');
  list.innerHTML = `<div class="spinner-note" style="padding:10px;">Loading comments…</div>`;
  try {
    const comments = await api(`/tasks/${taskId}/comments`);
    list.innerHTML = '';
    comments.forEach(appendComment);
    if (comments.length === 0) list.innerHTML = `<div style="color:var(--muted); font-size:13px; padding:8px 0;">No comments yet.</div>`;
  } catch (err) {
    list.innerHTML = `<div style="color:var(--muted); font-size:13px;">Could not load comments.</div>`;
  }
}

function appendComment(comment) {
  if (comment.task_id !== currentTaskId) return;
  const list = document.getElementById('commentList');
  if (list.querySelector('.spinner-note') || list.textContent.includes('No comments yet')) list.innerHTML = '';

  const div = document.createElement('div');
  div.className = 'comment-item';
  div.innerHTML = `
    <span class="author">${escapeHtml(comment.author_name)}</span><span class="time">${timeAgo(comment.created_at)}</span>
    <div class="content">${escapeHtml(comment.content)}</div>
  `;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

async function handlePostComment(e) {
  e.preventDefault();
  if (!currentTaskId) return;
  const input = document.getElementById('commentInput');
  const content = input.value.trim();
  if (!content) return;

  try {
    await api(`/tasks/${currentTaskId}/comments`, { method: 'POST', body: { content } });
    input.value = '';
  } catch (err) {
    alert(err.message);
  }
}

// ---------- Members / invite ----------
function renderMembers() {
  const list = document.getElementById('memberList');
  list.innerHTML = currentProject.members
    .map(
      (m) => `
      <div class="member-row">
        <div>
          <div class="name">${escapeHtml(m.name)} ${m.role === 'owner' ? '<span class="role-pill">owner</span>' : ''}</div>
          <div class="email">${escapeHtml(m.email)}</div>
        </div>
        ${
          currentProject.myRole === 'owner' && m.role !== 'owner'
            ? `<button class="btn small outline remove-member-btn" data-id="${m.id}">Remove</button>`
            : ''
        }
      </div>
    `
    )
    .join('');

  list.querySelectorAll('.remove-member-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Remove this member from the project?')) return;
      await api(`/projects/${projectId}/members/${btn.dataset.id}`, { method: 'DELETE' });
      currentProject = await api(`/projects/${projectId}`);
      renderMembers();
    });
  });
}

function populateAssigneeSelect(selectId) {
  const select = document.getElementById(selectId);
  select.innerHTML = '<option value="">Unassigned</option>' +
    currentProject.members.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('');
}

function openInviteModal() {
  document.getElementById('inviteModal').classList.add('open');
  document.getElementById('inviteEmail').focus();
}
function closeInviteModal() {
  document.getElementById('inviteModal').classList.remove('open');
  document.getElementById('inviteForm').reset();
  document.getElementById('inviteError').classList.remove('show');
  document.getElementById('inviteSuccess').classList.remove('show');
}

async function handleInvite(e) {
  e.preventDefault();
  const errorBox = document.getElementById('inviteError');
  const successBox = document.getElementById('inviteSuccess');
  errorBox.classList.remove('show');
  successBox.classList.remove('show');

  const email = document.getElementById('inviteEmail').value.trim();
  try {
    const result = await api(`/projects/${projectId}/invite`, { method: 'POST', body: { email } });
    successBox.textContent = result.message;
    successBox.classList.add('show');
    document.getElementById('inviteForm').reset();
    currentProject = await api(`/projects/${projectId}`);
    renderMembers();
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.add('show');
  }
}

// ---------- Wire everything up ----------
document.addEventListener('DOMContentLoaded', () => {
  loadProject();
  setupColumnDropzones();

  document.querySelectorAll('.add-task-btn').forEach((btn) => {
    btn.addEventListener('click', () => openCreateTaskModal(btn.dataset.status));
  });
  document.getElementById('closeCreateTaskModal').addEventListener('click', closeCreateTaskModal);
  document.getElementById('createTaskForm').addEventListener('submit', handleCreateTask);

  document.getElementById('closeTaskDetailModal').addEventListener('click', closeTaskModal);
  document.getElementById('detailStatus').addEventListener('change', handleDetailFieldChange);
  document.getElementById('detailAssignee').addEventListener('change', handleDetailFieldChange);
  document.getElementById('detailDue').addEventListener('change', handleDetailFieldChange);
  document.getElementById('deleteTaskBtn').addEventListener('click', handleDeleteTask);
  document.getElementById('commentForm').addEventListener('submit', handlePostComment);

  document.getElementById('inviteBtn').addEventListener('click', openInviteModal);
  document.getElementById('closeInviteModal').addEventListener('click', closeInviteModal);
  document.getElementById('inviteForm').addEventListener('submit', handleInvite);
});
