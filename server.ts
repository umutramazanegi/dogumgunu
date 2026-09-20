import express from 'express';
import path from 'path';
import cron from 'node-cron';
import axios from 'axios';
import mssql from 'mssql';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createServer as createViteServer } from 'vite';

// Server initialization
const app = express();
const PORT = 3000;

app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'dogum-gunu-gizli-anahtar-2026';

// MSSQL Configuration
const dbConfig: mssql.config = {
  user: process.env.DB_USER || 'dogumgunu_user',
  password: process.env.DB_PASSWORD || 'Matematik.2587',
  server: process.env.DB_SERVER || '213.142.148.209',
  database: process.env.DB_NAME || 'dogumgunu',
  port: parseInt(process.env.DB_PORT || '1433'),
  options: {
    encrypt: false,
    trustServerCertificate: true,
    connectTimeout: 60000,
    requestTimeout: 60000,
  },
  pool: {
    max: 10,
    min: 1, // Keep at least one connection alive
    idleTimeoutMillis: 300000 // 5 minutes
  }
};

let globalPool: mssql.ConnectionPool | null = null;

async function getPool() {
  try {
    if (globalPool) {
      if (globalPool.connected) {
        return globalPool;
      }
      // If it's not connected, try to close it before recreating
      await globalPool.close().catch(() => {});
    }
    
    globalPool = new mssql.ConnectionPool(dbConfig);
    await globalPool.connect();
    
    globalPool.on('error', (err) => {
      console.error('[MSSQL Pool Error]', err);
      // On fatal error, set globalPool to null so it can be recreated on next getPool()
      if (err.code === 'ECONNRESET' || err.code === 'ESOCKET' || err.message.includes('socket hang up')) {
        globalPool = null;
      }
    });

    return globalPool;
  } catch (err) {
    console.error('[MSSQL Connection Error]', err);
    globalPool = null;
    throw err;
  }
}

