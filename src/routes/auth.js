import { Router } from 'express';
import bcryptModule from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const bcrypt = bcryptModule.default || bcryptModule;
const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'pizzavault-super-secret-jwt-key';
const JWT_EXPIRES_IN = '30d';

// Register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name, referral_code } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({
        success: false,
        message: 'Email, password, and name are required'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters'
      });
    }

    const db = getDatabase();

    // Check if email exists
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'Email already registered'
      });
    }

    // Generate referral code
    const myReferralCode = uuidv4().substring(0, 8).toUpperCase();

    // Create user
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = uuidv4();

    db.prepare(`
      INSERT INTO users (id, email, password, name, referral_code, referred_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, email.toLowerCase(), hashedPassword, name, myReferralCode, referral_code || null);

    // Handle referral
    if (referral_code) {
      const referrer = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(referral_code);
      if (referrer) {
        db.prepare(`
          INSERT INTO referrals (id, referrer_id, referred_id, status)
          VALUES (?, ?, ?, ?)
        `).run(uuidv4(), referrer.id, userId, 'pending');
      }
    }

    // Create session
    const token = jwt.sign({ userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token, expires_at, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), userId, token, expiresAt, req.ip, req.headers['user-agent']);

    // Create welcome notification
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), userId, 'welcome', 'Welcome to PizzaVault!', 'Your account has been created successfully.');

    const user = db.prepare(`
      SELECT id, email, name, role, subscription_status, subscription_tier, 
             referral_code, credits, is_verified
      FROM users WHERE id = ?
    `).get(userId);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: { user, token }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ success: false, message: 'Registration failed' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password required'
      });
    }

    const db = getDatabase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password'
      });
    }

    // Create session
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token, expires_at, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), user.id, token, expiresAt, req.ip, req.headers['user-agent']);

    // Update last login
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
      .run(new Date().toISOString(), user.id);

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          avatar: user.avatar,
          subscription_status: user.subscription_status,
          subscription_tier: user.subscription_tier,
          subscription_expires_at: user.subscription_expires_at,
          referral_code: user.referral_code,
          credits: user.credits,
          is_verified: user.is_verified
        },
        token
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Login failed' });
  }
});

// Get current user
router.get('/me', authenticateToken, (req, res) => {
  res.json({
    success: true,
    data: { user: req.user }
  });
});

// Logout
router.post('/logout', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ success: false, message: 'Logout failed' });
  }
});

export default router;
