const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  maxHttpBufferSize: 5e6
});

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'KB14121414';

// รหัสจาก JSONBin.io
const BIN_ID = process.env.BIN_ID || '6ae61279ffd5d160539b90b5';
const MASTER_KEY = process.env.MASTER_KEY || '$2a$10$uv1IidlkVb0.JjJwB0dd8eu1ir..lJ3sZx/9AqcxOmmxHwi4CnURO';

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

let queues = [];
let currentCoin = '0';
let products = [];
let visitorIds = new Set(); // เก็บรหัสผู้เข้าชมที่ไม่ซ้ำกัน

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

// โหลดข้อมูลทั้งหมดจาก JSONBin.io
async function loadDataFromCloud() {
  try {
    const response = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}/latest`, {
      headers: { 'X-Master-Key': MASTER_KEY }
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`[โหลดข้อมูลล้มเหลว] Status: ${response.status} | ข้อความ: ${errText}`);
      return;
    }

    const result = await response.json();
    const records = Array.isArray(result.record) ? result.record : [];

    // 1. ดึงค่า Coin
    const coinRecord = records.find(item => item && item.id === '__COIN_STOCK__');
    if (coinRecord && coinRecord.value !== undefined) {
      currentCoin = String(coinRecord.value);
    }

    // 2. ดึงรายการสินค้า
    const productRecord = records.find(item => item && item.id === '__PRODUCTS__');
    if (productRecord && Array.isArray(productRecord.items)) {
      products = productRecord.items;
    }

    // 3. ดึงรายชื่อผู้เข้าชมไม่ซ้ำ
    const visitorRecord = records.find(item => item && item.id === '__VISITORS__');
    if (visitorRecord && Array.isArray(visitorRecord.ids)) {
      visitorIds = new Set(visitorRecord.ids);
    }

    // 4. ดึงรายการคิวงาน
    queues = records.filter(item =>
      item &&
      item.id !== '__COIN_STOCK__' &&
      item.id !== '__PRODUCTS__' &&
      item.id !== '__VISITORS__'
    );
  } catch (err) {
    console.error('[Network Error ตอนดึงข้อมูล]:', err.message);
  }
}

// บันทึกข้อมูลทั้งหมดขึ้น JSONBin.io
async function saveDataToCloud() {
  try {
    // เก็บ ID ผู้เข้าชมล่าสุดสูงสุด 1,500 รายการ เพื่อประหยัดพื้นที่ JSONBin
    const recentVisitorIds = Array.from(visitorIds).slice(-1500);

    const payload = [
      { id: '__COIN_STOCK__', value: currentCoin },
      { id: '__PRODUCTS__', items: products },
      { id: '__VISITORS__', ids: recentVisitorIds },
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
      console.log(`[บันทึกสำเร็จ] คิว: ${queues.length} | Coin: ${currentCoin} | สินค้า: ${products.length} | คนดู: ${visitorIds.size}`);
    }
  } catch (err) {
    console.error('[Network Error ตอนบันทึกข้อมูล]:', err.message);
  }
}

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.join('viewers');
  socket.emit('init_data', queues.map(sanitizeForViewer));
  socket.emit('update_coin', currentCoin);
  socket.emit('update_products', products);
  socket.emit('update_visitors', visitorIds.size); // ส่งจำนวนคนดูปัจจุบันทันที

  // นับจำนวนคนดูแบบไม่ซ้ำ (Unique Visitor)
  socket.on('register_visitor', async (visitorId) => {
    if (!visitorId || typeof visitorId !== 'string') return;
    const cleanId = visitorId.slice(0, 64);
    if (!visitorIds.has(cleanId)) {
      visitorIds.add(cleanId);
      io.emit('update_visitors', visitorIds.size);
      await saveDataToCloud();
    }
  });

  // ล็อกอินแอดมิน
  socket.on('admin_login', (password, callback) => {
    if (password === ADMIN_PASSWORD) {
      socket.data.isAdmin = true;
      socket.leave('viewers');
      socket.join('admins');
      socket.emit('init_data', queues);
      socket.emit('update_coin', currentCoin);
      socket.emit('update_products', products);
      socket.emit('update_visitors', visitorIds.size);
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
  });

  // จัดการยอด Coin
  socket.on('admin_update_coin', async (newCoin) => {
    if (!socket.data.isAdmin) return;
    currentCoin = String(newCoin).trim() || '0';
    await saveDataToCloud();
    io.emit('update_coin', currentCoin);
  });

  // จัดการสินค้า
  socket.on('admin_add_product', async (newProduct) => {
    if (!socket.data.isAdmin) return;
    if (!newProduct || !newProduct.name || !newProduct.price || !newProduct.image) return;
    products.unshift({
      id: 'prod-' + Date.now(),
      image: String(newProduct.image),
      name: String(newProduct.name).trim(),
      price: String(newProduct.price).trim()
    });
    await saveDataToCloud();
    io.emit('update_products', products);
  });

  socket.on('admin_delete_product', async (productId) => {
    if (!socket.data.isAdmin) return;
    products = products.filter(p => p.id !== productId);
    await saveDataToCloud();
    io.emit('update_products', products);
  });

  // จัดการคิวงาน
  socket.on('add_queue', async (newQueue) => {
    if (!socket.data.isAdmin) return;
    queues.unshift(newQueue);
    
