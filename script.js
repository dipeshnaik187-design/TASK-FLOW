/**
 * TaskFlow — Vanilla JavaScript To-Do List Application
 *
 * Features:
 * 1. Create tasks with a required name and optional due date.
 * 2. Read & render tasks cleanly with XSS-safe DOM nodes.
 * 3. Update existing tasks inline (title and due date).
 * 4. Delete tasks with one-click Undo recovery, plus Clear Completed.
 * 5. Toggle task completion status (pending <-> completed).
 * 6. Filter by All, Pending, or Completed, plus search and sort.
 * 7. Dashboard summary showing Total, Pending, Completed counts & progress rate.
 * 8. Persistent storage via browser localStorage.
 */

'use strict';

// ============================================================================
// Constants & Storage Keys
// ============================================================================
const STORAGE_KEYS = {
  TASKS: 'taskflow_tasks',
  FILTER: 'taskflow_filter',
  SORT: 'taskflow_sort',
};

const VALID_FILTERS = ['all', 'pending', 'completed'];

// ============================================================================
// Application State
// ============================================================================
const state = {
  tasks: [],
  filter: 'all',
  sort: 'newest',
  searchQuery: '',
  editingTaskId: null,
  lastDeleted: null, // { task, index }
  toastTimerId: null,
};

