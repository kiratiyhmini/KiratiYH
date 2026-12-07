const socket = io();
let isAdmin = false;

let queues = [];
let products = [];
let currentFilter = 'all';
let searchQuery = '';

const queueListEl = document.getElementById('queueList');
const emptyStateEl = document.getElementById('emptyState');
const modalBackdrop = document.getElementById('modalBackdrop');
const queueForm = document.getElementById('queueForm');
const btnOpenModal = document.getElementById('btnOpenModal');
const btnCloseModal = document.getElementById('btnCloseModal');
const btnCancelModal = document.getElementById('btnCancelModal');
const btnToggleRole = document.getElementById('btnToggleRole');
const editIdInput = document.getElementById('editId');
const searchInput = document.getElementById('searchInput');
const tabButtons = document.querySelectorAll('.tab-btn');
const toastEl = document.getElementById('toast');
const liveStatus = document.getElementById('liveStatus');
const monthPicker = document.getElementById('monthPicker');

const coinDisplay = document.getElementById('coinDisplay');
const coinInput = document.getElementById('coinInput');
const btnUpdateCoin = document.getElementById('btnUpdateCoin');

const productGridEl = document.getElementById('productGrid');
const productModalBackdrop = document.getElementById('productModalBackdrop');
const btnOpenProductModal = document.getElementById('btnOpenProductModal');
const btnCloseProductModal = document.getElementById('btnCloseProductModal');
const btnCancelProductModal = document.getElementById('btnCancelProductModal');
const productForm = document.getElementById('productForm');
const productFileInput = document.getElementById('productFile');
const productPreviewBox = document.getElementById('productPreviewBox');
const productPreviewImg = document.getElementById('productPreviewImg');
const editProductIdInput = document.getElementById('editProductId');
const productModalTitle = document.getElementById('productModalTitle');
const productFileLabel = document.getElementById('productFileLabel');

const CLOUDINARY_CLOUD_NAME = 'wzen4szx';
const CLOUDINARY_UPLOAD_PRESET = 'kirati_yh_preset';
let isSavingProduct = false;

if (btnUpdateCoin) {
  btnUpdateCoin.onclick = () => {
    if (!isAdmin) return;
    const newCoin = coinInput.value.trim();
    if (!newCoin) return;
    socket.emit('admin_update_coin', newCoin);
    showToast('อัพเดทยอด Coin เรียบร้อยแล้ว');
  };
}

socket.on('update_coin', (coinValue) => {
  if (coinDisplay) coinDisplay.textContent = coinValue || '0';
  if (coinInput) coinInput.value = coinValue || '';
});

function applyRoleUI() {
  if (isAdmin) {
    document.body.classList.add('admin-mode');
    btnToggleRole.textContent = '🔓 โหมดแอดมิน (ออกจากระบบ)';
    btnToggleRole.classList.add('is-admin');
  } else {
    document.body.classList.remove('admin-mode');
    btnToggleRole.textContent = '🔒 เข้าสู่ระบบแอดมิน';
    btnToggleRole.classList.remove('is-admin');
  }
  updateStats();
  render();
  renderProducts();
}

function loginToServer(password, silent = false) {
  socket.emit('admin_login', password, (res) => {
    if (res && res.success) {
      isAdmin = true;
      sessionStorage.setItem('queue_admin_pass', password);
      if (!silent) showToast('เข้าสู่ระบบแอดมินสำเร็จ');
      applyRoleUI();
    } else {
      isAdmin = false;
      sessionStorage.removeItem('queue_admin_pass');
      if (!silent) alert('รหัสผ่านไม่ถูกต้อง!');
      applyRoleUI();
    }
  });
}

btnToggleRole.onclick = () => {
  if (isAdmin) {
    isAdmin = false;
    sessionStorage.removeItem('queue_admin_pass');
    socket.emit('admin_logout');
    showToast('ออกจากโหมดแอดมินแล้ว (โหมดดูข้อมูล)');
    applyRoleUI();
  } else {
    const inputPass = prompt('กรุณากรอกรหัสผ่านแอดมิน:');
    if (inputPass === null) return;
    loginToServer(inputPass, false);
  }
};

function localMonthValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function updateMonthlySummary() {
  if (!monthPicker) return;
  const selectedMonth = monthPicker.value || localMonthValue();
  const monthlyQueues = queues.filter(q => (q.date || '').slice(0, 7) === selectedMonth);
  const completed = monthlyQueues.filter(q => q.status === 'completed').length;
  const pending = monthlyQueues.length - completed;
  const income = monthlyQueues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);
  document.getElementById('monthQueueCount').textContent = monthlyQueues.length.toLocaleString('th-TH');
  document.getElementById('monthCompleted').textContent = completed.toLocaleString('th-TH');
  document.getElementById('monthPending').textContent = pending.toLocaleString('th-TH');

  document.getElementById('monthIncome').textContent = isAdmin
    ? '฿' + income.toLocaleString('th-TH')
    : '***';
}

if (monthPicker) {
  monthPicker.value = localMonthValue();
  monthPicker.addEventListener('change', updateMonthlySummary);
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2500);
}

function updateStats() {
  const total = queues.length;
  const completed = queues.filter(q => q.status === 'completed').length;
  const pending = total - completed;
  const amount = queues.reduce((sum, q) => sum + (parseFloat(q.amount) || 0), 0);

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statCompleted').textContent = completed;
  document.getElementById('statPending').textContent = pending;

  const progressTextEl = document.getElementById('progressText');
  const progressFillEl = document.getElementById('progressBarFill');
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  if (progressTextEl) {
    progressTextEl.textContent = `เสร็จแล้ว ${completed.toLocaleString('th-TH')}/${total.toLocaleString('th-TH')} คิว (${percent}%)`;
  }
  if (progressFillEl) {
    progressFillEl.style.width = `${percent}%`;
  }

  document.getElementById('statIncome').textContent = isAdmin
    ? '฿' + amount.toLocaleString('th-TH')
    : '***';
  updateMonthlySummary();
}

function render() {
  const filtered = queues.filter(q => {
    if (currentFilter === 'pending' && q.status !== 'pending') return false;
    if (currentFilter === 'completed' && q.status !== 'completed') return false;
    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      const qNo = (q.queueNo || '').toLowerCase();
      const job = (q.jobTitle || '').toLowerCase();
      return qNo.includes(term) || job.includes(term);
    }
    return true;
  });

  if (filtered.length === 0) {
    queueListEl.innerHTML = '';
    emptyStateEl.style.display = 'block';
    return;
  }

  emptyStateEl.style.display = 'none';

  queueListEl.innerHTML = filtered.map(q => {
    const isDone = q.status === 'completed';

    if (isAdmin) {
      return `
        <div class="queue-card ${isDone ? 'completed' : 'pending'}">
          <div class="card-top">
            <span class="card-badge">${escapeHtml(q.queueNo)}</span>
            <span class="card-datetime">📅 ${escapeHtml(q.date)} ⏰ ${escapeHtml(q.time)} น.</span>
          </div>
          <div class="card-job">${escapeHtml(q.jobTitle)}</div>
          ${q.notes ? `<div class="card-notes">📝 ${escapeHtml(q.notes)}</div>` : ''}
          <div class="card-bottom">
            <div class="amount">฿${(parseFloat(q.amount) || 0).toLocaleString('th-TH')}</div>
            <button class="btn-toggle ${isDone ? 'completed' : 'pending'}" onclick="toggleStatus('${q.id}')">
              ${isDone ? '🟢 เสร็จแล้ว' : '🔴 ยังไม่เสร็จ'}
            </button>
            <div class="card-actions">
              <button class="btn-icon" title="แก้ไข" onclick="openEdit('${q.id}')">✏️</button>
              <button class="btn-icon" title="ลบ" onclick="deleteQueue('${q.id}')">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="queue-card ${isDone ? 'completed' : 'pending'}">
        <div class="card-top">
          <span class="card-badge">${escapeHtml(q.queueNo)}</span>
          <span class="card-datetime">📅 ${escapeHtml(q.date)} ⏰ ${escapeHtml(q.time)} น.</span>
        </div>
        <div class="card-job">${escapeHtml(q.jobTitle)}</div>
        <div class="card-bottom">
          <span class="status-badge-readonly">
            ${isDone ? '🟢 เสร็จแล้ว' : '🔴 ยังไม่เสร็จ'}
          </span>
        </div>
      </div>
    `;
  }).join('');
}

