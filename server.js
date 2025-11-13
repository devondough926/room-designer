const path = require('path');
const express = require('express');
const { Pool } = require('pg');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcrypt');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const GoogleStrategy = require('passport-google-oauth20').Strategy;

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Database setup
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Test database connection
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('❌ Database connection error:', err);
  } else {
    console.log('✅ Database connected successfully');
  }
});

// Views and static files
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public'))); 
app.use(express.urlencoded({ extended: true }));
app.use(express.json()); 

// Session setup
app.use(
  session({
    store: new pgSession({ pool }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 }
  })
);

// Passport setup
app.use(passport.initialize());
app.use(passport.session());

// Helper functions to find users
async function findUserById(id) {
  const r = await pool.query('SELECT id, username, email, google_id FROM users WHERE id = $1', [id]);
  return r.rows[0] || null;
}

async function findUserByUsername(username) {
  const r = await pool.query('SELECT id, username, email, password_hash FROM users WHERE username = $1', [username]);
  return r.rows[0] || null;
}

async function findUserByGoogleId(googleId) {
  const r = await pool.query('SELECT id, username, email, google_id FROM users WHERE google_id = $1', [googleId]);
  return r.rows[0] || null;
}

async function findUserByEmail(email) {
  const r = await pool.query('SELECT id, username, email, google_id FROM users WHERE email = $1', [email]);
  return r.rows[0] || null;
}

// Local strategy (username/password)
passport.use(
  new LocalStrategy(async (username, password, done) => {
    try {
      const user = await findUserByUsername(username);
      if (!user || !user.password_hash) return done(null, false, { message: 'Invalid credentials' });
      const ok = await bcrypt.compare(password, user.password_hash);
      if (!ok) return done(null, false, { message: 'Invalid credentials' });
      return done(null, { id: user.id, username: user.username, email: user.email });
    } catch (e) {
      return done(e);
    }
  })
);

// Google strategy (optional)
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const googleId = profile.id;
          const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;
          let user = await findUserByGoogleId(googleId);

          if (!user && email) {
            const existing = await findUserByEmail(email);
            if (existing) {
              await pool.query('UPDATE users SET google_id = $1 WHERE id = $2', [googleId, existing.id]);
              user = { ...existing, google_id: googleId };
            }
          }

          if (!user) {
            const usernameFromGoogle = (profile.displayName || (email ? email.split('@')[0] : 'user')) + '-' + Math.floor(Math.random() * 10000);
            const r = await pool.query(
              `INSERT INTO users (username, email, google_id)
               VALUES ($1, $2, $3)
               RETURNING id, username, email, google_id`,
              [usernameFromGoogle, email, googleId]
            );
            user = r.rows[0];
          }

          return done(null, { id: user.id, username: user.username, email: user.email });
        } catch (e) {
          return done(e);
        }
      }
    )
  );
}

// Serialize/deserialize user
passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
  try {
    const user = await findUserById(id);
    done(null, user ? { id: user.id, username: user.username, email: user.email } : false);
  } catch (e) {
    done(e);
  }
});

// Middleware to expose user to views
app.use((req, res, next) => {
  res.locals.currentUser = req.user || null;
  next();
});

// Auth guard
function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  if (req.accepts('html')) return res.redirect('/login');
  return res.status(401).json({ error: 'unauthorized' });
}

// Logging middleware
app.use((req, _res, next) => {
  console.log(`${req.method} ${req.originalUrl}`);
  next();
});

// ============ PAGE ROUTES ============

app.get('/', (_req, res) => {
  res.render('index', { title: '3D Room Designer' });
});

app.get('/login', (req, res) => {
  res.render('login', { error: null });
});

app.post('/login',
  passport.authenticate('local', {
    failureRedirect: '/login?err=1'
  }),
  (req, res) => res.redirect('/')
);

app.get('/register', (req, res) => {
  res.render('register', { error: null });
});

app.post('/register', async (req, res) => {
  const { username, email, password } = req.body || {};
  if (!username || !password) return res.render('register', { error: 'Username & password required' });

  try {
    const existing = await findUserByUsername(username);
    if (existing) return res.render('register', { error: 'Username already taken' });

    const hash = await bcrypt.hash(password, 12);
    const r = await pool.query(
      `INSERT INTO users (username, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, username, email`,
      [username, email || null, hash]
    );
    
    req.login({ id: r.rows[0].id, username: r.rows[0].username, email: r.rows[0].email }, (err) => {
      if (err) return res.redirect('/login');
      res.redirect('/');
    });
  } catch (e) {
    console.error(e);
    res.render('register', { error: 'Registration failed' });
  }
});

app.post('/logout', (req, res, next) => {
  req.logout(function(err) {
    if (err) return next(err);
    req.session.destroy(() => res.redirect('/login'));
  });
});

// Google OAuth routes
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  app.get('/auth/google',
    passport.authenticate('google', { scope: ['profile', 'email'] })
  );
  app.get('/auth/google/callback',
    passport.authenticate('google', { failureRedirect: '/login?err=1' }),
    (req, res) => res.redirect('/')
  );
}

// ============ API ROUTES ============

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false });
  }
});

// Create new project
app.post('/api/projects', requireAuth, async (req, res) => {
  try {
    const { title, scene } = req.body;
    if (!title || !scene) return res.status(400).json({ error: 'title and scene required' });

    const shareKey = uuidv4();
    const r = await pool.query(
      `INSERT INTO projects (user_id, title, scene_json, share_key)
       VALUES ($1, $2, $3, $4)
       RETURNING id, title, share_key, created_at, updated_at`,
      [req.user.id, title, scene, shareKey]
    );
    res.status(201).json(r.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'failed to create project' });
  }
});

// Update existing project
app.put('/api/projects/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, scene } = req.body;

    const own = await pool.query('SELECT id FROM projects WHERE id=$1 AND user_id=$2', [id, req.user.id]);
    if (own.rowCount === 0) return res.status(404).json({ error: 'not found' });

    const r = await pool.query(
      `UPDATE projects
       SET title = COALESCE($1, title),
           scene_json = COALESCE($2, scene_json),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id, title, share_key, updated_at`,
      [title || null, scene || null, id]
    );
    res.json(r.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'failed to update project' });
  }
});

// List all user's projects
app.get('/api/projects', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT id, title, share_key, created_at, updated_at FROM projects WHERE user_id=$1 ORDER BY updated_at DESC',
      [req.user.id]
    );
    res.json(r.rows);
  } catch (e) {
    res.status(500).json({ error: 'failed to list projects' });
  }
});

// Get single project (with full scene data)
app.get('/api/projects/:id', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT id, title, scene_json, share_key, created_at, updated_at FROM projects WHERE id=$1 AND user_id=$2',
      [req.params.id, req.user.id]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'not found' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'failed to get project' });
  }
});

// Delete project
app.delete('/api/projects/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const r = await pool.query(
      'DELETE FROM projects WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, req.user.id]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'not found' });
    res.json({ success: true, id: r.rows[0].id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'failed to delete project' });
  }
});

// Public share link (no auth required)
app.get('/api/p/:shareKey', async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT id, title, scene_json, share_key, created_at, updated_at FROM projects WHERE share_key=$1',
      [req.params.shareKey]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'not found' });
    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'failed to get shared project' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Room Designer running at http://localhost:${PORT}`);
});