// ============================================================================
// DOM Element References
// ============================================================================
const dom = {
  todayDateLabel: document.getElementById('today-date-label'),

  // Dashboard counters
  statTotal: document.getElementById('stat-total'),
  statPending: document.getElementById('stat-pending'),
  statCompleted: document.getElementById('stat-completed'),
  statProgressPercent: document.getElementById('stat-progress-percent'),
  progressTrack: document.querySelector('.progress-track'),
  progressFill: document.getElementById('progress-fill'),

  // Mobile counters
  mobileStatTotal: document.getElementById('mobile-stat-total'),
  mobileStatPending: document.getElementById('mobile-stat-pending'),
  mobileStatCompleted: document.getElementById('mobile-stat-completed'),

  // Sidebar & tab counts
  sidebarCountAll: document.getElementById('sidebar-count-all'),
  sidebarCountPending: document.getElementById('sidebar-count-pending'),
  sidebarCountCompleted: document.getElementById('sidebar-count-completed'),
  tabCountAll: document.getElementById('tab-count-all'),
  tabCountPending: document.getElementById('tab-count-pending'),
  tabCountCompleted: document.getElementById('tab-count-completed'),

  // Create form
  taskForm: document.getElementById('task-form'),
  taskTitleInput: document.getElementById('task-title-input'),
  taskDateInput: document.getElementById('task-date-input'),
  formError: document.getElementById('form-error'),
  focusNewTaskBtn: document.getElementById('focus-new-task-btn'),

  // Filters, search, sort & actions
  filterTabs: document.querySelectorAll('.filter-tab'),
  sidebarViewButtons: document.querySelectorAll('.view-link'),
  topbarFilterLinks: document.querySelectorAll('[data-nav-filter]'),
  searchInput: document.getElementById('search-input'),
  sortSelect: document.getElementById('sort-select'),
  clearCompletedBtn: document.getElementById('clear-completed-btn'),

  // List & empty state
  taskList: document.getElementById('task-list'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyDescription: document.getElementById('empty-description'),
  emptyActionBtn: document.getElementById('empty-action-btn'),

  // Toast
  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toast-message'),
  toastUndoBtn: document.getElementById('toast-undo-btn'),
};

// ============================================================================
// Date & Formatting Utilities
// ============================================================================

/**
 * Returns today's local calendar date in YYYY-MM-DD format.
 */
function getTodayIsoString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Adds a number of days to today's date and returns YYYY-MM-DD.
 * Used for seeding helpful default dates on initial visit.
 */
function getOffsetIsoDate(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a YYYY-MM-DD string into a local Date object without UTC shift.
 */
function parseLocalIsoDate(isoDateString) {
  if (!isoDateString || !/^\d{4}-\d{2}-\d{2}$/.test(isoDateString)) {
    return null;
  }
  const [year, month, day] = isoDateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Formats a YYYY-MM-DD string as a readable short date (e.g., "Dec 04, 2026").
 */
function formatDisplayDate(isoDateString) {
  const localDate = parseLocalIsoDate(isoDateString);
  if (!localDate) return '';
  return localDate.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

/**
 * Evaluates due-date urgency relative to today's local calendar date.
 */
function getDueStatus(task) {
  if (task.completed) {
    return { label: 'Completed', className: 'meta-status-completed' };
  }
  if (!task.dueDate) {
    return { label: 'Pending', className: 'meta-status-pending' };
  }

  const today = getTodayIsoString();
  if (task.dueDate < today) {
    return { label: 'Overdue', className: 'meta-status-overdue' };
  }
  if (task.dueDate === today) {
    return { label: 'Due Today', className: 'meta-status-today' };
  }
  return { label: 'Pending', className: 'meta-status-pending' };
}

/**
 * Generates a unique task ID.
 */
function createTaskId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// ============================================================================
// LocalStorage Persistence
// ============================================================================

/**
 * Loads tasks and UI preferences from localStorage.
 * Seeds starter tasks only if no task array has ever been stored.
 */
function loadFromStorage() {
  try {
    const rawTasks = localStorage.getItem(STORAGE_KEYS.TASKS);

    if (rawTasks === null) {
      // Seed clean starter tasks on first launch so the dashboard is immediately useful
      state.tasks = [
        {
          id: createTaskId(),
          title: 'Review weekly project milestones',
          dueDate: getTodayIsoString(),
          completed: false,
          createdAt: Date.now() - 300000,
        },
        {
          id: createTaskId(),
          title: 'Prepare design handoff notes for engineering',
          dueDate: getOffsetIsoDate(2),
          completed: false,
          createdAt: Date.now() - 200000,
        },
        {
          id: createTaskId(),
          title: 'Organize Q4 sprint backlog',
          dueDate: '',
          completed: true,
          createdAt: Date.now() - 100000,
        },
      ];
      saveTasksToStorage();
    } else {
      const parsed = JSON.parse(rawTasks);
      state.tasks = Array.isArray(parsed)
        ? parsed.filter((item) => item && typeof item.title === 'string')
        : [];
    }

    const savedFilter = localStorage.getItem(STORAGE_KEYS.FILTER);
    if (savedFilter && VALID_FILTERS.includes(savedFilter)) {
      state.filter = savedFilter;
    }

    const savedSort = localStorage.getItem(STORAGE_KEYS.SORT);
    if (savedSort && ['newest', 'due-asc', 'name-asc'].includes(savedSort)) {
      state.sort = savedSort;
      dom.sortSelect.value = savedSort;
    }
  } catch (error) {
    console.error('Failed to read from localStorage:', error);
    state.tasks = [];
  }
}

/**
 * Saves the current task array to localStorage.
 */
function saveTasksToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(state.tasks));
  } catch (error) {
    console.error('Failed to save tasks to localStorage:', error);
  }
}

/**
 * Saves filter and sort preferences to localStorage.
 */
function savePreferencesToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.FILTER, state.filter);
    localStorage.setItem(STORAGE_KEYS.SORT, state.sort);
  } catch (error) {
    console.error('Failed to save preferences to localStorage:', error);
  }
}

// ============================================================================
// CRUD Operations
// ============================================================================

/**
 * Creates a new task and persists it.
 */
function addTask(title, dueDate) {
  const trimmedTitle = title.trim();
  if (!trimmedTitle) {
    return false;
  }

  const newTask = {
    id: createTaskId(),
    title: trimmedTitle,
    dueDate: dueDate || '',
    completed: false,
    createdAt: Date.now(),
  };

  state.tasks.unshift(newTask);
  saveTasksToStorage();

  // If the user is currently viewing only Completed tasks, switch to All
  // so they immediately see their newly created pending task.
  if (state.filter === 'completed') {
    setFilter('all');
  } else {
    render();
  }

  return true;
}

/**
 * Toggles a task's completed state.
 */
function toggleTaskCompletion(taskId) {
  const target = state.tasks.find((task) => task.id === taskId);
  if (!target) return;

  target.completed = !target.completed;
  saveTasksToStorage();
  render();
}