// Initialize Database Table
async function initDb() {
  try {
    let pool = await getPool();
    
    // 1. Create Users Table (Updated with license fields)
    await pool.request().query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='users' AND xtype='U')
      CREATE TABLE users (
        id NVARCHAR(50) PRIMARY KEY,
        username NVARCHAR(100) NOT NULL UNIQUE,
        password NVARCHAR(255) NOT NULL,
        email NVARCHAR(255),
        role NVARCHAR(20) DEFAULT 'user',
        licenseType NVARCHAR(20) DEFAULT 'demo',
        licenseExpiresAt DATETIME,
        isActive BIT DEFAULT 1,
        createdAt DATETIME DEFAULT GETDATE()
      )
    `);

    // Ensure columns exist (Migration for existing tables)
    const columnsCheck = await pool.request().query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'users'");
    const existingColumns = columnsCheck.recordset.map(c => c.COLUMN_NAME);
    
    if (!existingColumns.includes('role')) await pool.request().query("ALTER TABLE users ADD role NVARCHAR(20) DEFAULT 'user'");
    if (!existingColumns.includes('licenseType')) await pool.request().query("ALTER TABLE users ADD licenseType NVARCHAR(20) DEFAULT 'demo'");
    if (!existingColumns.includes('licenseExpiresAt')) await pool.request().query("ALTER TABLE users ADD licenseExpiresAt DATETIME");
    if (!existingColumns.includes('isActive')) await pool.request().query("ALTER TABLE users ADD isActive BIT DEFAULT 1");

    // FORCE CREATE/UPDATE ADMIN
    const adminPass = await bcrypt.hash('Admin.2587', 10);
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 10);

    const adminCheck = await pool.request().input('user', mssql.NVarChar, 'admin').query("SELECT * FROM users WHERE username = @user");
    
    if (adminCheck.recordset.length === 0) {
      await pool.request()
        .input('id', mssql.NVarChar, 'admin-main')
        .input('username', mssql.NVarChar, 'admin')
        .input('password', mssql.NVarChar, adminPass)
        .input('expiresAt', mssql.DateTime, expiresAt)
        .query("INSERT INTO users (id, username, password, role, licenseExpiresAt, licenseType, isActive) VALUES (@id, @username, @password, 'admin', @expiresAt, 'yearly', 1)");
      console.log('[MSSQL] Default admin created: admin / Admin.2587');
    } else {
      await pool.request()
        .input('username', mssql.NVarChar, 'admin')
        .input('password', mssql.NVarChar, adminPass)
        .input('expiresAt', mssql.DateTime, expiresAt)
        .query("UPDATE users SET role = 'admin', isActive = 1, licenseExpiresAt = @expiresAt, password = @password WHERE username = @username");
    }

    // 2. Create Birthdays Table (Updated with userId)
    await pool.request().query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='birthdays' AND xtype='U')
      CREATE TABLE birthdays (
        id NVARCHAR(50) PRIMARY KEY,
        userId NVARCHAR(50) NOT NULL,
        name NVARCHAR(255) NOT NULL,
        birthDate NVARCHAR(10) NOT NULL,
        telegramChatId NVARCHAR(50),
        reminderDaysBefore INT DEFAULT 3,
        notifyOnBirthday BIT DEFAULT 1,
        notes NVARCHAR(MAX),
        category NVARCHAR(50),
        lastNotifiedYear INT,
        createdAt DATETIME DEFAULT GETDATE()
      )
    `);

    // Migration for birthdays
    const birthdayCols = await pool.request().query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'birthdays'");
    if (!birthdayCols.recordset.map(c => c.COLUMN_NAME).includes('userId')) {
      await pool.request().query("ALTER TABLE birthdays ADD userId NVARCHAR(50) NOT NULL DEFAULT 'admin-main'");
      console.log('[MSSQL] Added userId to birthdays table');
    }

    // 3. Create Settings Table (Updated with userId)
    await pool.request().query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='settings' AND xtype='U')
      CREATE TABLE settings (
        userId NVARCHAR(50) PRIMARY KEY,
        botToken NVARCHAR(255),
        defaultChatId NVARCHAR(50),
        birthdayTemplate NVARCHAR(MAX),
        reminderTemplate NVARCHAR(MAX),
        autoNotifyEnabled BIT DEFAULT 1,
        birthdayNotifyTime NVARCHAR(5) DEFAULT '00:00',
        reminderNotifyTime NVARCHAR(5) DEFAULT '09:00',
        updatedAt DATETIME DEFAULT GETDATE()
      )
    `);

    // Migration for settings
    const settingsCols = await pool.request().query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'settings'");
    const sCols = settingsCols.recordset.map(c => c.COLUMN_NAME);
    
    if (!sCols.includes('birthdayNotifyTime')) await pool.request().query("ALTER TABLE settings ADD birthdayNotifyTime NVARCHAR(5) DEFAULT '00:00'");
    if (!sCols.includes('reminderNotifyTime')) await pool.request().query("ALTER TABLE settings ADD reminderNotifyTime NVARCHAR(5) DEFAULT '09:00'");

    if (!sCols.includes('userId')) {
      try {
        // If 'id' exists and is PK, we need to drop it and make userId PK
        if (sCols.includes('id')) {
          const pkResult = await pool.request().query(`
            SELECT name FROM sys.key_constraints 
            WHERE type = 'PK' AND parent_object_id = OBJECT_ID('settings')
          `);
          if (pkResult.recordset.length > 0) {
            const pkName = pkResult.recordset[0].name;
            await pool.request().query(`ALTER TABLE settings DROP CONSTRAINT ${pkName}`);
          }
        }
        
        await pool.request().query("ALTER TABLE settings ADD userId NVARCHAR(50)");
        await pool.request().query("UPDATE settings SET userId = 'admin-main' WHERE userId IS NULL");
        await pool.request().query("ALTER TABLE settings ALTER COLUMN userId NVARCHAR(50) NOT NULL");
        await pool.request().query("ALTER TABLE settings ADD CONSTRAINT PK_settings_userId PRIMARY KEY (userId)");
        
        if (sCols.includes('id')) {
          await pool.request().query("ALTER TABLE settings DROP COLUMN id");
        }
        console.log('[MSSQL] Migrated settings table to use userId as PK');
      } catch (e) {
        console.error('[MSSQL] Settings userId migration failed:', e);
      }
    }

    if (!sCols.includes('updatedAt')) {
      await pool.request().query("ALTER TABLE settings ADD updatedAt DATETIME DEFAULT GETDATE()");
      console.log('[MSSQL] Added updatedAt to settings table');
    }

    // Ensure all users have settings record (MOVED HERE)
    await pool.request().query(`
      INSERT INTO settings (userId, botToken, defaultChatId, birthdayTemplate, reminderTemplate, autoNotifyEnabled)
      SELECT u.id, '', '', '🎂 *Bugün {name} için Doğum Günü!* 🎉', '🔔 *Hatırlatma: {name} için {days} gün kaldı!*', 1
      FROM users u
      LEFT JOIN settings s ON u.id = s.userId
      WHERE s.userId IS NULL
    `);

    console.log('[MSSQL] Database initialized with Multi-tenancy.');
  } catch (err) {
    console.error('[MSSQL] Database initialization failed:', err);
  }
}

initDb();

// Authentication Middleware
const authenticateToken = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Giriş yapmanız gerekiyor.' });

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.status(403).json({ error: 'Oturum süresi dolmuş.' });
    req.userId = user.userId;
    next();
  });
};

// --- AUTH ROUTES ---
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password, email } = req.body;
    const pool = await getPool();
    
    const userCheck = await pool.request()
      .input('username', mssql.NVarChar, username)
      .query('SELECT * FROM users WHERE username = @username');
    
    if (userCheck.recordset.length > 0) {
      return res.status(400).json({ error: 'Bu kullanıcı adı zaten alınmış.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = Math.random().toString(36).substring(2, 11);
    
    // Default demo license: 7 days from now
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await pool.request()
      .input('id', mssql.NVarChar, userId)
      .input('username', mssql.NVarChar, username)
      .input('password', mssql.NVarChar, hashedPassword)
      .input('email', mssql.NVarChar, email || null)
      .input('expiresAt', mssql.DateTime, expiresAt)
      .query('INSERT INTO users (id, username, password, email, licenseExpiresAt, licenseType) VALUES (@id, @username, @password, @email, @expiresAt, \'demo\')');

    // Create default settings for user
    await pool.request()
      .input('userId', mssql.NVarChar, userId)
      .query(`
        INSERT INTO settings (userId, botToken, defaultChatId, birthdayTemplate, reminderTemplate, autoNotifyEnabled)
        VALUES (@userId, '', '', '🎂 *Bugün {name} için Doğum Günü!* 🎉', '🔔 *Doğum Günü Hatırlatması* ({days} gün kaldı!)', 1)
      `);

    const token = jwt.sign({ userId, username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, userId, username });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const pool = await getPool();
    
    const result = await pool.request()
      .input('username', mssql.NVarChar, username)
      .query('SELECT * FROM users WHERE username = @username');
    
    const user = result.recordset[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Geçersiz kullanıcı adı veya şifre.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'Hesabınız dondurulmuştur. Lütfen yönetici ile iletişime geçin.' });
    }

    const now = new Date();
    if (user.role !== 'admin' && user.licenseExpiresAt && new Date(user.licenseExpiresAt) < now) {
      return res.status(403).json({ error: 'Lisans süreniz dolmuştur. Lütfen yenilemek için iletişime geçin.' });
    }

    const token = jwt.sign({ userId: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, userId: user.id, username: user.username, role: user.role });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('id', mssql.NVarChar, req.userId)
      .query('SELECT id, username, email, role, licenseType, licenseExpiresAt, isActive FROM users WHERE id = @id');
    res.json(result.recordset[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- ADMIN ROUTES ---
const authenticateAdmin = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Yetkisiz erişim.' });

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err || user.role !== 'admin') return res.status(403).json({ error: 'Bu alan için yetkiniz yok.' });
    req.userId = user.userId;
    next();
  });
};

app.get('/api/admin/users', authenticateAdmin, async (req, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request().query('SELECT id, username, email, role, licenseType, licenseExpiresAt, isActive, createdAt FROM users WHERE role != \'admin\' ORDER BY createdAt DESC');
    res.json(result.recordset);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/users/:id/license', authenticateAdmin, async (req, res) => {
  try {
    const { licenseType, expiresAt, isActive } = req.body;
    const pool = await getPool();
    await pool.request()
      .input('id', mssql.NVarChar, req.params.id)
      .input('licenseType', mssql.NVarChar, licenseType)
      .input('expiresAt', mssql.DateTime, new Date(expiresAt))
      .input('isActive', mssql.Bit, isActive ? 1 : 0)
      .query('UPDATE users SET licenseType = @licenseType, licenseExpiresAt = @expiresAt, isActive = @isActive WHERE id = @id');
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/users/:id', authenticateAdmin, async (req, res) => {
  try {
    const pool = await getPool();
    const userIdToDelete = req.params.id;
    
    // Delete their birthdays and settings first
    await pool.request().input('uid', mssql.NVarChar, userIdToDelete).query('DELETE FROM birthdays WHERE userId = @uid');
    await pool.request().input('uid', mssql.NVarChar, userIdToDelete).query('DELETE FROM settings WHERE userId = @uid');
    await pool.request().input('uid', mssql.NVarChar, userIdToDelete).query('DELETE FROM users WHERE id = @uid');
    
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/users/:id/password', authenticateAdmin, async (req, res) => {
  try {
    const { password } = req.body;
    const userId = req.params.id;
    if (!password || password.length < 4) {
      return res.status(400).json({ error: 'Şifre en az 4 karakter olmalıdır.' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const pool = await getPool();
    await pool.request()
      .input('uid', mssql.NVarChar, userId)
      .input('pw', mssql.NVarChar, hashedPassword)
      .query('UPDATE users SET password = @pw WHERE id = @uid');
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- TENANT AWARE API ROUTES ---
app.get('/api/birthdays', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('userId', mssql.NVarChar, req.userId)
      .query('SELECT * FROM birthdays WHERE userId = @userId ORDER BY createdAt DESC');
    res.json(result.recordset);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/birthdays', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const person = req.body;
    const id = person.id || Math.random().toString(36).substring(2, 11);
    
    await pool.request()
      .input('id', mssql.NVarChar, id)
      .input('userId', mssql.NVarChar, req.userId)
      .input('name', mssql.NVarChar, person.name)
      .input('birthDate', mssql.NVarChar, person.birthDate)
      .input('telegramChatId', mssql.NVarChar, person.telegramChatId || null)
      .input('reminderDaysBefore', mssql.Int, person.reminderDaysBefore || 3)
      .input('notifyOnBirthday', mssql.Bit, person.notifyOnBirthday ? 1 : 0)
      .input('notes', mssql.NVarChar, person.notes || null)
      .input('category', mssql.NVarChar, person.category || 'Diğer')
      .query(`
        INSERT INTO birthdays (id, userId, name, birthDate, telegramChatId, reminderDaysBefore, notifyOnBirthday, notes, category)
        VALUES (@id, @userId, @name, @birthDate, @telegramChatId, @reminderDaysBefore, @notifyOnBirthday, @notes, @category)
      `);
    res.json({ success: true, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/birthdays/:id', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const person = req.body;
    await pool.request()
      .input('id', mssql.NVarChar, req.params.id)
      .input('userId', mssql.NVarChar, req.userId)
      .input('name', mssql.NVarChar, person.name)
      .input('birthDate', mssql.NVarChar, person.birthDate)
      .input('telegramChatId', mssql.NVarChar, person.telegramChatId || null)
      .input('reminderDaysBefore', mssql.Int, person.reminderDaysBefore || 3)
      .input('notifyOnBirthday', mssql.Bit, person.notifyOnBirthday ? 1 : 0)
      .input('notes', mssql.NVarChar, person.notes || null)
      .input('category', mssql.NVarChar, person.category || 'Diğer')
      .query(`
        UPDATE birthdays SET 
          name = @name, birthDate = @birthDate, telegramChatId = @telegramChatId, 
          reminderDaysBefore = @reminderDaysBefore, notifyOnBirthday = @notifyOnBirthday, 
          notes = @notes, category = @category 
        WHERE id = @id AND userId = @userId
      `);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/birthdays/:id', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    await pool.request()
      .input('id', mssql.NVarChar, req.params.id)
      .input('userId', mssql.NVarChar, req.userId)
      .query('DELETE FROM birthdays WHERE id = @id AND userId = @userId');
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/settings', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('userId', mssql.NVarChar, req.userId)
      .query('SELECT * FROM settings WHERE userId = @userId');
    res.json(result.recordset[0]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/settings', authenticateToken, async (req: any, res) => {
  try {
    const pool = await getPool();
    const s = req.body;
    
    console.log('[Settings] Saving for user:', req.userId);

    // Daha kararlı bir UPDATE/INSERT (UPSERT) yapısı
    await pool.request()
      .input('userId', mssql.NVarChar, req.userId)
      .input('botToken', mssql.NVarChar, s.botToken || '')
      .input('defaultChatId', mssql.NVarChar, s.defaultChatId || '')
      .input('birthdayTemplate', mssql.NVarChar(mssql.MAX), s.birthdayTemplate || '')
      .input('reminderTemplate', mssql.NVarChar(mssql.MAX), s.reminderTemplate || '')
      .input('autoNotifyEnabled', mssql.Bit, s.autoNotifyEnabled ? 1 : 0)
      .input('birthdayNotifyTime', mssql.NVarChar, s.birthdayNotifyTime || '00:00')
      .input('reminderNotifyTime', mssql.NVarChar, s.reminderNotifyTime || '09:00')
      .query(`
        IF EXISTS (SELECT 1 FROM settings WHERE userId = @userId)
        BEGIN
          UPDATE settings SET 
            botToken = @botToken, 
            defaultChatId = @defaultChatId, 
            birthdayTemplate = @birthdayTemplate, 
            reminderTemplate = @reminderTemplate, 
            autoNotifyEnabled = @autoNotifyEnabled, 
            birthdayNotifyTime = @birthdayNotifyTime,
            reminderNotifyTime = @reminderNotifyTime,
            updatedAt = GETDATE()
          WHERE userId = @userId
        END
        ELSE
        BEGIN
          INSERT INTO settings (userId, botToken, defaultChatId, birthdayTemplate, reminderTemplate, autoNotifyEnabled, birthdayNotifyTime, reminderNotifyTime, updatedAt)
          VALUES (@userId, @botToken, @defaultChatId, @birthdayTemplate, @reminderTemplate, @autoNotifyEnabled, @birthdayNotifyTime, @reminderNotifyTime, GETDATE())
        END
      `);
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Settings Save Error Detail]', err);
    res.status(500).json({ error: 'Ayarlar veritabanına kaydedilemedi: ' + (err.message || 'Bilinmeyen hata') });
  }
});

// Yardımcı Fonksiyon: Telegram Mesaj Gönder
async function sendTelegramAlert(botToken: string, chatId: string, text: string) {
  if (!botToken || !chatId) return { success: false, error: 'Token/ChatID missing' };
  try {
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    await axios.post(url, { chat_id: chatId, text, parse_mode: 'HTML' });
    return { success: true };
  } catch (error: any) {
    console.error('[Telegram] Failed:', error.message);
    return { success: false, error: error.message };
  }
}

// Yardımcı Fonksiyon: Burç Hesaplama
function getZodiacSign(dateStr: string) {
  const date = new Date(dateStr);
  const day = date.getDate();
  const month = date.getMonth() + 1;
  if ((month == 1 && day <= 20) || (month == 12 && day >= 22)) return "Oğlak";
  if ((month == 1 && day >= 21) || (month == 2 && day <= 18)) return "Kova";
  if ((month == 2 && day >= 19) || (month == 3 && day <= 20)) return "Balık";
  if ((month == 3 && day >= 21) || (month == 4 && day <= 19)) return "Koç";
  if ((month == 4 && day >= 20) || (month == 5 && day <= 20)) return "Boğa";
  if ((month == 5 && day >= 21) || (month == 6 && day <= 20)) return "İkizler";
  if ((month == 6 && day >= 21) || (month == 7 && day <= 22)) return "Yengeç";
  if ((month == 7 && day >= 23) || (month == 8 && day <= 22)) return "Aslan";
  if ((month == 8 && day >= 23) || (month == 9 && day <= 22)) return "Başak";
  if ((month == 9 && day >= 23) || (month == 10 && day <= 22)) return "Terazi";
  if ((month == 10 && day >= 23) || (month == 11 && day <= 21)) return "Akrep";
  if ((month == 11 && day >= 22) || (month == 12 && day <= 21)) return "Yay";
  return "Bilinmiyor";
}

// Yardımcı Fonksiyon: Şablonu Doldur
function fillTemplate(template: string, data: any) {
  if (!template) return '';
  return template
    .replace(/{isim}/g, data.name || '')
    .replace(/{tarih}/g, data.date || '')
    .replace(/{yas}/g, data.age || '0')
    .replace(/{kalan_gun}/g, data.daysLeft || '0')
    .replace(/{burc}/g, data.zodiac || '');
}

// CRON SYSTEM: Multi-tenant aware with Custom Templates and Times
async function processAllUsersAlerts() {
  // Istanbul saatine göre tarihi hesapla
  const istanbulNow = new Date(new Date().toLocaleString("en-US", {timeZone: "Europe/Istanbul"}));
  const currentTimeStr = istanbulNow.getHours().toString().padStart(2, '0') + ':' + istanbulNow.getMinutes().toString().padStart(2, '0');
  
  console.log(`[Cron] Heartbeat at ${istanbulNow.toLocaleString()} (${currentTimeStr})`);
  
  try {
    const pool = await getPool();
    const usersResult = await pool.request().query('SELECT id, role, licenseExpiresAt FROM users WHERE isActive = 1');
    
    const currentMonth = istanbulNow.getMonth();
    const currentDay = istanbulNow.getDate();
    const currentYear = istanbulNow.getFullYear();

    for (const user of usersResult.recordset) {
      try {
        // License Check
        if (user.role !== 'admin' && user.licenseExpiresAt && new Date(user.licenseExpiresAt) < istanbulNow) {
          continue;
        }

        const userId = user.id;
        const settingsResult = await pool.request()
          .input('userId', mssql.NVarChar, userId)
          .query('SELECT * FROM settings WHERE userId = @userId');
        
        const settings = settingsResult.recordset[0];
        if (!settings || !settings.autoNotifyEnabled || !settings.botToken) continue;

        const birthdayTime = settings.birthdayNotifyTime || '00:00';
        const reminderTime = settings.reminderNotifyTime || '09:00';

        const isBirthdayMinute = currentTimeStr === birthdayTime;
        const isReminderMinute = currentTimeStr === reminderTime;

        if (!isBirthdayMinute && !isReminderMinute) continue;

        const birthdaysResult = await pool.request()
          .input('userId', mssql.NVarChar, userId)
          .query('SELECT * FROM birthdays WHERE userId = @userId');
        
        for (const person of birthdaysResult.recordset) {
          try {
            const [yStr, mStr, dStr] = person.birthDate.split('-');
            const bYear = parseInt(yStr, 10);
            const bMonth = parseInt(mStr, 10) - 1;
            const bDay = parseInt(dStr, 10);
            const targetChatId = person.telegramChatId || settings.defaultChatId;
            const turningAge = currentYear - bYear;
            const zodiac = getZodiacSign(person.birthDate);

            const templateData = {
              name: person.name,
              date: person.birthDate,
              age: turningAge,
              zodiac: zodiac
            };

            // Birthday Alert
            if (isBirthdayMinute && bMonth === currentMonth && bDay === currentDay) {
              if (person.notifyOnBirthday && person.lastNotifiedYear !== currentYear) {
                const text = fillTemplate(settings.birthdayTemplate || '🎂 Bugün {isim} için doğum günü!', templateData);
                const result = await sendTelegramAlert(settings.botToken, targetChatId, text);
                if (result.success) {
                  await pool.request()
                    .input('id', mssql.NVarChar, person.id)
                    .input('year', mssql.Int, currentYear)
                    .query('UPDATE birthdays SET lastNotifiedYear = @year WHERE id = @id');
                  console.log(`[Cron] Birthday alert sent for ${person.name} (${userId})`);
                }
              }
            }

            // Reminder Alert
            if (isReminderMinute) {
              let nextBday = new Date(currentYear, bMonth, bDay);
              nextBday.setHours(0,0,0,0);
              const today = new Date(istanbulNow.getFullYear(), istanbulNow.getMonth(), istanbulNow.getDate());
              if (nextBday.getTime() < today.getTime()) nextBday = new Date(currentYear + 1, bMonth, bDay);
              const daysLeft = Math.round((nextBday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
              const reminderDays = person.reminderDaysBefore ?? 3;

              if (daysLeft > 0 && daysLeft <= reminderDays) {
                const text = fillTemplate(settings.reminderTemplate || '🔔 {isim} için {kalan_gun} gün kaldı!', { ...templateData, daysLeft });
                await sendTelegramAlert(settings.botToken, targetChatId, text);
                console.log(`[Cron] Reminder alert sent for ${person.name} (${userId}) - ${daysLeft} days left`);
              }
            }
          } catch (personErr) {
            console.error(`[Cron] Error processing person ${person.id}:`, personErr);
          }
        }
      } catch (userErr) {
        console.error(`[Cron] Error processing user ${user.id}:`, userErr);
      }
    }
  } catch (err) {
    console.error('[Cron] Multi-tenant error:', err);
  }
}

// Manual trigger for testing
app.post('/api/telegram/check-now', authenticateToken, async (req: any, res) => {
  try {
    await processAllUsersAlerts(); 
    res.json({ success: true, message: 'Bildirimler manuel olarak tetiklendi.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

cron.schedule('* * * * *', () => processAllUsersAlerts(), {
  timezone: "Europe/Istanbul"
});

app.post('/api/telegram/test', authenticateToken, async (req: any, res) => {
  const { botToken, chatId, text } = req.body;
  const result = await sendTelegramAlert(botToken, chatId, text);
  res.json(result);
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`Server running on port ${PORT}`));
}

start();
