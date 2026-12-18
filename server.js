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

function sanitizeProductForViewer(item) {
  const { stock, ...publicProduct } = item || {};
  return publicProduct;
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

    queues = records.filter(
      item =>
        item &&
        item.id !== '__COIN_STOCK__' &&
        item.id !== '__PRODUCTS__' &&
        item.id !== '__VISITOR_COUNT__'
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

io.on('connection', (socket) => {
  socket.data.isAdmin = false;
  socket.join('viewers');
  socket.emit('init_data', queues.map(sanitizeForViewer));
  socket.emit('update_coin', currentCoin);
  socket.emit('update_products', products.map(sanitizeProductForViewer));
  socket.emit('visitor_count', totalVisitors);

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