/**
 * Enters inline edit mode for a task.
 */
function startEditingTask(taskId) {
  state.editingTaskId = taskId;
  render();

  const editInput = document.getElementById(`edit-title-${taskId}`);
  if (editInput) {
    editInput.focus();
    editInput.setSelectionRange(editInput.value.length, editInput.value.length);
  }
}

/**
 * Cancels inline editing without modifying the task.
 */
function cancelEditingTask() {
  state.editingTaskId = null;
  render();
}

/**
 * Saves edits made to a task's title and due date.
 */
function saveEditedTask(taskId, newTitle, newDueDate) {
  const trimmedTitle = newTitle.trim();
  if (!trimmedTitle) {
    const errorEl = document.getElementById(`edit-error-${taskId}`);
    const inputEl = document.getElementById(`edit-title-${taskId}`);
    if (errorEl) {
      errorEl.textContent = 'Task name cannot be empty.';
    }
    if (inputEl) {
      inputEl.classList.add('is-invalid');
      inputEl.focus();
    }
    return;
  }

  const target = state.tasks.find((task) => task.id === taskId);
  if (!target) return;

  target.title = trimmedTitle;
  target.dueDate = newDueDate || '';
  state.editingTaskId = null;
  saveTasksToStorage();
  render();
}

/**
 * Deletes a task and displays an Undo toast.
 */
function deleteTask(taskId) {
  const index = state.tasks.findIndex((task) => task.id === taskId);
  if (index === -1) return;

  const [removed] = state.tasks.splice(index, 1);
  if (state.editingTaskId === taskId) {
    state.editingTaskId = null;
  }

  state.lastDeleted = { task: removed, index };
  saveTasksToStorage();
  render();
  showUndoToast(`Deleted "${removed.title}"`);
}

/**
 * Restores the most recently deleted task.
 */
function undoLastDelete() {
  if (!state.lastDeleted) return;

  const { task, index } = state.lastDeleted;
  const insertIndex = Math.min(index, state.tasks.length);
  state.tasks.splice(insertIndex, 0, task);
  state.lastDeleted = null;

  hideToast();
  saveTasksToStorage();
  render();
}

/**
 * Removes all completed tasks from the list.
 */
function clearCompletedTasks() {
  const completedCount = state.tasks.filter((task) => task.completed).length;
  if (completedCount === 0) return;

  state.tasks = state.tasks.filter((task) => !task.completed);
  if (
    state.editingTaskId &&
    !state.tasks.some((task) => task.id === state.editingTaskId)
  ) {
    state.editingTaskId = null;
  }

  state.lastDeleted = null;
  hideToast();
  saveTasksToStorage();
  render();
}

// ============================================================================
// Filtering, Searching & Sorting
// ============================================================================

/**
 * Updates the active status filter ('all' | 'pending' | 'completed').
 */
function setFilter(nextFilter) {
  if (!VALID_FILTERS.includes(nextFilter)) return;
  state.filter = nextFilter;
  state.editingTaskId = null;
  savePreferencesToStorage();
  render();
}

/**
 * Computes the list of tasks matching the active filter, search query, and sort order.
 */
function getVisibleTasks() {
  const query = state.searchQuery.trim().toLowerCase();

  const filtered = state.tasks.filter((task) => {
    if (state.filter === 'pending' && task.completed) return false;
    if (state.filter === 'completed' && !task.completed) return false;
    if (query && !task.title.toLowerCase().includes(query)) return false;
    return true;
  });

  const sorted = [...filtered];

  if (state.sort === 'due-asc') {
    sorted.sort((a, b) => {
      if (a.dueDate && b.dueDate) {
        return a.dueDate.localeCompare(b.dueDate) || b.createdAt - a.createdAt;
      }
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return b.createdAt - a.createdAt;
    });
  } else if (state.sort === 'name-asc') {
    sorted.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    // Default: newest created first
    sorted.sort((a, b) => b.createdAt - a.createdAt);
  }

  return sorted;
}

// ============================================================================
// Toast Notification Helpers
// ============================================================================

