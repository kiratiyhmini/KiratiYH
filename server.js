const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  maxHttpBufferSize: 1e7
});

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'KB14121414';

// รหัสจาก JSONBin.io
const BIN_ID = process.env.BIN_ID || '6ae61279ffd5d160539b90b5';
const MASTER_KEY = process.env.MASTER_KEY || '$2a$10$uv1IidlkVb0.JjJwB0dd8eu1ir..lJ3sZx/9AqcxOmmxHwi4CnURO';

const DEFAULT_PRODUCT_CATEGORY = 'Lanterns / Bobbers / Halo / ของใช้ทั่วไป';

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  maxAge: 0,
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
}));

let queues = [];
let currentCoin = '0';
let products = [];
let totalVisitors = 0;
let orders = [];
let chatThreads = [];
let paymentSettings = { qrImageUrl: '', walletNumber: '', walletName: '', bankName: '', accountName: '', accountNumber: '', instructions: '' };
let storeStatus = { isOpen: true, message: '' };

function sanitizeProductForViewer(item) {
  const { ...publicProduct } = item || {};
  return { ...publicProduct, stock: Math.max(0, Math.floor(Number(item.stock) || 0)), available: Number(item.stock || 0) > 0 };
}

function emitProductsUpdate() {
  io.to('admins').emit('update_products', products);
  io.to('viewers').emit('update_products', products.map(sanitizeProductForViewer));
}

function sanitizeForViewer(item) {
  return {
    id: item.id,
    queueNo: item.queueNo,
    date: item.date,
    time: item.time,
    jobTitle: item.jobTitle,
    status: item.status
  };
}

app.get('/api/data', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.json({
    queues: queues.map(sanitizeForViewer),
    coin: currentCoin,
    products: products.map(sanitizeProductForViewer),
    visitors: totalVisitors
  });
});

// ช่องทางบันทึกสินค้าผ่าน HTTP (เสถียรกว่าส่งรูปผ่าน Socket บนมือถือ)
app.post('/api/products', async (req, res) => {
  const { password, category, image, images, name, price, stock } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!image || !name || !price) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  products.unshift({
    id: 'prod-' + Date.now(),
    category: String(category || DEFAULT_PRODUCT_CATEGORY).trim(),
    image: String(image),
    images: Array.isArray(images) && images.length ? images.slice(0, 3).map(String) : [String(image)],
    name: String(name).trim(),
    price: String(price).trim(),
    stock: Math.max(0, Math.floor(Number(stock) || 0))
  });

  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});

// บันทึกลำดับสินค้า (จำกัดสิทธิ์เฉพาะแอดมิน)
app.post('/api/products/reorder', async (req, res) => {
  const { password, productIds } = req.body || {};
  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!Array.isArray(productIds) || productIds.length !== products.length) {
    return res.status(400).json({ error: 'Invalid product order' });
  }
  const currentIds = new Set(products.map(item => item.id));
  const submittedIds = new Set(productIds);
  if (submittedIds.size !== products.length || productIds.some(id => !currentIds.has(id))) {
    return res.status(400).json({ error: 'Product list mismatch' });
  }

  const byId = new Map(products.map(item => [item.id, item]));
  products = productIds.map(id => byId.get(id));
  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});

// ช่องทางแก้ไขสินค้าผ่าน HTTP
app.put('/api/products/:id', async (req, res) => {
  const { password, category, image, images, name, price, stock } = req.body || {};
  const productId = req.params.id;

  if (password !== ADMIN_PASSWORD) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  if (!name || !price) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  const index = products.findIndex(p => p.id === productId);
  if (index === -1) {
    return res.status(404).json({ error: 'Product not found' });
  }

  products[index] = {
    ...products[index],
    category: String(category || products[index].category || DEFAULT_PRODUCT_CATEGORY).trim(),
    image: image ? String(image) : products[index].image,
    images: Array.isArray(images) ? images.slice(0, 3).map(String) : (products[index].images || [products[index].image]),
    name: String(name).trim(),
    price: String(price).trim(),
    stock: Math.max(0, Math.floor(Number(stock) || 0))
  };

  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, products });
});


