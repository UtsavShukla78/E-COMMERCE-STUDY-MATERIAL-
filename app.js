const state = {
  products: [],
  activeFilter: 'All',
  cartCount: 0,
  chatHistory: [] // [{role, content}]
};

const grid = document.getElementById('productGrid');
const filtersEl = document.getElementById('filters');
const cartSummary = document.getElementById('cartSummary');

// ---------- catalog ----------
async function loadProducts() {
  const res = await fetch('/api/products');
  state.products = await res.json();
  renderFilters();
  renderGrid(state.products);
}

function renderFilters() {
  const categories = ['All', ...new Set(state.products.map(p => p.category))];
  filtersEl.innerHTML = '';
  categories.forEach(cat => {
    const chip = document.createElement('button');
    chip.className = 'filter-chip' + (cat === state.activeFilter ? ' active' : '');
    chip.textContent = cat;
    chip.addEventListener('click', () => {
      state.activeFilter = cat;
      renderFilters();
      const filtered = cat === 'All' ? state.products : state.products.filter(p => p.category === cat);
      renderGrid(filtered);
    });
    filtersEl.appendChild(chip);
  });
}

function productCard(p, opts = {}) {
  const card = document.createElement('article');
  card.className = 'product-card';
  card.innerHTML = `
    <div class="card-top">
      <span class="card-cat">${p.category}</span>
      <span class="swatch-dot" style="background:${p.swatch}"></span>
    </div>
    ${opts.aiTag ? '<span class="ai-tag">AI pick</span>' : ''}
    <h3>${p.name}</h3>
    <p>${p.description}</p>
    <div class="card-bottom">
      <span class="price">$${p.price}</span>
      <button class="add-btn" data-id="${p.id}">Add to cart</button>
    </div>
  `;
  card.querySelector('.add-btn').addEventListener('click', (e) => addToCart(p.id, e.currentTarget));
  return card;
}

function renderGrid(products) {
  grid.innerHTML = '';
  if (!products.length) {
    grid.innerHTML = '<p style="color:var(--ink-soft)">Nothing matches yet — try a different filter.</p>';
    return;
  }
  products.forEach(p => grid.appendChild(productCard(p)));
}

function addToCart(id, btnEl) {
  state.cartCount += 1;
  cartSummary.textContent = `Cart: ${state.cartCount} item${state.cartCount === 1 ? '' : 's'}`;
  if (btnEl) {
    btnEl.textContent = 'Added';
    btnEl.classList.add('added');
    setTimeout(() => { btnEl.textContent = 'Add to cart'; btnEl.classList.remove('added'); }, 1200);
  }
}

// ---------- AI smart search ----------
const searchForm = document.getElementById('searchForm');
const searchInput = document.getElementById('searchInput');
const searchStatus = document.getElementById('searchStatus');

searchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = searchInput.value.trim();
  if (!query) return;
  searchStatus.textContent = 'Reading the shelf…';
  try {
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Search failed');

    if (!data.products.length) {
      searchStatus.textContent = "Nothing on the shelf fits that — try rephrasing.";
      renderGrid(state.products);
      return;
    }
    searchStatus.textContent = data.reason || `${data.products.length} matches`;
    grid.innerHTML = '';
    data.products.forEach(p => grid.appendChild(productCard(p, { aiTag: true })));
    state.activeFilter = 'All';
    renderFilters();
  } catch (err) {
    searchStatus.textContent = 'Search is unavailable right now (check ANTHROPIC_API_KEY on the server).';
  }
});

// ---------- AI assistant chat ----------
const assistantToggle = document.getElementById('assistantToggle');
const openAssistantHero = document.getElementById('openAssistantHero');
const closeAssistant = document.getElementById('closeAssistant');
const assistantPanel = document.getElementById('assistantPanel');
const assistantLog = document.getElementById('assistantLog');
const assistantForm = document.getElementById('assistantForm');
const assistantInput = document.getElementById('assistantInput');

function openPanel() { assistantPanel.classList.add('open'); assistantPanel.setAttribute('aria-hidden', 'false'); assistantInput.focus(); }
function closePanel() { assistantPanel.classList.remove('open'); assistantPanel.setAttribute('aria-hidden', 'true'); }

assistantToggle.addEventListener('click', openPanel);
openAssistantHero.addEventListener('click', openPanel);
closeAssistant.addEventListener('click', closePanel);

function appendMsg(text, cls) {
  const div = document.createElement('div');
  div.className = `msg ${cls}`;
  div.textContent = text;
  assistantLog.appendChild(div);
  assistantLog.scrollTop = assistantLog.scrollHeight;
  return div;
}

function appendRecCard(p, reasonOnce) {
  const div = document.createElement('div');
  div.className = 'rec-card';
  div.innerHTML = `
    <span class="swatch-dot" style="background:${p.swatch}"></span>
    <div class="rec-card-body">
      <strong>${p.name}</strong>
      <span>$${p.price} · ${p.category}</span>
    </div>
    <button>Add</button>
  `;
  div.querySelector('button').addEventListener('click', (e) => addToCart(p.id, null));
  assistantLog.appendChild(div);
  assistantLog.scrollTop = assistantLog.scrollHeight;
}

assistantForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = assistantInput.value.trim();
  if (!text) return;
  appendMsg(text, 'msg-user');
  state.chatHistory.push({ role: 'user', content: text });
  assistantInput.value = '';

  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.textContent = 'The counter is thinking…';
  assistantLog.appendChild(typing);
  assistantLog.scrollTop = assistantLog.scrollHeight;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: state.chatHistory })
    });
    const data = await res.json();
    typing.remove();
    if (!res.ok) throw new Error(data.error || 'Chat failed');

    appendMsg(data.reply, 'msg-assistant');
    state.chatHistory.push({ role: 'assistant', content: data.reply });

    if (data.products && data.products.length) {
      if (data.reason) {
        const note = document.createElement('div');
        note.className = 'rec-note';
        note.textContent = data.reason;
        assistantLog.appendChild(note);
      }
      data.products.forEach(p => appendRecCard(p));
    }
  } catch (err) {
    typing.remove();
    appendMsg('The assistant is unavailable right now — check that ANTHROPIC_API_KEY is set on the server.', 'msg-error');
  }
});

loadProducts();
