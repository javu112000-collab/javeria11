const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const path = require("path");
const multer = require('multer');
const fs = require('fs');
const pdfParse = require('pdf-parse');
const bcrypt = require('bcryptjs');
require('dotenv').config();

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir)
  },
  filename: function (req, file, cb) {
    // Keep original filename extension
    const ext = path.extname(file.originalname);
    cb(null, file.originalname) // Use original filename to make it easier to track
  }
});

const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  },
  fileFilter: function (req, file, cb) {
    if (file.mimetype !== 'application/pdf') {
      return cb(new Error('Only PDF files are allowed!'), false);
    }
    cb(null, true);
  }
});

const app = express(); // <-- This must be first!

app.use(cors());

// Proxy endpoint for external images to avoid CORS issues
app.get('/api/proxy-image', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'URL parameter required' });
  try {
    const fetch = require('node-fetch');
    const response = await fetch(url);
    const buffer = await response.buffer();
    res.set('Content-Type', response.headers.get('content-type'));
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch image' });
  }
});
// Serve uploaded files statically
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// Increase JSON body parser limit to allow larger bulk uploads from client (e.g., Excel imports)
app.use(express.json({ limit: '10mb' }));
// Debug: log content-type for incoming requests
app.use((req, res, next) => {
  try { console.log('REQ', req.method, req.url, 'Content-Type:', req.headers['content-type']); } catch(e) {}
  next();
});

// Temporary debug handler: quick responder for bulk-update to verify reachability
app.put('/api/leads/bulk-update', (req, res, next) => {
  try {
    console.log('DEBUG: temporary /api/leads/bulk-update hit - body keys:', req && req.body ? Object.keys(req.body) : 'no-body');
    // Don't short-circuit existing implementation; continue to next handler if present
    return next();
  } catch (e) {
    console.error('DEBUG bulk-update middleware error', e && e.message ? e.message : e);
    return next();
  }
});
// Temporary debug route to list whether auth routes are registered
app.get('/__routes', (req, res) => {
  try {
    if (app._router && Array.isArray(app._router.stack)) {
      const paths = app._router.stack.filter(Boolean).map(m => (m.route && m.route.path) ? m.route.path : null).filter(Boolean);
      return res.json({ ok: true, routes: paths });
    }
    return res.json({ ok: false, message: 'Router stack not available' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e) });
  }
});

// PostgreSQL pool setup (consolidated single pool)
const db = new Pool({
  connectionString: process.env.DATABASE_URL, // prefer DATABASE_URL if set
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '1919',
  database: process.env.DB_NAME || 'crm',
  port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});
 

// Admin: list pending users
app.get('/api/pending-users', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM pending_users ORDER BY requested_at DESC');
    res.json(result.rows);
  } catch (err) {
    console.error('Failed to fetch pending users:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// Admin: approve user
app.post('/api/approve-user', async (req, res) => {
  console.log('Approve user request:', req.body);
  const { id } = req.body;
  
  if (!id) {
    return res.status(400).json({ ok: false, error: 'Missing id in request body' });
  }
  
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    
    // Get pending user
    const result = await client.query('SELECT * FROM pending_users WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: 'Pending user not found' });
    }
    
    const user = result.rows[0];
    console.log('Approving pending user:', { id: user.id, email: user.email, name: user.name });
    
    // Check if email already exists in users table
    const existingUser = await client.query('SELECT id FROM users WHERE email = $1', [user.email]);
    if (existingUser.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ ok: false, error: 'User with this email already exists' });
    }
    
    // Add to users table with role (password is already hashed)
    const insertResult = await client.query(
      'INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, email', 
      [user.name, user.email, user.password, 'user']
    );
    console.log('Inserted into users table:', insertResult.rows[0]);
    
    // Remove from pending_users
    await client.query('DELETE FROM pending_users WHERE id = $1', [id]);
    
    await client.query('COMMIT');
    res.json({ ok: true, message: 'User approved and activated. They can now login with their credentials.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Approve user error:', err);
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    client.release();
  }
});

// Admin: reject user
app.post('/api/reject-user', async (req, res) => {
  console.log('Reject user request:', req.body);
  const { id } = req.body;
  
  if (!id) {
    return res.status(400).json({ ok: false, error: 'Missing id in request body' });
  }
  
  try {
    const result = await db.query('DELETE FROM pending_users WHERE id = $1', [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ ok: false, error: 'Pending user not found' });
    }
    res.json({ ok: true, message: 'Signup request rejected.' });
  } catch (err) {
    console.error('Reject user error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Public: signup - create pending user (hashed password stored)
const handleSignup = async (req, res) => {
  try {
    const { name, username, email, password } = req.body || {};
    const finalName = name || username;
    if (!finalName || !email || !password) return res.status(400).json({ ok: false, error: 'name/username, email and password are required' });

    if (!global.dbConnected) {
      return res.status(503).json({ ok: false, error: 'Database unavailable. Please check connection.' });
    }

    // Ensure email is not already in users or pending_users
    const existing = await safeQuery('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) return res.status(400).json({ ok: false, error: 'Email already registered' });
    const pendingExisting = await safeQuery('SELECT id FROM pending_users WHERE email = $1', [email]);
    if (pendingExisting.rows.length > 0) return res.status(400).json({ ok: false, error: 'Signup request already pending' });

    const hashed = await bcrypt.hash(password, 10);
    await safeQuery('INSERT INTO pending_users (name, email, password) VALUES ($1, $2, $3)', [finalName, email, hashed]);

    // create a notification for admins
    await safeQuery('INSERT INTO notifications (type, title, message, timestamp, read) VALUES ($1, $2, $3, $4, $5)', [
      'admin',
      'New signup request',
      `New user signup request: ${finalName} <${email}>`,
      new Date().toISOString(),
      false
    ]).catch(() => {});

    res.status(201).json({ ok: true, message: 'Signup request submitted for admin approval.' });
  } catch (err) {
    console.error('Signup failed:', err.message);
    res.status(500).json({ ok: false, error: 'Signup failed', details: err.message });
  }
};
app.post('/api/signup', handleSignup);

// Public: login - authenticate only against approved users table
const handleLogin = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ ok: false, error: 'email and password are required' });

    console.log('Login attempt for email:', email);
    
    // Always try database first, fallback to demo only if DB completely fails
    try {
      const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
      if (result.rows.length === 0) {
        return res.status(401).json({ ok: false, error: 'Invalid credentials' });
      }
      
      const user = result.rows[0];
      console.log('Found user in database:', { id: user.id, email: user.email, name: user.name, role: user.role });
      
      const match = await bcrypt.compare(password, user.password);
      if (!match) {
        console.log('Password mismatch for user:', email);
        return res.status(401).json({ ok: false, error: 'Invalid credentials' });
      }

      console.log('Login successful for:', email);
      return res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, role: user.role, profileImage: user.profile_image } });
    } catch (dbErr) {
      console.error('Database login failed, trying demo fallback:', dbErr.message);
      
      // Demo fallback only if database is completely unavailable
      if (email === 'admin@example.com' && password === 'admin123') {
        return res.json({ ok: true, user: { id: 1, name: 'Admin', email: 'admin@example.com', role: 'admin', profileImage: null } });
      }
      if (email === 'user@example.com' && password === 'password123') {
        return res.json({ ok: true, user: { id: 2, name: 'User', email: 'user@example.com', role: 'user', profileImage: null } });
      }
      
      return res.status(503).json({ 
        ok: false, 
        error: 'Database unavailable. Please use demo credentials: admin@example.com/admin123 or user@example.com/password123',
        details: dbErr.message
      });
    }
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ ok: false, error: 'Login failed', details: err.message });
  }
};
app.post('/api/login', handleLogin);
// Aliases for clients using /api/auth/* (registered before server starts)
app.post('/api/auth/register', (req, res) => handleSignup(req, res));
app.post('/api/auth/login', (req, res) => handleLogin(req, res));

