import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';

const router = Router();

// Get all coupons
router.get('/coupons', authenticateToken, requireAdmin, (req, res) => {
  try {
    const db = getDatabase();
    const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all();
    res.json({ success: true, data: { coupons } });
  } catch (error) {
    console.error('Get coupons error:', error);
    res.status(500).json({ success: false, message: 'Failed to get coupons' });
  }
});

// Create coupon
router.post('/coupons', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { code, discount_type, discount_value, max_uses, expires_at } = req.body;
    const db = getDatabase();

    const couponId = uuidv4();
    db.prepare(`
      INSERT INTO coupons (id, code, discount_type, discount_value, max_uses, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(couponId, code, discount_type, discount_value, max_uses, expires_at);

    res.status(201).json({ success: true, message: 'Coupon created' });
  } catch (error) {
    console.error('Create coupon error:', error);
    res.status(500).json({ success: false, message: 'Failed to create coupon' });
  }
});

// Toggle coupon status
router.put('/coupons/:id/toggle', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const coupon = db.prepare('SELECT is_active FROM coupons WHERE id = ?').get(id);
    if (!coupon) {
      return res.status(404).json({ success: false, message: 'Coupon not found' });
    }

    db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(coupon.is_active ? 0 : 1, id);

    res.json({ success: true, message: 'Coupon toggled' });
  } catch (error) {
    console.error('Toggle coupon error:', error);
    res.status(500).json({ success: false, message: 'Failed to toggle coupon' });
  }
});

// Delete coupon
router.delete('/coupons/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
    res.json({ success: true, message: 'Coupon deleted' });
  } catch (error) {
    console.error('Delete coupon error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete coupon' });
  }
});

export default router;
