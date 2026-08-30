async function loadProjects() {
  if (!requireLogin()) return;
  const grid = document.getElementById('projectGrid');

  try {
    const projects = await api('/projects');
    if (projects.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          You're not part of any projects yet.
          <div><button class="btn" id="emptyCreateBtn">Create your first project</button></div>
        </div>`;
      document.getElementById('emptyCreateBtn').addEventListener('click', openCreateModal);
      return;
    }

    grid.innerHTML = projects.map(projectCard).join('');
  } catch (e) {
    grid.innerHTML = `<div class="empty-state">Could not load your projects.</div>`;
  }
}

function projectCard(p) {
  return `
    <a class="project-card" href="project.html?id=${p.id}" style="display:block;">
      <div class="project-meta" style="margin-bottom:8px;">
        <span class="role-pill">${p.role}</span>
      </div>
      <h3>${escapeHtml(p.name)}</h3>
      <p>${escapeHtml(p.description || 'No description yet.')}</p>
      <div class="project-meta">
        <span>${p.task_count} task${p.task_count === 1 ? '' : 's'}</span>
        <span>${p.member_count} member${p.member_count === 1 ? '' : 's'}</span>
      </div>
    </a>
  `;
}

function openCreateModal() {
  document.getElementById('createModal').classList.add('open');
  document.getElementById('projectName').focus();
}
function closeCreateModal() {
  document.getElementById('createModal').classList.remove('open');
  document.getElementById('createProjectForm').reset();
  document.getElementById('createErrorBox').classList.remove('show');
}

async function handleCreateProject(e) {
  e.preventDefault();
  const errorBox = document.getElementById('createErrorBox');
  errorBox.classList.remove('show');

  const name = document.getElementById('projectName').value.trim();
  const description = document.getElementById('projectDescription').value.trim();
  const btn = document.getElementById('createSubmitBtn');
  btn.disabled = true;
  btn.textContent = 'Creating…';

  try {
    const project = await api('/projects', { method: 'POST', body: { name, description } });
    window.location.href = `project.html?id=${project.id}`;
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.add('show');
    btn.disabled = false;
    btn.textContent = 'Create project';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadProjects();
  document.getElementById('newProjectBtn').addEventListener('click', openCreateModal);
  document.getElementById('closeCreateModal').addEventListener('click', closeCreateModal);
  document.getElementById('createProjectForm').addEventListener('submit', handleCreateProject);
});