function showUndoToast(message) {
  if (state.toastTimerId) {
    clearTimeout(state.toastTimerId);
  }

  dom.toastMessage.textContent = message;
  dom.toast.hidden = false;

  state.toastTimerId = setTimeout(() => {
    hideToast();
  }, 5000);
}

function hideToast() {
  if (state.toastTimerId) {
    clearTimeout(state.toastTimerId);
    state.toastTimerId = null;
  }
  dom.toast.hidden = true;
}

// ============================================================================
// SVG Icon Builders (for dynamic task rows)
// ============================================================================

function createCheckIconSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M2.5 6.2L4.8 8.5L9.5 3.5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');

  svg.appendChild(path);
  return svg;
}

function createEditIconSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    'M11.333 2.667a1.886 1.886 0 0 1 2.667 2.666L5.667 13.667 2 14.333l.667-3.666 8.666-8Z'
  );
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');

  svg.appendChild(path);
  return svg;
}

function createDeleteIconSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    'M3 4.5h10M6.25 4.5V3a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75v1.5M12 4.5l-.55 8.1a1.25 1.25 0 0 1-1.25 1.15H5.8a1.25 1.25 0 0 1-1.25-1.15L4 4.5'
  );
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');

  svg.appendChild(path);
  return svg;
}

// ============================================================================
// Rendering
// ============================================================================

/**
 * Updates all dashboard counters, progress bar, and active filter indicators.
 */
function renderDashboard() {
  const total = state.tasks.length;
  const completed = state.tasks.filter((task) => task.completed).length;
  const pending = total - completed;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

  // Desktop sidebar counters
  dom.statTotal.textContent = String(total);
  dom.statPending.textContent = String(pending);
  dom.statCompleted.textContent = String(completed);
  dom.statProgressPercent.textContent = `${percent}%`;
  dom.progressFill.style.width = `${percent}%`;
  dom.progressTrack.setAttribute('aria-valuenow', String(percent));

  // Mobile counters
  dom.mobileStatTotal.textContent = String(total);
  dom.mobileStatPending.textContent = String(pending);
  dom.mobileStatCompleted.textContent = String(completed);

  // Filter counts (sidebar + tabs)
  dom.sidebarCountAll.textContent = String(total);
  dom.sidebarCountPending.textContent = String(pending);
  dom.sidebarCountCompleted.textContent = String(completed);

  dom.tabCountAll.textContent = String(total);
  dom.tabCountPending.textContent = String(pending);
  dom.tabCountCompleted.textContent = String(completed);

  // Clear Completed button availability
  dom.clearCompletedBtn.disabled = completed === 0;

  // Sync active filter state across tabs, sidebar views, and topbar nav
  dom.filterTabs.forEach((tab) => {
    const isActive = tab.dataset.filter === state.filter;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  });

  dom.sidebarViewButtons.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.filter === state.filter);
  });

  dom.topbarFilterLinks.forEach((link) => {
    link.classList.toggle('is-active', link.dataset.navFilter === state.filter);
  });
}

/**
 * Builds a single task list item element (display mode or inline edit mode).
 */
