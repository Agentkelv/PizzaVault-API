import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';

const router = Router();

// Get verifications (pending gift cards)
router.get('/verifications', authenticateToken, requireAdmin, (req, res) => {
  try {
    const db = getDatabase();
    
    const verifications = db.prepare(`
      SELECT gc.*, u.name as user_name, u.email as user_email
      FROM gift_cards gc
      JOIN users u ON gc.purchased_by = u.id
      WHERE gc.status = 'pending_verification'
      ORDER BY gc.created_at DESC
    `).all();

    res.json({ success: true, data: { verifications } });
  } catch (error) {
    console.error('Get verifications error:', error);
    res.status(500).json({ success: false, message: 'Failed to get verifications' });
  }
});

// Approve verification
router.post('/verifications/:id/approve', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const giftCard = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
    if (!giftCard) {
      return res.status(404).json({ success: false, message: 'Gift card not found' });
    }

    db.prepare('UPDATE gift_cards SET status = "available" WHERE id = ?').run(id);

    // Notify user
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), giftCard.purchased_by, 'verification', 'Gift Card Approved', 'Your gift card purchase has been verified.');

    res.json({ success: true, message: 'Verification approved' });
  } catch (error) {
    console.error('Approve error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve' });
  }
});

// Reject verification
router.post('/verifications/:id/reject', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const db = getDatabase();

    const giftCard = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
    if (!giftCard) {
      return res.status(404).json({ success: false, message: 'Gift card not found' });
    }

    db.prepare('UPDATE gift_cards SET status = "rejected" WHERE id = ?').run(id);

    // Notify user
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), giftCard.purchased_by, 'verification', 'Gift Card Rejected', `Your gift card was rejected: ${reason || 'Invalid submission'}`);

    res.json({ success: true, message: 'Verification rejected' });
  } catch (error) {
    console.error('Reject error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject' });
  }
});

// Get purchases
router.get('/purchases', authenticateToken, requireAdmin, (req, res) => {
  try {
    const db = getDatabase();
    
    const purchases = db.prepare(`
      SELECT p.*, u.name as user_name, u.email as user_email
      FROM payments p
      JOIN users u ON p.user_id = u.id
      ORDER BY p.created_at DESC
      LIMIT 100
    `).all();

    res.json({ success: true, data: { purchases } });
  } catch (error) {
    console.error('Get purchases error:', error);
    res.status(500).json({ success: false, message: 'Failed to get purchases' });
  }
});

// Get settings
router.get('/settings', authenticateToken, requireAdmin, (req, res) => {
  try {
    const db = getDatabase();
    
    const settings = db.prepare('SELECT * FROM admin_settings').all();
    const settingsObj = {};
    for (const s of settings) {
      settingsObj[s.key] = s.value;
    }

    res.json({ success: true, data: { settings: settingsObj } });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ success: false, message: 'Failed to get settings' });
  }
});

// Update settings
router.put('/settings', authenticateToken, requireAdmin, (req, res) => {
  try {
    const updates = req.body;
    const db = getDatabase();

    for (const [key, value] of Object.entries(updates)) {
      db.prepare(`
        INSERT INTO admin_settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).run(key, value, new Date().toISOString());
    }

    res.json({ success: true, message: 'Settings updated' });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ success: false, message: 'Failed to update settings' });
  }
});

// Export data
router.get('/export/:type', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { type } = req.params;
    const { format = 'json' } = req.query;
    const db = getDatabase();

    let data;
    switch (type) {
      case 'users':
        data = db.prepare('SELECT id, email, name, role, subscription_status, created_at FROM users').all();
        break;
      case 'videos':
        data = db.prepare('SELECT * FROM videos').all();
        break;
      case 'payments':
        data = db.prepare('SELECT * FROM payments').all();
        break;
      default:
        return res.status(400).json({ success: false, message: 'Invalid export type' });
    }

    if (format === 'csv') {
      // Simple CSV conversion
      if (data.length === 0) return res.send('No data');
      const headers = Object.keys(data[0]).join(',');
      const rows = data.map(row => Object.values(row).map(v => `"${v}"`).join(','));
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${type}.csv"`);
      res.send([headers, ...rows].join('\n'));
    } else {
      res.json({ success: true, data });
    }
  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ success: false, message: 'Failed to export' });
  }
});

export default router;