// Public shop status and admin-only manual updates (no scheduled opening hours).
app.get('/api/store-status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(storeStatus);
});

app.put('/api/store-status', async (req, res) => {
  const { password, isOpen, message } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  if (typeof isOpen !== 'boolean') return res.status(400).json({ error: 'Invalid store status' });
  storeStatus = { isOpen, message: String(message || '').trim().slice(0, 180) };
  await saveDataToCloud();
  io.emit('store_status_update', storeStatus);
  res.json({ success: true, storeStatus });
});

// Checkout: manual payment by PromptPay QR or bank transfer; delivery is handled by admin.
app.get('/api/payment-settings', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    qrImageUrl: paymentSettings.qrImageUrl || '',
    walletNumber: paymentSettings.walletNumber || '',
    walletName: paymentSettings.walletName || '',
    bankName: paymentSettings.bankName || '',
    accountName: paymentSettings.accountName || '',
    accountNumber: paymentSettings.accountNumber || '',
    instructions: paymentSettings.instructions || ''
  });
});

app.put('/api/payment-settings', async (req, res) => {
  const { password, qrImageUrl, walletNumber, walletName, bankName, accountName, accountNumber, instructions } = req.body || {};
  if (password !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  paymentSettings = {
    qrImageUrl: String(qrImageUrl || '').trim(),
    walletNumber: String(walletNumber || '').trim(),
    walletName: String(walletName || '').trim(),
    bankName: String(bankName || '').trim(),
    accountName: String(accountName || '').trim(),
    accountNumber: String(accountNumber || '').trim(),
    instructions: String(instructions || '').trim()
  };
  await saveDataToCloud();
  res.json({ success: true, settings: paymentSettings });
});

app.post('/api/orders', async (req, res) => {
  const { gameName, items, productId, quantity, paymentMethod, slipUrl, note, chatId } = req.body || {};
  if (!gameName || !String(gameName).trim()) return res.status(400).json({ error: 'กรุณากรอกชื่อในเกม' });
  const requested = Array.isArray(items) && items.length
    ? items.map(x => ({ productId: String(x.productId || x.id || ''), quantity: Number(x.quantity) }))
    : [{ productId: String(productId || ''), quantity: Number(quantity) }];
  if (!requested.length || requested.length > 50) return res.status(400).json({ error: 'รายการสินค้าไม่ถูกต้อง' });
  const merged = new Map();
  for (const item of requested) {
    if (!item.productId || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) return res.status(400).json({ error: 'จำนวนสินค้าไม่ถูกต้อง' });
    merged.set(item.productId, (merged.get(item.productId) || 0) + item.quantity);
  }
  const orderItems = [];
  for (const [id, qty] of merged) {
    const product = products.find(p => p.id === id);
    if (!product) return res.status(400).json({ error: 'ไม่พบสินค้าบางรายการ กรุณาตรวจสอบตะกร้า' });
    if (qty > 20 || Number(product.stock) < qty) return res.status(409).json({ error: `สินค้า ${product.name} มีสต๊อกไม่เพียงพอ` });
    const unitPrice = Number(String(product.price || '').replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return res.status(400).json({ error: `ราคาสินค้า ${product.name} ไม่ถูกต้อง` });
    orderItems.push({ productId: product.id, productName: product.name, imageUrl: String(product.image || ''), unitPrice, quantity: qty, total: unitPrice * qty });
  }
  if (!['qr', 'wallet', 'bank'].includes(paymentMethod)) return res.status(400).json({ error: 'กรุณาเลือกวิธีชำระเงิน' });
  if (paymentMethod === 'qr' && !paymentSettings.qrImageUrl) return res.status(409).json({ error: 'ร้านค้ายังไม่ได้ตั้งค่ารูป QR PromptPay' });
  if (paymentMethod === 'wallet' && (!paymentSettings.walletNumber || !paymentSettings.walletName)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าบัญชีวอลเล็ตไม่ครบ' });
  if (paymentMethod === 'bank' && (!paymentSettings.bankName || !paymentSettings.accountName || !paymentSettings.accountNumber)) return res.status(409).json({ error: 'ร้านค้ายังตั้งค่าข้อมูลบัญชีธนาคารไม่ครบ' });
  if (!slipUrl || !/^https:\/\/res\.cloudinary\.com\//i.test(String(slipUrl))) return res.status(400).json({ error: 'กรุณาแนบสลิปการโอนเงิน' });
  const total = orderItems.reduce((sum, item) => sum + item.total, 0);
  const order = {
    id: 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    orderNo: 'KYH-' + Date.now().toString().slice(-8), createdAt: new Date().toISOString(),
    gameName: String(gameName).trim().slice(0, 100), chatId: /^[a-zA-Z0-9_-]{20,80}$/.test(String(chatId || '')) ? String(chatId) : '', items: orderItems,
    productId: orderItems.length === 1 ? orderItems[0].productId : null,
    productName: orderItems.length === 1 ? orderItems[0].productName : `${orderItems.length} รายการ`,
    unitPrice: orderItems.length === 1 ? orderItems[0].unitPrice : null,
    quantity: orderItems.reduce((sum, item) => sum + item.quantity, 0), total,
    paymentMethod, slipUrl: String(slipUrl), note: String(note || '').trim().slice(0, 500),
    status: 'awaiting_review', deliveryNote: ''
  };
  orderItems.forEach(item => { const product = products.find(p => p.id === item.productId); product.stock = Math.max(0, Number(product.stock || 0) - item.quantity); });
  orders.unshift(order);
  await saveDataToCloud(); emitProductsUpdate();
  res.status(201).json({ success: true, order: { orderNo: order.orderNo, status: order.status, total } });
});

app.get('/api/admin/orders', (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const ordersWithImages = orders.map(order => ({
    ...order,
    items: (Array.isArray(order.items) ? order.items : [{ productId: order.productId, productName: order.productName, quantity: order.quantity, total: order.total, unitPrice: order.unitPrice, imageUrl: order.imageUrl || '' }]).map(item => {
      const product = products.find(p => String(p.id) === String(item.productId));
      return { ...item, imageUrl: item.imageUrl || String(product && product.image || '') };
    })
  }));
  res.json({ orders: ordersWithImages });
});

app.patch('/api/admin/orders/:id', async (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const order = orders.find(item => item.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const { status, deliveryNote } = req.body || {};
  if (!['awaiting_review', 'paid', 'delivered', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const stockItems = Array.isArray(order.items) ? order.items : [{ productId: order.productId, quantity: order.quantity }];
  if (order.status !== 'rejected' && status === 'rejected' && order.status !== 'delivered') {
    stockItems.forEach(item => { const product = products.find(p => p.id === item.productId); if (product) product.stock = Math.max(0, Number(product.stock || 0) + Number(item.quantity || 0)); });
  }
  if (order.status === 'rejected' && status !== 'rejected') {
    for (const item of stockItems) { const product = products.find(p => p.id === item.productId); if (!product || Number(product.stock || 0) < Number(item.quantity || 0)) return res.status(409).json({ error: `สต๊อก ${item.productName || product?.name || ''} ไม่เพียงพอสำหรับเปิดคำสั่งซื้ออีกครั้ง` }); }
    stockItems.forEach(item => { const product = products.find(p => p.id === item.productId); if (product) product.stock = Math.max(0, Number(product.stock || 0) - Number(item.quantity || 0)); });
  }
  order.status = status;
  order.deliveryNote = String(deliveryNote || order.deliveryNote || '').trim().slice(0, 1000);
  order.updatedAt = new Date().toISOString();
  await saveDataToCloud();
  emitProductsUpdate();
  res.json({ success: true, order });
});

app.delete('/api/admin/orders/:id', async (req, res) => {
  if (req.get('x-admin-password') !== ADMIN_PASSWORD) return res.status(403).json({ error: 'Unauthorized' });
  const index = orders.findIndex(item => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'ไม่พบออเดอร์นี้' });
  const order = orders[index];
  // Orders not yet delivered/rejected still have deducted stock. Rejected orders
  // already restored stock, and delivered orders must not be returned.
  const stockRestored = order.status !== 'delivered' && order.status !== 'rejected';
  if (stockRestored) {
    const stockItems = Array.isArray(order.items) ? order.items : [{ productId: order.productId, quantity: order.quantity }];
    stockItems.forEach(item => {
      const product = products.find(p => String(p.id) === String(item.productId));
      if (product) product.stock = Math.max(0, Number(product.stock || 0) + Number(item.quantity || 0));
    });
  }
  orders.splice(index, 1);
  await saveDataToCloud();
  if (stockRestored) emitProductsUpdate();
  res.json({ success: true, stockRestored });
});

app.get('/queue', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'queue.html'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function loadDataFromCloud() {
  try {
    const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}/latest`, {
      headers: {
        'X-Master-Key': MASTER_KEY
      }
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[โหลดข้อมูลล้มเหลว] Status: ${response.status} | ข้อความ: ${errText}`);
      return;
    }

    const result = await response.json();
    const records = Array.isArray(result.record) ? result.record : [];

    const coinRecord = records.find(item => item && item.id === '__COIN_STOCK__');
    if (coinRecord && coinRecord.value !== undefined) {
      currentCoin = String(coinRecord.value);
    }

    const productRecord = records.find(item => item && item.id === '__PRODUCTS__');
    if (productRecord && Array.isArray(productRecord.items)) {
      products = productRecord.items.map(item => ({
        ...item,
        stock: Math.max(0, Math.floor(Number(item.stock) || 0)),
        category: item.category || DEFAULT_PRODUCT_CATEGORY,
        images: Array.isArray(item.images) && item.images.length ? item.images.slice(0, 3) : [item.image]
      }));
    }

    const visitRecord = records.find(item => item && item.id === '__VISITOR_COUNT__');
    if (visitRecord && visitRecord.value !== undefined) {
      totalVisitors = Number(visitRecord.value) || 0;
    }
    const ordersRecord = records.find(item => item && item.id === '__ORDERS__');
    if (ordersRecord && Array.isArray(ordersRecord.items)) orders = ordersRecord.items;
    const paymentRecord = records.find(item => item && item.id === '__PAYMENT_SETTINGS__');
    if (paymentRecord && paymentRecord.value) paymentSettings = { ...paymentSettings, ...paymentRecord.value };
    const storeStatusRecord = records.find(item => item && item.id === '__STORE_STATUS__');
    if (storeStatusRecord && storeStatusRecord.value) storeStatus = { isOpen: storeStatusRecord.value.isOpen !== false, message: String(storeStatusRecord.value.message || '').slice(0, 180) };
    const chatsRecord = records.find(item => item && item.id === '__CHAT_THREADS__');
    if (chatsRecord && Array.isArray(chatsRecord.items)) chatThreads = chatsRecord.items.slice(-150);

    queues = records.filter(
      item =>
        item &&
        item.id !== '__COIN_STOCK__' &&
        item.id !== '__PRODUCTS__' &&
        item.id !== '__VISITOR_COUNT__' &&
        item.id !== '__ORDERS__' &&
        item.id !== '__PAYMENT_SETTINGS__' &&
        item.id !== '__STORE_STATUS__' &&
        item.id !== '__CHAT_THREADS__'
    );
  } catch (err) {
    console.error('[Network Error ตอนดึงข้อมูล]:', err.message);
  }
}

async function saveDataToCloud() {
  try {
    const payload = [
      { id: '__COIN_STOCK__', value: currentCoin },
      { id: '__PRODUCTS__', items: products },
      { id: '__VISITOR_COUNT__', value: totalVisitors },
      { id: '__ORDERS__', items: orders },
      { id: '__PAYMENT_SETTINGS__', value: paymentSettings },
      { id: '__STORE_STATUS__', value: storeStatus },
      { id: '__CHAT_THREADS__', items: chatThreads.slice(-150) },
      ...queues
    ];

    const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': MASTER_KEY
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[บันทึกข้อมูลล้มเหลว] Status: ${response.status} | ข้อความ: ${errText}`);
    } else {
      console.log(`[บันทึกข้อมูลสำเร็จ] คิว: ${queues.length} | Coin: ${currentCoin} | สินค้า: ${products.length} | เข้าชม: ${totalVisitors}`);
    }
  } catch (err) {
    console.error('[Network Error ตอนบันทึกข้อมูล]:', err.message);
  }
}

function validChatId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{20,80}$/.test(value); }
function getChatThread(chatId) {
  let thread = chatThreads.find(item => item.chatId === chatId);
  if (!thread) {
    thread = { chatId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
    chatThreads.push(thread);
  }
  return thread;
}
function publicOrderCard(order) {
  return {
    id: order.id, orderNo: order.orderNo, createdAt: order.createdAt,
    gameName: order.gameName, items: (order.items || []).map(item => ({ productName: item.productName, quantity: item.quantity, total: item.total })),
    total: order.total, status: order.status
  };
}
function chatSummary(thread) {
  const last = thread.messages[thread.messages.length - 1];
  return { chatId: thread.chatId, updatedAt: thread.updatedAt, lastMessage: last ? (last.text || (last.type === 'image' ? 'ส่งรูปภาพ' : last.type === 'order' ? 'ส่งรายละเอียดคำสั่งซื้อ' : '')) : '', messageCount: thread.messages.length };
}

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.join('viewers');

  socket.on('chat:customer_join', (chatId, callback) => {
    if (!validChatId(chatId)) return callback && callback({ success: false, error: 'รหัสแชทไม่ถูกต้อง' });
    socket.data.chatId = chatId;
    socket.join('chat:' + chatId);
    const thread = getChatThread(chatId);
    if (typeof callback === 'function') callback({ success: true, messages: thread.messages.slice(-100) });
  });

  socket.on('chat:admin_list', (callback) => {
    if (!socket.data.isAdmin) return callback && callback({ success: false, error: 'กรุณาเข้าสู่ระบบแอดมิน' });
    const list = chatThreads.map(chatSummary).sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (typeof callback === 'function') callback({ success: true, chats: list });
  });

  socket.on('chat:admin_open', (chatId, callback) => {
    if (!socket.data.isAdmin || !validChatId(chatId)) return callback && callback({ success: false, error: 'ไม่มีสิทธิ์เปิดแชทนี้' });
    socket.data.activeChatId = chatId;
    socket.join('chat:' + chatId);
    const thread = getChatThread(chatId);
    if (typeof callback === 'function') callback({ success: true, messages: thread.messages.slice(-100) });
  });

  socket.on('chat:admin_delete', async (chatId, callback) => {
    if (!socket.data.isAdmin || !validChatId(chatId)) return callback && callback({ success: false, error: 'ไม่มีสิทธิ์ลบแชทนี้' });
    const index = chatThreads.findIndex(item => item.chatId === chatId);
    if (index < 0) return callback && callback({ success: false, error: 'ไม่พบห้องแชทนี้' });
    chatThreads.splice(index, 1);
    await saveDataToCloud();
    io.to('admins').emit('chat:list_update');
    io.to('chat:' + chatId).emit('chat:deleted');
    if (socket.data.activeChatId === chatId) socket.data.activeChatId = null;
    if (typeof callback === 'function') callback({ success: true });
  });

  socket.on('chat:send', async (payload, callback) => {
    try {
      const chatId = socket.data.isAdmin ? socket.data.activeChatId : socket.data.chatId;
      if (!validChatId(chatId) || !payload || typeof payload !== 'object') return callback && callback({ success: false, error: 'กรุณาเปิดห้องแชทก่อน' });
      const text = String(payload.text || '').trim().slice(0, 2000);
      const imageUrl = String(payload.imageUrl || '').trim();
      if (!text && !imageUrl) return callback && callback({ success: false, error: 'ไม่มีข้อความหรือรูปภาพ' });
      if (imageUrl && !/^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\//i.test(imageUrl)) return callback && callback({ success: false, error: 'ลิงก์รูปภาพไม่ถูกต้อง' });
      const thread = getChatThread(chatId);
      const message = { chatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: socket.data.isAdmin ? 'admin' : 'customer', type: imageUrl ? (text ? 'mixed' : 'image') : 'text', text, imageUrl, createdAt: new Date().toISOString() };
      thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
      await saveDataToCloud();
      io.to('chat:' + chatId).emit('chat:message', message);
      io.to('admins').emit('chat:list_update', chatSummary(thread));
      if (typeof callback === 'function') callback({ success: true, message });
    } catch (error) {
      console.error('chat:send failed:', error);
      if (typeof callback === 'function') callback({ success: false, error: 'บันทึกข้อความไม่สำเร็จ กรุณาลองใหม่' });
    }
  });

  socket.on('chat:send_order', async (orderId, callback) => {
    if (!socket.data.isAdmin || !validChatId(socket.data.activeChatId)) return callback && callback({ success: false, error: 'กรุณาเปิดห้องแชทก่อน' });
    const order = orders.find(item => item.id === String(orderId) && item.chatId === socket.data.activeChatId);
    if (!order) return callback && callback({ success: false, error: 'ไม่พบออเดอร์ของลูกค้าห้องนี้' });
    const thread = getChatThread(socket.data.activeChatId);
    const message = { chatId: socket.data.activeChatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: 'admin', type: 'order', order: publicOrderCard(order), text: 'กรุณาตรวจสอบรายการออเดอร์นี้', createdAt: new Date().toISOString() };
    thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
    await saveDataToCloud(); io.to('chat:' + socket.data.activeChatId).emit('chat:message', message); io.to('admins').emit('chat:list_update', chatSummary(thread));
    if (typeof callback === 'function') callback({ success: true });
  });

  socket.on('chat:order_ack', async (orderId, decision, callback) => {
    const chatId = socket.data.chatId;
    if (!validChatId(chatId) || !['correct', 'change'].includes(decision)) return callback && callback({ success: false, error: 'คำขอไม่ถูกต้อง' });
    const order = orders.find(item => item.id === String(orderId) && item.chatId === chatId);
    if (!order) return callback && callback({ success: false, error: 'ไม่พบออเดอร์' });
    const thread = getChatThread(chatId);
    const message = { chatId, id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2,7), sender: 'customer', type: 'order_ack', orderId: order.id, decision, text: decision === 'correct' ? 'ลูกค้ายืนยันว่าออเดอร์ถูกต้อง' : 'ลูกค้าแจ้งว่าต้องการแก้ไขออเดอร์', createdAt: new Date().toISOString() };
    thread.messages.push(message); thread.messages = thread.messages.slice(-300); thread.updatedAt = message.createdAt;
    await saveDataToCloud(); io.to('chat:' + chatId).emit('chat:message', message); io.to('admins').emit('chat:list_update', chatSummary(thread));
    if (typeof callback === 'function') callback({ success: true });
  });
  socket.emit('init_data', queues.map(sanitizeForViewer));
  socket.emit('update_coin', currentCoin);
  socket.emit('update_products', products.map(sanitizeProductForViewer));
  socket.emit('visitor_count', totalVisitors);
  socket.emit('store_status_update', storeStatus);

  socket.on('register_visit', async () => {
    totalVisitors += 1;
    await saveDataToCloud();
    io.emit('visitor_count', totalVisitors);
  });

  socket.on('admin_login', (password, callback) => {
    if (password === ADMIN_PASSWORD) {
      socket.data.isAdmin = true;
      socket.leave('viewers');
      socket.join('admins');
      socket.emit('init_data', queues);
      socket.emit('update_coin', currentCoin);
      socket.emit('update_products', products);
      socket.emit('store_status_update', storeStatus);
      if (typeof callback === 'function') callback({ success: true });
    } else {
      if (typeof callback === 'function') callback({ success: false });
    }
  });

  socket.on('admin_logout', () => {
    socket.data.isAdmin = false;
    socket.leave('admins');
    socket.join('viewers');
    socket.emit('init_data', queues.map(sanitizeForViewer));
    socket.emit('update_products', products.map(sanitizeProductForViewer));
  });

  socket.on('admin_update_coin', async (newCoin) => {
    if (!socket.data.isAdmin) return;
    currentCoin = String(newCoin).trim() || '0';
    await saveDataToCloud();
    io.emit('update_coin', currentCoin);
  });

  socket.on('admin_add_product', async (newProduct) => {
    if (!socket.data.isAdmin) return;
    if (!newProduct || !newProduct.name || !newProduct.price || !newProduct.image) return;
    products.unshift({
      id: 'prod-' + Date.now(),
      category: String(newProduct.category || DEFAULT_PRODUCT_CATEGORY).trim(),
      image: String(newProduct.image),
      images: Array.isArray(newProduct.images) && newProduct.images.length ? newProduct.images.slice(0, 3).map(String) : [String(newProduct.image)],
      name: String(newProduct.name).trim(),
      price: String(newProduct.price).trim(),
      stock: Math.max(0, Math.floor(Number(newProduct.stock) || 0))
    });
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('admin_edit_product', async (updatedProduct) => {
    if (!socket.data.isAdmin) return;
    if (!updatedProduct || !updatedProduct.id || !updatedProduct.name || !updatedProduct.price) return;
    const index = products.findIndex(p => p.id === updatedProduct.id);
    if (index !== -1) {
      products[index] = {
        ...products[index],
        category: String(updatedProduct.category || products[index].category || DEFAULT_PRODUCT_CATEGORY).trim(),
        image: updatedProduct.image ? String(updatedProduct.image) : products[index].image,
        images: Array.isArray(updatedProduct.images) ? updatedProduct.images.slice(0, 3).map(String) : (products[index].images || [products[index].image]),
        name: String(updatedProduct.name).trim(),
        price: String(updatedProduct.price).trim(),
        stock: Math.max(0, Math.floor(Number(updatedProduct.stock ?? products[index].stock) || 0))
      };
      await saveDataToCloud();
      emitProductsUpdate();
    }
  });

  socket.on('admin_update_product_stock', async ({ id, stock }) => {
    if (!socket.data.isAdmin || !id) return;
    const product = products.find(p => p.id === id);
    if (!product) return;
    const quantity = Number(stock);
    if (!Number.isInteger(quantity) || quantity < 0) return;
    product.stock = quantity;
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('admin_delete_product', async (productId) => {
    if (!socket.data.isAdmin) return;
    products = products.filter(p => p.id !== productId);
    await saveDataToCloud();
    emitProductsUpdate();
  });

  socket.on('add_queue', async (newQueue) => {
    if (!socket.data.isAdmin) return;
    queues.unshift(newQueue);
    await saveDataToCloud();

    io.to('admins').emit('queue_added', newQueue);
    io.to('viewers').emit('queue_added', sanitizeForViewer(newQueue));
  });

  socket.on('toggle_status', async (id) => {
    if (!socket.data.isAdmin) return;
    const queue = queues.find(q => q.id === id);
    if (queue) {
      queue.status = queue.status === 'completed' ? 'pending' : 'completed';
      await saveDataToCloud();
      io.emit('status_updated', { id: queue.id, status: queue.status });
    }
  });

  socket.on('update_queue', async (updatedData) => {
    if (!socket.data.isAdmin) return;
    const index = queues.findIndex(q => q.id === updatedData.id);
    if (index !== -1) {
      queues[index] = { ...queues[index], ...updatedData };
      await saveDataToCloud();

      io.to('admins').emit('queue_updated', queues[index]);
      io.to('viewers').emit('queue_updated', sanitizeForViewer(queues[index]));
    }
  });

  socket.on('delete_queue', async (id) => {
    if (!socket.data.isAdmin) return;
    queues = queues.filter(q => q.id !== id);
    await saveDataToCloud();
    io.emit('queue_deleted', id);
  });
});

async function startServer() {
  console.log('--- กำลังเชื่อมต่อ JSONBin.io ---');
  await loadDataFromCloud();
  console.log(`--- โหลดข้อมูลสำเร็จ: คิว ${queues.length} | Coin: ${currentCoin} | สินค้า: ${products.length} | เข้าชม: ${totalVisitors} ---`);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`เซิร์ฟเวอร์เปิดทำงานแล้วที่ Port ${PORT}`);
  });
}

startServer();
