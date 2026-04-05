import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Get referral info
router.get('/info', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    // Get user's referral code
    const user = db.prepare('SELECT referral_code FROM users WHERE id = ?').get(req.user.id);
    
    // Get referral stats
    const stats = db.prepare(`
      SELECT 
        COUNT(*) as total_referrals,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_referrals,
        SUM(reward_claimed) as rewards_claimed
      FROM referrals
      WHERE referrer_id = ?
    `).get(req.user.id);

    res.json({
      success: true,
      data: {
        referral_code: user.referral_code,
        referral_url: `https://app.pizzavault.store?ref=${user.referral_code}`,
        stats: {
          total: stats.total_referrals || 0,
          completed: stats.completed_referrals || 0,
          rewards: stats.rewards_claimed || 0
        }
      }
    });
  } catch (error) {
    console.error('Referral info error:', error);
    res.status(500).json({ success: false, message: 'Failed to get referral info' });
  }
});

// Get referral stats
router.get('/stats', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const referrals = db.prepare(`
      SELECT r.*, u.name as referred_name, u.email as referred_email
      FROM referrals r
      JOIN users u ON r.referred_id = u.id
      WHERE r.referrer_id = ?
      ORDER BY r.created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { referrals } });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to get stats' });
  }
});

export default router;