function renderProducts() {
  if (!productGridEl) return;
  if (!products || products.length === 0) {
    productGridEl.innerHTML = '<div class="product-empty">ยังไม่มีรายการสินค้า</div>';
    return;
  }

  productGridEl.innerHTML = products.map(p => `
    <div class="product-card">
      ${isAdmin ? `
        <button type="button" class="btn-edit-product" onclick="openEditProduct('${escapeHtml(p.id)}')">✏️ แก้ไข</button>
        <button type="button" class="btn-del-product" onclick="deleteProduct('${escapeHtml(p.id)}')">🗑️ ลบ</button>
      ` : ''}
      <div class="product-img-box">
        <img src="${p.image}" alt="${escapeHtml(p.name)}">
      </div>
      <div class="product-info">
        <div class="product-title" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</div>
        <div class="product-price">${escapeHtml(p.price)}</div>
      </div>
    </div>
  `).join('');
}

function resizeImageForUpload(file, maxWidth = 800) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('แปลงไฟล์รูปภาพไม่สำเร็จ'));
        }, 'image/jpeg', 0.85);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function uploadToCloudinary(file) {
  const resizedBlob = await resizeImageForUpload(file, 800);

  const formData = new FormData();
  formData.append('file', resizedBlob, 'product.jpg');
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    {
      method: 'POST',
      body: formData
    }
  );

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || 'อัปโหลดรูปขึ้น Cloudinary ไม่สำเร็จ');
  }

  const data = await response.json();
  return data.secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
}

if (productFileInput) {
  productFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    productPreviewImg.src = URL.createObjectURL(file);
    productPreviewBox.style.display = 'block';
  });
}

function resetProductForm() {
  if (productForm) productForm.reset();
  if (editProductIdInput) editProductIdInput.value = '';
  if (productPreviewBox) productPreviewBox.style.display = 'none';
  if (productPreviewImg) productPreviewImg.src = '';
}

function closeProductModal() {
  if (!productModalBackdrop) return;
  productModalBackdrop.classList.remove('open');
  resetProductForm();
}

if (btnOpenProductModal) {
  btnOpenProductModal.onclick = () => {
    if (!isAdmin) return;
    resetProductForm();
    if (productModalTitle) productModalTitle.textContent = 'เพิ่มสินค้าใหม่';
    if (productFileLabel) productFileLabel.textContent = 'เลือกรูปสินค้าจากเครื่อง *';
    const submitBtn = document.getElementById('btnSaveProduct');
    if (submitBtn) submitBtn.textContent = 'บันทึกสินค้า';
    productModalBackdrop.classList.add('open');
  };
}

window.openEditProduct = function(id) {
  if (!isAdmin) return;
  const p = products.find(item => item.id === id);
  if (!p) return;

  resetProductForm();
  if (editProductIdInput) editProductIdInput.value = p.id;
  if (productModalTitle) productModalTitle.textContent = 'แก้ไขข้อมูลสินค้า';
  if (productFileLabel) productFileLabel.textContent = 'เปลี่ยนรูปสินค้าใหม่ (ปล่อยว่างถ้าใช้รูปเดิม)';

  const nameInput = document.getElementById('productNameInput');
  const priceInput = document.getElementById('productPriceInput');
  if (nameInput) nameInput.value = p.name || '';
  if (priceInput) priceInput.value = p.price || '';

  if (p.image && productPreviewImg && productPreviewBox) {
    productPreviewImg.src = p.image;
    productPreviewBox.style.display = 'block';
  }

  const submitBtn = document.getElementById('btnSaveProduct');
  if (submitBtn) submitBtn.textContent = 'บันทึกการแก้ไข';
  if (productModalBackdrop) productModalBackdrop.classList.add('open');
};

if (btnCloseProductModal) btnCloseProductModal.onclick = closeProductModal;
if (btnCancelProductModal) btnCancelProductModal.onclick = closeProductModal;

