import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Get gift card balance
router.get('/balance', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    // Get user's gift cards
    const giftCards = db.prepare(`
      SELECT * FROM gift_cards 
      WHERE assigned_user_id = ? AND status = 'assigned'
      ORDER BY assigned_at DESC
    `).all(req.user.id);

    const totalBalance = giftCards.reduce((sum, card) => sum + card.amount, 0);

    res.json({
      success: true,
      data: {
        balance: totalBalance,
        gift_cards: giftCards
      }
    });
  } catch (error) {
    console.error('Get balance error:', error);
    res.status(500).json({ success: false, message: 'Failed to get balance' });
  }
});

// Redeem gift card
router.post('/redeem', authenticateToken, (req, res) => {
  try {
    const { code } = req.body;
    const db = getDatabase();

    const giftCard = db.prepare('SELECT * FROM gift_cards WHERE code = ? AND status = "available"').get(code);
    
    if (!giftCard) {
      return res.status(404).json({ success: false, message: 'Invalid or already used gift card' });
    }

    db.prepare('UPDATE gift_cards SET status = "assigned", assigned_user_id = ?, assigned_at = ? WHERE id = ?')
      .run(req.user.id, new Date().toISOString(), giftCard.id);

    res.json({
      success: true,
      message: 'Gift card redeemed successfully',
      data: { amount: giftCard.amount, currency: giftCard.currency }
    });
  } catch (error) {
    console.error('Redeem error:', error);
    res.status(500).json({ success: false, message: 'Failed to redeem gift card' });
  }
});

// Automated gift card verification
router.post('/automated/verify', authenticateToken, (req, res) => {
  try {
    const { code, amount, retailer, proof_image } = req.body;
    const db = getDatabase();

    // Create a pending gift card entry
    const giftCardId = uuidv4();
    db.prepare(`
      INSERT INTO gift_cards (id, code, amount, retailer, status, purchased_by, proof_image_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(giftCardId, code, amount, retailer, 'pending_verification', req.user.id, proof_image);

    res.json({
      success: true,
      message: 'Gift card submitted for verification',
      data: { id: giftCardId, status: 'pending_verification' }
    });
  } catch (error) {
    console.error('Verify error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify gift card' });
  }
});

// Admin: Get gift card stats
router.get('/admin/stats', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const stats = {
      total: db.prepare('SELECT COUNT(*) as count FROM gift_cards').get().count,
      available: db.prepare('SELECT COUNT(*) as count FROM gift_cards WHERE status = "available"').get().count,
      assigned: db.prepare('SELECT COUNT(*) as count FROM gift_cards WHERE status = "assigned"').get().count,
      pending: db.prepare('SELECT COUNT(*) as count FROM gift_cards WHERE status = "pending_verification"').get().count,
      total_value: db.prepare('SELECT SUM(amount) as total FROM gift_cards').get().total || 0
    };

    res.json({ success: true, data: { stats } });
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to get stats' });
  }
});

// Admin: List all gift cards
router.get('/admin/list', authenticateToken, (req, res) => {
  try {
    const { status } = req.query;
    const db = getDatabase();

    let query = 'SELECT * FROM gift_cards';
    if (status) {
      query += ' WHERE status = ?';
    }
    query += ' ORDER BY created_at DESC';

    const giftCards = status 
      ? db.prepare(query).all(status)
      : db.prepare(query).all();

    res.json({ success: true, data: { gift_cards: giftCards } });
  } catch (error) {
    console.error('List error:', error);
    res.status(500).json({ success: false, message: 'Failed to list gift cards' });
  }
});

// Admin: Generate gift cards
router.post('/admin/generate', authenticateToken, (req, res) => {
  try {
    const { count = 1, amount, currency = 'USD', retailer, region = 'Global' } = req.body;
    const db = getDatabase();

    const generated = [];
    for (let i = 0; i < count; i++) {
      const code = uuidv4().toUpperCase().replace(/-/g, '').substring(0, 16);
      db.prepare(`
        INSERT INTO gift_cards (id, code, amount, currency, retailer, region)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(uuidv4(), code, amount, currency, retailer, region);
      generated.push(code);
    }

    res.json({
      success: true,
      message: `Generated ${count} gift cards`,
      data: { codes: generated }
    });
  } catch (error) {
    console.error('Generate error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate gift cards' });
  }
});

// Admin: Toggle gift card status
router.put('/admin/:id/toggle', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const card = db.prepare('SELECT status FROM gift_cards WHERE id = ?').get(id);
    if (!card) {
      return res.status(404).json({ success: false, message: 'Gift card not found' });
    }

    const newStatus = card.status === 'active' ? 'inactive' : 'active';
    db.prepare('UPDATE gift_cards SET status = ? WHERE id = ?').run(newStatus, id);

    res.json({ success: true, message: `Gift card ${newStatus}` });
  } catch (error) {
    console.error('Toggle error:', error);
    res.status(500).json({ success: false, message: 'Failed to toggle gift card' });
  }
});

// Admin: Delete gift card
router.delete('/admin/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    db.prepare('DELETE FROM gift_cards WHERE id = ?').run(id);
    res.json({ success: true, message: 'Gift card deleted' });
  } catch (error) {
    console.error('Delete error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete gift card' });
  }
});

export default router;