function createTaskListItem(task) {
  const li = document.createElement('li');
  li.className = 'task-item';
  li.dataset.taskId = task.id;

  if (task.completed) {
    li.classList.add('is-completed');
  }

  // Inline Edit Mode
  if (state.editingTaskId === task.id) {
    li.classList.add('is-editing');

    const editForm = document.createElement('form');
    editForm.className = 'edit-form';
    editForm.noValidate = true;

    const titleWrap = document.createElement('div');
    titleWrap.className = 'form-field edit-field-title';

    const titleLabel = document.createElement('label');
    titleLabel.className = 'field-label';
    titleLabel.htmlFor = `edit-title-${task.id}`;
    titleLabel.textContent = 'Edit Task Name';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.id = `edit-title-${task.id}`;
    titleInput.className = 'input-control';
    titleInput.value = task.title;
    titleInput.maxLength = 160;
    titleInput.required = true;

    titleWrap.append(titleLabel, titleInput);

    const dateWrap = document.createElement('div');
    dateWrap.className = 'form-field edit-field-date';

    const dateLabel = document.createElement('label');
    dateLabel.className = 'field-label';
    dateLabel.htmlFor = `edit-date-${task.id}`;
    dateLabel.textContent = 'Due Date';

    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.id = `edit-date-${task.id}`;
    dateInput.className = 'input-control';
    dateInput.value = task.dueDate || '';

    dateWrap.append(dateLabel, dateInput);

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'edit-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn btn-accent';
    saveBtn.textContent = 'Save';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', cancelEditingTask);

    actionsWrap.append(saveBtn, cancelBtn);
    editForm.append(titleWrap, dateWrap, actionsWrap);

    const editError = document.createElement('p');
    editError.id = `edit-error-${task.id}`;
    editError.className = 'edit-error';
    editError.setAttribute('role', 'alert');

    editForm.addEventListener('submit', (event) => {
      event.preventDefault();
      saveEditedTask(task.id, titleInput.value, dateInput.value);
    });

    editForm.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelEditingTask();
      }
    });

    li.append(editForm, editError);
    return li;
  }

  // Standard Display Mode
  const main = document.createElement('div');
  main.className = 'task-main';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'task-toggle';
  toggleBtn.setAttribute(
    'aria-label',
    task.completed ? `Mark "${task.title}" as pending` : `Mark "${task.title}" as completed`
  );
  toggleBtn.setAttribute('aria-pressed', String(task.completed));
  toggleBtn.addEventListener('click', () => toggleTaskCompletion(task.id));

  const checkboxBox = document.createElement('span');
  checkboxBox.className = 'task-checkbox-box';
  if (task.completed) {
    checkboxBox.appendChild(createCheckIconSvg());
  }
  toggleBtn.appendChild(checkboxBox);

  const content = document.createElement('div');
  content.className = 'task-content';

  const titleEl = document.createElement('p');
  titleEl.className = 'task-title';
  titleEl.textContent = task.title;

  const metaEl = document.createElement('div');
  metaEl.className = 'task-meta';

  const statusInfo = getDueStatus(task);
  const statusSpan = document.createElement('span');
  statusSpan.className = `meta-status ${statusInfo.className}`;
  statusSpan.textContent = statusInfo.label;

  const separator = document.createElement('span');
  separator.setAttribute('aria-hidden', 'true');
  separator.textContent = '·';

  const dueSpan = document.createElement('span');
  dueSpan.textContent = task.dueDate
    ? `Due ${formatDisplayDate(task.dueDate)}`
    : 'No due date';

  metaEl.append(statusSpan, separator, dueSpan);
  content.append(titleEl, metaEl);
  main.append(toggleBtn, content);

  // Row Actions (Edit & Delete)
  const actions = document.createElement('div');
  actions.className = 'task-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'icon-btn';
  editBtn.setAttribute('aria-label', `Edit "${task.title}"`);
  editBtn.append(createEditIconSvg());
  const editLabel = document.createElement('span');
  editLabel.textContent = 'Edit';
  editBtn.append(editLabel);
  editBtn.addEventListener('click', () => startEditingTask(task.id));

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'icon-btn icon-btn-danger';
  deleteBtn.setAttribute('aria-label', `Delete "${task.title}"`);
  deleteBtn.append(createDeleteIconSvg());
  const deleteLabel = document.createElement('span');
  deleteLabel.textContent = 'Delete';
  deleteBtn.append(deleteLabel);
  deleteBtn.addEventListener('click', () => deleteTask(task.id));

  actions.append(editBtn, deleteBtn);
  li.append(main, actions);
  return li;
}

/**
 * Renders the empty state with context-aware messaging.
 */