async function handleSaveProduct(e) {
  if (e) e.preventDefault();
  if (isSavingProduct) return;

  if (!isAdmin) {
    alert('กรุณาเข้าสู่ระบบแอดมินก่อนจัดการสินค้า');
    return;
  }

  const editId = editProductIdInput ? editProductIdInput.value.trim() : '';
  const file = productFileInput && productFileInput.files ? productFileInput.files[0] : null;
  const nameInput = document.getElementById('productNameInput');
  const priceInput = document.getElementById('productPriceInput');
  const name = nameInput ? nameInput.value.trim() : '';
  const price = priceInput ? priceInput.value.trim() : '';

  if (!editId && !file) {
    alert('กรุณาเลือกรูปสินค้าจากเครื่องก่อนกดบันทึก');
    return;
  }
  if (!name || !price) {
    alert('กรุณากรอกชื่อสินค้าและราคาสินค้าให้ครบ');
    return;
  }

  isSavingProduct = true;
  const submitBtn = document.getElementById('btnSaveProduct');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = file ? '⏳ กำลังอัปโหลดรูป...' : '💾 กำลังบันทึกข้อมูล...';
  }

  try {
    let imageUrl = '';
    if (file) {
      imageUrl = await uploadToCloudinary(file);
    } else if (editId) {
      const existing = products.find(p => p.id === editId);
      imageUrl = existing ? existing.image : '';
    }

    if (submitBtn) {
      submitBtn.textContent = '💾 กำลังบันทึกข้อมูล...';
    }

    if (editId) {
      const res = await fetch(`/api/products/${encodeURIComponent(editId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: sessionStorage.getItem('queue_admin_pass') || '',
          image: imageUrl,
          name: name,
          price: price
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.products)) {
          products = data.products;
          renderProducts();
        }
        showToast('✏️ แก้ไขข้อมูลสินค้าเรียบร้อยแล้ว');
        closeProductModal();
      } else {
        socket.emit('admin_update_product', {
          id: editId,
          image: imageUrl,
          name: name,
          price: price
        });
        showToast('✏️ ส่งข้อมูลแก้ไขสินค้าแล้ว');
        closeProductModal();
      }
    } else {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: sessionStorage.getItem('queue_admin_pass') || '',
          image: imageUrl,
          name: name,
          price: price
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.products)) {
          products = data.products;
          renderProducts();
        }
        showToast('✅ บันทึกสินค้าเรียบร้อยแล้ว');
        closeProductModal();
      } else {
        socket.emit('admin_add_product', {
          image: imageUrl,
          name: name,
          price: price
        });
        showToast('✅ ส่งข้อมูลเพิ่มสินค้าแล้ว');
        closeProductModal();
      }
    }
  } catch (err) {
    alert('❌ เกิดข้อผิดพลาด: ' + err.message);
  } finally {
    isSavingProduct = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = editId ? 'บันทึกการแก้ไข' : 'บันทึกสินค้า';
    }
  }
}

if (productForm) {
  productForm.onsubmit = handleSaveProduct;
  const productSubmitBtn = document.getElementById('btnSaveProduct');
  if (productSubmitBtn) {
    productSubmitBtn.onclick = handleSaveProduct;
  }
}

window.deleteProduct = function(id) {
  if (!isAdmin) return;
  if (confirm('ต้องการลบสินค้าชิ้นนี้ออกจากรายการใช่หรือไม่?')) {
    socket.emit('admin_delete_product', id);
    showToast('🗑️ ลบสินค้าเรียบร้อยแล้ว');
  }
};

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

socket.on('connect', () => {
  liveStatus.textContent = '● เชื่อมต่อ Real-Time แล้ว';
  liveStatus.style.color = '#10b981';

  if (!sessionStorage.getItem('visited_counted')) {
    sessionStorage.setItem('visited_counted', '1');
    socket.emit('register_visit');
  }

  const savedPass = sessionStorage.getItem('queue_admin_pass');
  if (savedPass) {
    loginToServer(savedPass, true);
  }
});

socket.on('visitor_count', (count) => {
  const badgeEl = document.getElementById('visitorBadge');
  const countEl = document.getElementById('visitorCount');
  if (countEl) countEl.textContent = Number(count || 0).toLocaleString('th-TH');
  if (badgeEl) badgeEl.style.display = 'inline-flex';
});

socket.on('disconnect', () => {
  liveStatus.textContent = '● ขาดการเชื่อมต่อ';
  liveStatus.style.color = '#ef4444';
});

socket.on('init_data', data => {
  queues = data;
  updateStats();
  render();
});

socket.on('update_products', data => {
  products = Array.isArray(data) ? data : [];
  renderProducts();
});

socket.on('queue_added', item => {
  queues.unshift(item);
  updateStats();
  render();
  showToast(`⚡ มีคิวใหม่: ${item.queueNo}`);
});

socket.on('status_updated', ({ id, status }) => {
  const item = queues.find(q => q.id === id);
  if (item) {
    item.status = status;
    updateStats();
    render();
    showToast(`🔄 คิว ${item.queueNo} เปลี่ยนสถานะแล้ว`);
  }
});

socket.on('queue_updated', item => {
  const idx = queues.findIndex(q => q.id === item.id);
  if (idx !== -1) {
    queues[idx] = item;
    updateStats();
    render();
    showToast(`✏️ อัพเดตคิว ${item.queueNo}`);
  }
});

socket.on('queue_deleted', id => {
  queues = queues.filter(q => q.id !== id);
  updateStats();
  render();
  showToast('🗑️ ลบคิวเรียบร้อย');
});

window.toggleStatus = function(id) {
  if (!isAdmin) return;
  if (navigator.vibrate) navigator.vibrate(40);
  socket.emit('toggle_status', id);
};

window.deleteQueue = function(id) {
  if (!isAdmin) return;
  if (confirm('คุณต้องการลบคิวนี้หรือไม่?')) {
    socket.emit('delete_queue', id);
  }
};

window.openEdit = function(id) {
  if (!isAdmin) return;
  const q = queues.find(item => item.id === id);
  if (!q) return;
  document.getElementById('modalTitle').textContent = `แก้ไขคิว: ${q.queueNo}`;
  editIdInput.value = q.id;
  document.getElementById('queueNo').value = q.queueNo;
  document.getElementById('amount').value = q.amount;
  document.getElementById('date').value = q.date;
  document.getElementById('time').value = q.time;
  document.getElementById('jobTitle').value = q.jobTitle;
  document.getElementById('notes').value = q.notes || '';
  modalBackdrop.classList.add('open');
};

btnOpenModal.onclick = () => {
  if (!isAdmin) return;
  document.getElementById('modalTitle').textContent = 'เพิ่มคิวงานใหม่';
  queueForm.reset();
  editIdInput.value = '';
  const now = new Date();
  document.getElementById('date').value = now.toISOString().split('T')[0];
  document.getElementById('time').value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  document.getElementById('queueNo').value = `Q-${String(queues.length + 1).padStart(3, '0')}`;
  modalBackdrop.classList.add('open');
};

function closeModal() { modalBackdrop.classList.remove('open'); }
btnCloseModal.onclick = closeModal;
btnCancelModal.onclick = closeModal;

queueForm.onsubmit = e => {
  e.preventDefault();
  if (!isAdmin) return;
  const id = editIdInput.value;
  const data = {
    queueNo: document.getElementById('queueNo').value.trim(),
    amount: parseFloat(document.getElementById('amount').value) || 0,
    date: document.getElementById('date').value,
    time: document.getElementById('time').value,
    jobTitle: document.getElementById('jobTitle').value.trim(),
    notes: document.getElementById('notes').value.trim()
  };

  if (id) {
    socket.emit('update_queue', { id, ...data });
  } else {
    socket.emit('add_queue', {
      id: 'q-' + Date.now(),
      ...data,
      status: 'pending'
    });
  }
  closeModal();
};

searchInput.oninput = e => {
  searchQuery = e.target.value;
  render();
};

tabButtons.forEach(btn => {
  btn.onclick = () => {
    tabButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    render();
  };
});

applyRoleUI();
