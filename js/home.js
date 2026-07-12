/* ================================================================
   HANGHUB  —  Home Page Logic
   js/home.js  |  Linked by home.html only
   ================================================================ */

'use strict';

/* ──────────────────────────────────────────────────────────────
   LIKE BUTTON TOGGLE
   Clicking Like toggles the blue "liked" class and updates count.
────────────────────────────────────────────────────────────── */
function setupLikeButtons() {
  document.querySelectorAll('.post-action-like-wrap .post-action-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const isLiked = btn.classList.toggle('liked');
      const countEl = btn.closest('.post-card')?.querySelector('.reaction-count');
      if (!countEl) return;

      const currentCount = parseInt(countEl.textContent.replace(/[^0-9]/g, ''), 10) || 0;
      const newCount = isLiked ? currentCount + 1 : Math.max(0, currentCount - 1);
      countEl.textContent = newCount.toLocaleString();
    });
  });
}

/* ──────────────────────────────────────────────────────────────
   REACTION POPUP
   Clicking a reaction emoji changes the Like button label/emoji.
────────────────────────────────────────────────────────────── */
function setupReactionButtons() {
  document.querySelectorAll('.reaction-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wrap    = btn.closest('.post-action-like-wrap');
      const likeBtn = wrap?.querySelector('.post-action-btn');
      if (!likeBtn) return;

      const emoji    = btn.textContent.trim();
      const label    = btn.dataset.label || 'Like';
      likeBtn.classList.add('liked');
      likeBtn.querySelector('.like-label').textContent = label;
      likeBtn.querySelector('.like-emoji').textContent = emoji;
    });
  });
}

/* ──────────────────────────────────────────────────────────────
   CREATE POST MODAL (fake)
   Clicking "What's on your mind?" shows a simple text-only modal.
────────────────────────────────────────────────────────────── */
function setupCreatePost() {
  const triggers = document.querySelectorAll('.create-post-input');
  const modal    = document.getElementById('createPostModal');
  if (!modal) return;

  triggers.forEach(t => {
    t.addEventListener('click', () => {
      modal.classList.add('open');
      document.getElementById('postTextarea')?.focus();
    });
  });

  document.getElementById('closePostModal')?.addEventListener('click', () => {
    modal.classList.remove('open');
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  document.getElementById('postSubmitBtn')?.addEventListener('click', () => {
    const textarea = document.getElementById('postTextarea');
    const text = textarea?.value.trim();
    if (!text) return;

    // Inject fake post at top of feed
    injectFakePost(text);
    modal.classList.remove('open');
    if (textarea) textarea.value = '';
  });
}

/* Inject a new post card into the feed */
function injectFakePost(text) {
  const feed     = document.getElementById('mainFeed');
  const template = document.getElementById('postTemplate');
  if (!feed || !template) return;

  const clone = template.content.cloneNode(true);
  const postCard = clone.querySelector('.post-card');

  // Fill in text
  const textEl = clone.querySelector('.post-text');
  if (textEl) textEl.textContent = text;

  // Add to top of feed (after create-post card)
  const createCard = feed.querySelector('.create-post-card');
  if (createCard) {
    createCard.insertAdjacentElement('afterend', postCard);
  } else {
    feed.prepend(postCard);
  }

  // Animate in
  requestAnimationFrame(() => {
    postCard?.classList.add('post-fade-in');
  });

  // Wire up like button on new post
  setupLikeButtons();
}

/* ──────────────────────────────────────────────────────────────
   STORY CLICK (fake preview)
────────────────────────────────────────────────────────────── */
function setupStories() {
  document.querySelectorAll('.story-card:not(.story-card--add)').forEach(card => {
    card.addEventListener('click', () => {
      const name = card.querySelector('.story-name')?.textContent || 'Story';
      showToast(`Viewing ${name}'s story`);
    });
  });
}

/* ──────────────────────────────────────────────────────────────
   TOAST NOTIFICATION
────────────────────────────────────────────────────────────── */
function showToast(message, duration = 2400) {
  let toast = document.getElementById('hh-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'hh-toast';
    Object.assign(toast.style, {
      position: 'fixed',
      bottom: '80px',
      left: '50%',
      transform: 'translateX(-50%)',
      background: '#333',
      color: '#fff',
      padding: '10px 20px',
      borderRadius: '50px',
      fontSize: '14px',
      fontWeight: '600',
      zIndex: '9999',
      opacity: '0',
      transition: 'opacity .25s',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
    });
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.style.opacity = '1';
  clearTimeout(toast._timeout);
  toast._timeout = setTimeout(() => { toast.style.opacity = '0'; }, duration);
}

/* ──────────────────────────────────────────────────────────────
   COMMENT EXPAND (fake — just opens a dummy comment box)
────────────────────────────────────────────────────────────── */
function setupCommentButtons() {
  document.querySelectorAll('.post-action-comment').forEach(btn => {
    btn.addEventListener('click', () => {
      const card    = btn.closest('.post-card');
      const section = card?.querySelector('.comment-section');
      if (!section) return;
      const isOpen = section.classList.toggle('open');
      if (isOpen) card?.querySelector('.comment-input')?.focus();
    });
  });

  document.querySelectorAll('.comment-input').forEach(input => {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && input.value.trim()) {
        e.preventDefault();
        addComment(input);
      }
    });
  });
}

function addComment(input) {
  const card    = input.closest('.post-card');
  const list    = card?.querySelector('.comment-list');
  if (!list) return;

  const text = input.value.trim();
  input.value = '';

  const item = document.createElement('div');
  item.className = 'comment-item';
  item.innerHTML = `
    <div class="comment-avatar" style="background:#5B8DEF;">You</div>
    <div class="comment-bubble">
      <span class="comment-name">You</span>
      <span class="comment-text">${escapeHtml(text)}</span>
    </div>
  `;
  list.appendChild(item);
  item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ──────────────────────────────────────────────────────────────
   SHARE BUTTON (fake)
────────────────────────────────────────────────────────────── */
function setupShareButtons() {
  document.querySelectorAll('.post-action-share').forEach(btn => {
    btn.addEventListener('click', () => showToast('Link copied to clipboard 📋'));
  });
}

/* ──────────────────────────────────────────────────────────────
   LOGOUT
────────────────────────────────────────────────────────────── */
async function handleLogout() {
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch { /* ignore if backend not up */ }
  window.location.href = 'index.html';
}

/* ──────────────────────────────────────────────────────────────
   INIT
────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  setupLikeButtons();
  setupReactionButtons();
  setupCreatePost();
  setupStories();
  setupCommentButtons();
  setupShareButtons();

  document.getElementById('logoutBtn')?.addEventListener('click', handleLogout);
  document.getElementById('logoutBtnMob')?.addEventListener('click', handleLogout);
});