function renderEmptyState(visibleCount) {
  if (visibleCount > 0) {
    dom.emptyState.hidden = true;
    return;
  }

  dom.emptyState.hidden = false;
  const hasAnyTasks = state.tasks.length > 0;
  const hasSearch = state.searchQuery.trim().length > 0;

  if (!hasAnyTasks) {
    dom.emptyTitle.textContent = 'No tasks yet';
    dom.emptyDescription.textContent =
      'Add a task with an optional due date above to organize your day.';
    dom.emptyActionBtn.textContent = 'Add First Task';
    dom.emptyActionBtn.dataset.emptyMode = 'create';
  } else if (hasSearch) {
    dom.emptyTitle.textContent = 'No matching tasks';
    dom.emptyDescription.textContent =
      'Try adjusting your search query or switching to All Tasks.';
    dom.emptyActionBtn.textContent = 'Reset Search & Filters';
    dom.emptyActionBtn.dataset.emptyMode = 'reset';
  } else if (state.filter === 'pending') {
    dom.emptyTitle.textContent = 'All caught up';
    dom.emptyDescription.textContent =
      'You have no pending tasks remaining in your list.';
    dom.emptyActionBtn.textContent = 'Show All Tasks';
    dom.emptyActionBtn.dataset.emptyMode = 'all';
  } else {
    dom.emptyTitle.textContent = 'No completed tasks';
    dom.emptyDescription.textContent =
      'Tasks you mark as completed will appear here.';
    dom.emptyActionBtn.textContent = 'Show Pending Tasks';
    dom.emptyActionBtn.dataset.emptyMode = 'pending';
  }
}

/**
 * Full render cycle updating dashboard, task list, and empty state.
 */
function render() {
  renderDashboard();

  const visibleTasks = getVisibleTasks();
  dom.taskList.replaceChildren();

  if (visibleTasks.length > 0) {
    const fragment = document.createDocumentFragment();
    visibleTasks.forEach((task) => {
      fragment.appendChild(createTaskListItem(task));
    });
    dom.taskList.appendChild(fragment);
  }

  renderEmptyState(visibleTasks.length);
}

// ============================================================================
// Event Listeners & Initialization
// ============================================================================

function bindEvents() {
  // Create Task Form Submission
  dom.taskForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const titleValue = dom.taskTitleInput.value;
    const dueDateValue = dom.taskDateInput.value;

    if (!titleValue.trim()) {
      dom.formError.textContent = 'Please enter a task name before adding.';
      dom.taskTitleInput.classList.add('is-invalid');
      dom.taskTitleInput.focus();
      return;
    }

    dom.formError.textContent = '';
    dom.taskTitleInput.classList.remove('is-invalid');

    addTask(titleValue, dueDateValue);
    dom.taskForm.reset();
    dom.taskTitleInput.focus();
  });

  // Clear validation error as user types
  dom.taskTitleInput.addEventListener('input', () => {
    if (dom.taskTitleInput.value.trim()) {
      dom.formError.textContent = '';
      dom.taskTitleInput.classList.remove('is-invalid');
    }
  });

  // Topbar "New Task" CTA focuses task creation input
  dom.focusNewTaskBtn.addEventListener('click', () => {
    dom.taskTitleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
    dom.taskTitleInput.focus();
  });

  // Filter tabs
  dom.filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      setFilter(tab.dataset.filter);
    });
  });

  // Sidebar quick view buttons
  dom.sidebarViewButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setFilter(btn.dataset.filter);
    });
  });

  // Topbar filter links
  dom.topbarFilterLinks.forEach((link) => {
    link.addEventListener('click', () => {
      setFilter(link.dataset.navFilter);
    });
  });

  // Live search
  dom.searchInput.addEventListener('input', (event) => {
    state.searchQuery = event.target.value;
    render();
  });

  // Sort selector
  dom.sortSelect.addEventListener('change', (event) => {
    state.sort = event.target.value;
    savePreferencesToStorage();
    render();
  });

  // Clear completed tasks
  dom.clearCompletedBtn.addEventListener('click', clearCompletedTasks);

  // Empty state contextual action button
  dom.emptyActionBtn.addEventListener('click', () => {
    const mode = dom.emptyActionBtn.dataset.emptyMode;
    if (mode === 'create') {
      dom.taskTitleInput.focus();
    } else if (mode === 'reset') {
      state.searchQuery = '';
      dom.searchInput.value = '';
      setFilter('all');
    } else if (mode === 'pending') {
      setFilter('pending');
    } else {
      setFilter('all');
    }
  });

  // Undo toast button
  dom.toastUndoBtn.addEventListener('click', undoLastDelete);
}

/**
 * Bootstraps TaskFlow once the DOM is ready.
 */
function init() {
  // Display today's formatted date in the dashboard header
  dom.todayDateLabel.textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  loadFromStorage();
  bindEvents();
  render();
}

init();