// TEST ENDPOINT FOR EXPRESS ROUTE DEBUGGING
app.get('/api/test', (req, res) => {
  res.json({ ok: true, message: 'Express route is working.' });
});

// Test endpoint to add sample pending users
app.post('/api/test/add-pending-users', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');
    const users = [
      { name: 'John Doe', email: 'john.doe@example.com', password: 'password123' },
      { name: 'Jane Smith', email: 'jane.smith@example.com', password: 'password123' },
      { name: 'Mike Johnson', email: 'mike.johnson@example.com', password: 'password123' }
    ];
    
    for (const user of users) {
      const hashed = await bcrypt.hash(user.password, 10);
      await db.query(
        'INSERT INTO pending_users (name, email, password) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING',
        [user.name, user.email, hashed]
      );
    }
    
    res.json({ ok: true, message: 'Test pending users added' });
  } catch (err) {
    console.error('Failed to add test users:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Debug endpoint to check users table
app.get('/api/test/check-users', async (req, res) => {
  try {
    const users = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id');
    const pending = await db.query('SELECT id, name, email, requested_at FROM pending_users ORDER BY id');
    
    res.json({ 
      ok: true, 
      users: users.rows, 
      pending: pending.rows,
      dbConnected: global.dbConnected
    });
  } catch (err) {
    console.error('Failed to check users:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Dev-only debug endpoints to inspect users and pending users
app.get('/__debug/users', async (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ ok: false, error: 'Not available' });
  try {
    const r = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id DESC LIMIT 200');
    res.json({ ok: true, users: r.rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.get('/__debug/pending', async (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ ok: false, error: 'Not available' });
  try {
    const r = await db.query('SELECT id, name, email, requested_at FROM pending_users ORDER BY requested_at DESC LIMIT 200');
    res.json({ ok: true, pending: r.rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

// API-prefixed debug routes (not caught by client-side fallback)
app.get('/api/__debug/users', async (req, res) => {
  console.log('Debug API request: /api/__debug/users');
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ ok: false, error: 'Not available' });
  try {
    const r = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id DESC LIMIT 200');
    res.json({ ok: true, users: r.rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

app.get('/api/__debug/pending', async (req, res) => {
  console.log('Debug API request: /api/__debug/pending');
  if (process.env.NODE_ENV === 'production') return res.status(404).json({ ok: false, error: 'Not available' });
  try {
    const r = await db.query('SELECT id, name, email, requested_at FROM pending_users ORDER BY requested_at DESC LIMIT 200');
    res.json({ ok: true, pending: r.rows });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e) });
  }
});

// Users endpoint (sample data)
app.get("/api/users", async (req, res) => {
  try {
    const { rows } = await db.query('SELECT id, name, email, role, created_at FROM users ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    console.error('Failed to fetch users:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error fetching users' });
  }
});
// Dashboard analytics endpoints for charts
app.get("/api/analytics/sales", async (req, res) => {
  res.json({
    labels: ["Q1", "Q2", "Q3", "Q4"],
    datasets: [
      {
        label: "Sales Trend",
        data: [300000, 400000, 250000, 350000],
        borderColor: "#a78bfa",
        backgroundColor: "rgba(167,139,250,0.2)",
        tension: 0.4,
        pointRadius: 6,
        pointHoverRadius: 10,
      },
    ],
  });
});

// Dashboard events analytics endpoint (dummy data for chart)
app.get("/api/analytics/events", async (req, res) => {
  res.json({
    labels: ["Email", "Webinar", "Ad", "Referral", "Direct"],
    datasets: [
      {
        label: "Leads by Source",
        data: [120, 90, 60, 40, 30],
        borderColor: "#6A5ACD",
        backgroundColor: "rgba(106,90,205,0.2)",
        tension: 0.4,
        pointRadius: 6,
        pointHoverRadius: 10,
      },
    ],
  });
});
// Dashboard KPI endpoint
app.get("/api/dashboard/kpi", async (req, res) => {
  // Replace with real DB queries as needed
  res.json({
    revenue: 1200000,
    leads: 1542,
    conversion: 38,
    companies: 23,
    outstandingPayments: 1200,
    summaryReport: "Your CRM is performing above industry average. Conversion rates are up 8% this quarter. Keep up the great work!"
  });
});

// Dashboard Metrics endpoint
app.get("/api/dashboard/metrics", async (req, res) => {
  // Replace with real DB queries as needed
  res.json({
    esg: 92,
    tasks: 8,
    compliance: 87,
    tickets: 3
  });
});

// Database connection wrapper
const safeQuery = async (query, params = []) => {
  try {
    return await db.query(query, params);
  } catch (err) {
    console.error('Database query failed:', err.message);
    throw new Error('Database unavailable');
  }
};

// Database connection test
(async function testDbConnection() {
  try {
    await db.query('SELECT 1');
    console.log('✅ PostgreSQL connected successfully');
    global.dbConnected = true;
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err && err.message ? err.message : err);
    console.error('Server will continue with limited functionality');
    console.error('To fix: Update .env with correct DB credentials');
    global.dbConnected = false;
  }
})();

// Development helper: ensure minimal tables exist to avoid immediate 500s when DB schema is missing.
(async function ensureTables() {
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS activities (
      id SERIAL PRIMARY KEY,
      type TEXT,
      title TEXT NOT NULL,
      notes TEXT NOT NULL,
      outcome TEXT,
      timestamp TIMESTAMP
    )`);
    console.log('Ensured activities table exists');
    // Ensure reminders table for the reminders endpoints
    await db.query(`CREATE TABLE IF NOT EXISTS reminders (
      id SERIAL PRIMARY KEY,
      task TEXT NOT NULL,
      due TEXT,
      done BOOLEAN DEFAULT false
    )`);
    console.log('Ensured reminders table exists');
    // Ensure notifications table used when creating reminders
    await db.query(`CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      type TEXT,
      title TEXT,
      message TEXT,
      timestamp TIMESTAMP,
      read BOOLEAN DEFAULT false
    )`);
    console.log('Ensured notifications table exists');
    // Ensure reports table exists (used by /api/upload)
    await db.query(`CREATE TABLE IF NOT EXISTS reports (
      id SERIAL PRIMARY KEY,
      filename TEXT,
      originalname TEXT,
      company TEXT,
      year INTEGER,
      metrics TEXT,
      summary TEXT,
      esg_score NUMERIC,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured reports table exists');

    // Ensure users table exists (approved users)
    await db.query(`CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT,
      email TEXT UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      role TEXT DEFAULT 'user',
      profile_image TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured users table exists');
    
    // Add profile_image column if it doesn't exist
    await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image TEXT`);
    console.log('Ensured profile_image column exists');

    // Ensure a default admin account exists for development
    try {
      const adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
      const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
      const a = await db.query('SELECT id FROM users WHERE email = $1', [adminEmail]);
      if (a.rows.length === 0) {
        const hashedAdmin = await bcrypt.hash(adminPassword, 10);
        await db.query('INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4)', ['Administrator', adminEmail, hashedAdmin, 'admin']);
        console.log('Inserted default admin user:', adminEmail);
      } else {
        console.log('Admin user exists:', adminEmail);
      }
    } catch (e) {
      console.error('Failed to ensure default admin user:', e && e.message ? e.message : e);
    }

    // Ensure pending_users table exists (signup requests awaiting admin approval)
    await db.query(`CREATE TABLE IF NOT EXISTS pending_users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured pending_users table exists');

    // Ensure leads table exists (used by LeadPipeline upload & API)
    await db.query(`CREATE TABLE IF NOT EXISTS leads (
      id SERIAL PRIMARY KEY,
      name TEXT,
      company TEXT,
      status TEXT,
      owner TEXT,
      contact TEXT,
      value NUMERIC,
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured leads table exists');

    // Ensure analytics table exists
    await db.query(`CREATE TABLE IF NOT EXISTS analytics (
      id SERIAL PRIMARY KEY,
      metric VARCHAR(100),
      value NUMERIC,
      period VARCHAR(32),
      data JSONB,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured analytics table exists');

    // Ensure companies table exists
    await db.query(`CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      industry TEXT,
      contact TEXT,
      esg_score NUMERIC,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured companies table exists');

    // Ensure contacts table exists
    await db.query(`CREATE TABLE IF NOT EXISTS contacts (
      id SERIAL PRIMARY KEY,
      name TEXT,
      email TEXT,
      phone TEXT,
      company TEXT,
      role TEXT,
      designation TEXT,
      linkedin TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured contacts table exists');

    // Reconcile legacy schema differences: some environments created `leads` from
    // the older SQL which had `stage` instead of `status` and may be missing
    // the newer columns (company/owner/etc). Detect and fix those quietly.
    try {
      // If `stage` exists but `status` does not, rename it to `status`.
      const stageRes = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='leads' AND column_name='stage'");
      const statusRes = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='leads' AND column_name='status'");
      if (stageRes.rowCount > 0 && statusRes.rowCount === 0) {
        await db.query('ALTER TABLE leads RENAME COLUMN stage TO status');
        console.log("Renamed column 'stage' -> 'status' on leads table");
      }

      // Helper to add a column if it does not exist yet.
      const ensureColumn = async (colName, colTypeWithOpts) => {
        const colCheck = await db.query("SELECT 1 FROM information_schema.columns WHERE table_name='leads' AND column_name=$1", [colName]);
        if (colCheck.rowCount === 0) {
          await db.query(`ALTER TABLE leads ADD COLUMN ${colName} ${colTypeWithOpts}`);
          console.log(`Added column '${colName}' to leads table`);
        }
      };

      await ensureColumn('company', 'TEXT');
      await ensureColumn('owner', 'TEXT');
      await ensureColumn('contact', 'TEXT');
      await ensureColumn('value', 'NUMERIC');
      await ensureColumn('notes', 'TEXT');
    } catch (schemaErr) {
      console.error('Failed to reconcile leads schema:', schemaErr && schemaErr.message ? schemaErr.message : schemaErr);
    }

    // Ensure compliances table exists (used by /api/compliances)
    await db.query(`CREATE TABLE IF NOT EXISTS compliances (
      id SERIAL PRIMARY KEY,
      name TEXT,
      status TEXT,
      due_date DATE,
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    console.log('Ensured compliances table exists');
    // Ensure attachments column exists so we can persist uploaded filenames
    await db.query(`ALTER TABLE compliances ADD COLUMN IF NOT EXISTS attachments TEXT[]`);
    console.log('Ensured compliances attachments column exists');
  } catch (err) {
    console.error('Failed to ensure activities table exists:', err.message || err);
  }
})();

// --- Companies Endpoints ---
app.get("/api/companies", async (_, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM companies");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.post("/api/companies", async (req, res) => {
  const { name, industry, contact, esg_score } = req.body;
  try {
    const { rows } = await db.query(
      "INSERT INTO companies (name, industry, contact, esg_score) VALUES ($1, $2, $3, $4) RETURNING *",
      [name, industry, contact, esg_score]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.get("/api/companies/:id", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM companies WHERE id = $1", [req.params.id]);
    if (rows.length > 0) {
      res.json(rows[0]);
    } else {
      res.status(404).json({ error: "Company not found" });
    }
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.put("/api/companies/:id", async (req, res) => {
  const { name, industry, contact, esg_score } = req.body;
  try {
    const { rows } = await db.query(
      "UPDATE companies SET name = $1, industry = $2, contact = $3, esg_score = $4 WHERE id = $5 RETURNING *",
      [name, industry, contact, esg_score, req.params.id]
    );
    if (rows.length > 0) {
      res.json(rows[0]);
    } else {
      res.status(404).json({ error: "Company not found" });
    }
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.delete("/api/companies/:id", async (req, res) => {
  try {
    const { rowCount } = await db.query("DELETE FROM companies WHERE id = $1", [req.params.id]);
    if (rowCount > 0) {
      res.json({ message: "Company deleted" });
    } else {
     
      res.status(404).json({ error: "Company not found" });
    }
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// --- Activities Endpoints ---
app.get("/api/activities", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM activities ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    console.error('Activities fetch error:', err);
    res.json([
      { type: "Meeting", title: "Kickoff with ABC Corp", timestamp: "2025-07-24 10:00" },
      { type: "Call", title: "Call with XYZ Pvt Ltd", timestamp: "2025-07-25 14:30" }
    ]);
  }
});
app.post("/api/activities", async (req, res) => {
  const { type, title, notes, outcome } = req.body || {};
  // Basic validation
  if (!title || !notes) {
    return res.status(400).json({ error: 'Missing required fields: title and notes are required' });
  }
  const timestamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  try {
    const { rows } = await db.query(
      "INSERT INTO activities (type, title, notes, outcome, timestamp) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [type || 'Meeting', title, notes, outcome || null, timestamp]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('DB error inserting activity:', err && err.message ? err.message : err);
    // If it's a relation/table missing error, provide actionable hint
    if (err && err.code === '42P01') { // undefined_table in Postgres
      return res.status(500).json({ error: 'Database table missing (activities). Run migrations or allow the app to create tables.' });
    }
    res.status(500).json({ error: 'Database error', details: err && err.message ? err.message : String(err) });
  }
});
app.delete("/api/activities/:id", async (req, res) => {
  try {
    await db.query("DELETE FROM activities WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// --- Reminders Endpoints ---
app.get("/api/reminders", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM reminders ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    console.error('Reminders fetch error:', err);
    res.json([
      { task: "Call Client", due: "Tomorrow" },
      { task: "Send ESG Update", due: "2 days" }
    ]);
  }
});
app.post("/api/reminders", async (req, res) => {
  const { task, due } = req.body;
  try {
    // Create reminder
    const { rows } = await db.query(
      "INSERT INTO reminders (task, due, done) VALUES ($1, $2, $3) RETURNING *",
      [task, due, false]
    );
    const reminder = rows[0];

    // Also create notification for the new reminder, including details
    await db.query(
      "INSERT INTO notifications (type, title, message, timestamp, read) VALUES ($1, $2, $3, $4, $5)",
      [
        "reminder",
        `Scheduled: ${task}`,
        `Task: ${task}\nDue: ${due}`,
        new Date().toISOString(),
        false
      ]
    );

    res.status(201).json(reminder);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.patch("/api/reminders/:id", async (req, res) => {
  const { done } = req.body;
  try {
    const { rows } = await db.query(
      "UPDATE reminders SET done = $1 WHERE id = $2 RETURNING *",
      [done, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.delete("/api/reminders/:id", async (req, res) => {
  try {
    await db.query("DELETE FROM reminders WHERE id = $1", [req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// --- Analytics Endpoints ---
app.get("/api/analytics", async (req, res) => {
  try {
    // Fetch reports and convert to analytics format like frontend does
    const reportsRes = await db.query("SELECT * FROM reports ORDER BY id DESC");
    const reports = reportsRes.rows || [];

    if (reports.length === 0) {
      // Return empty structure if no reports
      return res.json({
        performance: [],
        risk: [],
        trend: [],
        kpi: {
          totalCompanies: 0,
          avgEsg: 0,
          highRisk: 0,
          reportsThisMonth: 0,
          yoyChange: 0,
          momChange: 0,
        },
        companies: []
      });
    }

    // Convert reports to analytics format
    const performance = reports.map(r => {
      const name = r.company || r.originalname || 'Unknown';
      const score = r.esg_score || 75;
      const category = r.metrics ? r.metrics.split(',')[0].trim() : 'General';
      const risk = score < 70 ? 'High' : score < 85 ? 'Medium' : 'Low';
      return { name, score, category, risk, region: 'Unknown' };
    });

    const riskCounts = performance.reduce((acc, p) => {
      acc[p.risk] = (acc[p.risk] || 0) + 1;
      return acc;
    }, {});

    const risk = Object.entries(riskCounts).map(([name, value]) => ({ name, value }));

    const kpi = {
      totalCompanies: performance.length,
      avgEsg: Math.round(performance.reduce((s, p) => s + p.score, 0) / (performance.length || 1)),
      highRisk: riskCounts.High || 0,
      reportsThisMonth: reports.filter(r => {
        const date = new Date(r.created_at || Date.now());
        const now = new Date();
        return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
      }).length,
      yoyChange: 5,
      momChange: 2
    };

    const companies = Array.from(new Set(performance.map(p => p.name))).map(name => ({ id: name, name }));

    res.json({ performance, risk, trend: [], kpi, companies });
  } catch (err) {
    console.error('Analytics endpoint failed:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// --- Events/Compliances Endpoints ---
app.get("/api/events/compliances", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM compliances ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// --- Compliances Endpoints ---
app.get("/api/compliances", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM compliances ORDER BY id DESC");
    // For rows without attachments, try to find a filename in reports by matching name->originalname
    for (const r of rows) {
      if ((!r.attachments || r.attachments.length === 0) && r.name) {
        try {
          const rep = await db.query('SELECT filename FROM reports WHERE originalname = $1 ORDER BY id DESC LIMIT 1', [r.name]);
          if (rep.rows.length > 0 && rep.rows[0].filename) {
            r.attachments = [rep.rows[0].filename];
          }
        } catch (e) {
          console.warn('Failed to lookup report for compliance list:', e && e.message ? e.message : e);
        }
      }
    }
    res.json(rows);
  } catch (err) {
    // Log full error (message + stack when available) to help diagnose 500s
    console.error('Failed to fetch compliances:', err && (err.stack || err.message) ? (err.stack || err.message) : err);
    // Return helpful debug info in non-production dev mode
    const payload = { error: 'Database error fetching compliances' };
    if (process.env.NODE_ENV !== 'production') payload.details = err && err.message ? err.message : String(err);
    res.status(500).json(payload);
  }
});
app.post("/api/compliances", async (req, res) => {
  const { name, status, due_date, notes, attachments } = req.body;
  try {
    const { rows } = await db.query(
      "INSERT INTO compliances (name, status, due_date, notes, attachments) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [name, status, due_date, notes, attachments || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('Failed to insert compliance:', err && err.message ? err.message : err);
    // If table missing, give actionable message
    if (err && err.code === '42P01') return res.status(500).json({ error: 'Database table missing (compliances). Run migrations or allow the server to create tables.' });
    res.status(500).json({ error: 'Database error', details: err && err.message ? err.message : String(err) });
  }
});

// --- Contacts Endpoints ---
app.get("/api/contacts", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM contacts ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.post("/api/contacts", async (req, res) => {
  const { name, email, phone, company, role, designation, linkedin } = req.body;
  try {
    // Check if company exists
    const companyCheck = await db.query("SELECT * FROM companies WHERE name = $1", [company]);
    if (company && companyCheck.rows.length === 0) {
      // Create company with minimal info
      await db.query(
        "INSERT INTO companies (name, industry, contact, esg_score) VALUES ($1, $2, $3, $4)",
        [company, '', name, null]
      );
    }
    const { rows } = await db.query(
      "INSERT INTO contacts (name, email, phone, company, role, designation, linkedin) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *",
      [name, email, phone, company, role, designation, linkedin]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.put("/api/contacts/:id", async (req, res) => {
  const { name, email, phone, company, role, designation, linkedin } = req.body;
  try {
    const { rows } = await db.query(
      "UPDATE contacts SET name=$1, email=$2, phone=$3, company=$4, role=$5, designation=$6, linkedin=$7 WHERE id=$8 RETURNING *",
      [name, email, phone, company, role, designation, linkedin, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});
app.delete("/api/contacts/:id", async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    
    // Get the contact's company before deleting
    const contactResult = await client.query("SELECT company FROM contacts WHERE id = $1", [req.params.id]);
    
    if (contactResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: "Contact not found" });
    }
    
    const company = contactResult.rows[0].company;
    console.log('🗑️ Deleting contact with company:', company);
    
    // Delete the contact
    const deleteResult = await client.query("DELETE FROM contacts WHERE id = $1", [req.params.id]);
    console.log('Contact deleted, rows affected:', deleteResult.rowCount);
    
    // If contact had a company, check if it was the last contact for that company
    if (company && company.trim() !== '') {
      const remainingContacts = await client.query("SELECT COUNT(*) as count FROM contacts WHERE company = $1", [company]);
      const remainingCount = parseInt(remainingContacts.rows[0].count);
      console.log('Remaining contacts for company', company + ':', remainingCount);
      
      if (remainingCount === 0) {
        // Delete the company if no contacts remain
        console.log('No contacts remaining for company:', company, '- proceeding to delete company');
        const companyDeleteResult = await client.query("DELETE FROM companies WHERE name = $1", [company]);
        console.log('Company auto-deletion result - rows affected:', companyDeleteResult.rowCount);
        if (companyDeleteResult.rowCount > 0) {
          console.log('✅ Successfully auto-deleted company:', company);
        } else {
          console.log('⚠️ No company found to delete with name:', company);
        }
      } else {
        console.log('Company', company, 'still has', remainingCount, 'contacts - not deleting');
      }
    } else {
      console.log('Contact had no company or empty company name - skipping company deletion check');
    }
    
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Contact deletion error:', err);
    res.status(500).json({ error: "Database error" });
  } finally {
    client.release();
  }
});

// --- Leads Endpoints ---
app.get("/api/leads", async (req, res) => {
  try {
    const { role, userId } = req.query;
    
    if (role === 'admin') {
      const { rows } = await db.query("SELECT * FROM leads ORDER BY id DESC");
      return res.json(rows);
    }
    
    if (userId) {
      const { rows } = await db.query("SELECT * FROM leads WHERE owner = $1 ORDER BY id DESC", [userId]);
      return res.json(rows);
    }
    
    res.json([]);
  } catch (err) {
    console.error('Failed to fetch leads:', err && err.stack ? err.stack : err);
    res.status(500).json({ error: "Database error", details: err && err.message ? err.message : String(err) });
  }
});
app.post("/api/leads", async (req, res) => {
  try {
    // Support bulk upload: { leads: [...] } or single-lead fields
    if (Array.isArray(req.body.leads)) {
      const leads = req.body.leads;
      // Insert leads one-by-one in a transaction for simplicity
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const inserted = [];
        for (const l of leads) {
          const name = l.name || l.Name || l.name || null;
          const company = l.company || l.Company || null;
          const status = l.status || 'lead';
          const owner = l.owner || null;
          const contact = l.contact || null;
          const value = l.value || null;
          const notes = l.notes || l.Notes || null;
          const { rows } = await client.query(
            'INSERT INTO leads (name, company, status, owner, contact, value, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
            [name, company, status, owner, contact, value, notes]
          );
          inserted.push(rows[0]);
        }
        await client.query('COMMIT');
        res.status(201).json({ leads: inserted });
      } catch (txErr) {
        await client.query('ROLLBACK');
        console.error('Failed to insert leads transaction:', txErr && txErr.message ? txErr.message : txErr);
        res.status(500).json({ error: 'Failed to insert leads', details: txErr && txErr.message ? txErr.message : String(txErr) });
      } finally {
        client.release();
      }
    } else {
      const { name, stage, value, contact, notes } = req.body;
      const { rows } = await db.query(
        'INSERT INTO leads (name, status, value, contact, notes) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [name, stage || 'lead', value, contact, notes]
      );
      res.status(201).json(rows[0]);
    }
  } catch (err) {
    console.error('Leads endpoint failed:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error', details: err && err.message ? err.message : String(err) });
  }
});

// Bulk update/insert leads
app.put("/api/leads/bulk-update", async (req, res) => {
  try {
    console.log('Bulk update request body:', req.body);
    const payload = req.body && (Array.isArray(req.body) ? req.body : req.body.leads ? req.body.leads : null);
    if (!payload || !Array.isArray(payload) || payload.length === 0) {
      return res.status(400).json({ error: 'Missing leads array in request body' });
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const results = [];
      for (const item of payload) {
        // Skip items with temporary upload IDs
        const hasValidId = item.id && !String(item.id).startsWith('upload_') && !String(item.id).startsWith('tmp_');
        const id = hasValidId ? Number(item.id) : null;
        
        const name = item.name || item.Name || null;
        const company = item.company || item.Company || null;
        const status = item.status || item.stage || 'lead';
        const owner = item.owner || null;
        const contact = item.contact || item.email || null;
        const value = item.value || item.deal_value || null;
        const notes = item.notes || item.Notes || null;

        if (id && hasValidId) {
          // update existing lead
          const { rows } = await client.query(
            'UPDATE leads SET name=$1, company=$2, status=$3, owner=$4, contact=$5, value=$6, notes=$7 WHERE id=$8 RETURNING *',
            [name, company, status, owner, contact, value, notes, id]
          );
          if (rows && rows[0]) results.push(rows[0]);
        } else {
          // insert new lead (ignore temporary IDs)
          const { rows } = await client.query(
            'INSERT INTO leads (name, company, status, owner, contact, value, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
            [name, company, status, owner, contact, value, notes]
          );
          if (rows && rows[0]) results.push(rows[0]);
        }
      }
      await client.query('COMMIT');
      console.log(`Bulk update completed: ${results.length} leads processed`);
      res.json({ leads: results, message: `${results.length} leads processed successfully` });
    } catch (txErr) {
      await client.query('ROLLBACK');
      console.error('bulk-update transaction failed:', txErr && txErr.message ? txErr.message : txErr);
      res.status(500).json({ error: 'Bulk update failed', details: txErr && txErr.message ? txErr.message : String(txErr) });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('bulk-update handler error:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Server error', details: err && err.message ? err.message : String(err) });
  }
});

// --- Notifications Endpoints ---
app.get("/api/notifications", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM notifications ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    console.error('Notifications fetch error:', err);
    res.json([
      { type: "Alert", title: "New compliance deadline", timestamp: "2025-07-28 09:00" },
      { type: "Reminder", title: "Submit Q2 ESG report", timestamp: "2025-07-27 16:30" }
    ]);
  }
});

// Get notifications count
app.get("/api/notifications/count", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT COUNT(*) as count FROM notifications WHERE read = false");
    res.json({ count: parseInt(rows[0].count) });
  } catch (err) {
    console.error('Notifications count error:', err);
    res.json({ count: 0 });
  }
});
app.post("/api/notifications", async (req, res) => {
  const { type, title, message, timestamp, read } = req.body;
  try {
    const { rows } = await db.query(
      "INSERT INTO notifications (type, title, message, timestamp, read) VALUES ($1, $2, $3, $4, $5) RETURNING *",
      [type, title, message, timestamp, read || false]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// Mark notification as read
app.put("/api/notifications/:id", async (req, res) => {
  const { read } = req.body;
  try {
    const { rows } = await db.query(
      "UPDATE notifications SET read = $1 WHERE id = $2 RETURNING *",
      [read, req.params.id]
    );
    if (rows.length > 0) {
      res.json(rows[0]);
    } else {
      res.status(404).json({ error: "Notification not found" });
    }
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// Delete notification
app.delete("/api/notifications/:id", async (req, res) => {
  try {
    const { rowCount } = await db.query("DELETE FROM notifications WHERE id = $1", [req.params.id]);
    if (rowCount > 0) {
      res.json({ message: "Notification deleted" });
    } else {
      res.status(404).json({ error: "Notification not found" });
    }
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// --- Reports Endpoints ---
app.get("/api/reports", async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM reports ORDER BY id DESC");
    res.json(rows);
  } catch (err) {
    res.json([
      { name: "Q2 ESG Report", url: "/files/q2-esg.pdf" },
      { name: "Annual Compliance", url: "/files/annual-compliance.pdf" }
    ]);
  }
});
app.post("/api/reports", async (req, res) => {
  const { name, url } = req.body;
  try {
    const { rows } = await db.query(
      "INSERT INTO reports (name, url) VALUES ($1, $2) RETURNING *",
      [name, url]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// PDF parsing
// Parse-related helpers (fs is declared at top of file)
// Parse = require('pdf-parse');
app.post('/api/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, message: 'No file uploaded' });
  // Only attempt PDF parsing for files that look like PDFs. For other file types,
  // skip parsing to avoid pdf-parse throwing and returning 500.
  const isPdf = (req.file.mimetype && req.file.mimetype === 'application/pdf') || (req.file.originalname && req.file.originalname.toLowerCase().endsWith('.pdf'));
  let company = null, year = null, metrics = null, summary = null, esg_score = null;
  try {
    if (isPdf) {
      try {
        const dataBuffer = fs.readFileSync(req.file.path);
        const pdfData = await pdfParse(dataBuffer);
        const text = pdfData.text || '';

        // ESG Score: match 'ESG Score', 'ESG rating', 'ESG:', etc. (number or decimal)
        const scoreMatch = text.match(/ESG\s*(Score|Rating)?\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
        if (scoreMatch) esg_score = parseFloat(scoreMatch[2]);

        // Company: match 'Company', 'Organization', 'Firm', etc.
        const companyMatch = text.match(/(Company|Organization|Firm|Entity)\s*[:\-]?\s*([A-Za-z0-9 &.,'-]+)/i);
        if (companyMatch) company = companyMatch[2].trim();

        // Year: match 4-digit year, prefer after 'Year', 'Report Year', etc.
        const yearMatch = text.match(/(Year|Report Year|Reporting Year)?\s*[:\-]?\s*(20\d{2}|19\d{2})/i);
        if (yearMatch) year = parseInt(yearMatch[2] || yearMatch[1]);

        // Metrics: look for ESG keywords, or fallback to 'metrics' line
        if (/Environment/i.test(text) && /Social/i.test(text) && /Governance/i.test(text)) {
          metrics = 'Environment, Social, Governance';
        } else {
          const metricsMatch = text.match(/Metrics\s*[:\-]?\s*([A-Za-z, ]+)/i);
          if (metricsMatch) metrics = metricsMatch[1].trim();
        }

        // Summary: match 'Summary', 'Overview', or first paragraph after ESG section
        let summaryMatch = text.match(/(Summary|Overview)\s*[:\-]?\s*([\s\S]{0,500})/i);
        if (summaryMatch) {
          summary = summaryMatch[2].split('\n')[0].trim();
        } else {
          const esgSection = text.match(/ESG[\s\S]{0,500}/i);
          if (esgSection) summary = esgSection[0].replace(/\n/g, ' ').slice(0, 200);
        }

        console.log('Extracted PDF text (truncated):', (text || '').slice(0, 500));
      } catch (pdfErr) {
        console.warn('PDF parse failed or not a valid PDF:', pdfErr && pdfErr.message ? pdfErr.message : pdfErr);
        // continue without parsed metadata
      }
    } else {
      // Non-PDF: avoid parsing, leave metadata null
      console.log('Uploaded non-PDF file, skipping pdf-parse:', req.file.originalname);
    }

    // Insert into reports table regardless of whether parsing succeeded
    await db.query(
      'INSERT INTO reports (filename, originalname, company, year, metrics, summary, esg_score) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [req.file.filename, req.file.originalname, company, year, metrics, summary, esg_score]
    );

    res.json({ ok: true, filename: req.file.filename, originalname: req.file.originalname, company, year, metrics, summary, esg_score });
  } catch (err) {
    console.error('Upload endpoint failed:', err && err.message ? err.message : err);
    res.status(500).json({ ok: false, message: 'Upload failed', error: err && err.message ? err.message : String(err) });
  }
});

// Analyze an existing uploaded report (by id or filename) and optionally update DB
app.post('/api/reports/analyze', async (req, res) => {
  try {
    const { id, filename, update = true } = req.body || {};
    let fileRecord = null;
    if (id) {
      const r = await db.query('SELECT * FROM reports WHERE id = $1 LIMIT 1', [id]);
      if (r.rows.length === 0) return res.status(404).json({ ok: false, error: 'Report not found' });
      fileRecord = r.rows[0];
    } else if (filename) {
      const r = await db.query('SELECT * FROM reports WHERE filename = $1 ORDER BY id DESC LIMIT 1', [filename]);
      if (r.rows.length === 0) return res.status(404).json({ ok: false, error: 'Report not found' });
      fileRecord = r.rows[0];
    } else {
      return res.status(400).json({ ok: false, error: 'id or filename is required' });
    }

    const filePath = path.join(__dirname, 'uploads', fileRecord.filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ ok: false, error: 'File missing on disk' });

    const dataBuffer = fs.readFileSync(filePath);
    const pdfData = await pdfParse(dataBuffer);
    const text = pdfData.text || '';

    // Reuse extraction logic similar to upload endpoint
    let company = fileRecord.company || null;
    let year = fileRecord.year || null;
    let metrics = fileRecord.metrics || null;
    let summary = fileRecord.summary || null;
    let esg_score = fileRecord.esg_score || null;

    const scoreMatch = text.match(/ESG\s*(Score|Rating)?\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
    if (scoreMatch) esg_score = parseFloat(scoreMatch[2]);
    const companyMatch = text.match(/(Company|Organization|Firm|Entity)\s*[:\-]?\s*([A-Za-z0-9 &.,'-]+)/i);
    if (companyMatch) company = companyMatch[2].trim();
    const yearMatch = text.match(/(Year|Report Year|Reporting Year)?\s*[:\-]?\s*(20\d{2}|19\d{2})/i);
    if (yearMatch) year = parseInt(yearMatch[2] || yearMatch[1]);
    if (/Environment/i.test(text) && /Social/i.test(text) && /Governance/i.test(text)) {
      metrics = 'Environment, Social, Governance';
    } else {
      const metricsMatch = text.match(/Metrics\s*[:\-]?\s*([A-Za-z, ]+)/i);
      if (metricsMatch) metrics = metricsMatch[1].trim();
    }
    let summaryMatch = text.match(/(Summary|Overview)\s*[:\-]?\s*([\s\S]{0,500})/i);
    if (summaryMatch) summary = summaryMatch[2].split('\n')[0].trim();
    else {
      const esgSection = text.match(/ESG[\s\S]{0,500}/i);
      if (esgSection) summary = esgSection[0].replace(/\n/g, ' ').slice(0, 200);
    }

    const result = { ok: true, id: fileRecord.id, filename: fileRecord.filename, originalname: fileRecord.originalname, company, year, metrics, summary, esg_score };

    if (update) {
      try {
        await db.query('UPDATE reports SET company=$1, year=$2, metrics=$3, summary=$4, esg_score=$5 WHERE id=$6', [company, year, metrics, summary, esg_score, fileRecord.id]);
      } catch (e) {
        console.warn('Failed to update report metadata during analysis:', e && e.message ? e.message : e);
      }
    }

    return res.json(result);
  } catch (err) {
    console.error('reports/analyze failed:', err && err.message ? err.message : err);
    return res.status(500).json({ ok: false, error: 'Analysis failed', details: err && err.message ? err.message : String(err) });
  }
});

// Serve uploaded files by filename from server/uploads
app.get('/files/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    const filePath = path.join(__dirname, 'uploads', filename);
    if (!fs.existsSync(filePath)) return res.status(404).send('File not found');

    // Try to find the original name from reports table so we can set a
    // meaningful Content-Type and Content-Disposition (so PDFs preview inline).
    let originalname = null;
    try {
      const r = await db.query('SELECT originalname FROM reports WHERE filename = $1 ORDER BY id DESC LIMIT 1', [filename]);
      if (r && r.rows && r.rows[0] && r.rows[0].originalname) originalname = r.rows[0].originalname;
    } catch (e) {
      console.warn('Failed to lookup originalname for file:', e && e.message ? e.message : e);
    }

    // Derive extension (from originalname if available, else from stored filename)
    const nameToCheck = originalname || filename;
    const m = (nameToCheck || '').match(/\.([0-9a-zA-Z]+)(?:\?.*)?$/);
    const ext = m ? m[1].toLowerCase() : '';

    // Basic content-type mapping for common types (expandable)
    const contentTypes = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      txt: 'text/plain',
      csv: 'text/csv',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      xls: 'application/vnd.ms-excel',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      zip: 'application/zip'
    };

    let ct = contentTypes[ext] || 'application/octet-stream';

    // If we don't have a helpful extension / mapping, attempt to detect PDF by
    // reading the file magic bytes. This lets us preview PDFs even if
    // reports.originalname was not set for older uploads.
    if (ct === 'application/octet-stream') {
      try {
        const fd = fs.openSync(filePath, 'r');
        const header = Buffer.alloc(4);
        fs.readSync(fd, header, 0, 4, 0);
        fs.closeSync(fd);
        const sig = header.toString('utf8');
        if (sig === '%PDF') {
          ct = 'application/pdf';
        }
      } catch (e) {
        // If detection fails, keep application/octet-stream
        console.warn('Failed to detect file magic for', filename, e && e.message ? e.message : e);
      }
    }

    res.setHeader('Content-Type', ct);

    // For PDFs prefer inline preview; for others force download with original name
    if (ct === 'application/pdf') {
      if (originalname) res.setHeader('Content-Disposition', `inline; filename="${originalname.replace(/\"/g, '')}"`);
      else res.setHeader('Content-Disposition', 'inline');
    } else {
      if (originalname) res.setHeader('Content-Disposition', `attachment; filename="${originalname.replace(/\"/g, '')}"`);
      else res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    return res.sendFile(filePath);
  } catch (err) {
    console.error('Failed to serve file:', err && err.stack ? err.stack : err);
    res.status(500).send('File serve error');
  }
});

// Serve static files from React build (for production)
const buildPath = path.join(__dirname, "../client/build");
app.use(express.static(buildPath));
app.get(/^\/(?!api).*/, (req, res) => {
  res.sendFile(path.join(buildPath, "index.html"));
});

// Start server on all interfaces (important for Windows/VMs)
app.listen(5000, () => {
  console.log("Server running on port 5000");
  try {
    const routes = [];
    if (app._router && Array.isArray(app._router.stack)) {
      app._router.stack.forEach(m => {
        if (m && m.route && m.route.path) {
          const methods = Object.keys(m.route.methods).join(',');
          routes.push(`${methods.toUpperCase()} ${m.route.path}`);
        }
      });
      console.log('Registered routes:\n' + routes.join('\n'));
    } else {
      console.log('Router stack not available; skipping route listing');
    }
  } catch (e) {
    console.warn('Failed to list routes:', e && e.message ? e.message : e);
  }
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

// Serve uploaded files by filename from server/uploads
app.get('/files/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    const filePath = path.join(__dirname, 'uploads', filename);
    if (!fs.existsSync(filePath)) return res.status(404).send('File not found');

    // Try to find the original name from reports table so we can set a
    // meaningful Content-Type and Content-Disposition (so PDFs preview inline).
    let originalname = null;
    try {
      const r = await db.query('SELECT originalname FROM reports WHERE filename = $1 ORDER BY id DESC LIMIT 1', [filename]);
      if (r && r.rows && r.rows[0] && r.rows[0].originalname) originalname = r.rows[0].originalname;
    } catch (e) {
      console.warn('Failed to lookup originalname for file:', e && e.message ? e.message : e);
    }

    // Derive extension (from originalname if available, else from stored filename)
    const nameToCheck = originalname || filename;
    const m = (nameToCheck || '').match(/\.([0-9a-zA-Z]+)(?:\?.*)?$/);
    const ext = m ? m[1].toLowerCase() : '';

    // Basic content-type mapping for common types (expandable)
    const contentTypes = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      txt: 'text/plain',
      csv: 'text/csv',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      xls: 'application/vnd.ms-excel',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      zip: 'application/zip'
    };

    let ct = contentTypes[ext] || 'application/octet-stream';

    // If we don't have a helpful extension / mapping, attempt to detect PDF by
    // reading the file magic bytes. This lets us preview PDFs even if
    // reports.originalname was not set for older uploads.
    if (ct === 'application/octet-stream') {
      try {
        const fd = fs.openSync(filePath, 'r');
        const header = Buffer.alloc(4);
        fs.readSync(fd, header, 0, 4, 0);
        fs.closeSync(fd);
        const sig = header.toString('utf8');
        if (sig === '%PDF') {
          ct = 'application/pdf';
        }
      } catch (e) {
        // If detection fails, keep application/octet-stream
        console.warn('Failed to detect file magic for', filename, e && e.message ? e.message : e);
      }
    }

    res.setHeader('Content-Type', ct);

    // For PDFs prefer inline preview; for others force download with original name
    if (ct === 'application/pdf') {
      if (originalname) res.setHeader('Content-Disposition', `inline; filename="${originalname.replace(/\"/g, '')}"`);
      else res.setHeader('Content-Disposition', 'inline');
    } else {
      if (originalname) res.setHeader('Content-Disposition', `attachment; filename="${originalname.replace(/\"/g, '')}"`);
      else res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    return res.sendFile(filePath);
  } catch (err) {
    console.error('Failed to serve file:', err && err.stack ? err.stack : err);
    res.status(500).send('File serve error');
  }
});

// Get single compliance
app.get('/api/compliances/:id', async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM compliances WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    const row = rows[0];
    // If attachments are not set, attempt to resolve a stored filename from the reports table
    if ((!row.attachments || row.attachments.length === 0) && row.name) {
      try {
        const rep = await db.query('SELECT filename FROM reports WHERE originalname = $1 ORDER BY id DESC LIMIT 1', [row.name]);
        if (rep.rows.length > 0 && rep.rows[0].filename) {
          row.attachments = [rep.rows[0].filename];
        }
      } catch (e) {
        console.warn('Failed to lookup report for compliance:', e && e.message ? e.message : e);
      }
    }
    res.json(row);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Update compliance (partial)
app.put('/api/compliances/:id', async (req, res) => {
  const { name, status, due_date, notes } = req.body;
  try {
    const { rows } = await db.query(
      'UPDATE compliances SET name = COALESCE($1, name), status = COALESCE($2, status), due_date = COALESCE($3, due_date), notes = COALESCE($4, notes) WHERE id = $5 RETURNING *',
      [name, status, due_date, notes, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('Failed to update compliance:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error' });
  }
});

// Delete compliance
app.delete('/api/compliances/:id', async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM compliances WHERE id = $1', [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true });
  } catch (err) {
    console.error('Failed to delete compliance:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error' });
  }
});

// Delete an active user (admin)
app.post('/api/users/delete', async (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'id required' });
  try {
    const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
    if (rowCount === 0) return res.status(404).json({ ok: false, error: 'User not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user failed:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

// Delete an active user (admin) - RESTful DELETE variant
app.delete('/api/users/:id', async (req, res) => {
  const id = req.params.id;
  if (!id) return res.status(400).json({ ok: false, error: 'id required' });
  try {
    const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
    if (rowCount === 0) return res.status(404).json({ ok: false, error: 'User not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user (DELETE) failed:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

// Update user profile image
app.put('/api/users/profile-image', async (req, res) => {
  const { userId, profileImage } = req.body;
  if (!userId || !profileImage) {
    return res.status(400).json({ ok: false, error: 'userId and profileImage required' });
  }
  try {
    await db.query('UPDATE users SET profile_image = $1 WHERE name = $2 OR email = $2', [profileImage, userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Update profile image failed:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

// Get user profile image
app.get('/api/users/profile-image/:userId', async (req, res) => {
  const { userId } = req.params;
  try {
    const { rows } = await db.query('SELECT profile_image FROM users WHERE name = $1 OR email = $1', [userId]);
    if (rows.length > 0 && rows[0].profile_image) {
      res.json({ profileImage: rows[0].profile_image });
    } else {
      res.json({ profileImage: null });
    }
  } catch (err) {
    console.error('Get profile image failed:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

// Delete pending signup (alias for reject) - optional
app.post('/api/pending-users/delete', async (req, res) => {
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ ok: false, error: 'id required' });
  try {
    await db.query('DELETE FROM pending_users WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete pending failed:', err);
    res.status(500).json({ ok: false, error: 'Database error' });
  }
});

// Update single lead status (used by client UI)
app.put('/api/leads/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!status) return res.status(400).json({ error: 'Missing status in request body' });
    const { rows } = await db.query('UPDATE leads SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Lead not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('Failed to update lead status:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error updating status' });
  }
});

// Tolerant handler: accept POST/PATCH as well for status updates (some clients/proxies may change the method)
app.all('/api/leads/:id/status', async (req, res, next) => {
  // If the specific PUT route already handled it, this will be skipped; otherwise handle here.
  try {
    console.log('DEBUG: /api/leads/:id/status reached with method', req.method, 'params:', req.params);
    if (req.method !== 'PUT' && req.method !== 'POST' && req.method !== 'PATCH') return next();
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!status) return res.status(400).json({ error: 'Missing status in request body' });
    const { rows } = await db.query('UPDATE leads SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Lead not found' });
    return res.json(rows[0]);
  } catch (err) {
    console.error('Tolerant status handler failed:', err && err.message ? err.message : err);
    return res.status(500).json({ error: 'Database error updating status' });
  }
});

// Fallback: accept POST /api/leads/status with { id, status } in body
app.post('/api/leads/status', async (req, res) => {
  try {
    const { id, status } = req.body || {};
    if (!id || !status) return res.status(400).json({ error: 'Missing id or status in request body' });
    const iid = Number(id);
    const { rows } = await db.query('UPDATE leads SET status = $1 WHERE id = $2 RETURNING *', [status, iid]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Lead not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('Fallback status update failed:', err && err.message ? err.message : err);
    res.status(500).json({ error: 'Database error updating status' });
  }
});

// Re-analyze ALL reports (useful to backfill metadata for older uploads)
app.post('/api/reports/analyze-all', async (req, res) => {
  try {
    const r = await db.query('SELECT id, filename FROM reports ORDER BY id ASC');
    const rows = r.rows || [];
    const results = [];
    for (const row of rows) {
      try {
        const filePath = path.join(__dirname, 'uploads', row.filename);
        if (!fs.existsSync(filePath)) {
          results.push({ id: row.id, ok: false, error: 'missing file' });
          continue;
        }
        const dataBuffer = fs.readFileSync(filePath);
        const pdfData = await pdfParse(dataBuffer);
        const text = pdfData.text || '';

        // Extract same fields as single analyze
        let company = null, year = null, metrics = null, summary = null, esg_score = null;
        const scoreMatch = text.match(/ESG\s*(Score|Rating)?\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
        if (scoreMatch) esg_score = parseFloat(scoreMatch[2]);
        const companyMatch = text.match(/(Company|Organization|Firm|Entity)\s*[:\-]?\s*([A-Za-z0-9 &.,'-]+)/i);
        if (companyMatch) company = companyMatch[2].trim();
        const yearMatch = text.match(/(Year|Report Year|Reporting Year)?\s*[:\-]?\s*(20\d{2}|19\d{2})/i);
        if (yearMatch) year = parseInt(yearMatch[2] || yearMatch[1]);
        if (/Environment/i.test(text) && /Social/i.test(text) && /Governance/i.test(text)) {
          metrics = 'Environment, Social, Governance';
        } else {
          const metricsMatch = text.match(/Metrics\s*[:\-]?\s*([A-Za-z, ]+)/i);
          if (metricsMatch) metrics = metricsMatch[1].trim();
        }
        let summaryMatch = text.match(/(Summary|Overview)\s*[:\-]?\s*([\s\S]{0,500})/i);
        if (summaryMatch) summary = summaryMatch[2].split('\n')[0].trim();
        else {
          const esgSection = text.match(/ESG[\s\S]{0,500}/i);
          if (esgSection) summary = esgSection[0].replace(/\n/g, ' ').slice(0, 200);
        }

        await db.query('UPDATE reports SET company=$1, year=$2, metrics=$3, summary=$4, esg_score=$5 WHERE id=$6', [company, year, metrics, summary, esg_score, row.id]);
        results.push({ id: row.id, ok: true, company, year, esg_score });
      } catch (e) {
        results.push({ id: row.id, ok: false, error: e && e.message ? e.message : String(e) });
      }
    }
    res.json({ ok: true, results });
  } catch (err) {
    console.error('analyze-all failed:', err && err.message ? err.message : err);
    res.status(500).json({ ok: false, error: 'analyze-all failed', details: err && err.message ? err.message : String(err) });
  }
});