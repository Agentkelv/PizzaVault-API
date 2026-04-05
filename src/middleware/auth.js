import bcryptModule from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';

const bcrypt = bcryptModule.default || bcryptModule;
const JWT_SECRET = process.env.JWT_SECRET || 'pizzavault-super-secret-jwt-key';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';

export function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access token required'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const db = getDatabase();
    
    const session = db.prepare('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?')
      .get(token, new Date().toISOString());
    
    if (!session) {
      return res.status(401).json({
        success: false,
        message: 'Session expired or invalid'
      });
    }

    const user = db.prepare(`
      SELECT id, email, name, role, avatar, subscription_status, 
             subscription_tier, subscription_expires_at, credits, 
             referral_code, is_verified
      FROM users WHERE id = ?
    `).get(decoded.userId);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'User not found'
      });
    }

    // Check if subscription expired
    if (user.subscription_expires_at && new Date(user.subscription_expires_at) < new Date()) {
      if (user.subscription_status === 'active') {
        db.prepare('UPDATE users SET subscription_status = ? WHERE id = ?')
          .run('expired', user.id);
        user.subscription_status = 'expired';
      }
    }

    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    console.error('Auth error:', error.message);
    return res.status(403).json({
      success: false,
      message: 'Invalid or expired token'
    });
  }
}

export function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const db = getDatabase();
      const user = db.prepare('SELECT id, email, name, role, subscription_status FROM users WHERE id = ?').get(decoded.userId);
      if (user) {
        req.user = user;
        req.token = token;
      }
    } catch (e) {
      // Ignore invalid tokens for optional auth
    }
  }
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Admin access required'
    });
  }
  next();
}

export function requireSubscription(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required'
    });
  }

  if (req.user.role === 'admin') {
    return next();
  }

  if (req.user.subscription_status !== 'active') {
    return res.status(403).json({
      success: false,
      message: 'Active subscription required',
      code: 'SUBSCRIPTION_REQUIRED'
    });
  }

  // Check expiration
  if (req.user.subscription_expires_at && new Date(req.user.subscription_expires_at) < new Date()) {
    const db = getDatabase();
    db.prepare('UPDATE users SET subscription_status = ? WHERE id = ?').run('expired', req.user.id);
    return res.status(403).json({
      success: false,
      message: 'Subscription has expired',
      code: 'SUBSCRIPTION_EXPIRED'
    });
  }

  next();
}

export function requirePremium(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required'
    });
  }

  if (req.user.role === 'admin') {
    return next();
  }

  // Check if user has purchased this specific video or has active subscription
  const videoId = req.params.id || req.body.video_id;
  if (videoId) {
    const db = getDatabase();
    const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?').get(req.user.id, videoId);
    if (purchase) {
      return next();
    }
  }

  if (req.user.subscription_status !== 'active') {
    return res.status(403).json({
      success: false,
      message: 'Premium access required',
      code: 'PREMIUM_REQUIRED'
    });
  }

  next();
}
